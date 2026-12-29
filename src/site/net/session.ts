import {
  addPerson,
  canStart,
  createLobby,
  HOST,
  LobbyAction,
  lobbyPlayers,
  LobbyState,
  MapId,
  nextRound,
  PersonId,
  playerIdOf,
  removePerson,
  updateLobby,
} from "../lobbyState";
import { Match, TickInputs } from "../match";
import { PlayerSetup } from "../sim/game";
import { Command, GameState, PlayerId } from "../sim/types";
import { isZero, Vec } from "../sim/vec";
import {
  hashState,
  Playout,
  Turn,
  TURN_MS,
  TurnLog,
  TurnQueue,
} from "./lockstep";
import {
  Message,
  PeerId,
  Transport,
  TransportHandlers,
} from "./transport";

const CHECKSUM_TICKS = 300;
// after the host was frozen (e.g. a sleeping laptop), continue from now
// rather than rushing through the time that passed
const MAX_TURNS_AT_ONCE = 20;

export type SessionStatus =
  // guest: looking for the host
  | "connecting"
  // choosing champions
  | "lobby"
  | "playing"
  // someone dropped out of the game
  | "paused"
  // guest: the host is gone
  | "host-left"
  // guest: no room, or in the middle of a game; joins when that changes
  | "full"
  | "started"
  | "build-mismatch";

export interface SessionState {
  status: SessionStatus;
  // null until connected
  lobby: LobbyState | null;
  // which person in the lobby we are
  you: PersonId;
  // names of who the game is waiting for
  missing: string[];
  desync: boolean;
  // host: someone tried to join with another version of the game
  outdated: boolean;
  // problems reaching others, until someone connects
  error: "connect-failed" | "signaling-failed" | null;
}

export const INITIAL_SESSION: SessionState = {
  status: "connecting",
  lobby: null,
  you: HOST,
  missing: [],
  desync: false,
  outdated: false,
  error: null,
};

// What the host needs to go on after a refresh.
export interface SavedSession {
  lobby: LobbyState;
  people: { id: PersonId; token: string }[];
  nextPerson: PersonId;
  game: {
    map: MapId;
    players: PlayerSetup[];
    turns: Turn[];
    until: number;
    replaced: PlayerId[];
  } | null;
}

interface SessionOptions {
  role: "host" | "guest";
  // everyone has to run the same code
  build: string;
  // tells people apart, and gives them their seat back after a refresh
  token: string;
  name: string;
  // host: the lobby to start with, or where to pick up again
  lobby?: LobbyState;
  saved?: SavedSession | null;
  connect: (handlers: TransportHandlers) => Transport;
  onMatch: (match: Match) => void;
  onChange: (state: SessionState) => void;
}

// An online game as seen by the scene.
class OnlineMatch implements Match {
  readonly queue = new TurnQueue();
  private readonly playout = new Playout();
  private ticks = 0;
  private lastMove: Vec = { x: 0, y: 0 };
  over = false;

  constructor(
    readonly id: string,
    readonly map: MapId,
    readonly playerId: PlayerId,
    readonly players: PlayerSetup[],
    private readonly events: {
      onInput(move: Vec, commands: Command[]): void;
      onChecksum(tick: number, hash: number): void;
      onRestart(): void;
    }
  ) {}

  setLocalInput(move: Vec, commands: Command[]) {
    const moved = move.x !== this.lastMove.x || move.y !== this.lastMove.y;
    if (moved || commands.length > 0) {
      this.lastMove = move;
      this.events.onInput(move, commands);
    }
  }

  // after reconnecting, the host has to be told about held movement again
  resendMove() {
    if (!isZero(this.lastMove)) {
      this.events.onInput(this.lastMove, []);
    }
  }

  ticksDue(elapsed: number): number {
    return this.playout.ticksDue(elapsed, this.queue.ticksAvailable);
  }

  nextInputs(): TickInputs {
    return this.queue.nextInputs();
  }

