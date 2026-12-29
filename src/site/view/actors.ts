import * as ex from "excalibur";
import { RECALL_TIME } from "../sim/constants";
import { Effect, Emote, Mobile, Projectile, Relic, Structure, Team, Zone, ZoneLook } from "../sim/types";
import {
  cloneDirectionalAnim,
  DirectionalAnim,
  dirOf,
} from "./DirectionalAnim";
import { angleOf, projectileGraphic } from "./fx";
import { emoteImages, relicSprite, UnitSprites, structureSprite } from "./sprites";

export type Relation = "self" | "ally" | "enemy";

const HEALTH_COLORS: Record<Relation, ex.Color> = {
  self: ex.Color.fromHex("#5ad65a"),
  ally: ex.Color.fromHex("#4aa3ff"),
  enemy: ex.Color.fromHex("#ff4a4a"),
};
const HEALTH_BG = ex.Color.fromHex("#1b1e23");
const HASTE = ex.Color.fromHex("#ffd84a");
const SLOW = ex.Color.fromHex("#7fc8ff");
const SLOW_FILL = ex.Color.fromRGB(127, 200, 255, 0.35);
const RECALL = ex.Color.fromRGB(120, 160, 255, 0.8);
const RECALL_FILL = ex.Color.fromRGB(120, 160, 255, 0.2);
const RELIC_GLOW = ex.Color.fromHex("#5ad65a");
const RELIC_FILL = ex.Color.fromRGB(90, 214, 90, 0.3);
const REGEN = ex.Color.fromHex("#5ad65a");
const REGEN_FILL = ex.Color.fromRGB(90, 214, 90, 0.25);
const BURN = ex.Color.fromHex("#ff8a2a");
const BURN_FILL = ex.Color.fromRGB(255, 120, 30, 0.35);
const MIGHT = ex.Color.fromHex("#ff5a3c");
const MIGHT_FILL = ex.Color.fromRGB(255, 90, 60, 0.25);
const MARK = ex.Color.fromHex("#a04ad0");
const SHIELD = ex.Color.fromHex("#9fe0ff");
// how long a unit blinks when hit, in ms
const FLASH_TIME = 70;
const INVULNERABLE = ex.Color.fromHex("#9a9a9a");

// Draws a health bar centered above the actor, in its local space.
function drawHealthBar(
  ctx: ex.ExcaliburGraphicsContext,
  width: number,
  y: number,
  fraction: number,
  color: ex.Color,
  // on top of health, as a fraction of the maximum
  shield = 0
) {
  const left = -width / 2;
  ctx.drawRectangle(ex.vec(left - 1, y - 1), width + 2, 4, HEALTH_BG);
  ctx.drawRectangle(ex.vec(left, y), width * fraction, 2, color);
  if (shield > 0) {
    const size = Math.min(shield, 1) * width;
    const from = Math.min(width * fraction, width - size);
    ctx.drawRectangle(ex.vec(left + from, y), size, 2, SHIELD);
  }
}

// How long the attack pose shows after an attack, in ms
const ATTACK_POSE_TIME = 250;

// A champion or minion.
export class UnitActor extends ex.Actor {
  private readonly anims: {
    walk: DirectionalAnim;
    idle: DirectionalAnim;
    attack: DirectionalAnim;
  };
  private attackPoseLeft = 0;
  private healthFraction = 1;
  private effects = new Set<Effect["kind"]>();
  private shield = 0;
  private flashLeft = 0;
  private time = 0;
  // 0 to 1 while recalling
  private recall: number | null = null;

