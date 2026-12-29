import { ItemStats } from "./items";
import {
  addEffect,
  applyHit,
  enemiesWhere,
  heal,
} from "./combat";
import { seconds } from "./constants";
import { MapData } from "./mapData";
import { stopMoving } from "./movement";
import { navGrid } from "./navGrid";
import {
  AbilitySlot,
  Champion,
  ChampionName,
  Dash,
  GameState,
  Hit,
  SimEvent,
  Skillshot,
  SwingLook,
  Zone,
} from "./types";
import { add, distance, normalize, scale, sub, Vec } from "./vec";
import { newId } from "./world";

export type Targeting = "direction" | "point" | "self";

export interface CastContext {
  state: GameState;
  map: MapData;
  champ: Champion;
  rank: number; // 1-based
  // normalized direction for "direction" abilities, a point within range for
  // "point" ones
  target: Vec;
  events: SimEvent[];
}

// When a bot uses an ability:
// - hit: at an enemy champion within reach
// - buff: while fighting one
// - sustain: when hurt
// - chase: to get to an enemy champion, or away when in trouble
// - escape: only to get away
export type BotUse = "hit" | "buff" | "sustain" | "chase" | "escape";

export interface AbilityDef {
  name: string;
  description: string;
  maxRank: number;
  // stats that make it stronger, the most important first
  scaling?: (keyof ItemStats)[];
  // per rank
  cooldown: number[]; // seconds
  manaCost: number[];
  targeting: Targeting;
  // how far it reaches, in px
  range: number;
  // size of the area it hits, 0 when it hits nothing
  radius: number;
  // moves the champion; without a cursor it goes where they're walking
  dash?: boolean;
  bot: BotUse;
  // for bots, when they shouldn't use the full range
  botRange?: number;
  // returns false when there was nothing to cast it on, which costs nothing
  cast(ctx: CastContext): boolean | void;
}

export type Kit = Record<AbilitySlot, AbilityDef>;

const byRank = (values: number[], rank: number) => values[rank - 1];
// from the first rank to the last, evenly
const ranks = (first: number, last: number, count = 5) =>
  Array.from(
    { length: count },
    (_, i) => first + ((last - first) * i) / (count - 1)
  );
const same = (value: number, count = 5) => ranks(value, value, count);

const basic = { maxRank: 5 };
const ultimate = {
  maxRank: 3,
  cooldown: [80, 65, 50],
  manaCost: same(100, 3),
};

const attackDamage = (champ: Champion) => champ.attack?.damage ?? 0;

// Building blocks

function shoot(
  { state, champ, target }: CastContext,
  shot: Pick<Skillshot, "hit" | "look" | "radius" | "speed"> & {
    range: number;
    pierce?: Skillshot["pierce"];
    dir?: Vec;
  }
) {
  const { range, pierce = "none", dir = target, ...rest } = shot;
  state.projectiles.push({
    kind: "skillshot",
    id: newId(state),
    team: champ.team,
    sourceId: champ.id,
    pos: { ...champ.pos },
    dir,
    distanceLeft: range,
    pierce,
    hitIds: [],
    ...rest,
  });
}

function zone(
  { state, champ, target }: CastContext,
  options: Pick<Zone, "radius" | "look"> & {
    delay: number; // seconds
  } & Partial<Pick<Zone, "hit" | "heal" | "repeat" | "follow" | "trapFrom">>
) {
  const { delay, ...rest } = options;
  state.zones.push({
    id: newId(state),
    team: champ.team,
    sourceId: champ.id,
    pos: { ...target },
    hit: { damage: 0 },
    heal: 0,
    repeat: null,
    follow: false,
    trapFrom: null,
    createdTick: state.tick,
    detonateTick: state.tick + seconds(delay),
    ...rest,
  });
}

// again every half second, for this long
const everyHalfSecond = (duration: number) => ({
  interval: seconds(0.5),
  left: Math.round(duration / 0.5) - 1,
});

// Hits everyone right in front, up to `reach` from the champion's edge.
function swing(
  { state, champ, target, events }: CastContext,
  reach: number,
  look: SwingLook,
  hit: Hit
) {
  const targets = enemiesWhere(state, champ.team, (u) => {
    const to = sub(u.pos, champ.pos);
    const dir = normalize(to);
    return (
      distance(u.pos, champ.pos) <= reach + champ.radius + u.radius &&
      dir.x * target.x + dir.y * target.y > 0.3
    );
  });
  for (const unit of targets) {
    applyHit(state, champ, unit, hit, champ.pos, events);
  }
  events.push({
    type: "swing",
    sourceId: champ.id,
    pos: { ...champ.pos },
    dir: { ...target },
    reach,
    look,
  });
}

