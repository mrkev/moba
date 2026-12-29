import { expect, test } from "vitest";
import {
  addPerson,
  canStart,
  createLobby,
  HOST,
  LobbyState,
  lobbyPlayers,
  nextRound,
  playerIdOf,
  removePerson,
  seatOf,
  teamSize,
  updateLobby,
} from "./lobbyState";

const online = (size = 1, pickMode: LobbyState["pickMode"] = "choose") =>
  createLobby({
    online: true,
    map: "abyss",
    pickMode,
    size,
    name: "Ana",
    botLevel: "normal",
  });
const kinds = (lobby: LobbyState) => lobby.seats.map((s) => s.kind);

test("friends fill open seats, then teams grow with bots to match", () => {
  let lobby = online();
  expect(kinds(lobby)).toEqual(["player", "open"]);
  lobby = addPerson(lobby, 1, "Bo", null)!;
  expect(playerIdOf(lobby, 1)).toBe(1);
  lobby = addPerson(lobby, 2, "", null)!;
  expect(teamSize(lobby)).toBe(2);
  expect(kinds(lobby).sort()).toEqual(["bot", "player", "player", "player"]);
  expect(seatOf(lobby, 2)!.name).toBe("Player 3");
  for (const person of [3, 4, 5]) lobby = addPerson(lobby, person, "x", null)!;
  expect(kinds(lobby).every((k) => k === "player")).toBe(true);
  expect(addPerson(lobby, 6, "x", null)).toBeNull();
  expect(lobby.seats.map((s) => s.team)).toEqual([
    "blue",
    "blue",
    "blue",
    "red",
    "red",
    "red",
  ]);
});

test("starts once there are no open seats and everyone is ready", () => {
  let lobby = addPerson(online(2), 1, "Bo", "monk")!;
  const ready = { type: "ready", ready: true } as const;
  // not without a champion
  expect(seatOf(updateLobby(lobby, HOST, ready), HOST)!.ready).toBe(false);
  lobby = updateLobby(lobby, HOST, { type: "pick", champion: "knight" });
  lobby = updateLobby(lobby, HOST, ready);
  lobby = updateLobby(lobby, 1, ready);
  expect(canStart(lobby)).toBe(false);
  lobby.seats.forEach((s, seat) => {
    lobby = updateLobby(lobby, HOST, { type: "seat", seat, bot: "hard" });
  });
  expect(canStart(lobby)).toBe(true);
  const players = lobbyPlayers(lobby);
  expect(players.map((p) => p.playerId)).toEqual([0, 1, 2, 3]);
  expect(players.filter((p) => p.bot === "hard")).toHaveLength(2);
  expect(new Set(players.map((p) => p.champion)).size).toBe(4);
});

test("only the host changes the game", () => {
  const lobby = addPerson(online(), 1, "Bo", null)!;
  expect(updateLobby(lobby, 1, { type: "map", map: "rift" })).toBe(lobby);
  expect(updateLobby(lobby, 1, { type: "teamSize", size: 3 })).toBe(lobby);
  expect(updateLobby(lobby, HOST, { type: "map", map: "rift" }).map).toBe(
    "rift"
  );
});

test("moving swaps with a free seat, never with a person", () => {
  const lobby = addPerson(online(2), 1, "Bo", null)!;
  const other = playerIdOf(lobby, 1)!;
  expect(updateLobby(lobby, HOST, { type: "move", seat: other })).toBe(lobby);
  const free = lobby.seats.findIndex((s) => s.kind === "open" && s.team === "red");
  const moved = updateLobby(lobby, HOST, { type: "move", seat: free });
  expect(playerIdOf(moved, HOST)).toBe(free);
  expect(seatOf(moved, HOST)!.team).toBe("red");
  expect(moved.seats[0]).toMatchObject({ kind: "open", team: "blue" });
});

test("shrinking keeps everyone", () => {
  let lobby = addPerson(online(3), 1, "Bo", null)!;
  const seat = lobby.seats.findIndex((s) => s.kind === "open" && s.team === "blue");
  lobby = updateLobby(lobby, 1, { type: "move", seat });
  lobby = updateLobby(lobby, HOST, { type: "teamSize", size: 1 });
  expect(kinds(lobby)).toEqual(["player", "player"]);
  expect(seatOf(lobby, HOST)!.team).not.toBe(seatOf(lobby, 1)!.team);
  lobby = addPerson(lobby, 2, "x", null)!;
  expect(
    teamSize(updateLobby(lobby, HOST, { type: "teamSize", size: 1 }))
  ).toBe(2);
});

test("random picks can be rerolled a couple of times", () => {
  let lobby = online(1, "random");
  const first = seatOf(lobby, HOST)!.champion;
  expect(first).not.toBeNull();
  expect(updateLobby(lobby, HOST, { type: "pick", champion: "monk" })).toBe(
    lobby
  );
  lobby = updateLobby(lobby, HOST, { type: "reroll" });
  expect(seatOf(lobby, HOST)!.champion).not.toBe(first);
  lobby = updateLobby(lobby, HOST, { type: "reroll" });
  expect(updateLobby(lobby, HOST, { type: "reroll" })).toBe(lobby);
  expect(seatOf(nextRound(lobby), HOST)!.rerolls).toBe(2);
});

test("leaving opens the seat", () => {
  const lobby = addPerson(online(), 1, "Bo", null)!;
  expect(kinds(removePerson(lobby, 1))).toEqual(["player", "open"]);
});
