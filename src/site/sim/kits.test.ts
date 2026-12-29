import { expect, test } from "vitest";
import { getEffect } from "./combat";
import { CHAMPION_NAMES, seconds } from "./constants";
import { createGame } from "./game";
import { KITS } from "./kits";
import { run, singleLaneMap } from "./testing";
import {
  ABILITY_SLOTS,
  AbilitySlot,
  ChampionName,
  GameState,
  ItemId,
  PlayerInput,
} from "./types";
import { championOf, isHidden } from "./world";

const map = singleLaneMap();

// two champions facing off in the middle, away from turrets
function duel(name: ChampionName, gap: number, enemyName: ChampionName = "monk") {
  const state = createGame(map, [
    { playerId: 0, team: "blue", champion: name, bot: null },
    { playerId: 1, team: "red", champion: enemyName, bot: null },
  ]);
  state.nextWaveTick = Infinity;
  const champ = championOf(state, 0)!;
  const enemy = championOf(state, 1)!;
  champ.pos = { x: 620, y: 256 };
  enemy.pos = { x: 620 + gap, y: 256 };
  // no basic attacks getting in the way
  champ.attackCooldown = enemy.attackCooldown = 1e6;
  for (const c of [champ, enemy]) {
    c.level = 16;
    for (const slot of ABILITY_SLOTS) c.abilities[slot].rank = 1;
  }
  run(state, map, 1);
  champ.mana = champ.maxMana;
  champ.hp = champ.maxHp;
  enemy.hp = enemy.maxHp;
  return { state, champ, enemy };
}

function cast(state: GameState, slot: AbilitySlot, target: { x: number; y: number }) {
  const input: Partial<PlayerInput> = {
    commands: [{ type: "cast", slot, target }],
  };
  run(state, map, 1, input);
}

test.each(
  CHAMPION_NAMES.flatMap((name) =>
    ABILITY_SLOTS.map((slot) => [name, slot, KITS[name][slot].name] as const)
  )
)("%s %s: %s does something", (name, slot) => {
  const def = KITS[name][slot];
  const { state, champ, enemy } = duel(name, 24);
  champ.hp /= 2;
  const before = { hp: champ.hp, x: champ.pos.x, enemy: enemy.hp };
  cast(state, slot, enemy.pos);
  expect(champ.abilities[slot].cooldown).toBeGreaterThan(0);
  const affected = champ.effects.length > 0;
  run(state, map, seconds(3.2));
  if (slot === "q" || slot === "r") {
    expect(champ.stats.championDamage).toBeGreaterThan(20);
  } else {
    expect(
      affected ||
        champ.pos.x !== before.x ||
        enemy.hp < before.enemy ||
        def.radius > 0
    ).toBe(true);
  }
});

test("a stun stops moving, attacking and casting", () => {
  const { state, champ, enemy } = duel("caveman2", 24);
  cast(state, "q", enemy.pos);
  expect(getEffect(enemy, "stun")).not.toBeNull();
  const { x } = enemy.pos;
  const act: PlayerInput = {
    move: { x: 1, y: 0 },
    commands: [{ type: "cast", slot: "q", target: champ.pos }],
  };
  run(state, map, 20, {}, () => ({ 1: act }));
  expect(enemy.pos.x).toBe(x);
  expect(enemy.abilities.q.cooldown).toBe(0);
  run(state, map, seconds(0.8), {}, () => ({ 1: act }));
  expect(enemy.pos.x).toBeGreaterThan(x);
});

test("a shield takes damage first", () => {
  const { state, champ, enemy } = duel("knight", 24);
  cast(state, "w", champ.pos);
  const { hp } = champ;
  run(state, map, 1, {}, () => ({
    1: {
      move: { x: 0, y: 0 },
      commands: [{ type: "cast", slot: "q", target: champ.pos }],
    },
  }));
  expect(enemy.abilities.q.cooldown).toBeGreaterThan(0);
  expect(champ.hp).toBeGreaterThanOrEqual(hp);
  expect(champ.stats.damageTaken).toBeGreaterThan(0);
});

