import { botInput } from "./sim/bot";
import { TICK_MS } from "./sim/constants";
import { PlayerSetup } from "./sim/game";
import {
  Command,
  GameState,
  PlayerId,
  PlayerInput,
  Team,
} from "./sim/types";
import { Vec } from "./sim/vec";

export type TickInputs = Record<PlayerId, PlayerInput>;

export const PLAYERS: PlayerSetup[] = [
  { playerId: 0, team: "blue", champion: "cavegirl2" },
  { playerId: 1, team: "red", champion: "caveman2" },
];

export function teamOf(playerId: PlayerId): Team {
  return PLAYERS.find((p) => p.playerId === playerId)!.team;
}

// Decides when the simulation ticks and with whose inputs: a local game
// against the bot, or an online one.
export interface Match {
  readonly playerId: PlayerId;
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

export class BotMatch implements Match {
  readonly playerId: PlayerId = 0;
  private readonly botPlayerId: PlayerId = 1;
  private accumulator = 0;
  private move: Vec = { x: 0, y: 0 };
  // since the last tick
  private commands: Command[] = [];

  constructor(readonly restart: () => void) {}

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

  nextInputs(state: GameState): TickInputs {
    const commands = this.commands;
    this.commands = [];
    return {
      [this.playerId]: { move: this.move, commands },
      [this.botPlayerId]: botInput(state, this.botPlayerId),
    };
  }

  afterTick() {}
}