function dash(
  { champ, target }: CastContext,
  options: { speed?: number } & Partial<Pick<Dash, "hit" | "stopAtChampion">> = {}
) {
  stopMoving(champ);
  champ.order = { type: "idle" };
  champ.dash = {
    to: { ...target },
    speed: 300,
    forced: false,
    hit: null,
    hitIds: [],
    stopAtChampion: false,
    ...options,
  };
}

// Straight to a point, over walls, or as close to it as there's room.
function blink({ state, map, champ, events }: CastContext, to: Vec) {
  const grid = navGrid(state, map);
  const from = { ...champ.pos };
  for (let left = 10; left > 0; left--) {
    const spot = add(from, scale(sub(to, from), left / 10));
    if (!grid.isBlocked(spot, champ.radius)) {
      champ.pos = spot;
      break;
    }
  }
  stopMoving(champ);
  champ.order = { type: "idle" };
  events.push({ type: "blink", unitId: champ.id, from, to: { ...champ.pos } });
}

// the enemy closest to a point, champions first
function enemyNear({ state, champ }: CastContext, pos: Vec, within: number) {
  const near = enemiesWhere(
    state,
    champ.team,
    (u) => distance(u.pos, pos) <= within + u.radius
  ).sort((a, b) => distance(a.pos, pos) - distance(b.pos, pos));
  return near.find((u) => u.kind === "champion") ?? near[0] ?? null;
}

const CAVEGIRL: Kit = {
  q: {
    ...basic,
    name: "Rock Throw",
    description: "Hurl a rock that damages and slows the first enemy hit.",
    cooldown: ranks(7, 5),
    manaCost: ranks(40, 60),
    scaling: ["abilityPower"],
    targeting: "direction",
    range: 160,
    radius: 4,
    bot: "hit",
    cast(ctx) {
      shoot(ctx, {
        range: 160,
        speed: 180,
        radius: 4,
        look: "rock",
        hit: {
          damage:
            byRank(ranks(70, 230), ctx.rank) + 0.8 * ctx.champ.abilityPower,
          slow: { amount: 0.3, duration: seconds(1.5) },
        },
      });
    },
  },
  w: {
    ...basic,
    name: "War Cry",
    description: "Move faster and attack faster for a few seconds.",
    cooldown: ranks(16, 12),
    manaCost: same(50),
    targeting: "self",
    range: 0,
    radius: 0,
    bot: "buff",
    cast({ state, champ, rank }) {
      addEffect(champ, {
        kind: "haste",
        moveSpeed: 0.3,
        attackSpeed: byRank([0.2, 0.3, 0.4, 0.5, 0.6], rank),
        until: state.tick + seconds(4),
      });
    },
  },
  e: {
    ...basic,
    name: "Leap",
    description: "Dash a short distance.",
    cooldown: ranks(14, 10),
    manaCost: same(60),
    targeting: "point",
    range: 64,
    radius: 0,
    dash: true,
    bot: "escape",
    cast(ctx) {
      dash(ctx);
    },
  },
  r: {
    ...ultimate,
    name: "Meteor",
    description:
      "Call down a meteor that lands after a second, " +
      "hitting every enemy in the area.",
    scaling: ["abilityPower"],
    targeting: "point",
    range: 140,
    radius: 32,
    bot: "hit",
    cast(ctx) {
      zone(ctx, {
        delay: 1,
        radius: 32,
        look: "meteor",
        hit: {
          damage: byRank([200, 320, 440], ctx.rank) + ctx.champ.abilityPower,
        },
      });
    },
  },
};

