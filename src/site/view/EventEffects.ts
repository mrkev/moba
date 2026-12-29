import * as ex from "excalibur";
import { audio, BLAST_SOUNDS, CAST_SOUNDS, SoundName } from "../audio";
import { CHAMPIONS } from "../sim/constants";
import {
  Champion,
  EntityId,
  GameState,
  PlayerId,
  SimEvent,
  Team,
} from "../sim/types";
import { distance, Vec } from "../sim/vec";
import { championOf, getUnit, isHidden } from "../sim/world";
import {
  EmoteActor,
  ExplosionActor,
  FloatingText,
  PingActor,
  StructureActor,
  UnitActor,
} from "./actors";
import { blastFx, FxActor, swingFx } from "./fx";

export interface Announcement {
  id: number;
  text: string;
  tone: "good" | "bad" | "neutral";
}

const GOLD = ex.Color.fromHex("#ffd84a");
const LEVEL_UP = ex.Color.fromHex("#9ee7ff");
const HEAL = ex.Color.fromHex("#5fe07a");
const DEALT = ex.Color.White;
const TAKEN = ex.Color.fromHex("#ff7a6a");

const PING_MS = 2600;
const ANNOUNCEMENT_MS = 3200;
// hits this close together show as one number
const NUMBER_MS = 180;
// sounds further from the player than this can't be heard, in px
const HEARING = 320;

interface PendingNumber {
  amount: number;
  age: number;
  color: ex.Color;
  pos: Vec;
}

// Shows and plays what happened in the simulation.
export class EventEffects {
  announcement: Announcement | null = null;
  // for the minimap
  pings: { pos: Vec; age: number }[] = [];
  private announcementAge = 0;
  private nextId = 1;
  private hadKill = false;
  private readonly numbers = new Map<string, PendingNumber>();

  constructor(
    private readonly scene: ex.Scene,
    private readonly actorOf: (
      id: EntityId
    ) => UnitActor | StructureActor | undefined
  ) {}

  // for a new game
  reset() {
    this.announcement = null;
    this.hadKill = false;
    this.numbers.clear();
    this.pings = [];
  }

  announce(text: string, tone: Announcement["tone"]) {
    this.announcement = { id: this.nextId++, text, tone };
    this.announcementAge = 0;
  }

  private addNumber(
    key: string,
    amount: number,
    color: ex.Color,
    pos: Vec
  ) {
    const pending = this.numbers.get(key);
    if (pending) {
      pending.amount += amount;
      pending.pos = { ...pos };
    } else {
      this.numbers.set(key, { amount, age: 0, color, pos: { ...pos } });
    }
  }

