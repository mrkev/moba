import { expect, test } from "vitest";
import { getEffect } from "./combat";
import { MONSTERS, seconds } from "./constants";
import { MapData } from "./mapData";
import { newGame, run, testMap } from "./testing";
import { GameState, Monster, MonsterKind } from "./types";

const CAMP = { x: 400, y: 232 };
const withCamp = (monster: MonsterKind): MapData => ({
  ...testMap(),
  camps: [{ monster, pos: CAMP }],
});
const monsters = (state: GameState) =>
  state.units.filter((u): u is Monster => u.kind === "monster");

function camp(kind: MonsterKind) {
  const game = newGame(withCamp(kind));
  game.state.camps[0].spawnTick = 0;
  run(game.state, game.map, 1);
  return game;
}

test("camps appear, and come back after everyone in them died", () => {
  const { state, map } = newGame(withCamp("slime"));
  run(state, map, MONSTERS.slime.firstAt);
  expect(monsters(state)).toHaveLength(0);
  run(state, map, 2);
  expect(monsters(state)).toHaveLength(3);
  monsters(state).forEach((m) => (m.hp = 0));
  run(state, map, MONSTERS.slime.respawn - 5);
  expect(monsters(state)).toHaveLength(0);
  run(state, map, 10);
  expect(monsters(state)).toHaveLength(3);
});

test("monsters keep to themselves until attacked, then all join in", () => {
  const { state, map, champ } = camp("slime");
  champ.pos = { x: CAMP.x + 30, y: CAMP.y };
  const { hp } = champ;
  run(state, map, seconds(2));
  expect(champ.hp).toBeGreaterThanOrEqual(hp);
  run(state, map, seconds(1.5), {
    commands: [{ type: "attack", targetId: monsters(state)[0].id }],
  });
  expect(champ.stats.damageTaken).toBeGreaterThan(0);
  expect(monsters(state).every((m) => m.targetId === champ.id)).toBe(true);
});

test("monsters go home and heal when led too far", () => {
  const { state, map, champ } = camp("bear");
  const [bear] = monsters(state);
  bear.hp /= 2;
  bear.lastDamagedBy = champ.id;
  champ.pos = { x: CAMP.x + 60, y: CAMP.y };
  run(state, map, 30);
  expect(bear.pos.x).toBeGreaterThan(CAMP.x + 10);
  champ.pos = { x: CAMP.x + 400, y: CAMP.y };
  run(state, map, seconds(8));
  expect(bear.pos.x).toBeLessThan(CAMP.x + 5);
  expect(bear.hp).toBe(bear.maxHp);
});

test("the cyclops makes the team that kills it stronger", () => {
  const { state, map, champ } = camp("cyclops");
  const { damage } = champ.attack!;
  const { gold } = champ;
  const [boss] = monsters(state);
  // or it would heal
  boss.targetId = champ.id;
  boss.hp = 1;
  champ.pos = { x: CAMP.x + 40, y: CAMP.y };
  run(state, map, seconds(1.5), {
    commands: [{ type: "attack", targetId: boss.id }],
  });
  expect(monsters(state)).toHaveLength(0);
  expect(getEffect(champ, "might")).not.toBeNull();
  expect(champ.attack!.damage).toBeGreaterThan(damage * 1.15);
  expect(champ.gold).toBeGreaterThan(gold + 250);
});

test("minions and turrets ignore monsters", () => {
  const { state, map } = camp("slime");
  const turret = state.units.find((u) => u.kind === "structure")!;
  monsters(state).forEach((m) => {
    m.pos = { x: turret.pos.x + 40, y: turret.pos.y };
    m.home = { ...m.pos };
  });
  run(state, map, seconds(3));
  expect(monsters(state).every((m) => m.hp === m.maxHp)).toBe(true);
});