  afterTick(state: GameState) {
    this.ticks++;
    this.over = state.winner != null;
    if (this.ticks % CHECKSUM_TICKS === 0) {
      this.events.onChecksum(this.ticks, hashState(state));
    }
  }

  restart() {
    this.events.onRestart();
  }
}

type Hello = Message & { type: "hello" };

interface Guest {
  id: PersonId;
  token: string;
  // null while disconnected
  peer: PeerId | null;
  // by tick
  hashes: Map<number, number>;
}

// Connects everyone and keeps their games in lockstep. The host runs the
// lobby and collects the inputs; guests only talk to the host.
export class Session {
  private readonly transport: Transport;
  private state: SessionState;
  private match: OnlineMatch | null = null;

  // host only
  private guests: Guest[] = [];
  // people there was no room for, or who came in the middle of a game
  private readonly waiting = new Map<PeerId, Hello>();
  private nextPerson: PersonId = HOST + 1;
  private log = new TurnLog();
  // dropped players the bot took over for
  private replaced = new Set<PlayerId>();
  private lastTurnAt: number | null = null;
  private readonly hashes = new Map<number, number>();

  // guest only
  private host: PeerId | null = null;
  private resyncing = false;

  constructor(private readonly options: SessionOptions) {
    this.state = INITIAL_SESSION;
    if (options.role === "host") {
      this.state = {
        ...INITIAL_SESSION,
        status: "lobby",
        lobby:
          options.lobby ??
          createLobby({
            online: true,
            map: "abyss",
            pickMode: "choose",
            size: 1,
            name: options.name,
            botLevel: "normal",
          }),
      };
    }
    this.transport = options.connect({
      onJoin: (peer) => {
        // Guests don't know who the host is yet; only the host will answer.
        if (options.role === "guest") {
          this.sendHello(peer);
        }
      },
      onLeave: (peer) => {
        if (options.role === "host") {
          this.onGuestLeave(peer);
        } else if (peer === this.host) {
          this.host = null;
          this.setState({ status: "host-left" });
        }
      },
      onMessage: (peer, message) => {
        if (options.role === "host") {
          this.onGuestMessage(peer, message);
        } else {
          this.onHostMessage(peer, message);
        }
      },
      onError: (error) => {
        if (this.host == null && this.guests.every((g) => g.peer == null)) {
          this.setState({ error });
        }
      },
    });
    if (options.role === "host" && options.saved) {
      this.restore(options.saved);
    }
    options.onChange(this.state);
  }

  leave() {
    this.transport.leave();
  }

  private setState(change: Partial<SessionState>) {
    this.state = { ...this.state, ...change };
    this.options.onChange(this.state);
  }

  // Something this player did in the lobby.
  act(action: LobbyAction) {
    if (this.state.status !== "lobby") {
      return;
    }
    if (this.options.role === "host") {
      this.applyAction(HOST, action);
    } else if (this.host != null) {
      this.transport.send(this.host, { type: "action", action });
    }
  }

  // Host side

  private get lobby(): LobbyState {
    return this.state.lobby!;
  }

  // call this often, it produces turns at the game's pace
  update(now: number) {
    const { match } = this;
    if (match == null || match.over || this.state.status !== "playing") {
      this.lastTurnAt = null;
      return;
    }
    if (this.lastTurnAt == null) {
      this.lastTurnAt = now;
      return;
    }
    let due = Math.floor((now - this.lastTurnAt) / TURN_MS);
    this.lastTurnAt += due * TURN_MS;
    due = Math.min(due, MAX_TURNS_AT_ONCE);
    for (let i = 0; i < due; i++) {
      const turn = this.log.closeTurn();
      match.queue.push(turn);
      this.broadcast({ type: "turn", match: match.id, turn });
    }
  }

  private broadcast(message: Message) {
    for (const { peer } of this.guests) {
      if (peer != null) {
        this.transport.send(peer, message);
      }
    }
  }

