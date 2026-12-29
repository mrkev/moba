import * as ex from "excalibur";
import { MapId } from "./lobbyState";
import { MAPS } from "./maps";
import { Match } from "./match";
import { abilityDef } from "./sim/abilities";
import { attackTarget, quickCastAim } from "./sim/autoTarget";
import { createGame } from "./sim/game";
import { MapData } from "./sim/mapData";
import { step } from "./sim/step";
import {
  AbilitySlot,
  Champion,
  Command,
  Emote,
  EMOTES,
  EntityId,
  GameState,
  ItemId,
  PlayerId,
  SimEvent,
  Team,
  Unit,
} from "./sim/types";
import { add, isZero, scale, Vec } from "./sim/vec";
import {
  canAttack,
  championOf,
  isVulnerable,
  unitAt,
} from "./sim/world";
import { isTouch, onTouchChange } from "./touch";
import {
  ProjectileActor,
  RelicActor,
  Relation,
  StructureActor,
  UnitActor,
  ZoneActor,
} from "./view/actors";
import { AimOverlay } from "./view/aimOverlay";
import { drawSimDebug } from "./view/debugDraw";
import { computeHud, hudEqual, HudState } from "./view/hud";
import { EventEffects } from "./view/EventEffects";
import { Snowfall } from "./view/fx";
import { Minimap, renderMapImage } from "./view/minimap";
import {
  CHAMPION_SPRITES,
  MINION_SPRITES,
  MONSTER_SPRITES,
} from "./view/sprites";
import { tiledMapData } from "./view/tiledMapData";

// when catching up on more ticks than this at once, only show the effects of
// the last ones
const MAX_EVENT_TICKS = 30;

const ABILITY_KEYS: Partial<Record<ex.Keys, AbilitySlot>> = {
  [ex.Keys.Q]: "q",
  [ex.Keys.W]: "w",
  [ex.Keys.E]: "e",
  [ex.Keys.R]: "r",
};

const EMOTE_KEYS = [
  ex.Keys.Digit1,
  ex.Keys.Digit2,
  ex.Keys.Digit3,
  ex.Keys.Digit4,
  ex.Keys.Digit5,
  ex.Keys.Digit6,
];

// The map fills the window. This is how much of it shows along the shorter
// side, in px; the longer side shows more.
const VIEW_SIZE = 250;
const TOUCH_VIEW_SIZE = 190;
// a tap on the attack button holds still this long, enough to get a hit in
const ATTACK_TAP_MS = 150;
// If the champion isn't attacking this long after being told to (it dashed, for
// example), tell it again. Leaves time for the order to go through online.
const REPEAT_ATTACK_MS = 400;
// how far from an enemy still counts as tapping it, in px
const TAP_SLACK = 8;

interface LoadedMap {
  data: MapData;
  // the tiles and scenery
  entities: ex.Entity[];
  bounds: ex.BoundingBox;
  minimap: Minimap;
}

// Runs the simulation on a fixed tick and renders its state.
export class MainLevel extends ex.Scene {
  private match: Match | null = null;
  private map!: MapData;
  private readonly maps = new Map<MapId, LoadedMap>();
  private shownMap: LoadedMap | null = null;
  private readonly snowfall = new Snowfall();
  // null until there is a match
  private state: GameState | null = null;
  // input events since the last frame
  private commands: Command[] = [];
  private shopOpen = false;

  // how far the player zoomed in or out
  private wheelZoom = 1;

  // touch controls
  private stick: Vec = { x: 0, y: 0 };
  private attackHeld = false;
  // ms left of standing still to attack
  private attackTimeLeft = 0;
  private lastAttackOrder: EntityId | null = null;
  private sinceAttackOrder = 0; // ms
  private readonly aimOverlay = new AimOverlay();

  private readonly unitActors = new Map<
    EntityId,
    UnitActor | StructureActor
  >();
  private readonly projectileActors = new Map<EntityId, ProjectileActor>();
  private readonly zoneActors = new Map<EntityId, ZoneActor>();
  private readonly effects = new EventEffects(this, (id) =>
    this.unitActors.get(id)
  );
  private relicActors: RelicActor[] = [];
  private hud: HudState | null = null;
  private readonly hudListeners = new Set<() => void>();
  private mapBounds: ex.BoundingBox | null = null;
  private minimap: Minimap | null = null;
  private minimapCanvas: HTMLCanvasElement | null = null;

