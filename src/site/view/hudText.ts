import { ITEMS, ItemPassives } from "../sim/items";
import { ItemId } from "../sim/types";
import { STAT_NAMES, StatName, statColor } from "./stats";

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

export function itemStatTexts(id: ItemId): { stat: StatName; text: string }[] {
  return Object.entries(ITEMS[id].stats).map(([key, n]) => {
    const stat = key as StatName;
    const amount = stat === "attackSpeed" ? percent(n) : n;
    return { stat, text: `+${amount} ${STAT_NAMES[stat]}` };
  });
}

export function itemEffects(id: ItemId): string {
  return Object.entries(ITEMS[id].passive ?? {})
    .map(([key, n]) => PASSIVE_LABELS[key as keyof ItemPassives](n))
    .join(" ");
}

export function describeItem(id: ItemId): string {
  const stats = itemStatTexts(id)
    .map(({ text }) => text)
    .join(", ");
  return [stats, itemEffects(id)].filter(Boolean).join(". ");
}

// that of the stat it's mostly for
export const itemColor = (id: ItemId) => statColor(itemStatTexts(id)[0].stat);

export function formatTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

// keeps HUD buttons from taking focus, so Space/Enter don't re-press them
export function preventFocus(e: React.MouseEvent) {
  e.preventDefault();
}
