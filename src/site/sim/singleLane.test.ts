import { expect, test } from "vitest";
import { botInput } from "./bot";
import { CHAMPION_NAMES, RELIC } from "./constants";
import { createGame } from "./game";
import { step } from "./step";
import { newGame, run, singleLaneMap, structureAt } from "./testing";
import { ChampionName, GameState } from "./types";
import { championOf, isVulnerable } from "./world";

const map = singleLaneMap();

const start = (champions: [ChampionName, ChampionName]) =>
  createGame(map, [
    { playerId: 0, team: "blue", champion: champions[0], bot: null },
    { playerId: 1, team: "red", champion: champions[1], bot: null },
  ]);

test("minions only walk the lane there is", () => {
  const { state } = newGame(map);
  state.nextWaveTick = 0;
  run(state, map, 2);
  const lanes = state.units.flatMap((u) => (u.kind === "minion" ? u.lane : []));
  expect(new Set(lanes)).toEqual(new Set(["mid"]));
});

test("structures fall from the outside in", () => {
  const { state } = newGame(map);
  const outer = structureAt(state, "red", "outer", "mid");
  const base = structureAt(state, "red", "base", "mid");
  const last = state.units.find(
    (u) => u.kind === "structure" && u.team === "red" && u.tier === "nexus"
  );
  if (last?.kind !== "structure") throw new Error("no nexus turret");
  const vulnerable = () =>
    [outer, base, last].map((s) => isVulnerable(state, s));
  expect(vulnerable()).toEqual([true, false, false]);
  outer.hp = 0;
  run(state, map, 1);
  expect(vulnerable().slice(1)).toEqual([true, false]);
  base.hp = 0;
  run(state, map, 1);
  expect(vulnerable()[2]).toBe(true);
});

test("a relic heals a hurt champion, then takes a while to come back", () => {
  const { state } = newGame(map);
  const champ = championOf(state, 0)!;
  run(state, map, RELIC.firstAt);
  champ.pos = { ...state.relics[0].pos };
  run(state, map, 1);
  // nothing to heal, so it's still there
  expect(state.relics[0].readyTick).toBeLessThanOrEqual(state.tick);
  champ.hp = 100;
  run(state, map, 1);
  expect(champ.hp).toBeGreaterThan(100 + champ.maxHp * RELIC.heal - 1);
  const healed = champ.hp;
  run(state, map, 60);
  expect(champ.hp).toBeLessThan(healed + 20);
});

test("there's no going home to heal", () => {
  const { state } = newGame(map);
  const champ = championOf(state, 0)!;
  champ.hp = 100;
  run(state, map, 60, { commands: [{ type: "recall" }] });
  expect(champ.recallLeft).toBeNull();
  expect(champ.hp).toBeLessThan(110);
});

function playBots(state: GameState, maxTicks: number) {
  while (state.winner == null && state.tick < maxTicks) {
    step(state, map, { 0: botInput(state, 0), 1: botInput(state, 1) });
  }
}

test.each<[ChampionName, ChampionName]>([
  ["ninja", "sorcerer"],
  ["cavegirl2", "caveman2"],
])("%s and %s play a game to the end", (a, b) => {
  const state = start([a, b]);
  playBots(state, 60 * 60 * 30);
  expect(state.winner).not.toBeNull();
});

test.each(CHAMPION_NAMES)("%s can hold a lane", (name) => {
  const state = start([name, "cavegirl2"]);
  playBots(state, 60 * 60 * 4);
  expect(championOf(state, 0)!.creepScore).toBeGreaterThan(10);
});
