import { ECONOMY, seconds } from "./constants";

// What differs between maps besides their layout.
export interface Rules {
  startLevel: number;
  startGold: number;
  // passive income, starting with the first minion wave
  goldPerSecond: number;
  waveInterval: number; // ticks
  // minions get this much stronger every minute, as a fraction
  minionGrowth: number;
  // turrets and nexuses have this much of their usual health
  structureHealth: number;
  // and this much more for every player per team after the first
  structureHealthPerPlayer: number;
  // whether champions can teleport home, and heal once there
  recall: boolean;
  fountainHeals: boolean;
}

export const RIFT_RULES: Rules = {
  startLevel: 1,
  startGold: ECONOMY.startingGold,
  goldPerSecond: ECONOMY.goldPerSecond,
  waveInterval: seconds(30),
  minionGrowth: 0.05,
  structureHealth: 1,
  structureHealthPerPlayer: 0,
  recall: true,
  fountainHeals: true,
};

// Like League's ARAM: straight into the fight, and no going home to heal.
export const ABYSS_RULES: Rules = {
  startLevel: 3,
  startGold: 1400,
  goldPerSecond: 4,
  waveInterval: seconds(25),
  minionGrowth: 0.08,
  structureHealth: 0.5,
  // they all push the same lane
  structureHealthPerPlayer: 0.4,
  recall: false,
  fountainHeals: false,
};
