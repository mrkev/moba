import { expect, test } from "vitest";
import { seatOf } from "../lobbyState";
import { Match } from "../match";
import { botInput } from "../sim/bot";
import { TICK_MS } from "../sim/constants";
import { createGame } from "../sim/game";
import { step } from "../sim/step";
import { singleLaneMap } from "../sim/testing";
import { ChampionName, GameState } from "../sim/types";
import { championOf } from "../sim/world";
import { hashState, Playout, TurnLog, TurnQueue } from "./lockstep";
import { SavedSession, Session, SessionState } from "./session";
import { PeerId, Transport, TransportHandlers } from "./transport";

const FRAME_MS = 1000 / 60;

// A room where messages take a few frames to arrive.
class FakeRoom {
  private readonly peers = new Map<PeerId, TransportHandlers>();
  private inFlight: { at: number; deliver: () => void }[] = [];
  private now = 0;

  constructor(private readonly latency: () => number = () => 3) {}

  connect(id: PeerId) {
    return (handlers: TransportHandlers): Transport => {
      // joining is never synchronous
      this.post(() => {
        for (const [otherId, other] of this.peers) {
          other.onJoin(id);
          handlers.onJoin(otherId);
        }
        this.peers.set(id, handlers);
      });
      return {
        send: (to, message) => {
          const json = JSON.stringify(message);
          this.post(() => {
            if (this.peers.has(id)) {
              this.peers.get(to)?.onMessage(id, JSON.parse(json));
            }
          });
        },
        leave: () => this.disconnect(id),
      };
    };
  }

  disconnect(id: PeerId) {
    this.peers.delete(id);
    for (const other of this.peers.values()) {
      other.onLeave(id);
    }
  }

  private post(deliver: () => void) {
    // in order, like a data channel
    const last = this.inFlight.at(-1)?.at ?? 0;
    this.inFlight.push({
      at: Math.max(last, this.now + this.latency()),
      deliver,
    });
  }

  advance() {
    this.now++;
    while (this.inFlight.length > 0 && this.inFlight[0].at <= this.now) {
      this.inFlight.shift()!.deliver();
    }
  }
}

// Stands in for the app and the scene, with a bot at the controls.
class Player {
  readonly session: Session;
  readonly map = singleLaneMap();
  match: Match | null = null;
  game: GameState | null = null;
  status: SessionState | null = null;
  // picks this and gets ready whenever it's in champion select
  autoPick: ChampionName | null;
  ticks = 0;
  hashes: number[] = [];

  constructor(
    room: FakeRoom,
    id: PeerId,
    role: "host" | "guest",
    {
      token = id,
      build = "1",
      autoPick = role === "host" ? "knight" : "sorcerer",
      saved = null,
    }: {
      token?: string;
      build?: string;
      autoPick?: ChampionName | null;
      saved?: SavedSession | null;
    } = {}
  ) {
    this.autoPick = autoPick;
    this.session = new Session({
      role,
      build,
      token,
      name: id,
      saved,
      connect: room.connect(id),
      onMatch: (match) => {
        this.match = match;
        this.game = createGame(this.map, match.players);
        this.ticks = 0;
        this.hashes = [];
      },
      onChange: (status) => (this.status = status),
    });
  }

  get seat() {
    const { status } = this;
    return status?.lobby ? seatOf(status.lobby, status.you) : null;
  }

  pick(champion: ChampionName) {
    this.session.act({ type: "pick", champion });
    this.session.act({ type: "ready", ready: true });
  }

  get champions() {
    return this.game?.units
      .filter((u) => u.kind === "champion")
      .map((u) => u.champion);
  }

  frame() {
    if (this.autoPick && this.status?.status === "lobby" && !this.seat?.ready) {
      this.pick(this.autoPick);
    }
    const { match, game } = this;
    if (!match || !game) {
      return;
    }
    const { move, commands } = botInput(game, match.playerId);
    match.setLocalInput(move, commands);
    for (let due = match.ticksDue(FRAME_MS); due > 0; due--) {
      step(game, this.map, match.nextInputs(game));
      match.afterTick(game);
      this.ticks++;
      if (this.ticks % 60 === 0) {
        this.hashes.push(hashState(game));
      }
    }
  }
}