const CAVEMAN: Kit = {
  q: {
    ...basic,
    name: "Club Smash",
    description: "Swing a club at everyone in front, stunning them briefly.",
    cooldown: ranks(9, 7),
    manaCost: ranks(45, 65),
    scaling: ["attackDamage"],
    targeting: "direction",
    range: 34,
    radius: 14,
    bot: "hit",
    cast(ctx) {
      swing(ctx, 28, "club", {
        damage:
          byRank(ranks(60, 200), ctx.rank) + 0.5 * attackDamage(ctx.champ),
        stun: seconds(0.75),
      });
    },
  },
  w: {
    ...basic,
    name: "Snack",
    description: "Eat some meat. Heals right away, and a bit more after.",
    cooldown: ranks(20, 14),
    manaCost: same(60),
    scaling: ["abilityPower", "maxHp"],
    targeting: "self",
    range: 0,
    radius: 0,
    bot: "sustain",
    cast({ state, champ, rank, events }) {
      const amount =
        byRank(ranks(60, 180), rank) + 0.06 * champ.maxHp + champ.abilityPower;
      heal(champ, amount / 2, events);
      addEffect(champ, {
        kind: "regen",
        perSecond: amount / 2 / 4,
        until: state.tick + seconds(4),
      });
    },
  },
  e: {
    ...basic,
    name: "Stampede",
    description: "Charge ahead, knocking enemies out of the way.",
    cooldown: ranks(15, 11),
    manaCost: same(60),
    scaling: ["attackDamage"],
    targeting: "point",
    range: 80,
    radius: 10,
    dash: true,
    bot: "chase",
    cast(ctx) {
      dash(ctx, {
        speed: 220,
        hit: {
          damage:
            byRank(ranks(50, 170), ctx.rank) + 0.3 * attackDamage(ctx.champ),
          knock: 26,
        },
      });
    },
  },
  r: {
    ...ultimate,
    name: "Ground Slam",
    description: "Jump on the ground, stunning everyone around for a second.",
    scaling: ["attackDamage"],
    targeting: "self",
    range: 48,
    radius: 48,
    bot: "hit",
    botRange: 38,
    cast(ctx) {
      zone(ctx, {
        delay: 0.4,
        radius: 48,
        look: "slam",
        follow: true,
        hit: {
          damage:
            byRank([170, 280, 390], ctx.rank) + 0.7 * attackDamage(ctx.champ),
          stun: seconds(1),
        },
      });
    },
  },
};

const HUNTER: Kit = {
  q: {
    ...basic,
    name: "Piercing Arrow",
    description: "An arrow that goes through everyone in its way.",
    cooldown: ranks(8, 6),
    manaCost: ranks(45, 65),
    scaling: ["attackDamage"],
    targeting: "direction",
    range: 200,
    radius: 5,
    bot: "hit",
    botRange: 170,
    cast(ctx) {
      shoot(ctx, {
        range: 200,
        speed: 260,
        radius: 5,
        pierce: "all",
        look: "arrow",
        hit: {
          damage:
            byRank(ranks(45, 165), ctx.rank) + 0.6 * attackDamage(ctx.champ),
        },
      });
    },
  },
  w: {
    ...basic,
    name: "Bear Trap",
    description:
      "Hide a trap that holds the first enemy champion to step on it. " +
      "Up to three at a time.",
    cooldown: ranks(14, 10),
    manaCost: same(50),
    scaling: ["abilityPower"],
    targeting: "point",
    range: 90,
    radius: 10,
    bot: "hit",
    cast(ctx) {
      const { state, champ, rank } = ctx;
      const traps = state.zones.filter(
        (z) => z.trapFrom != null && z.sourceId === champ.id
      );
      if (traps.length >= 3) {
        state.zones = state.zones.filter((z) => z !== traps[0]);
      }
      zone(ctx, {
        delay: 60,
        radius: 10,
        look: "trap",
        trapFrom: state.tick + seconds(0.6),
        hit: {
          damage: byRank(ranks(60, 220), rank) + 0.5 * champ.abilityPower,
          stun: seconds(1.25),
        },
      });
    },
  },
  e: {
    ...basic,
    name: "Tumble",
    description: "Roll a short distance. The next attack hits harder.",
    cooldown: ranks(9, 5),
    manaCost: same(40),
    scaling: ["attackDamage"],
    targeting: "point",
    range: 46,
    radius: 0,
    dash: true,
    bot: "escape",
    cast(ctx) {
      const { state, champ, rank } = ctx;
      dash(ctx);
      champ.attackCooldown = 0;
      addEffect(champ, {
        kind: "empowered",
        damage: byRank(ranks(20, 60), rank) + 0.4 * attackDamage(champ),
        until: state.tick + seconds(4),
      });
    },
  },
  r: {
    ...ultimate,
    name: "Arrow of the North",
    description:
      "An arrow that crosses the whole map and stuns the first champion hit.",
    scaling: ["attackDamage"],
    targeting: "direction",
    range: 1400,
    radius: 9,
    bot: "hit",
    botRange: 220,
    cast(ctx) {
      shoot(ctx, {
        range: 1400,
        speed: 300,
        radius: 9,
        pierce: "minions",
        look: "greatArrow",
        hit: {
          damage:
            byRank([170, 280, 390], ctx.rank) + 0.7 * attackDamage(ctx.champ),
          stun: seconds(1.25),
        },
      });
    },
  },
};