  constructor(
    unit: Mobile,
    sprites: UnitSprites,
    private readonly relation: Relation,
    name: string | null = null
  ) {
    super({
      pos: ex.vec(unit.pos.x, unit.pos.y),
      collisionType: ex.CollisionType.PreventCollision,
      z: 10,
    });
    // others' names; you know your own
    const label =
      name && relation !== "self"
        ? new OutlinedText(name, HEALTH_COLORS[relation], 6)
        : null;
    this.anims = {
      walk: cloneDirectionalAnim(sprites.animWalk),
      idle: cloneDirectionalAnim(sprites.animIdle),
      attack: cloneDirectionalAnim(sprites.animAttack),
    };
    if (unit.kind === "minion") {
      this.scale = ex.vec(0.75, 0.75);
    }
    const barWidth = unit.radius > 10 ? 40 : unit.kind === "champion" ? 16 : 12;
    // above the sprite, and big ones' shadows are bigger
    const top = unit.radius > 10 ? -30 : -14;
    // status rings, under the sprite
    this.graphics.onPreDraw = (ctx) => {
      ctx.save();
      ctx.scale(1 / this.scale.x, 1 / this.scale.y);
      const feet = ex.vec(0, 6);
      const { effects } = this;
      if (effects.has("might")) {
        const pulse = 8 + Math.sin(this.time / 200);
        ctx.drawCircle(feet, pulse, MIGHT_FILL, MIGHT, 1);
      }
      if (effects.has("haste")) {
        ctx.drawCircle(feet, 7, ex.Color.Transparent, HASTE, 1);
      }
      if (effects.has("slow")) {
        ctx.drawCircle(feet, 6, SLOW_FILL, SLOW, 1);
      }
      if (effects.has("regen") && !effects.has("might")) {
        ctx.drawCircle(feet, 8, REGEN_FILL, REGEN, 1);
      }
      if (effects.has("burn")) {
        ctx.drawCircle(feet, 6, BURN_FILL, BURN, 1);
      }
      if (effects.has("mark")) {
        const pulse = 9 + Math.sin(this.time / 80) * 2;
        ctx.drawCircle(feet, pulse, ex.Color.Transparent, MARK, 1.5);
      }
      if (this.recall != null) {
        ctx.drawCircle(feet, 10, RECALL_FILL, RECALL, 1);
        ctx.drawCircle(feet, 10 * this.recall, RECALL, ex.Color.Transparent, 0);
      }
      ctx.restore();
    };
    this.graphics.onPostDraw = (ctx) => {
      // drawn in scaled local space, so undo the actor's scale
      ctx.save();
      ctx.scale(1 / this.scale.x, 1 / this.scale.y);
      drawHealthBar(
        ctx,
        barWidth,
        top,
        this.healthFraction,
        HEALTH_COLORS[this.relation],
        this.shield
      );
      label?.draw(ctx, 0, -23);
      const { effects } = this;
      if (effects.has("shield") || effects.has("parry")) {
        const color = effects.has("parry") ? HASTE : SHIELD;
        ctx.drawCircle(ex.vec(0, 0), 11, ex.Color.Transparent, color, 1.5);
      }
      if (effects.has("empowered")) {
        ctx.drawCircle(ex.vec(9, -7), 1.5, HASTE);
      }
      if (effects.has("stun")) {
        // stars going around the head
        for (let i = 0; i < 3; i++) {
          const angle = this.time / 160 + (i * Math.PI * 2) / 3;
          ctx.drawCircle(
            ex.vec(Math.cos(angle) * 7, -9 + Math.sin(angle) * 2),
            1.2,
            HASTE
          );
        }
      }
      ctx.restore();
    };
  }

  // when hit
  flash() {
    this.flashLeft = FLASH_TIME;
  }

  playAttack() {
    this.attackPoseLeft = ATTACK_POSE_TIME;
  }

  sync(unit: Mobile, elapsed: number) {
    this.pos = ex.vec(unit.pos.x, unit.pos.y);
    this.healthFraction = unit.hp / unit.maxHp;
    this.time += elapsed;
    this.effects = new Set(unit.effects.map((e) => e.kind));
    const shield = unit.effects.find((e) => e.kind === "shield");
    this.shield = shield ? shield.amount / unit.maxHp : 0;
    const hidden = this.effects.has("stealth");
    this.graphics.isVisible =
      !(unit.kind === "champion" && unit.dead) &&
      !(hidden && this.relation === "enemy");
    this.flashLeft -= elapsed;
    this.graphics.opacity = hidden ? 0.45 : this.flashLeft > 0 ? 0.55 : 1;
    this.recall =
      unit.kind === "champion" && unit.recallLeft != null
        ? 1 - unit.recallLeft / RECALL_TIME
        : null;
    this.attackPoseLeft -= elapsed;

    const dir = dirOf(unit.facing);
    if (this.attackPoseLeft > 0) {
      this.graphics.use(this.anims.attack[dir]);
    } else if (unit.moving) {
      this.graphics.use(this.anims.walk[dir]);
    } else {
      this.graphics.use(this.anims.idle[dir]);
    }
  }
}

export class StructureActor extends ex.Actor {
  private healthFraction = 1;
  private vulnerable = true;

  constructor(
    structure: Structure,
    private readonly relation: Relation
  ) {
    super({
      pos: ex.vec(structure.pos.x, structure.pos.y),
      collisionType: ex.CollisionType.PreventCollision,
      z: 5,
    });
    this.graphics.use(structureSprite(structure.team, structure.tier));

    if (structure.attack) {
      const rangeIndicator = new ex.Actor({ pos: ex.vec(0, 0) });
      rangeIndicator.graphics.use(
        new ex.Circle({
          radius: structure.attack.range + structure.radius,
          color: ex.Color.Transparent,
          strokeColor: HEALTH_COLORS[relation].clone().darken(0.2),
          lineWidth: 1,
        })
      );
      rangeIndicator.graphics.opacity = 0.5;
      this.addChild(rangeIndicator);
    }

    this.graphics.onPostDraw = (ctx) => {
      drawHealthBar(
        ctx,
        24,
        -22,
        this.healthFraction,
        this.vulnerable ? HEALTH_COLORS[this.relation] : INVULNERABLE
      );
    };
  }

