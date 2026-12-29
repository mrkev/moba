import * as ex from "excalibur";
import { ProjectileLook, SwingLook, ZoneLook } from "../sim/types";
import { Vec } from "../sim/vec";

// Effect sprite sheets: one row of frames each.
const SHEETS = {
  Rock: [16, 16, 4],
  Arrow: [13, 5, 1],
  BigKunai: [35, 9, 1],
  Shuriken: [16, 16, 2],
  Fireball: [16, 16, 4],
  Slash: [32, 32, 4],
  SlashCurved: [32, 32, 4],
  SlashDoubleCurved: [32, 32, 4],
  Cut: [32, 32, 5],
  CircularSlash: [32, 32, 4],
  Smoke: [32, 32, 6],
  Flame: [32, 32, 5],
  RockBurst: [30, 30, 14],
  Thunder: [20, 28, 8],
  Ice: [32, 32, 10],
  Shield: [24, 26, 6],
  ShieldYellow: [24, 26, 6],
  Spark: [32, 32, 6],
  AuraPurple: [32, 32, 4],
} as const satisfies Record<string, readonly [number, number, number]>;

type Sheet = keyof typeof SHEETS;

const sheetImages = Object.fromEntries(
  Object.keys(SHEETS).map((name) => [
    name,
    new ex.ImageSource(`assets/rift/FX/${name}.png`),
  ])
) as Record<Sheet, ex.ImageSource>;

export const fxImages = Object.values(sheetImages);

function animation(
  sheet: Sheet,
  frameMs: number,
  loop: boolean,
  firstFrame = 0
): ex.Animation {
  const [spriteWidth, spriteHeight, columns] = SHEETS[sheet];
  const sprites = ex.SpriteSheet.fromImageSource({
    image: sheetImages[sheet],
    grid: { rows: 1, columns, spriteWidth, spriteHeight },
  });
  return ex.Animation.fromSpriteSheet(
    sprites,
    Array.from({ length: columns - firstFrame }, (_, i) => i + firstFrame),
    frameMs,
    loop ? ex.AnimationStrategy.Loop : ex.AnimationStrategy.End
  );
}

export function angleOf(dir: Vec): number {
  return Math.atan2(dir.y, dir.x);
}

const PROJECTILES: Record<
  ProjectileLook,
  { sheet: Sheet; scale: number; spin?: boolean }
> = {
  rock: { sheet: "Rock", scale: 0.6 },
  arrow: { sheet: "Arrow", scale: 1 },
  greatArrow: { sheet: "BigKunai", scale: 1.2 },
  shuriken: { sheet: "Shuriken", scale: 0.75, spin: true },
  fireball: { sheet: "Fireball", scale: 1 },
};

export function projectileGraphic(look: ProjectileLook) {
  const { sheet, scale, spin } = PROJECTILES[look];
  return { graphic: animation(sheet, 60, true), scale, spin: spin ?? false };
}

// Plays an effect once, then goes away.
export class FxActor extends ex.Actor {
  private left: number;

  constructor(
    sheet: Sheet,
    pos: Vec,
    options: {
      size?: number; // px, for the frame's width
      rotation?: number;
      frameMs?: number;
      z?: number;
      firstFrame?: number;
      opacity?: number;
    } = {}
  ) {
    const {
      size = 32,
      rotation = 0,
      frameMs = 60,
      z = 25,
      firstFrame = 0,
      opacity = 1,
    } = options;
    const scale = size / SHEETS[sheet][0];
    super({
      pos: ex.vec(pos.x, pos.y),
      rotation,
      scale: ex.vec(scale, scale),
      collisionType: ex.CollisionType.PreventCollision,
      z,
    });
    this.graphics.use(animation(sheet, frameMs, false, firstFrame));
    this.graphics.opacity = opacity;
    this.left = frameMs * (SHEETS[sheet][2] - firstFrame);
  }

  override onPreUpdate(_engine: ex.Engine, elapsed: number) {
    this.left -= elapsed;
    if (this.left <= 0) {
      this.kill();
    }
  }
}

