import { CHAMPION_NAMES } from "./sim/constants";
import { PlayerSetup } from "./sim/game";
import {
  BotLevel,
  ChampionName,
  PlayerId,
  Team,
  TEAMS,
} from "./sim/types";

// Who's playing, on which map, and with which champions, before a game
// starts. The host (or the only player) owns it: everyone else sends actions
// and gets the result back.

export type MapId = "abyss" | "rift";
export type PickMode = "choose" | "random";
export type PersonId = number;

export const HOST: PersonId = 0;
export const MAX_TEAM_SIZE = 3;
export const REROLLS = 2;
export const MAX_NAME = 14;

export type Seat = {
  team: Team;
  champion: ChampionName | null;
} & (
  | { kind: "open" }
  // gets a random champion when the game starts
  | { kind: "bot"; level: BotLevel }
  | {
      kind: "player";
      person: PersonId;
      name: string;
      ready: boolean;
      rerolls: number;
    }
);
export type PlayerSeat = Seat & { kind: "player" };

export interface LobbyState {
  online: boolean;
  map: MapId;
  pickMode: PickMode;
  // a seat's index is its player's id in the game; blue seats come first
  seats: Seat[];
}

export type LobbyAction =
  | { type: "pick"; champion: ChampionName }
  | { type: "reroll" }
  | { type: "ready"; ready: boolean }
  | { type: "name"; name: string }
  // to a seat nobody is in
  | { type: "move"; seat: number }
  // only for the host
  | { type: "seat"; seat: number; bot: BotLevel | null }
  | { type: "teamSize"; size: number }
  | { type: "map"; map: MapId }
  | { type: "pickMode"; pickMode: PickMode };

type Random = () => number;

export function teamSize(lobby: LobbyState): number {
  return lobby.seats.length / 2;
}

export function seatOf(
  lobby: LobbyState,
  person: PersonId
): PlayerSeat | null {
  return (
    lobby.seats.find(
      (s): s is PlayerSeat => s.kind === "player" && s.person === person
    ) ?? null
  );
}

export function playerIdOf(
  lobby: LobbyState,
  person: PersonId
): PlayerId | null {
  const index = lobby.seats.findIndex(
    (s) => s.kind === "player" && s.person === person
  );
  return index === -1 ? null : index;
}

export function canStart(lobby: LobbyState): boolean {
  return lobby.seats.every(
    (s) =>
      s.kind === "bot" ||
      (s.kind === "player" && s.ready && s.champion != null)
  );
}

// someone nobody has picked, if possible
function randomChampion(
  taken: (ChampionName | null)[],
  random: Random
): ChampionName {
  const free = CHAMPION_NAMES.filter((name) => !taken.includes(name));
  const options = free.length > 0 ? free : CHAMPION_NAMES;
  return options[Math.floor(random() * options.length)];
}

function emptySeat(lobby: LobbyState, team: Team): Seat {
  return lobby.online
    ? { team, champion: null, kind: "open" }
    : { team, champion: null, kind: "bot", level: "normal" };
}

function cleanName(name: string, person: PersonId): string {
  return name.trim().slice(0, MAX_NAME) || `Player ${person + 1}`;
}

export function createLobby(
  options: Pick<LobbyState, "online" | "map" | "pickMode"> & {
    size: number;
    name: string;
    botLevel: BotLevel;
  },
  random: Random = Math.random
): LobbyState {
  const { online, map, pickMode, size, name, botLevel } = options;
  const lobby: LobbyState = { online, map, pickMode, seats: [] };
  for (const team of TEAMS) {
    for (let i = 0; i < size; i++) {
      const seat = emptySeat(lobby, team);
      lobby.seats.push(seat.kind === "bot" ? { ...seat, level: botLevel } : seat);
    }
  }
  return addPerson(lobby, HOST, name, null, random)!;
}

function replaceSeat(lobby: LobbyState, index: number, seat: Seat): LobbyState {
  return { ...lobby, seats: lobby.seats.map((s, i) => (i === index ? seat : s)) };
}

// Null when there's no room. Friends keep opening the link, so teams grow for
// them, and take the place of bots.
export function addPerson(
  lobby: LobbyState,
  person: PersonId,
  name: string,
  champion: ChampionName | null,
  random: Random = Math.random
): LobbyState | null {
  const playersIn = (team: Team) =>
    lobby.seats.filter((s) => s.team === team && s.kind === "player").length;
  const free = (kind: Seat["kind"]) =>
    lobby.seats
      .filter((s) => s.kind === kind)
      .sort((a, b) => playersIn(a.team) - playersIn(b.team))[0];
  const seat = free("open") ?? free("bot");
  if (!seat) {
    const size = teamSize(lobby) + 1;
    if (size > MAX_TEAM_SIZE) {
      return null;
    }
    // bots, so that an odd number of friends can start right away
    return addPerson(
      resize(lobby, size, "bot"),
      person,
      name,
      champion,
      random
    );
  }
  return replaceSeat(lobby, lobby.seats.indexOf(seat), {
    team: seat.team,
    kind: "player",
    person,
    name: cleanName(name, person),
    champion:
      lobby.pickMode === "random"
        ? randomChampion(
            lobby.seats.map((s) => s.champion),
            random
          )
        : champion,
    ready: false,
    rerolls: REROLLS,
  });
}

