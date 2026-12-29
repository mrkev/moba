import { ITEMS, ItemPassives, ItemStats } from "../sim/items";
import { ItemId } from "../sim/types";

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
  vampireFang: "ri-drop-line",
  thornedVest: "ri-shield-star-line",
  frostMallet: "ri-hammer-line",
  guardianAmulet: "ri-shield-flash-line",
  emberMask: "ri-fire-line",
  sandClock: "ri-hourglass-line",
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

const percent = (n: number) => `${Math.round(n * 100)}%`;

const PASSIVE_LABELS: Record<keyof ItemPassives, (n: number) => string> = {
  lifesteal: (n) => `Attacks heal you for ${percent(n)} of their damage.`,
  thorns: (n) => `Attackers take back ${percent(n)} of their damage.`,
  chill: (n) => `Attacks slow by ${percent(n)}.`,
  guardian: (n) =>
    `When you're nearly dead, a shield for ${percent(n)} of your health. ` +
    "Once a minute.",
  ember: (n) =>
    `Abilities burn for ${percent(n)} of the enemy's health per second.`,
  haste: (n) => `Abilities come back ${percent(n)} sooner.`,
};

export function describeItem(id: ItemId) {
  const { stats, passive = {} } = ITEMS[id];
  const parts = Object.entries(stats).map(([stat, n]) =>
    STAT_LABELS[stat as keyof ItemStats](n)
  );
  const effects = Object.entries(passive).map(([key, n]) =>
    PASSIVE_LABELS[key as keyof ItemPassives](n)
  );
  return [parts.join(", "), ...effects].join(". ");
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
