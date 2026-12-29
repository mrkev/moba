import { AttackStats, ChampionName, MinionType, MonsterKind } from "./types";

export const TICK_RATE = 60; // ticks per second
export const TICK_MS = 1000 / TICK_RATE;

export function seconds(s: number): number {
  return Math.round(s * TICK_RATE);
}

// px/s -> px/tick
export function perTick(pxPerSecond: number): number {
  return pxPerSecond / TICK_RATE;
}

interface UnitStats {
  maxHp: number;
  armor: number;
  radius: number;
  attack: AttackStats;
}

interface MobileStats extends UnitStats {
  moveSpeed: number;
}

export interface ChampionStats {
  maxHp: number;
  maxMana: number;
  armor: number;
  attackDamage: number;
  abilityPower: number;
  // attacks per second
  attackSpeed: number;
  hpRegen: number; // per second
  manaRegen: number; // per second
}

export interface ChampionDef {
  name: string;
  description: string;
  radius: number;
  moveSpeed: number;
  attackRange: number;
  projectileSpeed: number | null;
  base: ChampionStats;
  // added per level past 1; attackSpeed is a fraction of the base
  perLevel: ChampionStats;
}

// Most champions are a few changes away from this one.
const CAVEGIRL: ChampionDef = {
  name: "Cavegirl",
  description: "Good at everything. Throws rocks from a comfortable distance.",
  radius: 6,
  moveSpeed: 60,
  attackRange: 50,
  projectileSpeed: 220,
  base: {
    maxHp: 660,
    maxMana: 300,
    armor: 26,
    attackDamage: 64,
    abilityPower: 0,
    attackSpeed: 0.75,
    hpRegen: 1.5,
    manaRegen: 2,
  },
  perLevel: {
    maxHp: 90,
    maxMana: 40,
    armor: 3.5,
    attackDamage: 3.5,
    abilityPower: 0,
    attackSpeed: 0.025,
    hpRegen: 0.1,
    manaRegen: 0.1,
  },
};

const MELEE = { attackRange: 10, projectileSpeed: null };

function champion(
  name: string,
  description: string,
  { base, perLevel, ...rest }: Partial<
    Omit<ChampionDef, "base" | "perLevel">
  > & { base?: Partial<ChampionStats>; perLevel?: Partial<ChampionStats> }
): ChampionDef {
  return {
    ...CAVEGIRL,
    ...rest,
    name,
    description,
    base: { ...CAVEGIRL.base, ...base },
    perLevel: { ...CAVEGIRL.perLevel, ...perLevel },
  };
}

export const CHAMPIONS: Record<ChampionName, ChampionDef> = {
  cavegirl2: CAVEGIRL,
  caveman2: champion(
    "Caveman",
    "A sturdier thrower who has to get a little closer.",
    {
      attackRange: 40,
      base: { maxHp: 760, armor: 32 },
      perLevel: { maxHp: 106 },
    }
  ),
  hunter: champion("Hunter", "Outranges everyone, but goes down fast.", {
    attackRange: 55,
    projectileSpeed: 260,
    base: { maxHp: 510, armor: 16, attackDamage: 50 },
    perLevel: { maxHp: 80, attackDamage: 3 },
  }),
  knight: champion("Knight", "Slow and very hard to kill. Fights up close.", {
    ...MELEE,
    moveSpeed: 58,
    base: { maxHp: 820, armor: 42, attackDamage: 62, hpRegen: 3 },
    perLevel: { maxHp: 118, armor: 5 },
  }),
  samurai: champion("Samurai", "Few swings, but each one hurts.", {
    ...MELEE,
    moveSpeed: 64,
    base: {
      maxHp: 740,
      armor: 32,
      attackDamage: 86,
      attackSpeed: 0.65,
      hpRegen: 2.5,
    },
    perLevel: { maxHp: 104, armor: 4.5, attackDamage: 5 },
  }),
  ninja: champion("Ninja", "The fastest feet and the fastest blade.", {
    ...MELEE,
    moveSpeed: 72,
    base: { maxHp: 680, armor: 30, attackSpeed: 1, hpRegen: 2.5 },
    perLevel: { maxHp: 96, armor: 4, attackSpeed: 0.035 },
  }),
  sorcerer: champion(
    "Sorcerer",
    "Weak attacks, strong abilities, and the mana to keep casting.",
    {
      base: {
        maxHp: 620,
        maxMana: 480,
        attackDamage: 50,
        abilityPower: 35,
        manaRegen: 4,
      },
      perLevel: { maxHp: 94, maxMana: 60, attackDamage: 2.5, abilityPower: 8 },
    }
  ),
  monk: champion("Monk", "Heals so quickly that small wounds don't matter.", {
    ...MELEE,
    moveSpeed: 63,
    base: { maxHp: 720, armor: 30, attackDamage: 60, hpRegen: 5 },
    perLevel: { maxHp: 104, armor: 4.5, hpRegen: 0.7 },
  }),
};

