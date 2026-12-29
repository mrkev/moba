import { abilityDef } from "./abilities";
import { inAttackRange } from "./combat";
import { AbilitySlot, Champion, GameState, Unit } from "./types";
import { add, distance, isZero, normalize, scale, Vec } from "./vec";
import { canAttack, edgeDistance, getUnit, isAlive, isHidden } from "./world";

// Picks targets for players who don't have a cursor. This only chooses which
// commands to send; the simulation doesn't use it.

// how far past its attack range a champion will go after an enemy
const CHASE_RANGE = 60;

function closest(units: Unit[], champ: Champion): Unit | null {
  let best: Unit | null = null;
  for (const unit of units) {
    if (!best || edgeDistance(champ, unit) < edgeDistance(champ, best)) {
      best = unit;
    }
  }
  return best;
}

// Who the attack button goes for: whoever it's already attacking, then
// champions in range, then the closest enemy.
export function attackTarget(state: GameState, champ: Champion): Unit | null {
  if (champ.dead || champ.attack == null) {
    return null;
  }
  const reach = champ.attack.range + CHASE_RANGE;
  const enemies = state.units.filter(
    (u) => canAttack(state, champ, u) && edgeDistance(champ, u) <= reach
  );
  const current =
    champ.order.type === "attack" ? getUnit(state, champ.order.targetId) : null;
  if (current && enemies.includes(current)) {
    return current;
  }
  const inRange = enemies.filter((u) => inAttackRange(champ, u));
  return (
    closest(
      inRange.filter((u) => u.kind === "champion"),
      champ
    ) ?? closest(enemies, champ)
  );
}

// Where an ability goes when it's tapped rather than aimed: at the closest
// enemy, champions first, or else straight ahead. Dashes go where the player
// is walking.
export function quickCastAim(
  state: GameState,
  champ: Champion,
  slot: AbilitySlot,
  walking: Vec
): Vec {
  const def = abilityDef(champ, slot);
  const heading = isZero(walking) ? champ.facing : normalize(walking);
  const ahead = add(champ.pos, scale(heading, def.range));
  if (def.dash) {
    return ahead;
  }
  const enemies = state.units.filter(
    (u) =>
      u.team !== champ.team &&
      u.kind !== "structure" &&
      isAlive(u) &&
      !isHidden(u) &&
      distance(u.pos, champ.pos) <= def.range
  );
  const target =
    closest(
      enemies.filter((u) => u.kind === "champion"),
      champ
    ) ?? closest(enemies, champ);
  return target ? { ...target.pos } : ahead;
}