  private applyAction(person: PersonId, action: LobbyAction) {
    if (this.match != null) {
      return;
    }
    const lobby = updateLobby(this.lobby, person, action);
    if (lobby !== this.lobby) {
      this.setLobby(lobby);
    }
  }

  private setLobby(lobby: LobbyState) {
    this.setState({ lobby });
    this.admitWaiting();
    if (canStart(this.lobby)) {
      this.startMatch(this.lobby.map, lobbyPlayers(this.lobby));
      return;
    }
    for (const { id, peer } of this.guests) {
      if (peer != null) {
        this.transport.send(peer, {
          type: "lobby",
          lobby: this.lobby,
          you: id,
        });
      }
    }
  }

  private onGuestMessage(peer: PeerId, message: Message) {
    if (message.type === "hello") {
      this.onHello(peer, message);
      return;
    }
    const guest = this.guests.find((g) => g.peer === peer);
    if (!guest) {
      return;
    }
    if (message.type === "action") {
      this.applyAction(guest.id, message.action);
      return;
    }
    const { match } = this;
    if (match == null || !("match" in message) || message.match !== match.id) {
      return;
    }
    const playerId = playerIdOf(this.lobby, guest.id);
    switch (message.type) {
      case "input":
        if (playerId != null) {
          this.log.addInput(playerId, message.move, message.commands);
        }
        break;
      case "checksum":
        guest.hashes.set(message.tick, message.hash);
        this.compareHashes(guest, message.tick);
        break;
      case "rematch":
        if (match.over) {
          this.backToLobby();
        }
        break;
    }
  }

  private onHello(peer: PeerId, hello: Hello) {
    if (hello.build !== this.options.build) {
      this.transport.send(peer, { type: "reject", reason: "build" });
      if (this.guests.length === 0) {
        this.setState({ outdated: true });
      }
      return;
    }
    const known = this.guests.find((g) => g.token === hello.token);
    if (known) {
      known.peer = peer;
      this.welcomeBack(known, hello);
      return;
    }
    this.waiting.set(peer, hello);
    if (this.match != null) {
      this.transport.send(peer, { type: "reject", reason: "started" });
      return;
    }
    if (this.admitWaiting()) {
      this.setLobby(this.lobby);
    }
    if (this.waiting.has(peer)) {
      this.transport.send(peer, { type: "reject", reason: "full" });
    }
  }

  private admitWaiting(): boolean {
    let admitted = false;
    for (const [peer, hello] of [...this.waiting]) {
      const id = this.nextPerson;
      const lobby = addPerson(this.lobby, id, hello.name, hello.champion);
      if (!lobby) {
        break;
      }
      this.nextPerson++;
      this.waiting.delete(peer);
      this.guests.push({ id, token: hello.token, peer, hashes: new Map() });
      this.setState({ lobby, error: null, outdated: false });
      admitted = true;
    }
    return admitted;
  }

  // back after losing the connection, or from scratch after a refresh
  private welcomeBack(guest: Guest, hello: Hello) {
    const { match } = this;
    if (match == null) {
      this.setLobby(this.lobby);
      return;
    }
    const playerId = playerIdOf(this.lobby, guest.id);
    if (playerId != null && this.replaced.delete(playerId)) {
      this.setBot(playerId, false);
    }
    if (hello.match === match.id) {
      this.sendStart(guest, hello.nextTurn);
    } else {
      // replays the whole game, which also fixes a desync
      guest.hashes.clear();
      this.sendStart(guest, 0);
      this.setState({ desync: false });
    }
    this.updatePause();
  }

  private onGuestLeave(peer: PeerId) {
    this.waiting.delete(peer);
    const guest = this.guests.find((g) => g.peer === peer);
    if (!guest) {
      return;
    }
    guest.peer = null;
    if (this.match == null) {
      this.guests = this.guests.filter((g) => g !== guest);
      this.setLobby(removePerson(this.lobby, guest.id));
      return;
    }
    const playerId = playerIdOf(this.lobby, guest.id);
    if (playerId != null) {
      // don't keep walking while they're gone
      this.log.addInput(playerId, { x: 0, y: 0 }, []);
    }
    this.updatePause();
  }

