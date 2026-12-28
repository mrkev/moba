import { expect, test } from "vitest";
import { Match, PLAYERS } from "../match";
import { botInput } from "../sim/bot";
import { TICK_MS } from "../sim/constants";
import { createGame } from "../sim/game";
import { step } from "../sim/step";
import { testMap } from "../sim/testing";
import { GameState } from "../sim/types";
import { hashState, Playout, TurnLog, TurnQueue } from "./lockstep";
import { Session, SessionState } from "./session";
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

// Stands in for the scene, with a bot at the controls.
class Player {
  readonly session: Session;
  readonly map = testMap();
  match: Match | null = null;
  game: GameState | null = null;
  status: SessionState | null = null;
  visible = true;
  ticks = 0;
  hashes: number[] = [];

  constructor(
    room: FakeRoom,
    id: PeerId,
    role: "host" | "guest",
    { token = id, build = "1" } = {}
  ) {
    this.session = new Session({
      role,
      build,
      token,
      connect: room.connect(id),
      onMatch: (match) => {
        this.match = match;
        this.game = createGame(this.map, PLAYERS);
        this.ticks = 0;
        this.hashes = [];
      },
      onChange: (status) => (this.status = status),
      isVisible: () => this.visible,
    });
  }

  frame() {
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

test("the game waits until the host is looking", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host");
  host.visible = false;
  const guest = new Player(room, "g", "guest");
  run(room, 60, host, guest);
  expect(host.status?.status).toBe("ready");
  expect(host.match).toBeNull();

  host.visible = true;
  host.session.startIfReady();
  run(room, 120, host, guest);
  expect(guest.status?.status).toBe("playing");
  expectSameGame(host, guest, 60);
});

test("pauses when the guest drops, and continues when it reconnects", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host");
  const guest = new Player(room, "g", "guest");
  run(room, 600, host, guest);

  room.disconnect("g");
  run(room, 60, host);
  expect(host.status?.status).toBe("opponent-left");
  const pausedAt = host.ticks;
  run(room, 300, host);
  expect(host.ticks).toBe(pausedAt);

  // refreshed: same tab, new connection, and nothing left of the game
  const refreshed = new Player(room, "g2", "guest", { token: "g" });
  run(room, 900, host, refreshed);
  expect(host.status?.status).toBe("playing");
  expect(host.ticks).toBeGreaterThan(pausedAt + 600);
  expectSameGame(host, refreshed, 1200);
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

test("a refreshed host starts over with the same guest", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host");
  const guest = new Player(room, "g", "guest");
  run(room, 300, host, guest);
  room.disconnect("h");
  expect(guest.status?.status).toBe("opponent-left");
  const refreshed = new Player(room, "h2", "host");
  run(room, 300, refreshed, guest);
  expect(guest.status?.status).toBe("playing");
  expect(guest.ticks).toBeLessThan(300);
  expectSameGame(refreshed, guest, 180);
});

test("turns away a third player and mismatched versions", () => {
  const room = new FakeRoom();
  const host = new Player(room, "h", "host");
  const guest = new Player(room, "g", "guest");
  run(room, 60, host, guest);
  const third = new Player(room, "x", "guest");
  const old = new Player(room, "o", "guest", { build: "0" });
  run(room, 60, host, guest, third, old);
  expect(third.status?.status).toBe("full");
  expect(old.status?.status).toBe("build-mismatch");
  expect(host.status?.status).toBe("playing");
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

test("either player can ask for a rematch once the game is over", () => {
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
  guest.match!.restart();
  run(room, 300, host, guest);
  expect(host.match).not.toBe(first);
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