const KNIGHT: Kit = {
  q: {
    ...basic,
    name: "Shield Bash",
    description: "Slam the shield into whoever is in front, stunning them.",
    cooldown: ranks(10, 7),
    manaCost: ranks(40, 60),
    targeting: "direction",
    range: 28,
    radius: 12,
    bot: "hit",
    cast(ctx) {
      swing(ctx, 22, "bash", {
        damage: byRank(ranks(60, 200), ctx.rank) + 0.8 * ctx.champ.armor,
        stun: seconds(0.9),
      });
    },
  },
  w: {
    ...basic,
    name: "Bulwark",
    description: "A shield that takes damage in your place for 3 seconds.",
    cooldown: ranks(16, 12),
    manaCost: same(60),
    scaling: ["maxHp"],
    targeting: "self",
    range: 0,
    radius: 0,
    bot: "buff",
    cast({ state, champ, rank }) {
      addEffect(champ, {
        kind: "shield",
        amount: byRank(ranks(90, 270), rank) + 0.08 * champ.maxHp,
        until: state.tick + seconds(3),
      });
    },
  },
  e: {
    ...basic,
    name: "Charge",
    description: "Rush ahead until you hit a champion, slowing them.",
    cooldown: ranks(15, 11),
    manaCost: same(60),
    scaling: ["attackDamage"],
    targeting: "point",
    range: 100,
    radius: 8,
    dash: true,
    bot: "chase",
    cast(ctx) {
      dash(ctx, {
        speed: 260,
        stopAtChampion: true,
        hit: {
          damage:
            byRank(ranks(50, 170), ctx.rank) + 0.4 * attackDamage(ctx.champ),
          slow: { amount: 0.4, duration: seconds(1.5) },
        },
      });
    },
  },
  r: {
    ...ultimate,
    name: "Whirlwind",
    description: "Spin for 3 seconds, hitting everyone around you.",
    scaling: ["attackDamage"],
    targeting: "self",
    range: 34,
    radius: 34,
    bot: "hit",
    cast(ctx) {
      zone(ctx, {
        delay: 0.1,
        radius: 34,
        look: "spin",
        follow: true,
        repeat: everyHalfSecond(3),
        hit: {
          damage:
            byRank([50, 85, 120], ctx.rank) + 0.3 * attackDamage(ctx.champ),
        },
      });
    },
  },
};

const SAMURAI: Kit = {
  q: {
    ...basic,
    name: "Long Cut",
    description: "A sweeping cut with more reach than any attack.",
    cooldown: ranks(7, 5),
    manaCost: ranks(35, 55),
    scaling: ["attackDamage"],
    targeting: "direction",
    range: 46,
    radius: 14,
    bot: "hit",
    cast(ctx) {
      swing(ctx, 42, "slash", {
        damage:
          byRank(ranks(40, 160), ctx.rank) + 0.8 * attackDamage(ctx.champ),
      });
    },
  },
  w: {
    ...basic,
    name: "Parry",
    description:
      "For a second, block the next hit. If its source is close, stun them.",
    cooldown: ranks(16, 10),
    manaCost: same(40),
    targeting: "self",
    range: 0,
    radius: 0,
    bot: "buff",
    cast({ state, champ, rank }) {
      addEffect(champ, {
        kind: "parry",
        stun: seconds(byRank(ranks(0.8, 1.2), rank)),
        until: state.tick + seconds(1),
      });
    },
  },
  e: {
    ...basic,
    name: "Passing Blade",
    description: "Dash through enemies, cutting each of them.",
    cooldown: ranks(13, 9),
    manaCost: same(50),
    scaling: ["attackDamage"],
    targeting: "point",
    range: 78,
    radius: 8,
    dash: true,
    bot: "chase",
    cast(ctx) {
      dash(ctx, {
        speed: 340,
        hit: {
          damage:
            byRank(ranks(50, 170), ctx.rank) + 0.5 * attackDamage(ctx.champ),
        },
      });
    },
  },
  r: {
    ...ultimate,
    name: "Final Cut",
    description:
      "One heavy strike. Double damage to enemies below 35% health.",
    scaling: ["attackDamage"],
    targeting: "direction",
    range: 38,
    radius: 12,
    bot: "hit",
    cast(ctx) {
      swing(ctx, 32, "execute", {
        damage:
          byRank([140, 230, 320], ctx.rank) + 0.9 * attackDamage(ctx.champ),
        execute: 0.35,
      });
    },
  },
};

