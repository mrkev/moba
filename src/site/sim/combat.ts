import { CHAMPION_AGGRESSION_MEMORY, seconds, TICK_RATE } from "./constants";
import { itemPassive } from "./items";
import {
  Champion,
  Effect,
  EntityId,
  GameState,
  Hit,
  Mobile,
  SimEvent,
  Unit,
} from "./types";
import { add, distance, isZero, normalize, scale, sub, Vec } from "./vec";
import { canAttack, edgeDistance, isAlive, isVulnerable, newId } from "./world";

const KNOCKBACK_SPEED = 240;
// how far away an attacker can be and still get stunned by a parry
const PARRY_REACH = 70;
// how much of the damage dealt to a marked target is added to the mark
const MARK_SHARE = 0.4;
// a Guardian Amulet saves champions below this fraction of their health
const GUARDIAN_BELOW = 0.3;
const GUARDIAN_COOLDOWN = seconds(60);

export function getEffect<K extends Effect["kind"]>(
  unit: Unit,
  kind: K
): Extract<Effect, { kind: K }> | null {
  if (unit.kind === "structure") {
    return null;
  }
  return (
    (unit.effects.find((e) => e.kind === kind) as
      | Extract<Effect, { kind: K }>
      | undefined) ?? null
  );
}

export function removeEffect(unit: Mobile, kind: Effect["kind"]) {
  unit.effects = unit.effects.filter((e) => e.kind !== kind);
}

// replaces any effect of the same kind, except that a stun or shield never
// gets worse
export function addEffect(unit: Mobile, effect: Effect) {
  const old = getEffect(unit, effect.kind);
  if (old?.kind === "stun" && old.until > effect.until) {
    return;
  }
  if (
    old?.kind === "shield" &&
    effect.kind === "shield" &&
    old.amount > effect.amount
  ) {
    return;
  }
  removeEffect(unit, effect.kind);
  unit.effects.push(effect);
}

export function heal(target: Champion, amount: number, events: SimEvent[]) {
  if (target.dead) {
    return;
  }
  const healed = Math.min(amount, target.maxHp - target.hp);
  if (healed > 0) {
    target.hp += healed;
    target.stats.healing += healed;
    events.push({ type: "heal", unitId: target.id, amount: healed });
  }
}

export function applyDamage(
  state: GameState,
  source: Unit | null,
  target: Unit,
  amount: number,
  events: SimEvent[],
  overTime = false
) {
  if (!isAlive(target) || amount <= 0) {
    return;
  }
  if (target.kind === "structure" && !isVulnerable(state, target)) {
    return;
  }

  const parry = getEffect(target, "parry");
  if (parry && !overTime && target.kind !== "structure") {
    removeEffect(target, "parry");
    events.push({ type: "block", unitId: target.id });
    if (
      source &&
      source.kind !== "structure" &&
      distance(source.pos, target.pos) <= PARRY_REACH
    ) {
      stun(state, source, parry.stun);
    }
    return;
  }

  const dealt = (amount * 100) / (100 + target.armor);
  let left = dealt;
  const shield = getEffect(target, "shield");
  if (shield && target.kind !== "structure") {
    const absorbed = Math.min(shield.amount, left);
    shield.amount -= absorbed;
    left -= absorbed;
    if (shield.amount <= 0) {
      removeEffect(target, "shield");
    }
  }
  target.hp = Math.max(0, target.hp - left);
  events.push({
    type: "damage",
    unitId: target.id,
    sourceId: source?.id ?? null,
    amount: dealt,
  });
  if (target.kind === "champion") {
    guard(state, target);
  }

  if (source) {
    target.lastDamagedBy = source.id;
    const mark = getEffect(target, "mark");
    if (mark?.sourceId === source.id) {
      mark.stored += dealt * MARK_SHARE;
    }
  }
  if (source?.kind === "champion") {
    source.stats.damage += dealt;
  }
  if (target.kind === "champion") {
    target.stats.damageTaken += dealt;
    // taking damage interrupts recalling
    target.recallLeft = null;
    if (source?.kind === "champion") {
      source.stats.championDamage += dealt;
      source.lastHitChampionTick = state.tick;
    }
  }
}