  // The game waits for everyone who isn't replaced by a bot.
  private updatePause() {
    const missing = this.missing().map(
      (playerId) => this.match?.players[playerId].name ?? ""
    );
    this.setState({
      status: missing.length > 0 ? "paused" : "playing",
      missing,
    });
    this.broadcast({ type: "waiting-for", missing });
  }

  private missing(): PlayerId[] {
    return this.guests
      .filter((g) => g.peer == null)
      .map((g) => playerIdOf(this.lobby, g.id))
      .filter((id) => id != null)
      .filter((id) => !this.replaced.has(id));
  }

  private setBot(playerId: PlayerId, on: boolean) {
    this.log.addInput(playerId, { x: 0, y: 0 }, [
      { type: "setBot", level: on ? "normal" : null },
    ]);
  }

  // Bots play for whoever is missing, until they come back.
  continueWithBots() {
    if (this.options.role !== "host" || this.match == null) {
      return;
    }
    for (const playerId of this.missing()) {
      this.replaced.add(playerId);
      this.setBot(playerId, true);
    }
    this.updatePause();
  }

  // after a game
  private backToLobby() {
    this.match = null;
    let { lobby } = this;
    for (const { id, peer } of this.guests) {
      if (peer == null) {
        lobby = removePerson(lobby, id);
      }
    }
    this.guests = this.guests.filter((g) => g.peer != null);
    this.setState({ status: "lobby", desync: false, missing: [] });
    this.setLobby(nextRound(lobby));
  }

  private startMatch(
    map: MapId,
    players: PlayerSetup[],
    log = new TurnLog()
  ) {
    this.log = log;
    this.hashes.clear();
    this.guests.forEach((g) => g.hashes.clear());
    this.lastTurnAt = null;
    const playerId = playerIdOf(this.lobby, HOST)!;
    const match = new OnlineMatch(
      crypto.randomUUID(),
      map,
      playerId,
      players,
      {
        onInput: (move, commands) => log.addInput(playerId, move, commands),
        onChecksum: (tick, hash) => {
          this.hashes.set(tick, hash);
          this.guests.forEach((g) => this.compareHashes(g, tick));
        },
        onRestart: () => {
          if (this.match === match) {
            this.backToLobby();
          }
        },
      }
    );
    match.queue.fill(log.since(0), log.nextIndex);
    this.match = match;
    this.guests.forEach((g) => this.sendStart(g, 0));
    this.setState({ desync: false });
    this.options.onMatch(match);
    this.updatePause();
  }

  private sendStart(guest: Guest, from: number) {
    const { match } = this;
    const playerId = playerIdOf(this.lobby, guest.id);
    if (guest.peer == null || match == null || playerId == null) {
      return;
    }
    this.transport.send(guest.peer, {
      type: "start",
      match: match.id,
      map: match.map,
      playerId,
      players: match.players,
      turns: this.log.since(from),
      until: this.log.nextIndex,
      lobby: this.lobby,
      you: guest.id,
    });
  }

  // Either side can get to a tick first.
  private compareHashes(guest: Guest, tick: number) {
    const ours = this.hashes.get(tick);
    const theirs = guest.hashes.get(tick);
    if (ours == null || theirs == null || ours === theirs) {
      return;
    }
    if (!this.state.desync) {
      console.error(`[net] games differ at tick ${tick}`);
      this.setState({ desync: true });
    }
    if (guest.peer != null && this.match != null) {
      this.transport.send(guest.peer, {
        type: "desync",
        match: this.match.id,
      });
    }
  }

