import { AbilitySlot, ChampionName } from "../sim/types";

export const ABILITY_ICONS: Record<
  ChampionName,
  Record<AbilitySlot, string>
> = {
  cavegirl2: {
    q: "ri-focus-3-line",
    w: "ri-megaphone-line",
    e: "ri-run-line",
    r: "ri-meteor-line",
  },
  caveman2: {
    q: "ri-hammer-line",
    w: "ri-restaurant-line",
    e: "ri-windy-line",
    r: "ri-landscape-line",
  },
  hunter: {
    q: "ri-arrow-right-up-line",
    w: "ri-crosshair-2-line",
    e: "ri-restart-line",
    r: "ri-send-plane-fill",
  },
  knight: {
    q: "ri-shield-flash-line",
    w: "ri-shield-line",
    e: "ri-speed-line",
    r: "ri-tornado-line",
  },
  samurai: {
    q: "ri-sword-line",
    w: "ri-contrast-2-line",
    e: "ri-flashlight-line",
    r: "ri-scissors-cut-line",
  },
  ninja: {
    q: "ri-asterisk",
    w: "ri-cloud-line",
    e: "ri-ghost-line",
    r: "ri-skull-line",
  },
  sorcerer: {
    q: "ri-fire-line",
    w: "ri-snowflake-line",
    e: "ri-sparkling-line",
    r: "ri-thunderstorms-line",
  },
  monk: {
    q: "ri-hand",
    w: "ri-heart-pulse-line",
    e: "ri-footprint-line",
    r: "ri-sun-line",
  },
};
