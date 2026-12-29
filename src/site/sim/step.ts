import { botInput } from "./bot";
import { tickEffects } from "./combat";
import { updateCamps, updateMonster } from "./jungle";
import { MapData } from "./mapData";
import { separateUnits } from "./movement";
import { updateStats } from "./progression";
import {
  moveDash,
  passiveIncome,
  resolveDeaths,
  spawnWaves,
  updateChampion,
  updateMinion,
  updateProjectiles,
  updateRelics,
  updateStructure,
  updateZones,
} from "./systems";
import { Champion, GameState, PlayerId, PlayerInput, SimEvent } from "./types";

const NO_INPUT: PlayerInput = { move: { x: 0, y: 0 }, commands: [] };

// What a champion does this tick. Takes care of the commands that work even
// while dead, or that decide who's in control.
function championInput(
  state: GameState,
  champ: Champion,
  input: PlayerInput = NO_INPUT,
  events: SimEvent[]
): PlayerInput {
  for (const command of input.commands) {
    switch (command.type) {
      case "setBot":
        champ.bot = command.level;
        champ.order = { type: "idle" };
        break;
      case "emote":
        events.push({ type: "emote", unitId: champ.id, emote: command.emote });
        break;
      case "ping":
        events.push({
          type: "ping",
          unitId: champ.id,
          team: champ.team,
          pos: { ...command.pos },
        });
        break;
    }
  }
  return champ.bot ? botInput(state, champ.playerId) : input;
}

// Advances the game by one tick. Mutates state and returns what happened, for
// the view to react to.
export function step(
  state: GameState,
  map: MapData,
  inputs: Record<PlayerId, PlayerInput>
): SimEvent[] {
  const events: SimEvent[] = [];
  if (state.winner != null) {
    return events;
  }

  tickEffects(state, events);
  for (const unit of state.units) {
    unit.attackCooldown = Math.max(0, unit.attackCooldown - 1);
    if (unit.kind !== "structure") {
      unit.repathIn = Math.max(0, unit.repathIn - 1);
    }
    if (unit.kind === "champion") {
      for (const ability of Object.values(unit.abilities)) {
        ability.cooldown = Math.max(0, ability.cooldown - 1);
      }
    }
    if (unit.kind !== "structure") {
      updateStats(state, unit);
    }
  }

  passiveIncome(state);

  spawnWaves(state, map);
  updateCamps(state);

  for (const unit of state.units) {
    // killed earlier this tick
    if (unit.kind !== "champion" && unit.hp <= 0) {
      continue;
    }
    switch (unit.kind) {
      case "champion":
        updateChampion(
          state,
          map,
          unit,
          championInput(state, unit, inputs[unit.playerId], events),
          events
        );
        break;
      case "minion":
        updateMinion(state, map, unit, events);
        break;
      case "monster":
        if (unit.dash) moveDash(state, map, unit, events);
        else updateMonster(state, map, unit, events);
        break;
      case "structure":
        updateStructure(state, unit, events);
        break;
    }
  }

  separateUnits(state, map);
  updateProjectiles(state, events);
  updateZones(state, events);
  updateRelics(state, events);
  resolveDeaths(state, events);
  state.tick++;
  return events;
}
