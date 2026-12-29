import {
  BOSS_REWARD,
  MONSTER_HOME_REGEN,
  MONSTER_LEASH_RANGE,
  MONSTERS,
  TICK_RATE,
} from "./constants";
import { addEffect, getEffect, inAttackRange, tryAttack } from "./combat";
import { MapData } from "./mapData";
import { moveTowards, stopMoving } from "./movement";
import { grantGold } from "./progression";
import { GameState, Monster, SimEvent, Team } from "./types";
import { add, distance, Vec } from "./vec";
import { canAttack, getUnit, spawnMonster } from "./world";

// where a camp's monsters stand, around its center
const SPOTS: Vec[] = [
  { x: 0, y: 0 },
  { x: 14, y: 6 },
  { x: -10, y: 11 },
];

export function updateCamps(state: GameState) {
  state.camps.forEach((camp, index) => {
    const { count, respawn } = MONSTERS[camp.monster];
    if (camp.spawnTick != null) {
      if (state.tick >= camp.spawnTick) {
        camp.spawnTick = null;
        for (const spot of SPOTS.slice(0, count)) {
          spawnMonster(state, index, add(camp.pos, spot));
        }
      }
    } else if (
      !state.units.some((u) => u.kind === "monster" && u.camp === index)
    ) {
      camp.spawnTick = state.tick + respawn;
    }
  });
}

export function updateMonster(
  state: GameState,
  map: MapData,
  monster: Monster,
  events: SimEvent[]
) {
  if (getEffect(monster, "stun")) {
    stopMoving(monster);
    return;
  }
  if (!monster.goingHome && monster.lastDamagedBy != null) {
    // the whole camp joins in
    for (const other of state.units) {
      if (
        other.kind === "monster" &&
        other.camp === monster.camp &&
        !other.goingHome
      ) {
        other.targetId ??= monster.lastDamagedBy;
      }
    }
  }
  const target = getUnit(state, monster.targetId);
  const tooFar = distance(monster.pos, monster.home) > MONSTER_LEASH_RANGE;
  if (target && canAttack(state, monster, target) && !tooFar) {
    if (inAttackRange(monster, target)) {
      stopMoving(monster);
      tryAttack(state, monster, target, events);
    } else {
      moveTowards(state, map, monster, target.pos, 0);
    }
    return;
  }

  monster.targetId = null;
  monster.lastDamagedBy = null;
  monster.goingHome = !moveTowards(state, map, monster, monster.home, 3);
  monster.hp = Math.min(
    monster.maxHp,
    monster.hp + (monster.maxHp * MONSTER_HOME_REGEN) / TICK_RATE
  );
}

export function rewardBoss(
  state: GameState,
  boss: Monster,
  team: Team,
  events: SimEvent[]
) {
  events.push({ type: "bossKilled", team, pos: { ...boss.pos } });
  const until = state.tick + BOSS_REWARD.duration;
  for (const champ of state.units) {
    if (champ.kind === "champion" && champ.team === team) {
      grantGold(champ, BOSS_REWARD.gold, boss.pos, events);
      addEffect(champ, { kind: "might", amount: BOSS_REWARD.might, until });
      addEffect(champ, {
        kind: "regen",
        perSecond: BOSS_REWARD.regen,
        until,
      });
    }
  }
}