  override onInitialize(game: ex.Engine): void {
    // something to look at behind the menu
    this.showMap("abyss");
    if (this.match) {
      this.newGame(this.match);
    }

    if (import.meta.env.DEV) {
      // for poking at the game from the devtools console
      (globalThis as { moba?: MainLevel }).moba = this;
    }

    // Excalibur's own collider drawing shows the Tiled plugin's colliders,
    // which nothing uses; drawSimDebug shows what the simulation collides with
    game.debug.collider.showGeometry = false;
    game.debug.tilemap.showColliderGeometry = false;

    this.add(this.aimOverlay);
    this.fitCamera(game);
    onTouchChange(() => this.fitCamera(game));
    game.screen.events.on("resize", () => this.fitCamera(game));

    // right-click is for moving, not the browser's menu
    game.canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    game.input.pointers.primary.on("wheel", (wheelEvent) => {
      // wheel up
      if (wheelEvent.deltaY < 0) {
        this.wheelZoom *= 1.01;
      } else {
        this.wheelZoom /= 1.01;
      }
      this.fitCamera(game);
    });

    game.input.keyboard.on("press", (e) => {
      const slot = ABILITY_KEYS[e.key];
      if (slot) {
        // ctrl+key levels the ability up, like in League
        if (e.originalEvent?.ctrlKey) {
          this.levelAbility(slot);
        } else {
          const cursor = game.input.pointers.primary.lastWorldPos;
          this.commands.push({
            type: "cast",
            slot,
            target: { x: cursor.x, y: cursor.y },
          });
        }
        return;
      }
      const emote = EMOTES[EMOTE_KEYS.indexOf(e.key)];
      if (emote) {
        this.emote(emote);
        return;
      }
      switch (e.key) {
        case ex.Keys.B:
          this.recall();
          break;
        case ex.Keys.G: {
          const { x, y } = game.input.pointers.primary.lastWorldPos;
          this.ping({ x, y });
          break;
        }
        case ex.Keys.P:
          this.toggleShop();
          break;
        case ex.Keys.Backquote:
          this.toggleDebug();
          break;
      }
    });

    game.input.pointers.on("down", (e) => {
      if (e.button === ex.PointerButton.Right) {
        this.commands.push({
          type: "smartClick",
          pos: { x: e.worldPos.x, y: e.worldPos.y },
        });
      }
    });
  }

  private get playerId(): PlayerId {
    return this.match?.playerId ?? 0;
  }

  private get team(): Team {
    return this.match?.players[this.playerId].team ?? "blue";
  }

  // Can be called before the scene is initialized; the game then starts once
  // it is.
  startMatch(match: Match) {
    this.match = match;
    if (this.isInitialized) {
      this.newGame(match);
    }
  }

  private loadMap(id: MapId): LoadedMap {
    let loaded = this.maps.get(id);
    if (!loaded) {
      const { tiled, rules } = MAPS[id];
      // read before adding to the scene, which drops the sim's objects
      const data = tiledMapData(tiled, rules);
      const before = new Set(this.entities);
      tiled.addToScene(this);
      const width = tiled.map.width * tiled.map.tilewidth;
      const height = tiled.map.height * tiled.map.tileheight;
      loaded = {
        data,
        entities: this.entities.filter((entity) => !before.has(entity)),
        bounds: ex.BoundingBox.fromDimension(
          width,
          height,
          ex.Vector.Zero,
          tiled.getTileLayers()[0]?.tilemap.pos ?? ex.Vector.Zero
        ),
        minimap: new Minimap(renderMapImage(tiled), width, height),
      };
      this.maps.set(id, loaded);
      // loading added it already
      this.shownMap?.entities.forEach((entity) => this.world.remove(entity));
      this.shownMap = loaded;
    }
    return loaded;
  }