let clock = 0;
function run(room: FakeRoom, frames: number, host: Player, ...guests: Player[]) {
  for (let i = 0; i < frames; i++) {
    clock += FRAME_MS;
    room.advance();
    host.session.update(clock);
    host.frame();
    guests.forEach((guest) => guest.frame());
  }
}

function expectSameGame(a: Player, b: Player, minTicks: number) {
  const seconds = Math.min(a.hashes.length, b.hashes.length);
  expect(seconds * 60).toBeGreaterThanOrEqual(minTicks);
  expect(a.hashes.slice(0, seconds)).toEqual(b.hashes.slice(0, seconds));
  expect(a.status?.desync).toBe(false);
  expect(b.status?.desync).toBe(false);
}

test("both players compute the same game, with uneven latency", () => {
  let n = 0;
  const room = new FakeRoom(() => [2, 9, 4, 14, 3][n++ % 5]);
  const host = new Player(room, "h", "host");
  const guest = new Player(room, "g", "guest");
  run(room, 60 * 60, host, guest);

  expect(host.match?.playerId).toBe(0);
  expect(guest.match?.playerId).toBe(1);
  expectSameGame(host, guest, 58 * 60);
  // the guest's commands made it into the game
  const champions = host.game!.units.filter((u) => u.kind === "champion");
  expect(champions.every((c) => c.items.some((item) => item != null))).toBe(
    true
  );
});

test("the game starts once everyone is ready, with their picks", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host", { autoPick: null });
  const guest = new Player(room, "g", "guest", { autoPick: null });
  run(room, 30, host, guest);
  expect(host.status?.status).toBe("lobby");
  expect(guest.status?.status).toBe("lobby");
  expect(guest.status?.lobby).toEqual(host.status?.lobby);

  guest.pick("monk");
  run(room, 30, host, guest);
  expect(guest.seat).toMatchObject({ champion: "monk", ready: true });
  expect(host.match).toBeNull();

  // changed their mind
  guest.session.act({ type: "ready", ready: false });
  run(room, 10, host, guest);
  host.pick("ninja");
  run(room, 30, host, guest);
  expect(host.match).toBeNull();
  expect(guest.match).toBeNull();

  guest.pick("hunter");
  run(room, 120, host, guest);
  expect(host.champions).toEqual(["ninja", "hunter"]);
  expect(guest.champions).toEqual(["ninja", "hunter"]);
  expect(guest.match?.players.map((p) => p.name)).toEqual(["h", "g"]);
  expectSameGame(host, guest, 60);
});

test("five friends and a bot play three against three", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host", { autoPick: null });
  const guests = ["a", "b", "c", "d"].map(
    (id) => new Player(room, id, "guest")
  );
  run(room, 60, host, ...guests);
  expect(host.match).toBeNull();
  host.pick("knight");
  run(room, 60 * 20, host, ...guests);
  expect(host.match?.players).toHaveLength(6);
  expect(host.match?.players.filter((p) => p.bot)).toHaveLength(1);
  const ids = [host, ...guests].map((p) => p.match?.playerId);
  expect(new Set(ids).size).toBe(5);
  guests.forEach((guest) => expectSameGame(host, guest, 18 * 60));
});

test("leaving champion select opens the seat for someone else", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host", { autoPick: null });
  const guest = new Player(room, "g", "guest", { autoPick: null });
  run(room, 30, host, guest);
  host.pick("ninja");
  room.disconnect("g");
  run(room, 30, host);
  expect(host.status?.lobby?.seats[1].kind).toBe("open");
  expect(host.seat?.ready).toBe(true);
  const other = new Player(room, "x", "guest");
  run(room, 60, host, other);
  expect(other.champions).toEqual(["ninja", "sorcerer"]);
});

