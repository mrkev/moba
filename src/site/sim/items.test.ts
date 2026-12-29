import { expect, test } from "vitest";
import { getEffect } from "./combat";
import { MINIONS, seconds, TICK_RATE } from "./constants";
import { createGame } from "./game";
import { run, singleLaneMap } from "./testing";
import { ItemId } from "./types";
import { championOf, spawnMinion } from "./world";

const map = singleLaneMap();

// a knight next to a monk who has everything on cooldown
function duel(items: ItemId[], enemyItems: ItemId[] = []) {
  const state = createGame(map, [
    { playerId: 0, team: "blue", champion: "knight", bot: null },
    { playerId: 1, team: "red", champion: "monk", bot: null },
  ]);
  state.nextWaveTick = Infinity;
  const champ = championOf(state, 0)!;
  const enemy = championOf(state, 1)!;
  items.forEach((item, i) => (champ.items[i] = item));
  enemyItems.forEach((item, i) => (enemy.items[i] = item));
  champ.pos = { x: 620, y: 256 };
  enemy.pos = { x: 636, y: 256 };
  enemy.attackCooldown = 1e6;
  run(state, map, 1);
  enemy.hp = enemy.maxHp;
  champ.hp = champ.maxHp / 2;
  champ.attackCooldown = 0;
  return { state, champ, enemy };
}

function attack(state: ReturnType<typeof duel>["state"]) {
  const enemy = championOf(state, 1)!;
  run(state, map, 1, {
    commands: [{ type: "smartClick", pos: { ...enemy.pos } }],
  });
  run(state, map, 2);
}

test("lifesteal heals and chill slows", () => {
  const { state, champ, enemy } = duel(["vampireFang", "frostMallet"]);
  const { hp } = champ;
  attack(state);
  expect(enemy.hp).toBeLessThan(enemy.maxHp);
  expect(champ.hp).toBeGreaterThan(hp + 5);
  expect(getEffect(enemy, "slow")?.amount).toBe(0.25);
});

test("thorns hurt attackers, without going back and forth", () => {
  const { state, champ } = duel(["thornedVest"], ["thornedVest"]);
  const { hp } = champ;
  attack(state);
  expect(champ.hp).toBeLessThan(hp - 2);
  expect(championOf(state, 1)!.stats.championDamage).toBeLessThan(40);
});

test("the guardian shield comes when low, once a minute", () => {
  const { state, enemy } = duel([], ["guardianAmulet"]);
  enemy.hp = enemy.maxHp * 0.3;
  attack(state);
  expect(getEffect(enemy, "shield")?.amount).toBeGreaterThan(200);
  expect(enemy.guardianReadyTick).toBeGreaterThan(state.tick + seconds(55));
});

test("ember burns and the sand clock shortens cooldowns", () => {
  const plain = duel([]);
  const { state, champ, enemy } = duel(["emberMask", "sandClock"]);
  for (const game of [plain, { state, champ }]) {
    game.champ.abilities.q.rank = 1;
    run(game.state, map, 1, {
      commands: [{ type: "cast", slot: "q", target: { ...enemy.pos } }],
    });
  }
  expect(getEffect(enemy, "burn")).not.toBeNull();
  expect(champ.abilities.q.cooldown).toBeCloseTo(
    plain.champ.abilities.q.cooldown * 0.8,
    -1
  );
});

test("minions grow stronger over time", () => {
  const { state } = duel([]);
  state.tick = 10 * 60 * TICK_RATE;
  const minion = spawnMinion(state, "blue", "mid", "melee", { x: 600, y: 256 });
  const growth = 1 + state.rules.minionGrowth * 10;
  expect(minion.maxHp).toBeCloseTo(MINIONS.melee.maxHp * growth);
  expect(minion.attack!.damage).toBeCloseTo(
    MINIONS.melee.attack!.damage * growth
  );
});
