import { LobbyState } from "./lobbyState";
import { BotLevel } from "./sim/types";
import { load, store } from "./storage";

// What the player chose last time.
interface Preferences {
  name: string;
  botLevel: BotLevel;
  map: LobbyState["map"];
  pickMode: LobbyState["pickMode"];
  // players per team, against bots
  size: number;
}

const DEFAULTS: Preferences = {
  name: "",
  botLevel: "normal",
  map: "abyss",
  pickMode: "choose",
  size: 1,
};
const KEY = "moba-preferences";

export function loadPreferences(): Preferences {
  const saved = load("local", KEY);
  return saved
    ? { ...DEFAULTS, ...(JSON.parse(saved) as Partial<Preferences>) }
    : DEFAULTS;
}

export function storePreferences(change: Partial<Preferences>) {
  store("local", KEY, JSON.stringify({ ...loadPreferences(), ...change }));
}