test("a parry blocks a hit and stuns whoever dealt it", () => {
  const { state, champ, enemy } = duel("samurai", 24);
  cast(state, "w", champ.pos);
  const { hp } = champ;
  run(state, map, 1, {}, () => ({
    1: {
      move: { x: 0, y: 0 },
      commands: [{ type: "cast", slot: "q", target: champ.pos }],
    },
  }));
  expect(champ.hp).toBeGreaterThanOrEqual(hp);
  expect(getEffect(champ, "slow")).toBeNull();
  expect(getEffect(enemy, "stun")).not.toBeNull();
});

test("stealth hides from enemies until casting", () => {
  const { state, champ, enemy } = duel("ninja", 24);
  enemy.attackCooldown = 0;
  cast(state, "w", champ.pos);
  expect(isHidden(champ)).toBe(true);
  const { hp } = champ;
  run(state, map, 30);
  expect(champ.hp).toBeGreaterThanOrEqual(hp);
  cast(state, "q", enemy.pos);
  expect(isHidden(champ)).toBe(false);
});

test("a trap waits for a champion", () => {
  const { state, enemy } = duel("hunter", 60);
  cast(state, "w", { x: 650, y: 256 });
  run(state, map, seconds(5));
  expect(state.zones).toHaveLength(1);
  enemy.pos = { x: 650, y: 256 };
  run(state, map, 1);
  expect(state.zones).toHaveLength(0);
  expect(getEffect(enemy, "stun")).not.toBeNull();
});

test("a mark needs a target, and grows with damage", () => {
  const { state, champ, enemy } = duel("ninja", 60);
  cast(state, "r", { x: 560, y: 256 });
  expect(champ.abilities.r.cooldown).toBe(0);
  cast(state, "r", enemy.pos);
  const mark = getEffect(enemy, "mark")!;
  cast(state, "q", enemy.pos);
  run(state, map, 30);
  expect(mark.stored).toBeGreaterThan(0);
  const { hp } = enemy;
  run(state, map, seconds(3));
  expect(enemy.hp).toBeLessThan(hp);
});

test("a kick pushes away, and walls stop dashes", () => {
  const { state, enemy } = duel("monk", 40, "knight");
  const { x } = enemy.pos;
  cast(state, "e", enemy.pos);
  run(state, map, 60);
  expect(enemy.pos.x).toBeGreaterThan(x + 25);

  const runner = duel("samurai", 200).champ;
  expect(runner.dash).toBeNull();
  const wall = duel("samurai", 200);
  wall.champ.pos = { x: 620, y: 160 };
  cast(wall.state, "e", { x: 620, y: 60 });
  run(wall.state, map, 60);
  expect(wall.champ.pos.y).toBeGreaterThan(144);
  expect(wall.champ.dash).toBeNull();
});

test.each(
  CHAMPION_NAMES.flatMap((name) =>
    ABILITY_SLOTS.map((slot) => [name, slot, KITS[name][slot].name] as const)
  )
)("%s %s: %s grows with the stats it says", (name, slot) => {
  // everything it does that could be more of
  const strength = (item: ItemId | null) => {
    const { state, champ, enemy } = duel(name, 24);
    champ.items[0] = item;
    run(state, map, 1);
    champ.mana = champ.maxMana;
    champ.hp = champ.maxHp / 4;
    cast(state, slot, enemy.pos);
    const shield = getEffect(champ, "shield")?.amount ?? 0;
    const empowered = getEffect(champ, "empowered")?.damage ?? 0;
    run(state, map, seconds(3.2));
    const { championDamage, healing } = champ.stats;
    return championDamage + healing + shield + empowered;
  };
  const items = {
    attackDamage: "bfSword",
    abilityPower: "largeRod",
    maxHp: "giantsBelt",
  } as const;
  const without = strength(null);
  const grows = Object.entries(items)
    .filter(([, item]) => Math.abs(strength(item) - without) > 1)
    .map(([stat]) => stat);
  expect(grows.sort()).toEqual([...(KITS[name][slot].scaling ?? [])].sort());
});
