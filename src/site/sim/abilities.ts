import { itemPassive } from "./items";
import { getEffect, removeEffect } from "./combat";
import { seconds } from "./constants";
import { AbilityDef, KITS } from "./kits";
import { MapData } from "./mapData";
import { AbilitySlot, Champion, GameState, SimEvent } from "./types";
import { add, distance, isZero, normalize, scale, sub, Vec } from "./vec";

// levels at which the ultimate's ranks unlock
const ULTIMATE_LEVELS = [6, 11, 16];

export function abilityDef(champ: Champion, slot: AbilitySlot): AbilityDef {
  return KITS[champ.champion][slot];
}

export function canLevelAbility(champ: Champion, slot: AbilitySlot): boolean {
  const rank = champ.abilities[slot].rank;
  if (champ.abilityPoints <= 0 || rank >= abilityDef(champ, slot).maxRank) {
    return false;
  }
  return slot === "r"
    ? champ.level >= ULTIMATE_LEVELS[rank]
    : rank < Math.ceil(champ.level / 2);
}

export function levelAbility(champ: Champion, slot: AbilitySlot) {
  if (canLevelAbility(champ, slot)) {
    champ.abilities[slot].rank++;
    champ.abilityPoints--;
  }
}

export function canCast(champ: Champion, slot: AbilitySlot): boolean {
  const ability = champ.abilities[slot];
  return (
    !champ.dead &&
    champ.dash == null &&
    !getEffect(champ, "stun") &&
    ability.rank > 0 &&
    ability.cooldown === 0 &&
    champ.mana >= abilityDef(champ, slot).manaCost[ability.rank - 1]
  );
}

export function castAbility(
  state: GameState,
  map: MapData,
  champ: Champion,
  slot: AbilitySlot,
  aim: Vec,
  events: SimEvent[]
) {
  if (!canCast(champ, slot)) {
    return;
  }
  const def = abilityDef(champ, slot);
  const ability = champ.abilities[slot];

  let target: Vec;
  switch (def.targeting) {
    case "direction": {
      const dir = sub(aim, champ.pos);
      target = isZero(dir) ? champ.facing : normalize(dir);
      champ.facing = target;
      break;
    }
    case "point": {
      const dist = distance(aim, champ.pos);
      target =
        dist <= def.range
          ? aim
          : add(champ.pos, scale(normalize(sub(aim, champ.pos)), def.range));
      if (dist > 0) {
        champ.facing = normalize(sub(aim, champ.pos));
      }
      break;
    }
    case "self":
      target = champ.pos;
      break;
  }

  // before casting, since the ability may be what hides the champion
  const stealth = getEffect(champ, "stealth");
  removeEffect(champ, "stealth");
  const cast = def.cast({
    state,
    map,
    champ,
    rank: ability.rank,
    target,
    events,
  });
  if (cast === false) {
    if (stealth) {
      champ.effects.push(stealth);
    }
    return;
  }
  champ.mana -= def.manaCost[ability.rank - 1];
  ability.cooldown = Math.round(
    seconds(def.cooldown[ability.rank - 1]) *
      (1 - itemPassive(champ.items, "haste"))
  );
  champ.recallLeft = null;
  events.push({ type: "cast", sourceId: champ.id, slot });
}