const NINJA: Kit = {
  q: {
    ...basic,
    name: "Shuriken",
    description: "Throw three shuriken in a fan.",
    cooldown: ranks(7, 5),
    manaCost: ranks(40, 60),
    scaling: ["attackDamage"],
    targeting: "direction",
    range: 120,
    radius: 5,
    bot: "hit",
    cast(ctx) {
      const { target, champ, rank } = ctx;
      for (const side of [-0.22, 0, 0.22]) {
        shoot(ctx, {
          range: 120,
          speed: 230,
          radius: 5,
          look: "shuriken",
          dir: normalize({
            x: target.x - target.y * side,
            y: target.y + target.x * side,
          }),
          hit: {
            damage: byRank(ranks(45, 125), rank) + 0.45 * attackDamage(champ),
          },
        });
      }
    },
  },
  w: {
    ...basic,
    name: "Smoke Bomb",
    description:
      "Vanish and move faster. Attacking or casting makes you visible again.",
    cooldown: ranks(18, 14),
    manaCost: same(60),
    targeting: "self",
    range: 0,
    radius: 0,
    bot: "escape",
    cast({ state, champ, rank, events }) {
      const until = state.tick + seconds(byRank(ranks(1.5, 2.5), rank));
      addEffect(champ, { kind: "stealth", until });
      addEffect(champ, {
        kind: "haste",
        moveSpeed: 0.25,
        attackSpeed: 0,
        until,
      });
      events.push({
        type: "blink",
        unitId: champ.id,
        from: { ...champ.pos },
        to: { ...champ.pos },
      });
    },
  },
  e: {
    ...basic,
    name: "Shadow Step",
    description:
      "Blink to a spot, or behind an enemy who's there. " +
      "The next attack hits harder.",
    cooldown: ranks(13, 9),
    manaCost: same(50),
    scaling: ["attackDamage"],
    targeting: "point",
    range: 90,
    radius: 0,
    dash: true,
    bot: "chase",
    cast(ctx) {
      const { state, champ, target, rank } = ctx;
      const enemy = enemyNear(ctx, target, 16);
      const behind =
        enemy &&
        add(
          enemy.pos,
          scale(
            normalize(sub(enemy.pos, champ.pos)),
            enemy.radius + champ.radius + 4
          )
        );
      blink(ctx, behind ?? target);
      if (enemy) {
        champ.facing = normalize(sub(enemy.pos, champ.pos));
        champ.order = { type: "attack", targetId: enemy.id };
      }
      champ.attackCooldown = 0;
      addEffect(champ, {
        kind: "empowered",
        damage: byRank(ranks(25, 85), rank) + 0.3 * attackDamage(champ),
        until: state.tick + seconds(4),
      });
    },
  },
  r: {
    ...ultimate,
    name: "Death Mark",
    description:
      "Mark a champion for 3 seconds. Then the mark goes off, harder the " +
      "more you hurt them in the meantime.",
    scaling: ["attackDamage"],
    targeting: "point",
    range: 80,
    radius: 20,
    bot: "hit",
    cast(ctx) {
      const { state, champ, target, rank } = ctx;
      const enemy = enemyNear(ctx, target, 24);
      if (enemy?.kind !== "champion") {
        return false;
      }
      addEffect(enemy, {
        kind: "mark",
        damage:
          byRank([120, 200, 280], rank) + 0.7 * attackDamage(champ),
        stored: 0,
        sourceId: champ.id,
        until: state.tick + seconds(3),
      });
    },
  },
};