  flash() {
    // too big and hit too often for that
  }

  sync(structure: Structure, vulnerable: boolean) {
    this.healthFraction = structure.hp / structure.maxHp;
    this.vulnerable = vulnerable;
  }
}

const PROJECTILE_COLORS: Record<Team, ex.Color> = {
  blue: ex.Color.fromHex("#bfe3ff"),
  red: ex.Color.fromHex("#ffd0a0"),
};

export class ProjectileActor extends ex.Actor {
  private readonly spin: boolean = false;

  constructor(projectile: Projectile) {
    const homing = projectile.kind === "homing";
    super({
      pos: ex.vec(projectile.pos.x, projectile.pos.y),
      ...(homing && {
        width: 2,
        height: 2,
        color: PROJECTILE_COLORS[projectile.team],
      }),
      collisionType: ex.CollisionType.PreventCollision,
      z: 20,
    });
    if (!homing) {
      const { graphic, scale, spin } = projectileGraphic(projectile.look);
      this.graphics.use(graphic);
      this.scale = ex.vec(scale, scale);
      this.rotation = angleOf(projectile.dir);
      this.spin = spin;
    }
  }

  sync(projectile: Projectile, elapsed: number) {
    this.pos = ex.vec(projectile.pos.x, projectile.pos.y);
    if (this.spin) {
      this.rotation += elapsed / 40;
    }
  }
}

const TRAP = ex.Color.fromHex("#4a4038");
const ZONE_COLORS: Record<Team, ex.Color> = {
  blue: ex.Color.fromHex("#4aa3ff"),
  red: ex.Color.fromHex("#ff6a3a"),
};

const ZONE_LOOKS: Partial<Record<ZoneLook, [number, number, number]>> = {
  ice: [120, 200, 240],
  healing: [90, 214, 90],
  lightning: [250, 220, 90],
};

// An area about to go off, as an outline that fills up, or one that keeps
// doing something.
export class ZoneActor extends ex.Actor {
  private progress = 0;

  constructor(zone: Zone) {
    super({
      pos: ex.vec(zone.pos.x, zone.pos.y),
      collisionType: ex.CollisionType.PreventCollision,
      z: 4,
    });
    const rgb = ZONE_LOOKS[zone.look];
    const color = rgb ? ex.Color.fromRGB(...rgb) : ZONE_COLORS[zone.team];
    const fill = color.clone();
    fill.a = 0.25;
    const center = ex.vec(0, 0);
    this.graphics.onPostDraw = (ctx) => {
      if (zone.look === "trap") {
        // jaws
        ctx.drawCircle(center, 6, ex.Color.Transparent, TRAP, 1.5);
        for (const x of [-4, 0, 4]) {
          ctx.drawLine(ex.vec(x, -3), ex.vec(x, 3), TRAP, 1);
        }
        return;
      }
      if (zone.look === "spin") {
        return;
      }
      ctx.drawCircle(center, zone.radius, ex.Color.Transparent, color, 1);
      const size = zone.repeat ? 1 : this.progress;
      ctx.drawCircle(
        center,
        zone.radius * size,
        fill,
        ex.Color.Transparent,
        0
      );
    };
  }

  sync(zone: Zone, tick: number) {
    this.pos = ex.vec(zone.pos.x, zone.pos.y);
    this.progress = Math.min(
      1,
      (tick - zone.createdTick) / (zone.detonateTick - zone.createdTick)
    );
  }

  // keeps onPostDraw running even though there's no graphic to show
  override onInitialize() {
    this.graphics.use(
      new ex.Circle({ radius: 1, color: ex.Color.Transparent })
    );
  }
}

// A medipack that heals whoever picks it up, bobbing over a glow.
export class RelicActor extends ex.Actor {
  constructor(private readonly relic: Relic) {
    super({
      pos: ex.vec(relic.pos.x, relic.pos.y),
      collisionType: ex.CollisionType.PreventCollision,
      z: 6,
    });
    this.graphics.use(relicSprite());
    this.graphics.onPreDraw = (ctx) => {
      ctx.drawCircle(ex.vec(0, 2), 9, RELIC_FILL, RELIC_GLOW, 1);
    };
  }

  sync(tick: number) {
    this.graphics.isVisible = tick >= this.relic.readyTick;
    this.graphics.offset = ex.vec(0, Math.sin(tick / 15) * 1.5);
  }
}