function guard(state: GameState, champ: Champion) {
  const guardian = itemPassive(champ.items, "guardian");
  if (
    guardian > 0 &&
    champ.hp > 0 &&
    champ.hp < champ.maxHp * GUARDIAN_BELOW &&
    state.tick >= champ.guardianReadyTick
  ) {
    champ.guardianReadyTick = state.tick + GUARDIAN_COOLDOWN;
    addEffect(champ, {
      kind: "shield",
      amount: champ.maxHp * guardian,
      until: state.tick + seconds(4),
    });
  }
}

// A basic attack landing, with what items add to it.
export function attackHit(
  state: GameState,
  source: Unit | null,
  target: Unit,
  damage: number,
  events: SimEvent[]
) {
  const parried = getEffect(target, "parry") != null;
  const before = target.hp;
  applyDamage(state, source, target, damage, events);
  if (parried || source == null) {
    return;
  }
  if (source.kind === "champion") {
    heal(
      source,
      (before - target.hp) * itemPassive(source.items, "lifesteal"),
      events
    );
    const chill = itemPassive(source.items, "chill");
    if (chill > 0 && target.kind !== "structure" && isAlive(target)) {
      addEffect(target, {
        kind: "slow",
        amount: chill,
        until: state.tick + seconds(1),
      });
    }
  }
  if (target.kind === "champion" && source.kind !== "structure") {
    const thorns = itemPassive(target.items, "thorns");
    applyDamage(state, target, source, damage * thorns, events, true);
  }
}

function stun(state: GameState, unit: Mobile, duration: number) {
  addEffect(unit, { kind: "stun", until: state.tick + duration });
  if (unit.dash && !unit.dash.forced) {
    unit.dash = null;
  }
  if (unit.kind === "champion") {
    unit.recallLeft = null;
  }
}

// Everything an ability does to one enemy. `from` is where the hit came from,
// for knockbacks.
export function applyHit(
  state: GameState,
  source: Unit | null,
  target: Mobile,
  hit: Hit,
  from: Vec,
  events: SimEvent[]
) {
  if (!isAlive(target)) {
    return;
  }
  // a parry stops all of it
  const parried = hit.damage > 0 && getEffect(target, "parry") != null;
  const doubled =
    hit.execute != null && target.hp < target.maxHp * hit.execute;
  applyDamage(state, source, target, hit.damage * (doubled ? 2 : 1), events);
  if (parried || !isAlive(target)) {
    return;
  }
  if (hit.slow) {
    addEffect(target, {
      kind: "slow",
      amount: hit.slow.amount,
      until: state.tick + hit.slow.duration,
    });
  }
  if (hit.burn && source) {
    addEffect(target, {
      kind: "burn",
      perSecond: hit.burn.perSecond,
      sourceId: source.id,
      until: state.tick + hit.burn.duration,
    });
  }
  const ember =
    source?.kind === "champion" && hit.damage > 0
      ? itemPassive(source.items, "ember")
      : 0;
  if (ember > 0 && source && !hit.burn) {
    addEffect(target, {
      kind: "burn",
      perSecond: target.maxHp * ember,
      sourceId: source.id,
      until: state.tick + seconds(3),
    });
  }
  if (hit.stun) {
    stun(state, target, hit.stun);
  }
  if (hit.knock) {
    const away = sub(target.pos, from);
    const dir = isZero(away) ? { x: 1, y: 0 } : normalize(away);
    target.dash = {
      to: add(target.pos, scale(dir, hit.knock)),
      speed: KNOCKBACK_SPEED,
      forced: true,
      hit: null,
      hitIds: [],
      stopAtChampion: false,
    };
  }
}

// enemy champions and minions, for abilities
export function enemiesWhere(
  state: GameState,
  team: Unit["team"],
  matches: (unit: Mobile) => boolean
): Mobile[] {
  return state.units.filter(
    (u): u is Mobile =>
      u.kind !== "structure" && u.team !== team && isAlive(u) && matches(u)
  );
}

