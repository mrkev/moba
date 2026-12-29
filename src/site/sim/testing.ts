import { createGame } from "./game";
import { MapData, StructurePlacement } from "./mapData";
import { RIFT_RULES, ABYSS_RULES } from "./rules";
import { step } from "./step";
import {
  Champion,
  GameState,
  Lane,
  PlayerId,
  PlayerInput,
  Structure,
  Team,
  TurretTier,
} from "./types";
import { Vec } from "./vec";
import { championOf } from "./world";

// Helpers for simulation tests.

// Same layout as the rift: blue base bottom-left, red base top-right.
export function testMap(solidTiles: [number, number][] = []): MapData {
  const width = 64;
  const height = 64;
  const solid = new Array<boolean>(width * height).fill(false);
  for (const [tx, ty] of solidTiles) {
    solid[ty * width + tx] = true;
  }
  const turret = (
    team: Team,
    tier: TurretTier,
    lane: Lane | null,
    x: number,
    y: number
  ): StructurePlacement => ({
    team,
    structure: "turret",
    tier,
    lane,
    pos: { x, y },
  });
  const nexus = (team: Team, x: number, y: number): StructurePlacement => ({
    team,
    structure: "nexus",
    tier: null,
    lane: null,
    pos: { x, y },
  });
  return {
    width,
    height,
    tileSize: 16,
    solid,
    fountains: { blue: { x: 48, y: 984 }, red: { x: 976, y: 40 } },
    relics: [],
    camps: [],
    rules: RIFT_RULES,
    structures: [
      turret("red", "outer", "top", 304, 80),
      turret("red", "outer", "mid", 608, 432),
      turret("red", "outer", "bot", 944, 736),
      turret("red", "inner", "top", 544, 96),
      turret("red", "inner", "mid", 672, 336),
      turret("red", "inner", "bot", 928, 464),
      turret("red", "base", "top", 720, 80),
      turret("red", "base", "mid", 768, 256),
      turret("red", "base", "bot", 944, 304),
      turret("red", "nexus", null, 912, 144),
      turret("red", "nexus", null, 880, 112),
      nexus("red", 928, 96),
      turret("blue", "outer", "top", 64, 304),
      turret("blue", "outer", "mid", 400, 576),
      turret("blue", "outer", "bot", 736, 944),
      turret("blue", "inner", "top", 96, 576),
      turret("blue", "inner", "mid", 352, 688),
      turret("blue", "inner", "bot", 464, 928),
      turret("blue", "base", "top", 80, 720),
      turret("blue", "base", "mid", 256, 768),
      turret("blue", "base", "bot", 304, 944),
      turret("blue", "nexus", null, 112, 880),
      turret("blue", "nexus", null, 144, 912),
      nexus("blue", 96, 928),
    ],
  };
}

// One lane, left to right, with walls along it.
export function singleLaneMap(): MapData {
  const width = 80;
  const height = 32;
  const turret = (
    team: Team,
    tier: TurretTier,
    lane: Lane | null,
    x: number,
    y = 256
  ): StructurePlacement => ({
    team,
    structure: "turret",
    tier,
    lane,
    pos: { x, y },
  });
  return {
    width,
    height,
    tileSize: 16,
    solid: Array.from({ length: width * height }, (_, i) => {
      const y = Math.floor(i / width);
      return y < 9 || y > 22;
    }),
    fountains: { blue: { x: 72, y: 256 }, red: { x: 1208, y: 256 } },
    structures: [
      turret("blue", "outer", "mid", 448),
      turret("blue", "base", "mid", 304),
      turret("blue", "nexus", null, 200, 212),
      turret("blue", "nexus", null, 200, 300),
      turret("red", "outer", "mid", 832),
      turret("red", "base", "mid", 976),
      turret("red", "nexus", null, 1080, 212),
      turret("red", "nexus", null, 1080, 300),
      ...([
        ["blue", 144],
        ["red", 1136],
      ] as const).map(([team, x]) => ({
        team,
        structure: "nexus" as const,
        tier: null,
        lane: null,
        pos: { x, y: 256 },
      })),
    ],
    relics: [
      { x: 560, y: 176 },
      { x: 720, y: 336 },
    ],
    camps: [],
    rules: ABYSS_RULES,
  };
}

export function newGame(map = testMap()) {
  const state = createGame(map, [
    { playerId: 0, team: "blue", champion: "cavegirl2", bot: null },
  ]);
  // no minion waves unless a test asks for them
  state.nextWaveTick = Infinity;
  return { state, map, champ: championOf(state, 0)! };
}

export function run(
  state: GameState,
  map: MapData,
  ticks: number,
  input: Partial<PlayerInput> = {},
  others: (state: GameState) => Record<PlayerId, PlayerInput> = () => ({})
) {
  for (let i = 0; i < ticks; i++) {
    step(state, map, {
      ...others(state),
      0: {
        move: input.move ?? { x: 0, y: 0 },
        // commands only go in on the first tick
        commands: i === 0 ? (input.commands ?? []) : [],
      },
    });
  }
}

export function structureAt(
  state: GameState,
  team: Team,
  tier: TurretTier,
  lane: Lane | null
) {
  return state.units.find(
    (u): u is Structure =>
      u.kind === "structure" &&
      u.team === team &&
      u.tier === tier &&
      u.lane === lane
  )!;
}

export function placeChampion(champ: Champion, pos: Vec) {
  champ.pos = { ...pos };
}