test("pauses when a guest drops, and continues when it reconnects", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host");
  const guest = new Player(room, "g", "guest");
  run(room, 600, host, guest);

  room.disconnect("g");
  run(room, 60, host);
  expect(host.status?.status).toBe("paused");
  expect(host.status?.missing).toEqual(["g"]);
  const pausedAt = host.ticks;
  run(room, 300, host);
  expect(host.ticks).toBe(pausedAt);

  // refreshed: same tab, new connection, and nothing left of the game
  const refreshed = new Player(room, "g2", "guest", { token: "g" });
  run(room, 900, host, refreshed);
  expect(host.status?.status).toBe("playing");
  expect(host.ticks).toBeGreaterThan(pausedAt + 600);
  expect(refreshed.champions).toEqual(["knight", "sorcerer"]);
  expectSameGame(host, refreshed, 1200);
});

test("a bot can take over for someone who left, until they're back", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host", { autoPick: null });
  const a = new Player(room, "a", "guest");
  const b = new Player(room, "b", "guest");
  run(room, 60, host, a, b);
  host.pick("knight");
  run(room, 600, host, a, b);
  const seat = a.match!.playerId;
  const botOf = (player: Player) => championOf(player.game!, seat)!.bot;

  room.disconnect("a");
  run(room, 60, host, b);
  expect(b.status?.status).toBe("paused");
  expect(b.status?.missing).toEqual(["a"]);
  const pausedAt = host.ticks;
  host.session.continueWithBots();
  run(room, 600, host, b);
  expect(b.status?.status).toBe("playing");
  expect(host.ticks).toBeGreaterThan(pausedAt + 500);
  expect(botOf(b)).toBe("normal");
  expectSameGame(host, b, 1000);

  const back = new Player(room, "a2", "guest", { token: "a" });
  run(room, 600, host, b, back);
  expect(botOf(host)).toBeNull();
  expect(back.match?.playerId).toBe(seat);
  expectSameGame(host, back, 1500);
  expectSameGame(host, b, 1500);
});

test("a refreshed guest gets its seat back before the old connection times out", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host");
  const guest = new Player(room, "g", "guest");
  run(room, 300, host, guest);
  const refreshed = new Player(room, "g2", "guest", { token: "g" });
  run(room, 300, host, refreshed);
  room.disconnect("g");
  run(room, 300, host, refreshed);
  expect(host.status?.status).toBe("playing");
  expectSameGame(host, refreshed, 600);
});

test("a refreshed host continues the game where it was", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host");
  const guest = new Player(room, "g", "guest");
  run(room, 900, host, guest);
  const saved = JSON.parse(
    JSON.stringify(host.session.save())
  ) as SavedSession;
  // turns that didn't make it into what was saved
  run(room, 60, host, guest);
  const { hashes } = host;
  room.disconnect("h");
  expect(guest.status?.status).toBe("host-left");

  const refreshed = new Player(room, "h2", "host", { saved });
  run(room, 600, refreshed, guest);
  expect(guest.status?.status).toBe("playing");
  expect(refreshed.ticks).toBeGreaterThan(1300);
  expect(refreshed.hashes.slice(0, 13)).toEqual(hashes.slice(0, 13));
  expectSameGame(refreshed, guest, 1300);
});

test("a refreshed host goes back to the same lobby", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host", { autoPick: null });
  const guest = new Player(room, "g", "guest", { autoPick: null });
  run(room, 30, host, guest);
  host.session.act({ type: "pick", champion: "monk" });
  host.session.act({ type: "map", map: "rift" });
  guest.session.act({ type: "pick", champion: "samurai" });
  run(room, 30, host, guest);
  const saved = host.session.save();
  room.disconnect("h");
  const refreshed = new Player(room, "h2", "host", { saved, autoPick: null });
  run(room, 60, refreshed, guest);
  expect(guest.status?.status).toBe("lobby");
  expect(guest.status?.lobby?.map).toBe("rift");
  expect(refreshed.seat?.champion).toBe("monk");
  expect(guest.seat?.champion).toBe("samurai");
});

