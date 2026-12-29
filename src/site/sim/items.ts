import { ItemId } from "./types";

export interface ItemStats {
  attackDamage?: number;
  abilityPower?: number;
  armor?: number;
  maxHp?: number;
  maxMana?: number;
  // fraction of base attack speed
  attackSpeed?: number;
  // flat, px/s
  moveSpeed?: number;
}

// What an item does besides its stats. Having it twice doesn't add up.
export interface ItemPassives {
  // heals for this fraction of the damage attacks deal
  lifesteal: number;
  // attackers take this fraction of their attack's damage
  thorns: number;
  // attacks slow by this much, for a second
  chill: number;
  // a shield for this fraction of max health when low, now and then
  guardian: number;
  // abilities burn for this much of the target's max health per second
  ember: number;
  // abilities come back this much sooner, as a fraction
  haste: number;
}

export interface ItemDef {
  name: string;
  cost: number;
  stats: ItemStats;
  passive?: Partial<ItemPassives>;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  longSword: { name: "Long Sword", cost: 350, stats: { attackDamage: 10 } },
  amplifyingTome: {
    name: "Amplifying Tome",
    cost: 400,
    stats: { abilityPower: 20 },
  },
  clothArmor: { name: "Cloth Armor", cost: 300, stats: { armor: 15 } },
  rubyCrystal: { name: "Ruby Crystal", cost: 400, stats: { maxHp: 150 } },
  sapphireCrystal: {
    name: "Sapphire Crystal",
    cost: 350,
    stats: { maxMana: 250 },
  },
  dagger: { name: "Dagger", cost: 300, stats: { attackSpeed: 0.12 } },
  boots: { name: "Boots", cost: 300, stats: { moveSpeed: 8 } },
  bfSword: { name: "B. F. Sword", cost: 1300, stats: { attackDamage: 40 } },
  largeRod: {
    name: "Needlessly Large Rod",
    cost: 1250,
    stats: { abilityPower: 60 },
  },
  giantsBelt: { name: "Giant's Belt", cost: 900, stats: { maxHp: 350 } },
  chainVest: { name: "Chain Vest", cost: 800, stats: { armor: 40 } },
  vampireFang: {
    name: "Vampire Fang",
    cost: 1800,
    stats: { attackDamage: 35 },
    passive: { lifesteal: 0.12 },
  },
  thornedVest: {
    name: "Thorned Vest",
    cost: 1700,
    stats: { armor: 55 },
    passive: { thorns: 0.25 },
  },
  frostMallet: {
    name: "Frost Mallet",
    cost: 1900,
    stats: { maxHp: 300, attackDamage: 20 },
    passive: { chill: 0.25 },
  },
  guardianAmulet: {
    name: "Guardian Amulet",
    cost: 1800,
    stats: { maxHp: 250, armor: 20 },
    passive: { guardian: 0.3 },
  },
  emberMask: {
    name: "Ember Mask",
    cost: 1900,
    stats: { abilityPower: 50, maxHp: 150 },
    passive: { ember: 0.02 },
  },
  sandClock: {
    name: "Sand Clock",
    cost: 1600,
    stats: { abilityPower: 30, maxMana: 250 },
    passive: { haste: 0.2 },
  },
};

export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];

export function itemStats(items: (ItemId | null)[]): Required<ItemStats> {
  const total: Required<ItemStats> = {
    attackDamage: 0,
    abilityPower: 0,
    armor: 0,
    maxHp: 0,
    maxMana: 0,
    attackSpeed: 0,
    moveSpeed: 0,
  };
  for (const id of items) {
    if (id == null) {
      continue;
    }
    for (const [stat, value] of Object.entries(ITEMS[id].stats)) {
      total[stat as keyof ItemStats] += value;
    }
  }
  return total;
}

// the best of each passive among the items
export function itemPassive(
  items: (ItemId | null)[],
  passive: keyof ItemPassives
): number {
  let best = 0;
  for (const id of items) {
    if (id != null) {
      best = Math.max(best, ITEMS[id].passive?.[passive] ?? 0);
    }
  }
  return best;
}
