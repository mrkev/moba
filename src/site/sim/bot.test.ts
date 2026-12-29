import { expect, test } from "vitest";
import { seconds } from "./constants";
import { createGame } from "./game";
import { step } from "./step";
import { run, singleLaneMap } from "./testing";
import { championOf } from "./world";

const map = singleLaneMap();

test("super easy bots farm, but don't use abilities, shop or siege", () => {
  const state = createGame(map, [
    { playerId: 0, team: "blue", champion: "monk", bot: null },
    { playerId: 1, team: "red", champion: "samurai", bot: "superEasy" },
  ]);
  const bot = championOf(state, 1)!;
  let casts = 0;
  for (let i = 0; i < seconds(180); i++) {
    casts += step(state, map, {}).filter((e) => e.type === "cast").length;
  }
  expect(casts).toBe(0);
  expect(bot.items.every((item) => item == null)).toBe(true);
  expect(bot.creepScore).toBeGreaterThan(5);
});

test("easy bots beat super easy ones", () => {
  const state = createGame(map, [
    { playerId: 0, team: "blue", champion: "monk", bot: "superEasy" },
    { playerId: 1, team: "red", champion: "sorcerer", bot: "easy" },
  ]);
  while (state.winner == null && state.tick < seconds(60 * 30)) {
    run(state, map, 60);
  }
  expect(state.winner).toBe("red");
});
