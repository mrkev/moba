import { ECONOMY, seconds } from "./constants";

// What differs between maps besides their layout.
export interface Rules {
  startLevel: number;
  startGold: number;
  // passive income, starting with the first minion wave
  goldPerSecond: number;
  waveInterval: number; // ticks
  // turrets and nexuses have this much of their usual health
  structureHealth: number;
  // whether champions can teleport home, and heal once there
  recall: boolean;
  fountainHeals: boolean;
}

export const RIFT_RULES: Rules = {
  startLevel: 1,
  startGold: ECONOMY.startingGold,
  goldPerSecond: ECONOMY.goldPerSecond,
  waveInterval: seconds(30),
  structureHealth: 1,
  recall: true,
  fountainHeals: true,
};

// Like League's ARAM: straight into the fight, and no going home to heal.
export const ABYSS_RULES: Rules = {
  startLevel: 3,
  startGold: 1400,
  goldPerSecond: 4,
  waveInterval: seconds(25),
  structureHealth: 0.5,
  recall: false,
  fountainHeals: false,
};