  // Host: everything to go on from after a refresh.
  save(): SavedSession | null {
    if (this.options.role !== "host") {
      return null;
    }
    const { match } = this;
    return {
      lobby: match?.over ? nextRound(this.lobby) : this.lobby,
      people: this.guests.map(({ id, token }) => ({ id, token })),
      nextPerson: this.nextPerson,
      game:
        match && !match.over
          ? {
              map: match.map,
              players: match.players,
              turns: this.log.since(0),
              until: this.log.nextIndex,
              replaced: [...this.replaced],
            }
          : null,
    };
  }

  private restore({ lobby, people, nextPerson, game }: SavedSession) {
    this.nextPerson = nextPerson;
    this.state = { ...this.state, lobby };
    if (!game) {
      // they'll say hello again, and get a seat like the first time
      this.state.lobby = nextRound(
        people.reduce((l, { id }) => removePerson(l, id), lobby)
      );
      return;
    }
    this.guests = people.map(({ id, token }) => ({
      id,
      token,
      peer: null,
      hashes: new Map<number, number>(),
    }));
    this.replaced = new Set(game.replaced);
    // As a new match, which everyone replays: they may have gotten turns that
    // weren't saved.
    this.startMatch(
      game.map,
      game.players,
      new TurnLog(game.turns, game.until)
    );
  }

  // Guest side

  private sendHello(peer: PeerId) {
    const { lobby, you } = this.state;
    const seat = lobby?.seats.find(
      (s) => s.kind === "player" && s.person === you
    );
    this.transport.send(peer, {
      type: "hello",
      build: this.options.build,
      token: this.options.token,
      name: seat?.kind === "player" ? seat.name : this.options.name,
      match: this.match?.id ?? null,
      nextTurn: this.match?.queue.nextIndex ?? 0,
      champion: seat?.champion ?? null,
    });
  }

  private onHostMessage(peer: PeerId, message: Message) {
    switch (message.type) {
      case "reject":
        this.setState({
          status:
            message.reason === "build" ? "build-mismatch" : message.reason,
        });
        break;
      case "lobby":
        this.host = peer;
        this.match = null;
        this.resyncing = false;
        this.setState({
          status: "lobby",
          lobby: message.lobby,
          you: message.you,
          missing: [],
          desync: false,
          error: null,
        });
        break;
      case "start":
        this.onStart(peer, message);
        break;
      case "waiting-for":
        if (peer === this.host && this.match != null) {
          const { missing } = message;
          this.setState({
            missing,
            status: missing.length > 0 ? "paused" : "playing",
          });
        }
        break;
      case "turn":
        // turns can overtake a long "start"; asking again fills them in
        if (
          this.match?.id === message.match &&
          !this.match.queue.push(message.turn) &&
          !this.resyncing
        ) {
          this.resyncing = true;
          this.sendHello(peer);
        }
        break;
      case "desync":
        if (this.match?.id === message.match) {
          this.setState({ desync: true });
        }
        break;
    }
  }

  private onStart(peer: PeerId, start: Message & { type: "start" }) {
    this.host = peer;
    this.resyncing = false;
    const { match: id, lobby, you } = start;
    if (this.match?.id === id) {
      this.match.queue.fill(start.turns, start.until);
      this.match.resendMove();
    } else {
      const toHost = (message: Message) => {
        if (this.host != null) {
          this.transport.send(this.host, message);
        }
      };
      const match = new OnlineMatch(
        id,
        start.map,
        start.playerId,
        start.players,
        {
          onInput: (move, commands) =>
            toHost({ type: "input", match: id, move, commands }),
          onChecksum: (tick, hash) =>
            toHost({ type: "checksum", match: id, tick, hash }),
          onRestart: () => toHost({ type: "rematch", match: id }),
        }
      );
      match.queue.fill(start.turns, start.until);
      this.match = match;
      this.setState({ desync: false });
      this.options.onMatch(match);
    }
    this.setState({ status: "playing", missing: [], lobby, you, error: null });
  }
}