  private showMap(id: MapId) {
    const loaded = this.loadMap(id);
    if (loaded !== this.shownMap) {
      this.shownMap?.entities.forEach((entity) => this.world.remove(entity));
      loaded.entities.forEach((entity) => this.world.add(entity));
      this.shownMap = loaded;
    }
    this.map = loaded.data;
    this.mapBounds = loaded.bounds;
    this.minimap = loaded.minimap;
    if (MAPS[id].snow) this.add(this.snowfall);
    else this.remove(this.snowfall);
  }

  private newGame(match: Match) {
    this.showMap(match.map);
    for (const actor of [
      ...this.unitActors.values(),
      ...this.projectileActors.values(),
      ...this.zoneActors.values(),
      ...this.relicActors,
    ]) {
      actor.kill();
    }
    this.unitActors.clear();
    this.projectileActors.clear();
    this.zoneActors.clear();
    this.effects.reset();
    this.commands = [];
    this.lastAttackOrder = null;
    this.shopOpen = false;

    this.match = match;
    this.state = createGame(this.map, match.players);
    this.relicActors = this.state.relics.map((relic) => new RelicActor(relic));
    this.relicActors.forEach((actor) => this.add(actor));
    this.syncView(this.state, [], 0);
    this.lockCamera();
    this.updateHud();
  }

  private fitCamera(game: ex.Engine) {
    const { width, height } = game.screen.resolution;
    const viewSize = isTouch() ? TOUCH_VIEW_SIZE : VIEW_SIZE;
    this.camera.zoom = (Math.min(width, height) / viewSize) * this.wheelZoom;
  }

  // follows the player's champion, without showing past the map's edges
  private lockCamera() {
    this.camera.clearAllStrategies();
    const champion = this.ownChampionActor();
    if (champion) {
      this.camera.strategy.lockToActor(champion);
    }
    if (this.mapBounds) {
      this.camera.strategy.limitCameraBounds(this.mapBounds);
    }
  }

  override onPostDraw(): void {
    if (this.state && this.minimap && this.minimapCanvas) {
      this.minimap.draw(
        this.minimapCanvas,
        this.state,
        this.playerId,
        this.camera.viewport,
        this.effects.pings
      );
    }
  }

  override onPreUpdate(game: ex.Engine, elapsed: number): void {
    const { state, match } = this;
    if (state == null || match == null) {
      return;
    }
    const keyboard = game.input.keyboard;
    const move = { x: 0, y: 0 };
    if (keyboard.isHeld(ex.Keys.Left)) move.x -= 1;
    if (keyboard.isHeld(ex.Keys.Right)) move.x += 1;
    if (keyboard.isHeld(ex.Keys.Up)) move.y -= 1;
    if (keyboard.isHeld(ex.Keys.Down)) move.y += 1;

    if (isZero(move) && !this.touchAttack(state, elapsed)) {
      move.x = this.stick.x;
      move.y = this.stick.y;
    }
    match.setLocalInput(move, this.commands);
    this.commands = [];

    const events: SimEvent[] = [];
    for (let left = match.ticksDue(elapsed); left > 0; left--) {
      const tickEvents = step(state, this.map, match.nextInputs(state));
      match.afterTick(state);
      if (left <= MAX_EVENT_TICKS) {
        events.push(...tickEvents);
      }
    }
    this.syncView(state, events, elapsed);
    this.aimOverlay.sync(
      state,
      isTouch() ? championOf(state, this.playerId) : null
    );
    if (game.isDebug) {
      drawSimDebug(state, this.map);
    }
    this.updateHud();
  }

  // Actions for the HUD.

  // casts an ability where the champion is facing (there's no cursor on
  // the map when clicking the HUD)
  cast(slot: AbilitySlot) {
    const champion = this.state && championOf(this.state, this.playerId);
    if (champion) {
      const reach = Math.max(abilityDef(champion, slot).range, 1);
      this.commands.push({
        type: "cast",
        slot,
        target: add(champion.pos, scale(champion.facing, reach)),
      });
    }
  }

  // Touch controls.

  // direction to walk in, zero to stop
  setStick(direction: Vec) {
    this.stick = direction;
  }

