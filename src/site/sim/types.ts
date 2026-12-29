import type { Rules } from "./rules";
import { Vec } from "./vec";

export type Team = "blue" | "red";
export type Lane = "top" | "mid" | "bot";
export type TurretTier = "outer" | "inner" | "base" | "nexus";
export type ChampionName =
  | "cavegirl2"
  | "caveman2"
  | "hunter"
  | "knight"
  | "samurai"
  | "ninja"
  | "sorcerer"
  | "monk";
export const BOT_LEVELS = ["superEasy", "easy", "normal", "hard"] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];
export type MinionType = "melee" | "caster";
export type AbilitySlot = "q" | "w" | "e" | "r";
export type ItemId =
  | "longSword"
  | "amplifyingTome"
  | "clothArmor"
  | "rubyCrystal"
  | "sapphireCrystal"
  | "dagger"
  | "boots"
  | "bfSword"
  | "largeRod"
  | "giantsBelt"
  | "chainVest"
  | "vampireFang"
  | "thornedVest"
  | "frostMallet"
  | "guardianAmulet"
  | "emberMask"
  | "sandClock";

export type EntityId = number;
export type PlayerId = number;

export const TEAMS: readonly Team[] = ["blue", "red"];
export const LANES: readonly Lane[] = ["top", "mid", "bot"];
export const ABILITY_SLOTS: readonly AbilitySlot[] = ["q", "w", "e", "r"];
export const INVENTORY_SIZE = 6;

export function enemyOf(team: Team): Team {
  return team === "blue" ? "red" : "blue";
}

export interface AttackStats {
  damage: number;
  // edge to edge, in px
  range: number;
  // ticks between attacks
  interval: number;
  // px/s; null attacks land instantly (melee)
  projectileSpeed: number | null;
}

export type Effect =
  | { kind: "slow"; amount: number; until: number }
  // from the jungle's boss: more damage, as a fraction, and some healing
  | { kind: "might"; amount: number; until: number }
  | { kind: "haste"; moveSpeed: number; attackSpeed: number; until: number }
  // can't move, attack or cast
  | { kind: "stun"; until: number }
  // takes damage before health does
  | { kind: "shield"; amount: number; until: number }
  // enemies can't see or target it; ends on attacking or casting
  | { kind: "stealth"; until: number }
  | { kind: "burn"; perSecond: number; sourceId: EntityId; until: number }
  | { kind: "regen"; perSecond: number; until: number }
  // blocks the next hit and stuns whoever dealt it
  | { kind: "parry"; stun: number; until: number }
  // the next attack deals this much more
  | { kind: "empowered"; damage: number; until: number }
  // goes off at the end, for more the more its source hit the target
  | {
      kind: "mark";
      damage: number;
      stored: number;
      sourceId: EntityId;
      until: number;
    };

// What an ability does to an enemy. Durations are in ticks.
export interface Hit {
  damage: number;
  slow?: { amount: number; duration: number };
  stun?: number;
  // pushes the target away, in px
  knock?: number;
  burn?: { perSecond: number; duration: number };
  // double damage to targets below this fraction of their health
  execute?: number;
}

// Fast movement along a line, by choice or because of a knockback.
export interface Dash {
  to: Vec;
  speed: number;
  forced: boolean;
  // done to each enemy on the way, once
  hit: Hit | null;
  hitIds: EntityId[];
  stopAtChampion: boolean;
}

interface UnitBase {
  id: EntityId;
  team: Team | "neutral";
  pos: Vec;
  radius: number;
  hp: number;
  maxHp: number;
  armor: number;
  attack: AttackStats | null;
  // ticks until this unit can attack again
  attackCooldown: number;
  targetId: EntityId | null;
  // who dealt the last damage, for kill credit
  lastDamagedBy: EntityId | null;
}

interface MobileUnit extends UnitBase {
  // before effects
  baseMoveSpeed: number; // px/s
  moveSpeed: number; // px/s
  effects: Effect[];
  dash: Dash | null;
  // unit vector, the direction the unit last moved or attacked in
  facing: Vec;
  moving: boolean;
  path: Vec[];
  // where path leads to
  pathGoal: Vec | null;
  // ticks until the path may be recomputed
  repathIn: number;
}

export type ChampionOrder =
  | { type: "idle" }
  | { type: "move"; to: Vec }
  | { type: "attack"; targetId: EntityId };

export interface AbilityState {
  rank: number; // 0 = not learned
  cooldown: number; // ticks
}

// for the end screen
export interface MatchStats {
  championDamage: number;
  damage: number;
  damageTaken: number;
  healing: number;
  gold: number;
}

export interface Champion extends MobileUnit {
  kind: "champion";
  team: Team;
  champion: ChampionName;
  playerId: PlayerId;
  // played by the computer
  bot: BotLevel | null;
  order: ChampionOrder;

  level: number;
  xp: number; // towards the next level
  abilityPoints: number;
  abilities: Record<AbilitySlot, AbilityState>;
  mana: number;
  maxMana: number;
  abilityPower: number;
  hpRegen: number; // per second
  manaRegen: number; // per second
  gold: number;
  items: (ItemId | null)[];
  // when a Guardian Amulet can save this champion again
  guardianReadyTick: number;

  // ticks left channeling a recall, null when not recalling
  recallLeft: number | null;

  dead: boolean;
  respawnIn: number;
  kills: number;
  deaths: number;
  creepScore: number;
  stats: MatchStats;
  // last tick this champion damaged an enemy champion; turrets and minions
  // prioritize champions that attack their allies
  lastHitChampionTick: number;
}

export type MonsterKind = "slime" | "bear" | "cyclops";

