import * as ex from "excalibur";
import { abilityDef } from "../sim/abilities";
import { AbilitySlot, Champion, GameState } from "../sim/types";
import { add, distance, normalize, scale, sub, Vec } from "../sim/vec";
import { getUnit } from "../sim/world";

const AIM = ex.Color.fromRGB(120, 200, 255, 0.9);
const AIM_FILL = ex.Color.fromRGB(120, 200, 255, 0.3);
const RANGE = ex.Color.fromRGB(120, 200, 255, 0.4);
const TARGET = ex.Color.fromRGB(255, 90, 90, 0.9);

export interface Aim {
  slot: AbilitySlot;
  target(state: GameState, champion: Champion): Vec;
}

const v = (p: Vec) => ex.vec(p.x, p.y);

// For touch controls: where the ability being aimed would go, and a ring
// around the enemy being attacked. Drawn in world space.
export class AimOverlay extends ex.Actor {
  aim: Aim | null = null;
  private state: GameState | null = null;
  private champion: Champion | null = null;

  constructor() {
    super({
      pos: ex.vec(0, 0),
      anchor: ex.vec(0, 0),
      collisionType: ex.CollisionType.PreventCollision,
      z: 8,
    });
    this.graphics.forceOnScreen = true;
    this.graphics.onPostDraw = (ctx) => this.drawOverlay(ctx);
  }

  sync(state: GameState, champion: Champion | null) {
    this.state = state;
    this.champion = champion;
  }

  private drawOverlay(ctx: ex.ExcaliburGraphicsContext) {
    const { state, champion, aim } = this;
    if (!state || !champion || champion.dead) {
      return;
    }

    if (champion.order.type === "attack") {
      const target = getUnit(state, champion.order.targetId);
      if (target) {
        ctx.drawCircle(
          v(target.pos),
          target.radius + 3,
          ex.Color.Transparent,
          TARGET,
          1
        );
      }
    }

    if (!aim) {
      return;
    }
    const def = abilityDef(champion, aim.slot);
    if (def.targeting === "self") {
      return;
    }
    const { pos } = champion;
    ctx.drawCircle(v(pos), def.range, ex.Color.Transparent, RANGE, 1);
    const target = aim.target(state, champion);
    const direction = normalize(sub(target, pos));
    if (def.targeting === "direction") {
      const end = add(pos, scale(direction, def.range));
      ctx.drawLine(v(pos), v(end), AIM_FILL, def.radius * 2);
      ctx.drawCircle(v(end), def.radius, AIM_FILL, AIM, 1);
    } else {
      const reach = Math.min(def.range, distance(target, pos));
      const point = add(pos, scale(direction, reach));
      ctx.drawLine(v(pos), v(point), AIM_FILL, 1);
      ctx.drawCircle(v(point), def.radius || champion.radius, AIM_FILL, AIM, 1);
    }
  }
}