  holdAttack(held: boolean) {
    this.attackHeld = held;
    if (held) {
      this.attackTimeLeft = ATTACK_TAP_MS;
      this.lastAttackOrder = null;
    }
  }

  // Goes after enemies while the attack button is held. Returns whether the
  // champion is busy with that, instead of walking where the stick points.
  private touchAttack(state: GameState, elapsed: number): boolean {
    if (!this.attackHeld && this.attackTimeLeft <= 0) {
      return false;
    }
    this.attackTimeLeft -= elapsed;
    const champion = championOf(state, this.playerId);
    const target = champion && attackTarget(state, champion);
    if (!target) {
      this.lastAttackOrder = null;
      return false;
    }
    this.sinceAttackOrder += elapsed;
    const ignored =
      champion.order.type !== "attack" &&
      this.sinceAttackOrder > REPEAT_ATTACK_MS;
    if (target.id !== this.lastAttackOrder || ignored) {
      this.lastAttackOrder = target.id;
      this.sinceAttackOrder = 0;
      this.commands.push({ type: "attack", targetId: target.id });
    }
    return true;
  }

  // attacks the enemy at a point on the page, if there is one
  tap(pageX: number, pageY: number) {
    const { state } = this;
    const champion = state && championOf(state, this.playerId);
    if (!champion) {
      return;
    }
    const { x, y } = this.engine.screen.pageToWorldCoordinates(
      ex.vec(pageX, pageY)
    );
    const target = unitAt(state, { x, y }, TAP_SLACK);
    if (target && canAttack(state, champion, target)) {
      this.commands.push({ type: "attack", targetId: target.id });
    }
  }

  // Shows where an ability would go. The offset is from the champion, as a
  // fraction of the ability's range; null to use the automatic aim.
  aim(slot: AbilitySlot, offset: Vec | null) {
    this.aimOverlay.aim = {
      slot,
      target: (state, champion) =>
        this.aimPoint(state, champion, slot, offset),
    };
  }

  cancelAim() {
    this.aimOverlay.aim = null;
  }

  castAimed(slot: AbilitySlot, offset: Vec | null) {
    this.cancelAim();
    const champion = this.state && championOf(this.state, this.playerId);
    if (this.state && champion) {
      this.commands.push({
        type: "cast",
        slot,
        target: this.aimPoint(this.state, champion, slot, offset),
      });
    }
  }

  private aimPoint(
    state: GameState,
    champion: Champion,
    slot: AbilitySlot,
    offset: Vec | null
  ): Vec {
    return offset
      ? add(champion.pos, scale(offset, abilityDef(champion, slot).range))
      : quickCastAim(state, champion, slot, this.stick);
  }

  emote(emote: Emote) {
    this.commands.push({ type: "emote", emote });
  }

  // points the team to a spot, by default where we are
  ping(pos?: Vec) {
    const champion = this.state && championOf(this.state, this.playerId);
    if (champion) {
      this.commands.push({ type: "ping", pos: { ...(pos ?? champion.pos) } });
    }
  }

  levelAbility(slot: AbilitySlot) {
    this.commands.push({ type: "levelAbility", slot });
  }

  recall() {
    this.commands.push({ type: "recall" });
  }

  buy(item: ItemId) {
    this.commands.push({ type: "buy", item });
  }

  sell(slot: number) {
    this.commands.push({ type: "sell", slot });
  }

  toggleShop() {
    this.shopOpen = !this.shopOpen;
    this.updateHud();
  }

  // shows hitboxes and other simulation internals
  toggleDebug() {
    this.engine.toggleDebug();
    this.updateHud();
  }

  restart() {
    this.match?.restart();
  }

  // The minimap. Points on it are fractions of its width and height.

  // width over height
  get minimapAspect(): number {
    return this.minimap?.aspect ?? 1;
  }

  attachMinimap(canvas: HTMLCanvasElement | null) {
    this.minimapCanvas = canvas;
  }

