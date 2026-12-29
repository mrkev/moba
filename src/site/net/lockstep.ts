import { TickInputs } from "../match";
import { TICK_MS } from "../sim/constants";
import { Command, GameState, PlayerId } from "../sim/types";
import { isZero, Vec } from "../sim/vec";

// Everyone runs the same deterministic simulation. The host bundles
// everyone's inputs into turns, and each side simulates a turn only once it
// has it, so they always compute the same game.

export const TICKS_PER_TURN = 3;
export const TURN_MS = TICKS_PER_TURN * TICK_MS;

export interface Turn {
  index: number;
  // players that did nothing are left out
  inputs: TickInputs;
}

// Host side: collects inputs and closes them into turns.
export class TurnLog {
  // every turn where someone did something, for players who reconnect
  private readonly history: Turn[];
  private pending = new Map<PlayerId, { move: Vec; commands: Command[] }>();

  // continues from an earlier log's turns, all of them before nextIndex
  constructor(
    turns: Turn[] = [],
    public nextIndex = 0
  ) {
    this.history = [...turns];
  }

  addInput(playerId: PlayerId, move: Vec, commands: Command[]) {
    const pending = this.pending.get(playerId);
    this.pending.set(playerId, {
      move,
      commands: [...(pending?.commands ?? []), ...commands],
    });
  }

  closeTurn(): Turn {
    const inputs: TickInputs = {};
    for (const [playerId, { move, commands }] of this.pending) {
      if (!isZero(move) || commands.length > 0) {
        inputs[playerId] = { move, commands };
      }
      // movement is held until it changes, commands happen once
      this.pending.set(playerId, { move, commands: [] });
    }
    const turn = { index: this.nextIndex++, inputs };
    if (Object.keys(inputs).length > 0) {
      this.history.push(turn);
    }
    return turn;
  }

  since(index: number): Turn[] {
    return this.history.filter((turn) => turn.index >= index);
  }
}

// Turns waiting to be simulated.
export class TurnQueue {
  private turns: Turn[] = [];
  private tickInTurn = 0;
  // the turn this needs next
  nextIndex = 0;

  // false when turns before this one are missing
  push(turn: Turn): boolean {
    if (turn.index < this.nextIndex) {
      return true;
    }
    if (turn.index > this.nextIndex) {
      return false;
    }
    this.turns.push(turn);
    this.nextIndex++;
    return true;
  }

  // adds all turns before `until`; the ones not listed had no inputs
  fill(turns: Turn[], until: number) {
    const byIndex = new Map(turns.map((turn) => [turn.index, turn]));
    while (this.nextIndex < until) {
      const index = this.nextIndex;
      this.push(byIndex.get(index) ?? { index, inputs: {} });
    }
  }

  get ticksAvailable(): number {
    return this.turns.length * TICKS_PER_TURN - this.tickInTurn;
  }

  nextInputs(): TickInputs {
    const turn = this.turns[0];
    if (!turn) {
      throw new Error("no turns to simulate");
    }
    const first = this.tickInTurn === 0;
    this.tickInTurn++;
    if (this.tickInTurn === TICKS_PER_TURN) {
      this.tickInTurn = 0;
      this.turns.shift();
    }
    if (first) {
      return turn.inputs;
    }
    return Object.fromEntries(
      Object.entries(turn.inputs).map(([id, { move }]) => [
        id,
        { move, commands: [] },
      ])
    );
  }
}

// ticks to stay behind the newest turn, to absorb uneven arrival
const TARGET_BUFFER = 2 * TICKS_PER_TURN;
// further behind than this (after a hitch, a background tab or a reconnect),
// jump ahead instead of gently speeding up
const JUMP_BEHIND = 30;
// keeps the page responsive while catching up on a long game
const MAX_TICKS_PER_FRAME = 600;

// Paces the simulation to the turns coming in.
export class Playout {
  private accumulator = 0;

  ticksDue(elapsed: number, available: number): number {
    if (available > JUMP_BEHIND) {
      this.accumulator = 0;
      return Math.min(available - TARGET_BUFFER, MAX_TICKS_PER_FRAME);
    }
    const speed = available > TARGET_BUFFER + TICKS_PER_TURN ? 1.1 : 1;
    this.accumulator += elapsed * speed;
    const due = Math.floor(this.accumulator / TICK_MS);
    if (due > available) {
      this.accumulator = 0;
      return available;
    }
    this.accumulator -= due * TICK_MS;
    return due;
  }
}

// For noticing when the two games aren't the same anymore. FNV-1a.
export function hashState(state: GameState): number {
  const json = JSON.stringify(state);
  let hash = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    hash = Math.imul(hash ^ json.charCodeAt(i), 0x01000193);
  }
  return hash >>> 0;
}