// Burns, regeneration and marks going off. Before effects expire.
export function tickEffects(state: GameState, events: SimEvent[]) {
  const source = (id: EntityId) =>
    state.units.find((u) => u.id === id) ?? null;
  for (const unit of state.units) {
    if (unit.kind === "structure" || !isAlive(unit)) {
      continue;
    }
    for (const effect of [...unit.effects]) {
      switch (effect.kind) {
        case "burn":
          applyDamage(
            state,
            source(effect.sourceId),
            unit,
            effect.perSecond / TICK_RATE,
            events,
            true
          );
          break;
        case "regen":
          if (unit.kind === "champion") {
            heal(unit, effect.perSecond / TICK_RATE, events);
          }
          break;
        case "mark":
          if (effect.until <= state.tick) {
            const by = source(effect.sourceId);
            removeEffect(unit, "mark");
            applyDamage(state, by, unit, effect.damage + effect.stored, events);
            events.push({
              type: "explosion",
              pos: { ...unit.pos },
              radius: 16,
              team: by?.kind === "champion" ? by.team : "blue",
              look: "mark",
            });
          }
          break;
      }
    }
  }
}

export function inAttackRange(unit: Unit, target: Unit): boolean {
  return unit.attack != null && edgeDistance(unit, target) <= unit.attack.range;
}

// Attacks target if it's in range and the attack is off cooldown. Ranged
// attacks fire a projectile that always hits.
export function tryAttack(
  state: GameState,
  unit: Unit,
  target: Unit,
  events: SimEvent[]
): boolean {
  const attack = unit.attack;
  if (
    attack == null ||
    unit.attackCooldown > 0 ||
    !inAttackRange(unit, target)
  ) {
    return false;
  }
  let { damage } = attack;
  if (unit.kind !== "structure") {
    unit.facing = normalize(sub(target.pos, unit.pos));
    damage += getEffect(unit, "empowered")?.damage ?? 0;
    removeEffect(unit, "empowered");
    removeEffect(unit, "stealth");
  }
  unit.attackCooldown = attack.interval;
  events.push({ type: "attack", sourceId: unit.id, targetId: target.id });
  const { team } = unit;
  // monsters only fight up close
  if (attack.projectileSpeed == null || team === "neutral") {
    attackHit(state, unit, target, damage, events);
  } else {
    state.projectiles.push({
      kind: "homing",
      id: newId(state),
      team,
      sourceId: unit.id,
      pos: { ...unit.pos },
      speed: attack.projectileSpeed,
      damage,
      targetId: target.id,
    });
  }
  return true;
}

// whether this champion recently hit one of the enemy team's champions
export function isChampionAggressor(state: GameState, unit: Unit): boolean {
  return (
    unit.kind === "champion" &&
    state.tick - unit.lastHitChampionTick <= CHAMPION_AGGRESSION_MEMORY
  );
}

// Picks the best enemy within range of unit, by priority then distance:
// champions attacking allied champions, minions, structures, champions.
export function pickTarget(
  state: GameState,
  unit: Unit,
  range: number
): Unit | null {
  const priority = (target: Unit) => {
    if (isChampionAggressor(state, target)) return 0;
    switch (target.kind) {
      case "minion":
      case "monster":
        return 1;
      case "structure":
        return 2;
      case "champion":
        return 3;
    }
  };
  let best: Unit | null = null;
  let bestKey: [number, number] = [Infinity, Infinity];
  for (const target of state.units) {
    // cheap checks first; this runs for every unit, every tick
    if (target.team === unit.team) {
      continue;
    }
    // fight back, but don't start anything with monsters
    if (target.kind === "monster" && target.targetId !== unit.id) {
      continue;
    }
    const dist = edgeDistance(unit, target);
    if (dist > range || !canAttack(state, unit, target)) {
      continue;
    }
    const key: [number, number] = [priority(target), dist];
    if (key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])) {
      best = target;
      bestKey = key;
    }
  }
  return best;
}
