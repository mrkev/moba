import { MapId } from "./lobbyState";
import { TICK_MS } from "./sim/constants";
import { PlayerSetup } from "./sim/game";
import {
  Command,
  GameState,
  PlayerId,
  PlayerInput,
} from "./sim/types";
import { Vec } from "./sim/vec";

export type TickInputs = Record<PlayerId, PlayerInput>;

// Decides when the simulation ticks and with whose inputs: a local game
// against bots, or an online one.
export interface Match {
  readonly playerId: PlayerId;
  readonly map: MapId;
  readonly players: PlayerSetup[];
  // called every frame with what the player at this screen did
  setLocalInput(move: Vec, commands: Command[]): void;
  // how many ticks to simulate this frame
  ticksDue(elapsed: number): number;
  // called once for each of those ticks, right before it's simulated
  nextInputs(state: GameState): TickInputs;
  afterTick(state: GameState): void;
  // the player asked for another game
  restart(): void;
}

// never simulate more than this much time in one frame, e.g. after the tab
// was in the background
const MAX_FRAME_MS = 250;

export class LocalMatch implements Match {
  private accumulator = 0;
  private move: Vec = { x: 0, y: 0 };
  // since the last tick
  private commands: Command[] = [];

  constructor(
    readonly map: MapId,
    readonly playerId: PlayerId,
    readonly players: PlayerSetup[],
    readonly restart: () => void
  ) {}

  setLocalInput(move: Vec, commands: Command[]) {
    this.move = move;
    this.commands.push(...commands);
  }

  ticksDue(elapsed: number): number {
    this.accumulator += Math.min(elapsed, MAX_FRAME_MS);
    const due = Math.floor(this.accumulator / TICK_MS);
    this.accumulator -= due * TICK_MS;
    return due;
  }

  nextInputs(): TickInputs {
    const commands = this.commands;
    this.commands = [];
    return {
      [this.playerId]: { move: this.move, commands },
    };
  }

  afterTick() {}
}
