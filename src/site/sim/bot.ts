import { canCast, canLevelAbility, abilityDef } from "./abilities";
import { FOUNTAIN_RADIUS } from "./constants";
import { ITEMS } from "./items";
import { BotUse } from "./kits";
import { canShop } from "./progression";
import {
  AbilitySlot,
  BotLevel,
  Champion,
  ChampionName,
  Command,
  GameState,
  ItemId,
  Lane,
  PlayerId,
  PlayerInput,
  Structure,
  Team,
  Unit,
} from "./types";
import { add, distance, normalize, scale, sub, Vec } from "./vec";
import {
  championOf,
  edgeDistance,
  isAlive,
  isHidden,
  isVulnerable,
} from "./world";

const LEVEL_ORDER: AbilitySlot[] = ["r", "q", "e", "w"];
const CAST_ORDER: AbilitySlot[] = ["r", "q", "w", "e"];

const FIGHTER: ItemId[] = [
  "longSword",
  "clothArmor",
  "vampireFang",
  "frostMallet",
  "guardianAmulet",
  "bfSword",
];
const TANK: ItemId[] = [
  "clothArmor",
  "rubyCrystal",
  "thornedVest",
  "frostMallet",
  "guardianAmulet",
  "bfSword",
];
const SHOOTER: ItemId[] = [
  "longSword",
  "dagger",
  "vampireFang",
  "bfSword",
  "frostMallet",
  "guardianAmulet",
];
const CASTER: ItemId[] = [
  "amplifyingTome",
  "sapphireCrystal",
  "sandClock",
  "emberMask",
  "largeRod",
  "guardianAmulet",
];
const BUILDS: Record<ChampionName, ItemId[]> = {
  cavegirl2: SHOOTER,
  caveman2: FIGHTER,
  hunter: SHOOTER,
  knight: TANK,
  samurai: FIGHTER,
  ninja: FIGHTER,
  sorcerer: CASTER,
  monk: TANK,
};

const NO_INPUT = (): PlayerInput => ({ move: { x: 0, y: 0 }, commands: [] });

function enemyTurrets(state: GameState, team: Team): Structure[] {
  return state.units.filter(
    (u): u is Structure =>
      u.kind === "structure" &&
      u.structure === "turret" &&
      u.team !== team &&
      isAlive(u)
  );
}

// whether standing at pos would get us shot by an enemy turret that isn't
// busy shooting minions
function dangerous(state: GameState, champ: Champion, pos: Vec): boolean {
  return enemyTurrets(state, champ.team).some((turret) => {
    const reach = turret.attack!.range + turret.radius + champ.radius + 8;
    if (distance(pos, turret.pos) > reach) {
      return false;
    }
    const target = state.units.find((u) => u.id === turret.targetId);
    return target?.kind !== "minion" || champ.hp < champ.maxHp * 0.5;
  });
}

// the first spot from `from` towards our fountain that no turret covers
function safeSpot(state: GameState, champ: Champion, from: Vec): Vec {
  const home = state.fountains[champ.team];
  const dir = normalize(sub(home, from));
  const steps = Math.ceil(distance(from, home) / 16);
  for (let i = 0; i <= steps; i++) {
    const spot = add(from, scale(dir, i * 16));
    if (!dangerous(state, champ, spot)) {
      return spot;
    }
  }
  return home;
}

// where we'd stand to attack target
function attackSpot(champ: Champion, target: Unit): Vec {
  const range = champ.attack!.range + champ.radius + target.radius;
  if (distance(champ.pos, target.pos) <= range) {
    return champ.pos;
  }
  return add(target.pos, scale(normalize(sub(champ.pos, target.pos)), range));
}

