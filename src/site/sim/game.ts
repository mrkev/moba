import { MONSTERS, NEXUS, RELIC, TURRET, WAVES } from "./constants";
import { lanesOf, MapData, StructurePlacement } from "./mapData";
import {
  BotLevel,
  ChampionName,
  GameState,
  Lane,
  PlayerId,
  Structure,
  Team,
  TEAMS,
  TurretTier,
  enemyOf,
} from "./types";
import { spawnChampion } from "./world";
import { Vec } from "./vec";

export interface PlayerSetup {
  playerId: PlayerId;
  team: Team;
  champion: ChampionName;
  bot: BotLevel | null;
  // only for showing; null for bots
  name?: string | null;
}

function findStructure(
  map: MapData,
  team: Team,
  tier: TurretTier | "nexus-building",
  lane: Lane | null
): StructurePlacement {
  const found = map.structures.find((s) =>
    tier === "nexus-building"
      ? s.team === team && s.structure === "nexus"
      : s.team === team && s.tier === tier && s.lane === lane
  );
  if (!found) {
    throw new Error(`map has no ${team} ${tier} structure (lane ${lane})`);
  }
  return found;
}

// own lane turrets from the base outwards, then the enemy's inwards, ending
// at the enemy nexus
function lanePath(map: MapData, team: Team, lane: Lane): Vec[] {
  const enemy = enemyOf(team);
  const allTiers: TurretTier[] = ["base", "inner", "outer"];
  // small maps don't have them all
  const tiers = allTiers.filter((tier) =>
    map.structures.some((s) => s.tier === tier && s.lane === lane)
  );
  return [
    ...tiers.map((tier) => findStructure(map, team, tier, lane).pos),
    ...tiers
      .slice()
      .reverse()
      .map((tier) => findStructure(map, enemy, tier, lane).pos),
    findStructure(map, enemy, "nexus-building", null).pos,
  ];
}

export function nexusPos(map: MapData, team: Team): Vec {
  return findStructure(map, team, "nexus-building", null).pos;
}

export function createGame(map: MapData, players: PlayerSetup[]): GameState {
  const lanePaths = {} as GameState["lanePaths"];
  for (const team of TEAMS) {
    lanePaths[team] = {};
    for (const lane of lanesOf(map)) {
      lanePaths[team][lane] = lanePath(map, team, lane);
    }
  }

  const state: GameState = {
    rules: map.rules,
    tick: 0,
    nextId: 1,
    units: [],
    projectiles: [],
    zones: [],
    relics: map.relics.map((pos) => ({
      pos: { ...pos },
      readyTick: RELIC.firstAt,
    })),
    camps: map.camps.map(({ monster, pos }) => ({
      monster,
      pos: { ...pos },
      spawnTick: MONSTERS[monster].firstAt,
    })),
    nextWaveTick: WAVES.firstAt,
    lanePaths,
    fountains: {
      blue: { ...map.fountains.blue },
      red: { ...map.fountains.red },
    },
    winner: null,
  };

  const { structureHealth, structureHealthPerPlayer } = map.rules;
  const teamSize = Math.max(
    1,
    ...TEAMS.map((team) => players.filter((p) => p.team === team).length)
  );
  const health = structureHealth + structureHealthPerPlayer * (teamSize - 1);
  for (const placement of map.structures) {
    const stats = placement.structure === "nexus" ? NEXUS : TURRET;
    const maxHp = stats.maxHp * health;
    const structure: Structure = {
      kind: "structure",
      id: state.nextId++,
      structure: placement.structure,
      tier: placement.tier,
      lane: placement.lane,
      team: placement.team,
      pos: { ...placement.pos },
      radius: stats.radius,
      hp: maxHp,
      maxHp,
      armor: stats.armor,
      attack: placement.structure === "turret" ? { ...TURRET.attack } : null,
      attackCooldown: 0,
      targetId: null,
      lastDamagedBy: null,
    };
    state.units.push(structure);
  }

  for (const player of players) {
    spawnChampion(
      state,
      player.playerId,
      player.team,
      player.champion,
      player.bot
    );
  }

  return state;
}
