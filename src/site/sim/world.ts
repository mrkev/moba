import {
  CHAMPIONS,
  MINIONS,
  MONSTER_GROWTH,
  MONSTERS,
  TICK_RATE,
} from "./constants";
import { updateStats } from "./progression";
import {
  BotLevel,
  Champion,
  EntityId,
  GameState,
  INVENTORY_SIZE,
  Lane,
  Minion,
  MinionType,
  Monster,
  PlayerId,
  Structure,
  Team,
  Unit,
} from "./types";
import { distance, Vec } from "./vec";

export function getUnit(state: GameState, id: EntityId | null): Unit | null {
  if (id == null) {
    return null;
  }
  return state.units.find((u) => u.id === id) ?? null;
}

export function championOf(
  state: GameState,
  playerId: PlayerId
): Champion | null {
  return (
    state.units.find(
      (u): u is Champion => u.kind === "champion" && u.playerId === playerId
    ) ?? null
  );
}

export function isAlive(unit: Unit): boolean {
  return unit.hp > 0 && !(unit.kind === "champion" && unit.dead);
}

// distance between the edges of two units
export function edgeDistance(a: Unit, b: Unit): number {
  return distance(a.pos, b.pos) - a.radius - b.radius;
}

// Structures can only be damaged in order: a lane's outer turret, then its
// inner, then its base turret. Nexus turrets once any base turret is down,
// and the nexus once both nexus turrets are.
export function isVulnerable(state: GameState, s: Structure): boolean {
  const standing = (
    match: (other: Structure) => boolean
  ): Structure[] =>
    state.units.filter(
      (u): u is Structure =>
        u.kind === "structure" && u.team === s.team && u.hp > 0 && match(u)
    );

  if (s.structure === "nexus") {
    return standing((o) => o.tier === "nexus").length === 0;
  }
  switch (s.tier) {
    case "outer":
    case null:
      return true;
    case "inner":
      return standing((o) => o.lane === s.lane && o.tier === "outer")
        .length === 0;
    case "base":
      return standing(
        (o) =>
          o.lane === s.lane && (o.tier === "outer" || o.tier === "inner")
      ).length === 0;
    case "nexus":
      return (
        standing((o) => o.tier === "base").length <
        Object.keys(state.lanePaths[s.team]).length
      );
  }
}

// in stealth
export function isHidden(unit: Unit): boolean {
  return (
    unit.kind !== "structure" && unit.effects.some((e) => e.kind === "stealth")
  );
}

// whether `attacker` can currently attack `target`
export function canAttack(
  state: GameState,
  attacker: Unit,
  target: Unit
): boolean {
  return (
    target.team !== attacker.team &&
    isAlive(target) &&
    !isHidden(target) &&
    // monsters and champions only bother each other
    (target.kind !== "monster" || attacker.kind === "champion") &&
    (attacker.kind !== "monster" || target.kind === "champion") &&
    (target.kind !== "structure" || isVulnerable(state, target))
  );
}

// unit whose body covers pos, preferring the closest
export function unitAt(
  state: GameState,
  pos: Vec,
  slack: number
): Unit | null {
  let best: Unit | null = null;
  let bestDist = Infinity;
  for (const unit of state.units) {
    if (!isAlive(unit)) {
      continue;
    }
    const d = distance(unit.pos, pos);
    if (d <= unit.radius + slack && d < bestDist) {
      best = unit;
      bestDist = d;
    }
  }
  return best;
}

export function newId(state: GameState): EntityId {
  return state.nextId++;
}

export function spawnChampion(
  state: GameState,
  playerId: PlayerId,
  team: Team,
  champion: Champion["champion"],
  bot: BotLevel | null = null
): Champion {
  const def = CHAMPIONS[champion];
  const ability = () => ({ rank: 0, cooldown: 0 });
  const unit: Champion = {
    kind: "champion",
    id: newId(state),
    champion,
    playerId,
    bot,
    team,
    pos: { ...state.fountains[team] },
    radius: def.radius,
    // the rest of the stats are filled in by updateStats
    hp: def.base.maxHp,
    maxHp: def.base.maxHp,
    mana: def.base.maxMana,
    maxMana: def.base.maxMana,
    armor: 0,
    attack: null,
    abilityPower: 0,
    hpRegen: 0,
    manaRegen: 0,
    attackCooldown: 0,
    targetId: null,
    lastDamagedBy: null,
    baseMoveSpeed: def.moveSpeed,
    moveSpeed: def.moveSpeed,
    effects: [],
    facing: { x: 0, y: 1 },
    moving: false,
    path: [],
    pathGoal: null,
    repathIn: 0,
    order: { type: "idle" },
    level: state.rules.startLevel,
    xp: 0,
    abilityPoints: state.rules.startLevel,
    abilities: { q: ability(), w: ability(), e: ability(), r: ability() },
    gold: state.rules.startGold,
    items: new Array(INVENTORY_SIZE).fill(null),
    dash: null,
    stats: {
      championDamage: 0,
      damage: 0,
      damageTaken: 0,
      healing: 0,
      gold: 0,
    },
    guardianReadyTick: 0,
    recallLeft: null,
    dead: false,
    respawnIn: 0,
    kills: 0,
    deaths: 0,
    creepScore: 0,
    lastHitChampionTick: -Infinity,
  };
  updateStats(state, unit);
  state.units.push(unit);
  return unit;
}

export function spawnMinion(
  state: GameState,
  team: Team,
  lane: Lane,
  minion: MinionType,
  pos: Vec
): Minion {
  const stats = MINIONS[minion];
  const strength =
    1 + (state.rules.minionGrowth * state.tick) / (60 * TICK_RATE);
  const maxHp = stats.maxHp * strength;
  const unit: Minion = {
    kind: "minion",
    id: newId(state),
    minion,
    team,
    lane,
    pos: { ...pos },
    radius: stats.radius,
    hp: maxHp,
    maxHp,
    armor: stats.armor,
    attack: stats.attack && {
      ...stats.attack,
      damage: stats.attack.damage * strength,
    },
    attackCooldown: 0,
    targetId: null,
    lastDamagedBy: null,
    baseMoveSpeed: stats.moveSpeed,
    moveSpeed: stats.moveSpeed,
    effects: [],
    facing: { x: 0, y: 1 },
    moving: false,
    path: [],
    pathGoal: null,
    repathIn: 0,
    dash: null,
    waypointIndex: 0,
  };
  state.units.push(unit);
  return unit;
}

export function spawnMonster(
  state: GameState,
  camp: number,
  pos: Vec
): Monster {
  const { monster } = state.camps[camp];
  const stats = MONSTERS[monster];
  const strength = 1 + (MONSTER_GROWTH * state.tick) / (60 * TICK_RATE);
  const maxHp = stats.maxHp * strength;
  const unit: Monster = {
    kind: "monster",
    id: newId(state),
    monster,
    camp,
    team: "neutral",
    pos: { ...pos },
    home: { ...pos },
    goingHome: false,
    radius: stats.radius,
    hp: maxHp,
    maxHp,
    armor: stats.armor,
    attack: stats.attack && {
      ...stats.attack,
      damage: stats.attack.damage * strength,
    },
    attackCooldown: 0,
    targetId: null,
    lastDamagedBy: null,
    baseMoveSpeed: stats.moveSpeed,
    moveSpeed: stats.moveSpeed,
    effects: [],
    facing: { x: 0, y: 1 },
    moving: false,
    path: [],
    pathGoal: null,
    repathIn: 0,
    dash: null,
  };
  state.units.push(unit);
  return unit;
}