// the furthest-forward allied minion in the lane, or our furthest turret
function laneFront(state: GameState, champ: Champion, lane: Lane): Vec {
  const path = state.lanePaths[champ.team][lane]!;
  const enemyNexus = path[path.length - 1];
  let front: Vec | null = null;
  for (const unit of state.units) {
    if (
      unit.kind === "minion" &&
      unit.team === champ.team &&
      unit.lane === lane &&
      (front == null ||
        distance(unit.pos, enemyNexus) < distance(front, enemyNexus))
    ) {
      front = unit.pos;
    }
  }
  if (front == null) {
    // the lane's own turrets come first in the path, base to outer
    const turrets = state.units.filter(
      (u): u is Structure =>
        u.kind === "structure" &&
        u.team === champ.team &&
        u.lane === lane &&
        isAlive(u)
    );
    const outermost = turrets.sort(
      (a, b) => distance(a.pos, enemyNexus) - distance(b.pos, enemyNexus)
    )[0];
    front = outermost?.pos ?? state.fountains[champ.team];
  }
  // hang back a little behind the wave
  const home = state.fountains[champ.team];
  return add(front, scale(normalize(sub(home, front)), 20));
}

function moveCommand(champ: Champion, to: Vec): Command | null {
  const order = champ.order;
  if (order.type === "move" && distance(order.to, to) < 16) {
    return null;
  }
  if (order.type === "idle" && distance(champ.pos, to) < 8) {
    return null;
  }
  return { type: "smartClick", pos: to };
}

function attackCommand(champ: Champion, target: Unit): Command | null {
  const order = champ.order;
  if (order.type === "attack" && order.targetId === target.id) {
    return null;
  }
  return { type: "smartClick", pos: target.pos };
}

interface Skill {
  // ticks between decisions
  think: number;
  // how much stronger than the enemy it wants to be before fighting
  nerve: number;
  // how far it looks for a fight, past its attack range
  reach: number;
  // uses abilities one decision out of this many
  castEvery: number;
  // aims where enemies will be, uses abilities on minions, and keeps its
  // distance as a ranged champion
  clever: boolean;
  // for trying things out on: farms and hits back, but never uses abilities,
  // shops, runs away or goes for structures
  passive?: boolean;
}

const SKILLS: Record<BotLevel, Skill> = {
  superEasy: {
    think: 45,
    nerve: Infinity,
    reach: 0,
    castEvery: 1,
    clever: false,
    passive: true,
  },
  easy: { think: 24, nerve: 1.3, reach: 20, castEvery: 5, clever: false },
  normal: { think: 9, nerve: 0.95, reach: 50, castEvery: 2, clever: false },
  hard: { think: 4, nerve: 0.8, reach: 80, castEvery: 1, clever: true },
};

// how far a fight reaches
const FIGHT_RADIUS = 110;

function strength(champ: Champion): number {
  const ready = Object.values(champ.abilities).filter(
    (a) => a.rank > 0 && a.cooldown === 0
  ).length;
  return champ.hp * (1 + champ.level * 0.12) * (1 + ready * 0.12);
}

// our side's strength over theirs around a champion
function advantage(state: GameState, champ: Champion): number {
  let ours = 0;
  let theirs = 0;
  for (const unit of state.units) {
    if (
      unit.kind === "champion" &&
      isAlive(unit) &&
      !(unit.team !== champ.team && isHidden(unit)) &&
      distance(unit.pos, champ.pos) <= FIGHT_RADIUS
    ) {
      if (unit.team === champ.team) ours += strength(unit);
      else theirs += strength(unit);
    }
  }
  return theirs === 0 ? Infinity : ours / theirs;
}

const DEFAULT_LANES: Lane[] = ["mid", "top", "bot"];

// teammates spread over the lanes there are
function laneOf(state: GameState, champ: Champion): Lane {
  const team = state.units.filter(
    (u): u is Champion => u.kind === "champion" && u.team === champ.team
  );
  const lanes = DEFAULT_LANES.filter((l) => state.lanePaths[champ.team][l]);
  return lanes[team.indexOf(champ) % lanes.length];
}

