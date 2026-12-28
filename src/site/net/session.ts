import { Match, TickInputs } from "../match";
import { Command, GameState, PlayerId } from "../sim/types";
import { isZero, Vec } from "../sim/vec";
import {
  hashState,
  Playout,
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

const HOST_PLAYER: PlayerId = 0;
const GUEST_PLAYER: PlayerId = 1;

const CHECKSUM_TICKS = 300;
// after the host was frozen (e.g. a sleeping laptop), continue from now
// rather than rushing through the time that passed
const MAX_TURNS_AT_ONCE = 20;

export type SessionStatus =
  // looking for the other player
  | "waiting"
  // the guest is here, but the host is in another tab
  | "ready"
  | "playing"
  | "opponent-left"
  | "full"
  | "build-mismatch";

export interface SessionState {
  status: SessionStatus;
  desync: boolean;
  // problems reaching the other player, until someone connects
  error: "connect-failed" | "signaling-failed" | null;
}

interface SessionOptions {
  role: "host" | "guest";
  // both players have to run the same code
  build: string;
  token: string;
  connect: (handlers: TransportHandlers) => Transport;
  onMatch: (match: Match) => void;
  onChange: (state: SessionState) => void;
  // whether the host is looking at the game; it doesn't start before that
  isVisible: () => boolean;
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
    readonly playerId: PlayerId,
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

// Connects two players and keeps their games in lockstep.
export class Session {
  private readonly transport: Transport;
  private state: SessionState = {
    status: "waiting",
    desync: false,
    error: null,
  };
  private match: OnlineMatch | null = null;

  // the other player: the guest for the host, the host for the guest
  private peer: PeerId | null = null;

  // host only
  private log = new TurnLog();
  private guestToken: string | null = null;
  private lastTurnAt: number | null = null;
  // by tick
  private readonly hostHashes = new Map<number, number>();
  private readonly guestHashes = new Map<number, number>();

  // guest only
  private resyncing = false;

  constructor(private readonly options: SessionOptions) {
    this.transport = options.connect({
      onJoin: (peer) => this.onJoin(peer),
      onLeave: (peer) => this.onLeave(peer),
      onMessage: (peer, message) => this.onMessage(peer, message),
      onError: (error) => {
        if (this.peer == null) {
          this.setState({ error });
        }
      },
    });
  }

  leave() {
    this.transport.leave();
  }

  // Host: call this often, it produces turns at the game's pace.
  update(now: number) {
    const { match } = this;
    if (match == null || this.peer == null || match.over) {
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
      this.transport.send(this.peer, { type: "turn", match: match.id, turn });
    }
  }

  // Host: starts the game if everyone's ready. Called again when the page
  // becomes visible.
  startIfReady() {
    if (
      this.options.role !== "host" ||
      this.peer == null ||
      this.match != null
    ) {
      return;
    }
    if (this.options.isVisible()) {
      this.startMatch();
    } else {
      this.setState({ status: "ready" });
    }
  }

  private setState(change: Partial<SessionState>) {
    this.state = { ...this.state, ...change };
    this.options.onChange(this.state);
  }

  private onJoin(peer: PeerId) {
    // The guest doesn't know who the host is yet; only the host will answer.
    if (this.options.role === "guest") {
      this.sendHello(peer);
    }
  }

  private onLeave(peer: PeerId) {
    if (peer !== this.peer) {
      return;
    }
    this.peer = null;
    if (this.options.role === "host") {
      // don't keep walking while they're gone
      this.log.addInput(GUEST_PLAYER, { x: 0, y: 0 }, []);
    }
    this.setState({ status: this.match ? "opponent-left" : "waiting" });
  }

  private onMessage(peer: PeerId, message: Message) {
    if (this.options.role === "host") {
      this.onGuestMessage(peer, message);
    } else {
      this.onHostMessage(peer, message);
    }
  }

  // Host side

  private onGuestMessage(peer: PeerId, message: Message) {
    if (message.type === "hello") {
      this.onHello(peer, message);
      return;
    }
    const { match } = this;
    if (
      peer !== this.peer ||
      match == null ||
      !("match" in message) ||
      message.match !== match.id
    ) {
      return;
    }
    switch (message.type) {
      case "input":
        this.log.addInput(GUEST_PLAYER, message.move, message.commands);
        break;
      case "checksum":
        this.guestHashes.set(message.tick, message.hash);
        this.compareHashes(message.tick);
        break;
      case "rematch":
        if (match.over) {
          this.startMatch();
        }
        break;
    }
  }

  private onHello(peer: PeerId, hello: Message & { type: "hello" }) {
    if (hello.build !== this.options.build) {
      this.transport.send(peer, { type: "reject", reason: "build" });
      if (this.peer == null) {
        this.setState({ status: "build-mismatch" });
      }
      return;
    }
    const seatTaken = this.peer != null && this.peer !== peer;
    if (seatTaken && hello.token !== this.guestToken) {
      this.transport.send(peer, { type: "reject", reason: "full" });
      return;
    }
    this.peer = peer;
    this.guestToken = hello.token;
    this.setState({ error: null });
    if (this.match == null) {
      this.startIfReady();
      return;
    }
    // back after losing the connection, or from scratch after a refresh
    if (hello.match === this.match.id) {
      this.sendStart(hello.nextTurn);
    } else {
      // replays the whole game, which also fixes a desync
      this.guestHashes.clear();
      this.sendStart(0);
      this.setState({ desync: false });
    }
    this.setState({ status: "playing" });
  }

  private startMatch() {
    this.log = new TurnLog();
    this.hostHashes.clear();
    this.guestHashes.clear();
    this.lastTurnAt = null;
    const { log } = this;
    const match = new OnlineMatch(crypto.randomUUID(), HOST_PLAYER, {
      onInput: (move, commands) => log.addInput(HOST_PLAYER, move, commands),
      onChecksum: (tick, hash) => {
        this.hostHashes.set(tick, hash);
        this.compareHashes(tick);
      },
      onRestart: () => this.startMatch(),
    });
    this.match = match;
    if (this.peer != null) {
      this.sendStart(0);
      this.setState({ status: "playing", desync: false });
    }
    this.options.onMatch(match);
  }

  private sendStart(from: number) {
    if (this.peer == null || this.match == null) {
      return;
    }
    this.transport.send(this.peer, {
      type: "start",
      match: this.match.id,
      playerId: GUEST_PLAYER,
      turns: this.log.since(from),
      until: this.log.nextIndex,
    });
  }

  // Either side can get to a tick first.
  private compareHashes(tick: number) {
    const host = this.hostHashes.get(tick);
    const guest = this.guestHashes.get(tick);
    if (
      host != null &&
      guest != null &&
      host !== guest &&
      !this.state.desync
    ) {
      console.error(`[net] games differ at tick ${tick}`);
      this.setState({ desync: true });
      if (this.peer != null && this.match != null) {
        this.transport.send(this.peer, {
          type: "desync",
          match: this.match.id,
        });
      }
    }
  }

  // Guest side

  private sendHello(peer: PeerId) {
    this.transport.send(peer, {
      type: "hello",
      build: this.options.build,
      token: this.options.token,
      match: this.match?.id ?? null,
      nextTurn: this.match?.queue.nextIndex ?? 0,
    });
  }

  private onHostMessage(peer: PeerId, message: Message) {
    switch (message.type) {
      case "reject":
        this.setState({
          status: message.reason === "full" ? "full" : "build-mismatch",
        });
        break;
      case "start":
        this.onStart(peer, message);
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
    this.peer = peer;
    this.resyncing = false;
    const { match: id } = start;
    if (this.match?.id === id) {
      this.match.queue.fill(start.turns, start.until);
      this.match.resendMove();
    } else {
      const toHost = (message: Message) => {
        if (this.peer != null) {
          this.transport.send(this.peer, message);
        }
      };
      const match = new OnlineMatch(id, start.playerId, {
        onInput: (move, commands) =>
          toHost({ type: "input", match: id, move, commands }),
        onChecksum: (tick, hash) =>
          toHost({ type: "checksum", match: id, tick, hash }),
        onRestart: () => toHost({ type: "rematch", match: id }),
      });
      match.queue.fill(start.turns, start.until);
      this.match = match;
      this.setState({ desync: false });
      this.options.onMatch(match);
    }
    this.setState({ status: "playing", error: null });
  }
}
