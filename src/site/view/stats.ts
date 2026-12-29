import { ItemStats } from "../sim/items";

export type StatName = keyof ItemStats;

// The same color for a stat wherever it comes up. The colors themselves are
// in hud.css.
export const statColor = (stat: StatName) => `var(--stat-${stat})`;

export const STAT_NAMES: Record<StatName, string> = {
  attackDamage: "attack damage",
  abilityPower: "ability power",
  armor: "armor",
  maxHp: "health",
  maxMana: "mana",
  attackSpeed: "attack speed",
  moveSpeed: "move speed",
};