// Plays a champion: farms and fights in a lane, respects turrets, retreats
// when hurt, levels abilities and shops. Produces the same input a player
// would, so it's deterministic and runs in step like any other player.
export function botInput(
  state: GameState,
  playerId: PlayerId,
  level?: BotLevel
): PlayerInput {
  const input = NO_INPUT();
  const champ = championOf(state, playerId);
  if (champ == null) {
    return input;
  }
  const skill = SKILLS[level ?? champ.bot ?? "normal"];
  if ((state.tick + playerId) % skill.think !== 0) {
    return input;
  }
  const lane = laneOf(state, champ);
  const commands = input.commands;

  const toLevel = LEVEL_ORDER.find((slot) => canLevelAbility(champ, slot));
  if (toLevel) {
    commands.push({ type: "levelAbility", slot: toLevel });
  }

  if (
    !skill.passive &&
    canShop(state, champ) &&
    champ.items.includes(null)
  ) {
    const build = BUILDS[champ.champion];
    const owned = champ.items.filter((i) => i != null);
    const next = build.find(
      (item) =>
        owned.filter((i) => i === item).length <
        build.filter((i) => i === item).length
    );
    // saves up for what's next
    if (next && ITEMS[next].cost <= champ.gold) {
      commands.push({ type: "buy", item: next });
    }
  }

  if (champ.dead || champ.recallLeft != null || champ.dash != null) {
    return input;
  }

  const fountain = state.fountains[champ.team];
  const atFountain = distance(champ.pos, fountain) <= FOUNTAIN_RADIUS;
  const enemies = state.units.filter(
    (u) => u.team !== champ.team && isAlive(u) && !isHidden(u)
  );
  const nearbyEnemyChampion =
    enemies
      .filter(
        (u): u is Champion =>
          u.kind === "champion" && distance(u.pos, champ.pos) < FIGHT_RADIUS
      )
      .sort((a, b) => a.hp - b.hp)[0] ?? null;

  const mayCast =
    !skill.passive &&
    Math.floor((state.tick + playerId) / skill.think) % skill.castEvery === 0;
  const cast = (slot: AbilitySlot, target: Vec) => {
    commands.push({ type: "cast", slot, target: { ...target } });
  };
  const ready = (use: BotUse) =>
    mayCast
      ? CAST_ORDER.filter(
          (slot) =>
            canCast(champ, slot) && abilityDef(champ, slot).bot === use
        )
      : [];
  const go = (to: Vec) => {
    const move = moveCommand(champ, to);
    if (move) commands.push(move);
  };
  const flee = (to: Vec) => {
    if (
      nearbyEnemyChampion &&
      distance(nearbyEnemyChampion.pos, champ.pos) < 70
    ) {
      const slot = ready("escape")[0] ?? ready("chase")[0];
      if (slot) {
        const { range } = abilityDef(champ, slot);
        cast(slot, add(champ.pos, scale(normalize(sub(to, champ.pos)), range)));
        return;
      }
    }
    go(to);
  };

  if (champ.hp < champ.maxHp * 0.65) {
    const slot = ready("sustain")[0];
    if (slot) cast(slot, champ.pos);
  }

  // heal up before heading back out
  if (
    state.rules.fountainHeals &&
    atFountain &&
    champ.hp < champ.maxHp * 0.9
  ) {
    go(champ.pos);
    return input;
  }
  // nowhere to go to heal: get a relic if there is one, or stay out of reach
  if (
    !skill.passive &&
    !state.rules.recall &&
    champ.hp < champ.maxHp * 0.4
  ) {
    const relic = state.relics
      .filter(
        (r) => state.tick >= r.readyTick && !dangerous(state, champ, r.pos)
      )
      .sort(
        (a, b) => distance(a.pos, champ.pos) - distance(b.pos, champ.pos)
      )[0];
    const refuge =
      relic?.pos ??
      (nearbyEnemyChampion && nearbyEnemyChampion.hp > champ.hp
        ? fountain
        : null);
    if (refuge) {
      flee(refuge);
      return input;
    }
  }
  if (
    !skill.passive &&
    state.rules.recall &&
    champ.hp < champ.maxHp * 0.3
  ) {
    if (nearbyEnemyChampion == null && !dangerous(state, champ, champ.pos)) {
      commands.push({ type: "recall" });
    } else {
      flee(fountain);
    }
    return input;
  }

  const minionsOnUs = enemies.filter(
    (u) => u.kind === "minion" && u.targetId === champ.id
  ).length;
  // a turret is free to shoot us here, or a wave is on us: back off
  if (dangerous(state, champ, champ.pos)) {
    go(safeSpot(state, champ, champ.pos));
    return input;
  }

  // Fight champions that wander close, unless it means diving a turret or
  // pulling a wave of minions onto us (worth it for a likely kill).
  const range = champ.attack!.range;
  const enemyMinionsNear = (pos: Vec) =>
    enemies.filter((u) => u.kind === "minion" && distance(u.pos, pos) < 60)
      .length;
  const odds = advantage(state, champ);
  const worthIt = (u: Champion) =>
    u.hp < u.maxHp * 0.3 ||
    (odds >= skill.nerve &&
      enemyMinionsNear(attackSpot(champ, u)) <= (state.rules.recall ? 3 : 5));
  const opponent = enemies
    .filter(
      (u): u is Champion =>
        u.kind === "champion" &&
        edgeDistance(champ, u) <= range + skill.reach &&
        !dangerous(state, champ, attackSpot(champ, u)) &&
        !skill.passive &&
        worthIt(u)
    )
    .sort((a, b) => a.hp - b.hp)[0];
  // poke from where we are even when it's not worth going in
  const castTarget = opponent ?? nearbyEnemyChampion;
  if (castTarget) {
    const dist = distance(champ.pos, castTarget.pos);
    const lead = skill.clever && castTarget.moving ? dist * 0.2 : 0;
    const aim = add(castTarget.pos, scale(castTarget.facing, lead));
    for (const slot of ready("hit")) {
      const def = abilityDef(champ, slot);
      const isUltimate = slot === "r";
      if (
        dist <= (def.botRange ?? def.range) &&
        // ultimates are for fights
        (!isUltimate || (opponent && opponent.hp < opponent.maxHp * 0.75))
      ) {
        cast(slot, aim);
        break;
      }
    }
  }
  if (opponent) {
    const gap = edgeDistance(champ, opponent) - range;
    if (gap <= 10) {
      for (const slot of ready("buff")) cast(slot, champ.pos);
    } else {
      const slot = ready("chase").find(
        (s) => gap <= abilityDef(champ, s).range
      );
      if (slot) {
        cast(slot, opponent.pos);
        return input;
      }
    }
    // step back between attacks
    const tooClose =
      skill.clever &&
      range > 30 &&
      champ.attackCooldown > 12 &&
      edgeDistance(champ, opponent) < range * 0.6;
    if (tooClose) {
      const away = normalize(sub(champ.pos, opponent.pos));
      go(add(champ.pos, scale(away, 24)));
      return input;
    }
    const attack = attackCommand(champ, opponent);
    if (attack) commands.push(attack);
    return input;
  }

  const outmatched =
    !skill.passive &&
    nearbyEnemyChampion != null &&
    odds < skill.nerve * 0.7 &&
    distance(nearbyEnemyChampion.pos, champ.pos) < 80;
  if (minionsOnUs >= 3 || outmatched) {
    const back = add(champ.pos, scale(normalize(sub(fountain, champ.pos)), 48));
    const to = safeSpot(state, champ, back);
    if (outmatched) flee(to);
    else go(to);
    return input;
  }

  // farm: lowest health minion first, then structures our minions are on
  const reachable = (u: Unit) =>
    edgeDistance(champ, u) <= range + 60 &&
    !dangerous(state, champ, attackSpot(champ, u));
  const minion = enemies
    .filter((u) => u.kind === "minion" && reachable(u))
    .sort((a, b) => a.hp - b.hp)[0];
  const structure = enemies.find(
    (u): u is Structure =>
      !skill.passive &&
      u.kind === "structure" &&
      isVulnerable(state, u) &&
      reachable(u)
  );
  // nobody around to defend it: go for the structure
  const target =
    structure && nearbyEnemyChampion == null
      ? structure
      : (minion ?? structure);
  if (target) {
    if (
      skill.clever &&
      target.kind === "minion" &&
      champ.mana > champ.maxMana * 0.6 &&
      enemyMinionsNear(target.pos) >= 3
    ) {
      const slot = ready("hit").find(
        (s) =>
          s !== "r" &&
          distance(target.pos, champ.pos) <= abilityDef(champ, s).range
      );
      if (slot) cast(slot, target.pos);
    }
    const attack = attackCommand(champ, target);
    if (attack) commands.push(attack);
    return input;
  }

  go(safeSpot(state, champ, laneFront(state, champ, lane)));
  return input;
}
