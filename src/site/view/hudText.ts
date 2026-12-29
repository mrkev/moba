import { ITEMS, ItemStats } from "../sim/items";
import { AbilitySlot, ItemId } from "../sim/types";

// placeholder icons until there's art for these
export const ABILITY_ICONS: Record<AbilitySlot, string> = {
  q: "ri-focus-3-line",
  w: "ri-megaphone-line",
  e: "ri-run-line",
  r: "ri-meteor-line",
};

export const ITEM_ICONS: Record<ItemId, string> = {
  longSword: "ri-sword-line",
  amplifyingTome: "ri-book-2-line",
  clothArmor: "ri-shirt-line",
  rubyCrystal: "ri-heart-fill",
  sapphireCrystal: "ri-drop-fill",
  dagger: "ri-knife-line",
  boots: "ri-footprint-line",
  bfSword: "ri-sword-fill",
  largeRod: "ri-magic-line",
  giantsBelt: "ri-heart-add-line",
  chainVest: "ri-shield-line",
};

const STAT_LABELS: Record<keyof ItemStats, (n: number) => string> = {
  attackDamage: (n) => `+${n} attack damage`,
  abilityPower: (n) => `+${n} ability power`,
  armor: (n) => `+${n} armor`,
  maxHp: (n) => `+${n} health`,
  maxMana: (n) => `+${n} mana`,
  attackSpeed: (n) => `+${Math.round(n * 100)}% attack speed`,
  moveSpeed: (n) => `+${n} move speed`,
};

export function describeItem(id: ItemId) {
  return Object.entries(ITEMS[id].stats)
    .map(([stat, n]) => STAT_LABELS[stat as keyof ItemStats](n))
    .join(", ");
}

export function formatTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

// keeps HUD buttons from taking focus, so Space/Enter don't re-press them
export function preventFocus(e: React.MouseEvent) {
  e.preventDefault();
}