export const CHAMPION_NAMES = Object.keys(CHAMPIONS) as ChampionName[];

export const MAX_LEVEL = 18;

// xp needed to go from level to level + 1
export function xpToNextLevel(level: number): number {
  return 180 + 100 * level;
}

export function respawnTime(level: number): number {
  return seconds(4 + level * 1.5);
}

// champions on the killer's team within this range of a death share its xp
export const XP_RANGE = 120;

export function championKillXp(victimLevel: number): number {
  return 100 + 30 * (victimLevel - 1);
}

export const ECONOMY = {
  startingGold: 500,
  // passive income, starting with the first minion wave
  goldPerSecond: 2,
  championKill: 300,
  // to every champion on the team that took the structure down
  structureKill: 150,
};

// shopping (and selling) works this close to your own fountain, or while dead
export const SHOP_RADIUS = 64;
export const SELL_RATIO = 0.7;

export const RECALL_TIME = seconds(4);

export const MINIONS: Record<
  MinionType,
  MobileStats & { gold: number; xp: number }
> = {
  melee: {
    maxHp: 300,
    armor: 0,
    radius: 5,
    moveSpeed: 40,
    gold: 21,
    xp: 60,
    attack: {
      damage: 12,
      range: 6,
      interval: seconds(1.25),
      projectileSpeed: null,
    },
  },
  caster: {
    maxHp: 200,
    armor: 0,
    radius: 5,
    moveSpeed: 40,
    gold: 14,
    xp: 30,
    attack: {
      damage: 23,
      range: 48,
      interval: seconds(1.5),
      projectileSpeed: 150,
    },
  },
};

// how close enemies must be for a minion to go after them
export const MINION_AGGRO_RANGE = 80;
// minions drop targets that get further than this
export const MINION_LEASH_RANGE = 120;
// how close a minion must get to a lane waypoint before heading to the next
export const WAYPOINT_REACHED = 36;

export const TURRET: UnitStats = {
  maxHp: 1500,
  armor: 40,
  radius: 16,
  attack: {
    damage: 150,
    range: 64,
    interval: seconds(1),
    projectileSpeed: 260,
  },
};

export const NEXUS = {
  maxHp: 2500,
  armor: 0,
  radius: 16,
};

export const WAVES = {
  firstAt: seconds(5),
  composition: [
    "melee",
    "melee",
    "melee",
    "caster",
    "caster",
    "caster",
  ] as MinionType[],
};

export const FOUNTAIN_RADIUS = 48;
// fraction of max hp and mana restored per second while in the fountain
export const FOUNTAIN_REGEN = 0.2;
// restores this fraction of max hp and mana
export const RELIC = {
  heal: 0.25,
  radius: 8,
  firstAt: seconds(20),
  respawn: seconds(40),
};
// how long a champion that hit an enemy champion stays a priority target
export const CHAMPION_AGGRESSION_MEMORY = seconds(2);
// ticks between path recomputations while chasing a moving target
export const REPATH_INTERVAL = seconds(0.25);

export const MONSTERS: Record<
  MonsterKind,
  MobileStats & {
    gold: number;
    xp: number;
    // how many live in a camp
    count: number;
    firstAt: number;
    // after the last one in the camp dies
    respawn: number;
  }
> = {
  slime: {
    maxHp: 280,
    armor: 0,
    radius: 5,
    moveSpeed: 45,
    gold: 28,
    xp: 45,
    count: 3,
    firstAt: seconds(30),
    respawn: seconds(75),
    attack: {
      damage: 14,
      range: 6,
      interval: seconds(1.2),
      projectileSpeed: null,
    },
  },
  bear: {
    maxHp: 1000,
    armor: 15,
    radius: 7,
    moveSpeed: 55,
    gold: 95,
    xp: 160,
    count: 1,
    firstAt: seconds(30),
    respawn: seconds(90),
    attack: {
      damage: 42,
      range: 8,
      interval: seconds(1.3),
      projectileSpeed: null,
    },
  },
  cyclops: {
    maxHp: 4200,
    armor: 40,
    radius: 14,
    moveSpeed: 40,
    gold: 150,
    xp: 400,
    count: 1,
    firstAt: seconds(180),
    respawn: seconds(240),
    attack: {
      damage: 130,
      range: 14,
      interval: seconds(1.6),
      projectileSpeed: null,
    },
  },
};
// monsters go home when they get further away than this
export const MONSTER_LEASH_RANGE = 110;
// fraction of max health they get back per second on the way
export const MONSTER_HOME_REGEN = 0.2;
// monsters get this much stronger every minute, like minions
export const MONSTER_GROWTH = 0.05;

// for the whole team that kills the cyclops
export const BOSS_REWARD = {
  gold: 150,
  might: 0.2,
  // health per second
  regen: 8,
  duration: seconds(90),
};