  // looks at a spot on the map until minimapRelease
  minimapPeek(fx: number, fy: number) {
    if (this.minimap == null) {
      return;
    }
    this.camera.clearAllStrategies();
    if (this.mapBounds) {
      this.camera.strategy.limitCameraBounds(this.mapBounds);
    }
    const { x, y } = this.minimap.toWorld(fx, fy);
    this.camera.pos = ex.vec(x, y);
  }

  minimapRelease() {
    this.lockCamera();
  }

  minimapMove(fx: number, fy: number) {
    if (this.minimap) {
      this.commands.push({
        type: "smartClick",
        pos: this.minimap.toWorld(fx, fy),
      });
    }
  }

  // For the React HUD, via useSyncExternalStore
  readonly subscribe = (listener: () => void) => {
    this.hudListeners.add(listener);
    return () => {
      this.hudListeners.delete(listener);
    };
  };

  readonly getHud = (): HudState | null => this.hud;

  private updateHud() {
    if (this.state == null) {
      return;
    }
    const hud = computeHud(this.state, this.playerId, {
      debug: this.engine?.isDebug ?? false,
      shopOpen: this.shopOpen,
      announcement: this.effects.announcement,
      names: this.match?.players.map((p) => p.name ?? null) ?? [],
    });
    if (!hudEqual(hud, this.hud)) {
      this.hud = hud;
      this.hudListeners.forEach((listener) => listener());
    }
  }

  private relationTo(unit: Unit): Relation {
    if (unit.kind === "champion" && unit.playerId === this.playerId) {
      return "self";
    }
    return unit.team === this.team ? "ally" : "enemy";
  }

  private ownChampionActor(): UnitActor | null {
    const champion = this.state && championOf(this.state, this.playerId);
    const actor = champion && this.unitActors.get(champion.id);
    return actor instanceof UnitActor ? actor : null;
  }

  // Keeps one actor per sim entity: creates, updates and removes them.
  private syncActors<T extends { id: EntityId }, A extends ex.Actor>(
    entities: T[],
    actors: Map<EntityId, A>,
    create: (entity: T) => A,
    update: (actor: A, entity: T) => void
  ) {
    const seen = new Set<EntityId>();
    for (const entity of entities) {
      seen.add(entity.id);
      let actor = actors.get(entity.id);
      if (actor == null) {
        actor = create(entity);
        actors.set(entity.id, actor);
        this.add(actor);
      }
      update(actor, entity);
    }
    for (const [id, actor] of actors) {
      if (!seen.has(id)) {
        actor.kill();
        actors.delete(id);
      }
    }
  }

  private syncView(state: GameState, events: SimEvent[], elapsed: number) {
    this.syncActors(
      state.units,
      this.unitActors,
      (unit) =>
        unit.kind === "structure"
          ? new StructureActor(unit, this.relationTo(unit))
          : new UnitActor(
              unit,
              unit.kind === "champion"
                ? CHAMPION_SPRITES[unit.champion]
                : unit.kind === "monster"
                  ? MONSTER_SPRITES[unit.monster]
                  : MINION_SPRITES[unit.team][unit.minion],
              this.relationTo(unit),
              unit.kind === "champion"
                ? (this.match?.players[unit.playerId].name ?? null)
                : null
            ),
      (actor, unit) => {
        if (unit.kind === "structure" && actor instanceof StructureActor) {
          actor.sync(unit, isVulnerable(state, unit));
        } else if (unit.kind !== "structure" && actor instanceof UnitActor) {
          actor.sync(unit, elapsed);
        }
      }
    );
    this.syncActors(
      state.projectiles,
      this.projectileActors,
      (projectile) => new ProjectileActor(projectile),
      (actor, projectile) => actor.sync(projectile, elapsed)
    );
    this.syncActors(
      // enemy traps stay secret
      state.zones.filter((z) => z.trapFrom == null || z.team === this.team),
      this.zoneActors,
      (zone) => new ZoneActor(zone),
      (actor, zone) => actor.sync(zone, state.tick)
    );

    this.relicActors.forEach((actor) => actor.sync(state.tick));

    this.effects.update(
      state,
      events,
      elapsed,
      this.playerId,
      this.match?.players.map((p) => p.name ?? null) ?? []
    );
  }
}