  update(
    state: GameState,
    events: SimEvent[],
    elapsed: number,
    playerId: PlayerId,
    // null for bots
    names: (string | null)[]
  ) {
    const own = championOf(state, playerId);
    const team: Team = own?.team ?? "blue";
    const add = (actors: ex.Actor[]) =>
      actors.forEach((actor) => this.scene.add(actor));
    const sound = (name: SoundName | null, pos?: Vec) => {
      if (name) {
        const far = pos && own ? distance(pos, own.pos) / HEARING : 0;
        audio.play(name, Math.max(0, 1 - far));
      }
    };
    const nameOf = (champ: Champion) =>
      champ.playerId === playerId
        ? "You"
        : (names[champ.playerId] ?? CHAMPIONS[champ.champion].name);

    for (const event of events) {
      switch (event.type) {
        case "attack": {
          const actor = this.actorOf(event.sourceId);
          if (actor instanceof UnitActor) {
            actor.playAttack();
          }
          break;
        }
        case "cast": {
          const actor = this.actorOf(event.sourceId);
          const unit = getUnit(state, event.sourceId);
          if (actor instanceof UnitActor) {
            actor.playAttack();
          }
          if (unit?.kind === "champion") {
            sound(CAST_SOUNDS[unit.champion][event.slot], unit.pos);
          }
          if (event.sourceId === own?.id) {
            this.scene.camera.shake(1.5, 1.5, 90);
          }
          break;
        }
        case "swing":
          add(swingFx(event.look, event.pos, event.dir, event.reach));
          break;
        case "blink":
          add([
            new FxActor("Smoke", event.from, { size: 30 }),
            new FxActor("Smoke", event.to, { size: 24, frameMs: 45 }),
          ]);
          break;
        case "block":
          {
            const unit = getUnit(state, event.unitId);
            if (unit) {
              add([
                new FxActor("ShieldYellow", unit.pos, { size: 24 }),
                new FloatingText(unit.pos, "Blocked", GOLD),
              ]);
              sound("thud", unit.pos);
            }
          }
          break;
        case "explosion": {
          add(blastFx(event.look, event.pos, event.radius));
          sound(BLAST_SOUNDS[event.look], event.pos);
          if (event.look === "meteor" || event.look === "slam") {
            this.scene.add(
              new ExplosionActor(event.pos, event.radius, event.team)
            );
            if (own && distance(own.pos, event.pos) < 200) {
              this.scene.camera.shake(3, 3, 150);
            }
          }
          break;
        }
        case "damage": {
          const unit = getUnit(state, event.unitId);
          this.actorOf(event.unitId)?.flash();
          if (!unit) {
            break;
          }
          if (event.unitId === own?.id) {
            this.addNumber("own", event.amount, TAKEN, unit.pos);
          } else if (event.sourceId === own?.id) {
            this.addNumber(`${unit.id}`, event.amount, DEALT, unit.pos);
          }
          if (event.sourceId === own?.id || event.unitId === own?.id) {
            sound("hit", unit.pos);
          }
          break;
        }
        case "heal":
          if (event.unitId === own?.id) {
            this.addNumber("heal", event.amount, HEAL, own.pos);
          }
          break;
        case "gold":
          if (event.unitId === own?.id) {
            this.scene.add(
              new FloatingText(
                { x: event.pos.x, y: event.pos.y - 6 },
                `+${event.amount}`,
                GOLD
              )
            );
            sound("coin");
          }
          break;
        case "emote": {
          const actor = this.actorOf(event.unitId);
          // one at a time
          actor?.children
            .filter((child) => child instanceof EmoteActor)
            .forEach((child) => child.kill());
          const unit = getUnit(state, event.unitId);
          if (unit?.kind === "champion" && !unit.dead && !isHidden(unit)) {
            actor?.addChild(new EmoteActor(event.emote));
            sound("click", unit.pos);
          }
          break;
        }
        case "ping": {
          const unit = getUnit(state, event.unitId);
          if (event.team === team && unit?.kind === "champion") {
            this.scene.add(new PingActor(event.pos));
            this.pings.push({ pos: event.pos, age: 0 });
            sound("alert");
          }
          break;
        }
        case "relic":
          sound("pickup", event.pos);
          break;
        case "levelUp":
          if (event.unitId === own?.id) {
            this.scene.add(new FloatingText(own.pos, "Level up!", LEVEL_UP));
            add([new FxActor("Spark", own.pos, { size: 36 })]);
            sound("levelUp");
          }
          break;
        case "kill": {
          const killer = getUnit(state, event.killerId);
          const victim = getUnit(state, event.victimId);
          if (killer?.kind !== "champion" || victim?.kind !== "champion") {
            break;
          }
          const first = this.hadKill ? "" : "First blood! ";
          this.hadKill = true;
          this.announce(
            `${first}${nameOf(killer)} defeated ${
              victim.playerId === playerId ? "you" : nameOf(victim)
            }`,
            killer.team === team ? "good" : "bad"
          );
          sound("kill");
          break;
        }
        case "structureDestroyed":
          add(blastFx("meteor", event.pos, 26));
          this.scene.camera.shake(3, 3, 250);
          sound("collapse");
          if (event.structure === "turret") {
            this.announce(
              event.team === team
                ? "Your team lost a turret"
                : "Enemy turret destroyed",
              event.team === team ? "bad" : "good"
            );
          }
          break;
        case "bossKilled":
          add(blastFx("slam", event.pos, 30));
          this.scene.camera.shake(3, 3, 250);
          sound("collapse");
          this.announce(
            event.team === team
              ? "Your team defeated the cyclops! More damage for 90 seconds"
              : "The enemy team defeated the cyclops",
            event.team === team ? "good" : "bad"
          );
          break;
        case "victory":
          sound(event.team === team ? "victory" : "defeat");
          break;
      }
    }

    for (const [key, pending] of this.numbers) {
      pending.age += elapsed;
      if (pending.age >= NUMBER_MS) {
        this.numbers.delete(key);
        const amount = Math.round(pending.amount);
        // not for the trickle of healing over time
        if (amount >= (key === "heal" ? 5 : 1)) {
          const spread = (Math.random() - 0.5) * 10;
          this.scene.add(
            new FloatingText(
              { x: pending.pos.x + spread, y: pending.pos.y },
              key === "heal" ? `+${amount}` : `${amount}`,
              pending.color,
              amount >= 150 ? 11 : amount >= 60 ? 9 : 7
            )
          );
        }
      }
    }

    this.pings.forEach((ping) => (ping.age += elapsed));
    this.pings = this.pings.filter((ping) => ping.age < PING_MS);

    this.announcementAge += elapsed;
    if (this.announcement && this.announcementAge > ANNOUNCEMENT_MS) {
      this.announcement = null;
    }
  }
}
