import { CSSProperties, PointerEvent, useEffect, useRef, useState } from "react";
import { Announcer, EndScreen, Meter, Minimap, MuteButton, Shop, SocialButton } from "./HudParts";
import { handleGameTouches } from "./gameTouches";
import type { MainLevel } from "./MainLevel";
import { TEAMS } from "./sim/types";
import { Vec } from "./sim/vec";
import "./touch.css";
import { AbilityHud, HudState } from "./view/hud";
import { formatTime } from "./view/hudText";

// All in CSS px.
const STICK_RADIUS = 48;
const STICK_DEADZONE = 10;
// a touch that moves less than this is a tap
const TAP_DISTANCE = 10;
// dragging an ability this far aims at the end of its range
const AIM_RADIUS = 64;
const AIM_DEADZONE = 12;
// Walking directions are rounded, so a trembling thumb doesn't send a new
// input every frame when playing online.
const STICK_DIRECTIONS = 32;

const STOP: Vec = { x: 0, y: 0 };

function stickDirection(dx: number, dy: number): Vec {
  if (Math.hypot(dx, dy) < STICK_DEADZONE) {
    return STOP;
  }
  const step = (2 * Math.PI) / STICK_DIRECTIONS;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return { x: round(Math.cos(angle)), y: round(Math.sin(angle)) };
}

function clampLength(dx: number, dy: number, max: number): Vec {
  const length = Math.hypot(dx, dy);
  const scale = length > max ? max / length : 1;
  return { x: dx * scale, y: dy * scale };
}

// Everything behind the buttons. On the left half, a joystick appears
// wherever the thumb lands. Tapping an enemy anywhere attacks it.
function Surface({ level }: { level: MainLevel }) {
  const [stick, setStick] = useState<{ origin: Vec; knob: Vec } | null>(null);
  const stickPointer = useRef<number | null>(null);
  const starts = useRef(new Map<number, { at: Vec; moved: boolean }>());

  // don't keep walking if this goes away mid-touch
  useEffect(() => () => level.setStick(STOP), [level]);

  const end = (e: PointerEvent) => {
    starts.current.delete(e.pointerId);
    if (stickPointer.current === e.pointerId) {
      stickPointer.current = null;
      setStick(null);
      level.setStick(STOP);
    }
  };

  return (
    <div
      className="touch-surface"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const at = { x: e.clientX, y: e.clientY };
        starts.current.set(e.pointerId, { at, moved: false });
        if (stickPointer.current == null && at.x < window.innerWidth / 2) {
          stickPointer.current = e.pointerId;
          setStick({ origin: at, knob: STOP });
        }
      }}
      onPointerMove={(e) => {
        const start = starts.current.get(e.pointerId);
        if (!start) {
          return;
        }
        const dx = e.clientX - start.at.x;
        const dy = e.clientY - start.at.y;
        if (Math.hypot(dx, dy) > TAP_DISTANCE) {
          start.moved = true;
        }
        if (stickPointer.current === e.pointerId) {
          level.setStick(stickDirection(dx, dy));
          setStick({
            origin: start.at,
            knob: clampLength(dx, dy, STICK_RADIUS),
          });
        }
      }}
      onPointerUp={(e) => {
        if (starts.current.get(e.pointerId)?.moved === false) {
          level.tap(e.pageX, e.pageY);
        }
        end(e);
      }}
      onPointerCancel={end}
    >
      <div
        className={stick ? "touch-stick active" : "touch-stick"}
        style={
          stick ? { left: stick.origin.x, top: stick.origin.y } : undefined
        }
      >
        <div
          className="knob"
          style={{
            transform: `translate(${stick?.knob.x ?? 0}px, ${
              stick?.knob.y ?? 0
            }px)`,
          }}
        />
      </div>
    </div>
  );
}

// Places something around the attack button. Angles are in degrees, from the
// right and counterclockwise.
function around(angle: number, distance: number): CSSProperties {
  const radians = (angle * Math.PI) / 180;
  return {
    "--dx": `${Math.cos(radians) * distance}px`,
    "--dy": `${-Math.sin(radians) * distance}px`,
  } as CSSProperties;
}

const ABILITY_ANGLES = { q: 185, w: 152, e: 119, r: 86 };

type AimState = "none" | "aiming" | "cancelling";