// A quick flash where something exploded.
export class ExplosionActor extends ex.Actor {
  private life = 0;

  constructor(
    pos: { x: number; y: number },
    private readonly radius: number,
    team: Team
  ) {
    super({
      pos: ex.vec(pos.x, pos.y),
      collisionType: ex.CollisionType.PreventCollision,
      z: 30,
    });
    const color = ZONE_COLORS[team].clone();
    this.graphics.use(
      new ex.Circle({ radius, color, strokeColor: ex.Color.White })
    );
  }

  override onPreUpdate(_engine: ex.Engine, elapsed: number) {
    this.life += elapsed;
    const t = this.life / 400;
    this.graphics.opacity = Math.max(0, 0.8 * (1 - t));
    this.scale = ex.vec(1 + t * 0.3, 1 + t * 0.3);
    if (t >= 1) {
      this.kill();
    }
  }
}

// Text that shows on any background. Centered.
class OutlinedText {
  private readonly outline: ex.Text;
  private readonly fill: ex.Text;

  constructor(text: string, color: ex.Color, size: number) {
    const layer = (
      style: ex.FontOptions & ex.GraphicOptions & ex.RasterOptions
    ) =>
      new ex.Text({
        text,
        font: new ex.Font({
          size,
          unit: ex.FontUnit.Px,
          bold: true,
          textAlign: ex.TextAlign.Center,
          quality: 4,
          // the same for both layers, so that they line up
          padding: 3,
          ...style,
        }),
      });
    this.outline = layer({
      color: ex.Color.Black,
      strokeColor: ex.Color.Black,
      lineWidth: 1.5,
    });
    this.fill = layer({ color });
  }

  // a font's own outline covers its fill, so the fill goes on top
  draw(ctx: ex.ExcaliburGraphicsContext, x: number, y: number) {
    this.outline.draw(ctx, x, y);
    this.fill.draw(ctx, x, y);
  }
}

const EMOTE_LIFE = 2500; // ms

// A bubble over a champion's head.
export class EmoteActor extends ex.Actor {
  private life = 0;

  constructor(emote: Emote) {
    super({
      pos: ex.vec(0, -26),
      collisionType: ex.CollisionType.PreventCollision,
      z: 30,
    });
    this.graphics.use(emoteImages[emote].toSprite());
  }

  override onPreUpdate(_engine: ex.Engine, elapsed: number) {
    this.life += elapsed;
    // pops up
    const size = Math.min(1, this.life / 120);
    this.scale = ex.vec(size, size);
    if (this.life >= EMOTE_LIFE) {
      this.kill();
    }
  }
}

const PING_LIFE = 2600; // ms
const PING = ex.Color.fromHex("#ffd84a");

// Rings around a spot a teammate pointed out.
export class PingActor extends ex.Actor {
  private life = 0;

  constructor(pos: { x: number; y: number }) {
    super({
      pos: ex.vec(pos.x, pos.y),
      collisionType: ex.CollisionType.PreventCollision,
      z: 38,
    });
    this.graphics.forceOnScreen = true;
    this.graphics.onPostDraw = (ctx) => {
      ctx.opacity = Math.min(1, (PING_LIFE - this.life) / 400);
      const center = ex.vec(0, 0);
      const ring = 4 + ((this.life / 28) % 22);
      ctx.drawCircle(center, ring, ex.Color.Transparent, PING, 1.5);
      ctx.drawCircle(center, 3, PING, ex.Color.Black, 1);
    };
  }

  override onPreUpdate(_engine: ex.Engine, elapsed: number) {
    this.life += elapsed;
    if (this.life >= PING_LIFE) {
      this.kill();
    }
  }
}

// in ms
const FLOATING_TEXT_LIFE = 1000;

// Text that drifts up and fades, like "+21" gold.
export class FloatingText extends ex.Actor {
  private life = 0;

  constructor(
    pos: { x: number; y: number },
    text: string,
    color: ex.Color,
    size = 8
  ) {
    super({
      pos: ex.vec(pos.x, pos.y - 10),
      collisionType: ex.CollisionType.PreventCollision,
      z: 40,
    });
    const label = new OutlinedText(text, color, size);
    this.graphics.forceOnScreen = true;
    this.graphics.onPostDraw = (ctx) => {
      ctx.opacity = Math.min(1, 2 - (2 * this.life) / FLOATING_TEXT_LIFE);
      label.draw(ctx, 0, 0);
    };
  }

  override onPreUpdate(_engine: ex.Engine, elapsed: number) {
    this.life += elapsed;
    this.pos = this.pos.add(ex.vec(0, (-12 * elapsed) / 1000));
    if (this.life >= FLOATING_TEXT_LIFE) {
      this.kill();
    }
  }
}