// Lives in the jungle, and leaves everyone alone until attacked.
export interface Monster extends MobileUnit {
  kind: "monster";
  team: "neutral";
  monster: MonsterKind;
  // index in GameState.camps
  camp: number;
  home: Vec;
  // gave up on whoever attacked it
  goingHome: boolean;
}

export interface Camp {
  monster: MonsterKind;
  pos: Vec;
  // null while any of its monsters live
  spawnTick: number | null;
}

export interface Minion extends MobileUnit {
  kind: "minion";
  team: Team;
  minion: MinionType;
  lane: Lane;
  waypointIndex: number;
}

export interface Structure extends UnitBase {
  kind: "structure";
  team: Team;
  structure: "turret" | "nexus";
  tier: TurretTier | null;
  lane: Lane | null;
}

export type Unit = Champion | Minion | Monster | Structure;
export type Mobile = Champion | Minion | Monster;

// How things look; the simulation only passes these along.
export type ProjectileLook =
  | "rock"
  | "arrow"
  | "greatArrow"
  | "shuriken"
  | "fireball";
export type ZoneLook =
  | "meteor"
  | "slam"
  | "trap"
  | "ice"
  | "lightning"
  | "healing"
  | "spin"
  | "mark";
export type SwingLook = "club" | "bash" | "slash" | "execute" | "palm" | "kick";

interface ProjectileBase {
  id: EntityId;
  team: Team;
  sourceId: EntityId;
  pos: Vec;
  speed: number; // px/s
}

export interface HomingProjectile extends ProjectileBase {
  kind: "homing";
  targetId: EntityId;
  damage: number;
}

export interface Skillshot extends ProjectileBase {
  kind: "skillshot";
  dir: Vec;
  radius: number;
  distanceLeft: number;
  hit: Hit;
  // what it goes through instead of stopping
  pierce: "none" | "minions" | "all";
  hitIds: EntityId[];
  look: ProjectileLook;
}

export type Projectile = HomingProjectile | Skillshot;

// An area of effect: goes off after a delay, like a meteor, and possibly
// again and again, like a storm.
export interface Zone {
  id: EntityId;
  team: Team;
  sourceId: EntityId;
  pos: Vec;
  radius: number;
  hit: Hit;
  // for allied champions inside
  heal: number;
  createdTick: number;
  // the next time it goes off; for traps, when it disappears
  detonateTick: number;
  repeat: { interval: number; left: number } | null;
  // moves along with whoever cast it
  follow: boolean;
  // waits for an enemy champion to step on it, from this tick on
  trapFrom: number | null;
  look: ZoneLook;
}

// heals the first champion to walk over it, then comes back after a while
export interface Relic {
  pos: Vec;
  readyTick: number;
}

export interface GameState {
  rules: Rules;
  tick: number;
  nextId: EntityId;
  units: Unit[];
  projectiles: Projectile[];
  zones: Zone[];
  relics: Relic[];
  camps: Camp[];
  nextWaveTick: number;
  // waypoints minions of a team walk through, per lane
  lanePaths: Record<Team, Partial<Record<Lane, Vec[]>>>;
  fountains: Record<Team, Vec>;
  winner: Team | null;
}

export const EMOTES = ["happy", "love", "wow", "angry", "sad", "sleepy"] as const;
export type Emote = (typeof EMOTES)[number];

export type Command =
  // move to a point, or attack the enemy unit there (right-click)
  | { type: "smartClick"; pos: Vec }
  // go after a specific enemy (touch controls)
  | { type: "attack"; targetId: EntityId }
  // cast an ability aimed at a point (ignored by self-cast abilities)
  | { type: "cast"; slot: AbilitySlot; target: Vec }
  | { type: "levelAbility"; slot: AbilitySlot }
  | { type: "recall" }
  | { type: "buy"; item: ItemId }
  | { type: "sell"; slot: number }
  | { type: "emote"; emote: Emote }
  // points something out to the team
  | { type: "ping"; pos: Vec }
  // from the host, when a player leaves (or comes back)
  | { type: "setBot"; level: BotLevel | null };

export interface PlayerInput {
  // held movement direction, e.g. from arrow keys; zero when none
  move: Vec;
  commands: Command[];
}

export type SimEvent =
  | { type: "attack"; sourceId: EntityId; targetId: EntityId }
  | { type: "cast"; sourceId: EntityId; slot: AbilitySlot }
  | { type: "death"; unitId: EntityId }
  | { type: "kill"; killerId: EntityId; victimId: EntityId }
  | { type: "gold"; unitId: EntityId; amount: number; pos: Vec }
  | { type: "levelUp"; unitId: EntityId; level: number }
  | {
      type: "explosion";
      pos: Vec;
      radius: number;
      team: Team;
      look: ZoneLook;
    }
  | {
      type: "swing";
      sourceId: EntityId;
      pos: Vec;
      dir: Vec;
      reach: number;
      look: SwingLook;
    }
  | { type: "blink"; unitId: EntityId; from: Vec; to: Vec }
  | {
      type: "damage";
      unitId: EntityId;
      sourceId: EntityId | null;
      amount: number;
    }
  | { type: "heal"; unitId: EntityId; amount: number }
  | { type: "block"; unitId: EntityId }
  | { type: "emote"; unitId: EntityId; emote: Emote }
  | { type: "ping"; unitId: EntityId; team: Team; pos: Vec }
  | { type: "relic"; unitId: EntityId; pos: Vec }
  | { type: "recalled"; unitId: EntityId }
  | {
      type: "structureDestroyed";
      structure: Structure["structure"];
      team: Team;
      pos: Vec;
    }
  | { type: "bossKilled"; team: Team; pos: Vec }
  | { type: "victory"; team: Team };