// Tap to cast at the closest enemy, or drag to aim and let go to cast.
function AbilityButton({
  ability,
  level,
  onAim,
}: {
  ability: AbilityHud;
  level: MainLevel;
  onAim: (state: AimState) => void;
}) {
  const { slot } = ability;
  const touch = useRef<{
    id: number;
    start: Vec;
    offset: Vec | null;
    cancelling: boolean;
  } | null>(null);

  const finish = () => {
    touch.current = null;
    level.cancelAim();
    onAim("none");
  };
  useEffect(() => () => level.cancelAim(), [level]);

  const classes = ["touch-button", "touch-ability"];
  if (ability.rank === 0) classes.push("unlearned");
  else if (!ability.castable && ability.cooldown === 0) classes.push("no-mana");

  return (
    <button
      className={classes.join(" ")}
      style={around(ABILITY_ANGLES[slot], 98)}
      aria-label={ability.name}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (!ability.castable || touch.current) {
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        touch.current = {
          id: e.pointerId,
          start: { x: e.clientX, y: e.clientY },
          offset: null,
          cancelling: false,
        };
        level.aim(slot, null);
        onAim("aiming");
      }}
      onPointerMove={(e) => {
        const current = touch.current;
        if (current?.id !== e.pointerId) {
          return;
        }
        const dx = e.clientX - current.start.x;
        const dy = e.clientY - current.start.y;
        // once aimed, keep aiming, even back near the middle
        if (current.offset || Math.hypot(dx, dy) > AIM_DEADZONE) {
          const { x, y } = clampLength(
            dx / AIM_RADIUS,
            dy / AIM_RADIUS,
            1
          );
          current.offset = { x, y };
          level.aim(slot, current.offset);
        }
        const cancel = document
          .getElementById("touch-cancel")
          ?.getBoundingClientRect();
        current.cancelling =
          cancel != null &&
          e.clientX >= cancel.left &&
          e.clientX <= cancel.right &&
          e.clientY >= cancel.top &&
          e.clientY <= cancel.bottom;
        onAim(current.cancelling ? "cancelling" : "aiming");
      }}
      onPointerUp={(e) => {
        const current = touch.current;
        if (current?.id !== e.pointerId) {
          return;
        }
        if (!current.cancelling) {
          level.castAimed(slot, current.offset);
        }
        finish();
      }}
      onPointerCancel={finish}
    >
      <i className={ability.icon}></i>
      {ability.cooldown > 0 && (
        <span className="cooldown">{Math.ceil(ability.cooldown)}</span>
      )}
      <span className="pips">
        {Array.from({ length: ability.maxRank }, (_, i) => (
          <span key={i} className={i < ability.rank ? "on" : ""} />
        ))}
      </span>
    </button>
  );
}

function Actions({ hud, level }: { hud: HudState; level: MainLevel }) {
  const [aim, setAim] = useState<AimState>("none");
  const [attacking, setAttacking] = useState(false);
  const attack = (held: boolean) => {
    setAttacking(held);
    level.holdAttack(held);
  };
  useEffect(() => () => level.holdAttack(false), [level]);

  return (
    <div className={hud.dead ? "touch-actions dead" : "touch-actions"}>
      <button
        className={
          attacking ? "touch-button touch-attack held" : "touch-button touch-attack"
        }
        style={around(0, 0)}
        aria-label="Attack"
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          attack(true);
        }}
        onPointerUp={() => attack(false)}
        onPointerCancel={() => attack(false)}
      >
        <i className="ri-sword-fill"></i>
      </button>
      {hud.abilities.map((ability) => (
        <AbilityButton
          key={ability.slot}
          ability={ability}
          level={level}
          onAim={setAim}
        />
      ))}
      {aim === "none" ? (
        hud.abilities
          .filter((ability) => ability.canLevel)
          .map((ability) => (
            <button
              key={ability.slot}
              className="touch-button touch-level-up"
              style={around(ABILITY_ANGLES[ability.slot], 146)}
              aria-label={`Level up ${ability.name}`}
              onClick={() => level.levelAbility(ability.slot)}
            >
              +
            </button>
          ))
      ) : (
        <div
          id="touch-cancel"
          className={
            aim === "cancelling"
              ? "touch-button touch-cancel over"
              : "touch-button touch-cancel"
          }
          style={around(135, 200)}
        >
          <i className="ri-close-line"></i>
        </div>
      )}
    </div>
  );
}

function FullscreenButton() {
  // not available on iPhones
  if (!document.fullscreenEnabled) {
    return null;
  }
  return (
    <button
      aria-label="Full screen"
      onClick={() => {
        const change = document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen();
        change.catch(() => {
          // refused; the game works either way
        });
      }}
    >
      <i className="ri-fullscreen-line"></i>
    </button>
  );
}

// The HUD for phones and tablets: joystick on the left, actions on the right.
export function TouchHUD({
  hud,
  level,
}: {
  hud: HudState;
  level: MainLevel;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => handleGameTouches(root.current!), []);

  return (
    <div className="hud touch-hud" ref={root}>
      <Surface level={level} />
      <div className="touch-top">
        <Minimap level={level} />
        <div className="hud-panel touch-status">
          <Meter
            value={hud.hp}
            max={hud.maxHp}
            color="var(--hp)"
            label={`${hud.hp} / ${hud.maxHp}`}
          />
          <Meter
            value={hud.mana}
            max={hud.maxMana}
            color="var(--mana)"
            label={`${hud.mana} / ${hud.maxMana}`}
          />
          <Meter
            value={hud.xp}
            max={hud.xpToNext}
            color="var(--xp)"
            label={`Level ${hud.level}`}
          />
          <div className="touch-buttons">
            <button onClick={() => level.toggleShop()}>
              <i className="ri-copper-coin-fill hud-gold"></i> {hud.gold}
            </button>
            {hud.canRecall && (
              <button onClick={() => level.recall()} disabled={hud.dead}>
                {hud.recallProgress == null
                  ? "Recall"
                  : `${Math.round(hud.recallProgress * 100)}%`}
              </button>
            )}
          </div>
        </div>
        <div className="hud-panel touch-score">
          <b>{formatTime(hud.gameTime)}</b>
          {TEAMS.map((team) => (
            <span key={team} className={`team-${team}`}>
              {hud.scores
                .filter((s) => s.team === team)
                .reduce((sum, s) => sum + s.kills, 0)}
            </span>
          ))}
          <SocialButton level={level} />
          <MuteButton />
          <FullscreenButton />
        </div>
      </div>
      {hud.dead && (
        <div className="touch-respawn">Back in {hud.respawnIn}</div>
      )}
      <Announcer hud={hud} />
      <Actions hud={hud} level={level} />
      {hud.shopOpen && <Shop hud={hud} level={level} />}
      {hud.winner && <EndScreen hud={hud} level={level} />}
    </div>
  );
}