const SWINGS: Record<SwingLook, Sheet> = {
  club: "SlashCurved",
  bash: "ShieldYellow",
  slash: "SlashDoubleCurved",
  execute: "Cut",
  palm: "Flame",
  kick: "SlashCurved",
};

export function swingFx(
  look: SwingLook,
  pos: Vec,
  dir: Vec,
  reach: number
): ex.Actor[] {
  const at = (d: number) => ({ x: pos.x + dir.x * d, y: pos.y + dir.y * d });
  const rotation = look === "bash" ? angleOf(dir) + Math.PI / 2 : angleOf(dir);
  const size = Math.max(28, reach * 1.2);
  const actors: ex.Actor[] = [
    new FxActor(SWINGS[look], at(6 + reach / 2), { size, rotation }),
  ];
  if (look === "execute") {
    actors.push(
      new FxActor("SlashDoubleCurved", at(6 + reach / 2), {
        size: size * 1.2,
        rotation,
        frameMs: 80,
      })
    );
  }
  return actors;
}

// spread over a circle, for looks only
function somewhereIn(pos: Vec, radius: number): Vec {
  const angle = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random()) * radius;
  return { x: pos.x + Math.cos(angle) * r, y: pos.y + Math.sin(angle) * r };
}

export function blastFx(look: ZoneLook, pos: Vec, radius: number): ex.Actor[] {
  const scattered = (sheet: Sheet, count: number, size: number, up = 0) =>
    Array.from({ length: count }, () => {
      const at = somewhereIn(pos, radius * 0.8);
      return new FxActor(sheet, { x: at.x, y: at.y - up }, { size });
    });
  switch (look) {
    case "meteor":
      return [
        new FxActor("RockBurst", pos, { size: radius * 2.6, firstFrame: 7 }),
        ...scattered("Flame", 4, 24),
      ];
    case "slam":
      return [
        new FxActor("RockBurst", pos, { size: radius * 2, firstFrame: 8 }),
        ...scattered("Smoke", 5, 22),
      ];
    case "trap":
      return [new FxActor("Cut", pos, { size: 30, frameMs: 90 })];
    case "ice":
      return scattered("Ice", 2, 26, 6);
    case "lightning":
      return scattered("Thunder", 3, 24, 12);
    case "healing":
      return scattered("Spark", 2, 16);
    case "spin":
      return [new FxActor("CircularSlash", pos, { size: radius * 2.3 })];
    case "mark":
      return [
        new FxActor("AuraPurple", pos, { size: 48, frameMs: 90 }),
        new FxActor("Slash", pos, { size: 40 }),
      ];
  }
}

// Snow drifting over whatever the camera shows.
export class Snowfall extends ex.Actor {
  private time = 0;
  private readonly flakes = Array.from({ length: 70 }, () => ({
    x: Math.random(),
    y: Math.random(),
    speed: 10 + Math.random() * 14,
    size: Math.random() < 0.3 ? 1 : 0.6,
    phase: Math.random() * 6,
  }));

  constructor() {
    super({
      pos: ex.vec(0, 0),
      anchor: ex.vec(0, 0),
      collisionType: ex.CollisionType.PreventCollision,
      z: 35,
    });
    this.graphics.forceOnScreen = true;
    this.graphics.onPostDraw = (ctx) => {
      const view = this.scene?.camera.viewport;
      if (!view) {
        return;
      }
      const t = this.time / 1000;
      for (const { x, y, speed, size, phase } of this.flakes) {
        // wraps around the view, but stays put in the world as it moves
        const wrap = (n: number, from: number, length: number) =>
          from + ((((n - from) % length) + length) % length);
        const px = x * view.width + Math.sin(t * 0.7 + phase) * 6 - t * 5;
        const py = y * view.height + t * speed;
        ctx.drawCircle(
          ex.vec(
            wrap(px, view.left, view.width),
            wrap(py, view.top, view.height)
          ),
          size,
          SNOW
        );
      }
    };
  }

  override onPreUpdate(_engine: ex.Engine, elapsed: number) {
    this.time += elapsed;
  }
}

// a little blue, to show on the snow too
const SNOW = ex.Color.fromRGB(200, 222, 240, 0.9);