export function removePerson(lobby: LobbyState, person: PersonId): LobbyState {
  const index = playerIdOf(lobby, person);
  return index == null
    ? lobby
    : replaceSeat(lobby, index, emptySeat(lobby, lobby.seats[index].team));
}

function unready(lobby: LobbyState): LobbyState {
  return {
    ...lobby,
    seats: lobby.seats.map((s) =>
      s.kind === "player" ? { ...s, ready: false } : s
    ),
  };
}

// everybody stays; those who no longer fit in their team change sides
function resize(
  lobby: LobbyState,
  size: number,
  fill?: "bot"
): LobbyState {
  const players = lobby.seats.filter((s) => s.kind === "player").length;
  if (size < 1 || size > MAX_TEAM_SIZE || size * 2 < players) {
    return lobby;
  }
  const byTeam = TEAMS.map((team) =>
    lobby.seats
      .filter((s) => s.team === team)
      // the ones to drop go last
      .sort((a, b) => Number(b.kind === "player") - Number(a.kind === "player"))
  );
  const extra = byTeam.flatMap((seats) =>
    seats.slice(size).filter((s) => s.kind === "player")
  );
  const seats = TEAMS.flatMap((team, t) =>
    Array.from({ length: size }, (_, i): Seat => {
      const seat = byTeam[t][i];
      if (seat?.kind === "player") return seat;
      const moved = extra.pop();
      if (moved) return { ...moved, team };
      if (seat) return seat;
      return fill === "bot"
        ? { team, champion: null, kind: "bot", level: "normal" }
        : emptySeat(lobby, team);
    })
  );
  return { ...lobby, seats };
}

// New random champions, or the same ones as before, and nobody ready.
export function nextRound(
  lobby: LobbyState,
  random: Random = Math.random
): LobbyState {
  const taken: ChampionName[] = [];
  return {
    ...lobby,
    seats: lobby.seats.map((s) => {
      if (s.kind !== "player") return s;
      const champion =
        lobby.pickMode === "random"
          ? randomChampion(taken, random)
          : s.champion;
      if (champion) taken.push(champion);
      return { ...s, champion, ready: false, rerolls: REROLLS };
    }),
  };
}

// What an action by this person does. Returns the same lobby when they're not
// allowed to.
export function updateLobby(
  lobby: LobbyState,
  person: PersonId,
  action: LobbyAction,
  random: Random = Math.random
): LobbyState {
  const index = playerIdOf(lobby, person);
  if (index == null) {
    return lobby;
  }
  const own = lobby.seats[index] as PlayerSeat;
  const update = (change: Partial<PlayerSeat>) =>
    replaceSeat(lobby, index, { ...own, ...change });

  switch (action.type) {
    case "pick":
      return lobby.pickMode === "choose" &&
        !own.ready &&
        CHAMPION_NAMES.includes(action.champion)
        ? update({ champion: action.champion })
        : lobby;
    case "reroll": {
      // as often as you like when you could just choose
      const limited = lobby.pickMode === "random";
      if (own.ready || (limited && own.rerolls <= 0)) {
        return lobby;
      }
      return update({
        champion: randomChampion(
          lobby.seats.map((s) => s.champion),
          random
        ),
        rerolls: limited ? own.rerolls - 1 : own.rerolls,
      });
    }
    case "ready":
      return update({ ready: action.ready && own.champion != null });
    case "name":
      return update({ name: cleanName(action.name, person) });
    case "move": {
      const target = lobby.seats[action.seat];
      if (!target || target.kind === "player") {
        return lobby;
      }
      const seats = [...lobby.seats];
      seats[action.seat] = { ...own, team: target.team, ready: false };
      seats[index] = { ...target, team: own.team };
      return { ...lobby, seats };
    }
  }

  if (person !== HOST) {
    return lobby;
  }
  switch (action.type) {
    case "seat": {
      const seat = lobby.seats[action.seat];
      if (!seat || seat.kind === "player") {
        return lobby;
      }
      const { team } = seat;
      return replaceSeat(
        lobby,
        action.seat,
        action.bot
          ? { team, champion: null, kind: "bot", level: action.bot }
          : emptySeat(lobby, team)
      );
    }
    case "teamSize":
      return unready(resize(lobby, action.size));
    case "map":
      return unready({ ...lobby, map: action.map });
    case "pickMode":
      return nextRound({ ...lobby, pickMode: action.pickMode }, random);
  }
}

// For when everyone's ready.
export function lobbyPlayers(
  lobby: LobbyState,
  random: Random = Math.random
): PlayerSetup[] {
  const taken = lobby.seats.map((s) =>
    s.kind === "player" ? s.champion : null
  );
  return lobby.seats.map((seat, playerId) => {
    const champion = taken[playerId] ?? randomChampion(taken, random);
    taken[playerId] = champion;
    return {
      playerId,
      team: seat.team,
      champion,
      bot: seat.kind === "bot" ? seat.level : null,
      name: seat.kind === "player" ? seat.name : null,
    };
  });
}