test("latecomers wait for the game to end, and other versions can't join", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host");
  const guest = new Player(room, "g", "guest");
  run(room, 60, host, guest);
  const late = new Player(room, "x", "guest", { autoPick: null });
  const old = new Player(room, "o", "guest", { build: "0" });
  run(room, 60, host, guest, late, old);
  expect(late.status?.status).toBe("started");
  expect(old.status?.status).toBe("build-mismatch");
  expect(host.status?.status).toBe("playing");

  host.autoPick = guest.autoPick = null;
  host.game!.winner = "red";
  guest.game!.winner = "red";
  run(room, 30, host, guest);
  host.match!.restart();
  run(room, 30, host, guest, late);
  expect(late.status?.status).toBe("lobby");
  expect(host.status?.lobby?.seats).toHaveLength(4);
});

test("turns away a seventh player", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host", { autoPick: null });
  const guests = ["a", "b", "c", "d", "e", "f"].map(
    (id) => new Player(room, id, "guest", { autoPick: null })
  );
  run(room, 60, host, ...guests);
  expect(guests.map((g) => g.status?.status)).toEqual([
    ...Array.from({ length: 5 }, () => "lobby"),
    "full",
  ]);
  // until there's room
  room.disconnect("b");
  run(room, 60, host, ...guests);
  expect(guests[5].status?.status).toBe("lobby");
});

test("notices when the games differ, and a refresh fixes it", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host");
  const guest = new Player(room, "g", "guest");
  run(room, 60, host, guest);
  guest.game!.units[0].hp -= 1;
  run(room, 600, host, guest);
  expect(host.status?.desync).toBe(true);
  expect(guest.status?.desync).toBe(true);

  room.disconnect("g");
  const refreshed = new Player(room, "g2", "guest", { token: "g" });
  run(room, 600, host, refreshed);
  expectSameGame(host, refreshed, 900);
});

test("anyone can ask for a rematch once the game is over", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host");
  const guest = new Player(room, "g", "guest");
  run(room, 60, host, guest);
  const first = host.match;
  guest.match!.restart();
  run(room, 30, host, guest);
  expect(host.match).toBe(first);

  // the nexus falls in both games
  host.game!.winner = "red";
  guest.game!.winner = "red";
  run(room, 30, host, guest);
  host.autoPick = null;
  guest.match!.restart();
  run(room, 60, host, guest);
  // the same picks as before, until they change them
  expect(host.status?.status).toBe("lobby");
  expect(host.seat).toMatchObject({ champion: "knight", ready: false });
  host.pick("samurai");
  run(room, 240, host, guest);
  expect(host.match).not.toBe(first);
  expect(guest.champions).toEqual(["samurai", "sorcerer"]);
  expect(host.game!.winner).toBeNull();
  expectSameGame(host, guest, 180);
});

test("held movement lasts, commands happen once", () => {
  const log = new TurnLog();
  const queue = new TurnQueue();
  log.addInput(0, { x: 1, y: 0 }, [{ type: "recall" }]);
  queue.push(log.closeTurn());
  queue.push(log.closeTurn());
  const inputs = Array.from({ length: 6 }, () => queue.nextInputs()[0]);
  expect(inputs.map((i) => i.move.x)).toEqual([1, 1, 1, 1, 1, 1]);
  expect(inputs.map((i) => i.commands.length)).toEqual([1, 0, 0, 0, 0, 0]);
  expect(queue.ticksAvailable).toBe(0);
});

test("playout never runs ahead, and catches up when far behind", () => {
  const playout = new Playout();
  expect(playout.ticksDue(1000, 3)).toBe(3);
  expect(playout.ticksDue(TICK_MS, 0)).toBe(0);
  expect(playout.ticksDue(TICK_MS, 200)).toBe(194);
});