const SORCERER: Kit = {
  q: {
    ...basic,
    name: "Fireball",
    description: "Damages the first enemy hit and sets them on fire.",
    cooldown: ranks(6, 4),
    manaCost: ranks(45, 75),
    scaling: ["abilityPower"],
    targeting: "direction",
    range: 170,
    radius: 6,
    bot: "hit",
    cast(ctx) {
      const { champ, rank } = ctx;
      shoot(ctx, {
        range: 170,
        speed: 200,
        radius: 6,
        look: "fireball",
        hit: {
          damage: byRank(ranks(65, 225), rank) + 0.65 * champ.abilityPower,
          burn: {
            perSecond: byRank(ranks(10, 30), rank) + 0.08 * champ.abilityPower,
            duration: seconds(3),
          },
        },
      });
    },
  },
  w: {
    ...basic,
    name: "Frozen Ground",
    description: "Ice that hurts and slows everyone on it for 4 seconds.",
    cooldown: ranks(15, 11),
    manaCost: ranks(60, 80),
    scaling: ["abilityPower"],
    targeting: "point",
    range: 120,
    radius: 28,
    bot: "hit",
    cast(ctx) {
      zone(ctx, {
        delay: 0.4,
        radius: 28,
        look: "ice",
        repeat: everyHalfSecond(4),
        hit: {
          damage:
            byRank(ranks(12, 40), ctx.rank) + 0.1 * ctx.champ.abilityPower,
          slow: { amount: 0.4, duration: seconds(0.7) },
        },
      });
    },
  },
  e: {
    ...basic,
    name: "Teleport",
    description: "Appear somewhere else right away.",
    cooldown: ranks(18, 12),
    manaCost: same(70),
    targeting: "point",
    range: 90,
    radius: 0,
    dash: true,
    bot: "escape",
    cast(ctx) {
      blink(ctx, ctx.target);
    },
  },
  r: {
    ...ultimate,
    name: "Lightning Storm",
    description: "Lightning strikes an area again and again for 3 seconds.",
    scaling: ["abilityPower"],
    targeting: "point",
    range: 140,
    radius: 42,
    bot: "hit",
    cast(ctx) {
      zone(ctx, {
        delay: 0.6,
        radius: 42,
        look: "lightning",
        repeat: everyHalfSecond(3),
        hit: {
          damage:
            byRank([65, 105, 145], ctx.rank) + 0.3 * ctx.champ.abilityPower,
        },
      });
    },
  },
};

const MONK: Kit = {
  q: {
    ...basic,
    name: "Palm Strike",
    description: "A strike that slows whoever is in front.",
    cooldown: ranks(7, 5),
    manaCost: ranks(35, 55),
    scaling: ["attackDamage"],
    targeting: "direction",
    range: 32,
    radius: 12,
    bot: "hit",
    cast(ctx) {
      swing(ctx, 26, "palm", {
        damage:
          byRank(ranks(60, 200), ctx.rank) + 0.6 * attackDamage(ctx.champ),
        slow: { amount: 0.35, duration: seconds(1.5) },
      });
    },
  },
  w: {
    ...basic,
    name: "Meditation",
    description: "Heal over 4 seconds, even while fighting.",
    cooldown: ranks(18, 13),
    manaCost: ranks(60, 80),
    scaling: ["abilityPower"],
    targeting: "self",
    range: 0,
    radius: 0,
    bot: "sustain",
    cast({ state, champ, rank }) {
      const amount = byRank(ranks(90, 250), rank) + 0.8 * champ.abilityPower;
      addEffect(champ, {
        kind: "regen",
        perSecond: amount / 4,
        until: state.tick + seconds(4),
      });
    },
  },
  e: {
    ...basic,
    name: "Flying Kick",
    description: "Leap at an enemy and kick them away.",
    cooldown: ranks(14, 10),
    manaCost: same(50),
    scaling: ["attackDamage"],
    targeting: "point",
    range: 84,
    radius: 8,
    dash: true,
    bot: "chase",
    cast(ctx) {
      dash(ctx, {
        speed: 280,
        stopAtChampion: true,
        hit: {
          damage:
            byRank(ranks(60, 180), ctx.rank) + 0.5 * attackDamage(ctx.champ),
          knock: 40,
        },
      });
    },
  },
  r: {
    ...ultimate,
    name: "Sanctuary",
    description:
      "A circle that heals allies and hurts enemies in it for 5 seconds.",
    scaling: ["attackDamage", "abilityPower"],
    targeting: "self",
    range: 50,
    radius: 50,
    bot: "hit",
    cast(ctx) {
      zone(ctx, {
        delay: 0.2,
        radius: 50,
        look: "healing",
        repeat: everyHalfSecond(5),
        heal: byRank([30, 48, 66], ctx.rank) + 0.15 * ctx.champ.abilityPower,
        hit: {
          damage:
            byRank([22, 36, 50], ctx.rank) + 0.1 * attackDamage(ctx.champ),
        },
      });
    },
  },
};

export const KITS: Record<ChampionName, Kit> = {
  cavegirl2: CAVEGIRL,
  caveman2: CAVEMAN,
  hunter: HUNTER,
  knight: KNIGHT,
  samurai: SAMURAI,
  ninja: NINJA,
  sorcerer: SORCERER,
  monk: MONK,
};
