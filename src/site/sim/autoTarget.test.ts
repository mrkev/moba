import { expect, test } from "vitest";
import { attackTarget, quickCastAim } from "./autoTarget";
import { newGame, placeChampion, run, structureAt } from "./testing";
import { spawnChampion, spawnMinion } from "./world";

const STILL = { x: 0, y: 0 };

// in the open, away from any turret
function setup() {
  const game = newGame();
  placeChampion(game.champ, { x: 512, y: 200 });
  const enemy = spawnChampion(game.state, 1, "red", "caveman2");
  placeChampion(enemy, { x: 900, y: 900 });
  const minionAt = (x: number, y = 200, team: "blue" | "red" = "red") =>
    spawnMinion(game.state, team, "mid", "melee", { x, y });
  return { ...game, enemy, minionAt };
}

test("attacks the closest enemy, but champions in range first", () => {
  const { state, champ, enemy, minionAt } = setup();
  expect(attackTarget(state, champ)).toBeNull();
  minionAt(520, 200, "blue");
  const minion = minionAt(540);
  minionAt(560);
  expect(attackTarget(state, champ)).toBe(minion);
  placeChampion(enemy, { x: 555, y: 200 });
  expect(attackTarget(state, champ)).toBe(enemy);
});

test("sticks with the enemy it's attacking", () => {
  const { state, champ, minionAt } = setup();
  const far = minionAt(560);
  champ.order = { type: "attack", targetId: far.id };
  minionAt(530);
  expect(attackTarget(state, champ)).toBe(far);
});

test("doesn't go for structures it can't hurt", () => {
  const { state, champ } = setup();
  const inner = structureAt(state, "red", "inner", "mid");
  placeChampion(champ, {
    x: inner.pos.x + 30,
    y: inner.pos.y - 30,
  });
  expect(attackTarget(state, champ)).toBeNull();
  structureAt(state, "red", "outer", "mid").hp = 0;
  expect(attackTarget(state, champ)).toBe(inner);
});

test("the attack command chases and hits its target", () => {
  const { state, map, champ, minionAt } = setup();
  const minion = minionAt(620);
  minion.moveSpeed = minion.baseMoveSpeed = 0;
  minion.attack = null;
  run(state, map, 240, {
    commands: [{ type: "attack", targetId: minion.id }],
  });
  expect(minion.hp).toBeLessThan(minion.maxHp);
  expect(champ.pos.x).toBeGreaterThan(520);
});

test("the attack command ignores allies and unknown targets", () => {
  const { state, map, champ, minionAt } = setup();
  const ally = minionAt(540, 200, "blue");
  run(state, map, 1, {
    commands: [
      { type: "attack", targetId: ally.id },
      { type: "attack", targetId: 99999 },
    ],
  });
  expect(champ.order.type).toBe("idle");
});

test("quick casts aim at enemies in range, dashes where you're walking", () => {
  const { state, champ, enemy, minionAt } = setup();
  champ.facing = { x: 0, y: -1 };
  expect(quickCastAim(state, champ, "q", STILL)).toEqual({ x: 512, y: 40 });
  const minion = minionAt(560);
  expect(quickCastAim(state, champ, "q", STILL)).toEqual(minion.pos);
  placeChampion(enemy, { x: 600, y: 200 });
  expect(quickCastAim(state, champ, "r", STILL)).toEqual(enemy.pos);
  expect(quickCastAim(state, champ, "e", { x: -1, y: 0 })).toEqual({
    x: 448,
    y: 200,
  });
});
