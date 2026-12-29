import { useEffect, useRef, useState } from "react";
import { audio, useMuted } from "./audio";
import type { MainLevel } from "./MainLevel";
import { ITEM_IDS, ITEMS } from "./sim/items";
import { EMOTES, ItemId } from "./sim/types";
import { useTouch } from "./touch";
import { HudState } from "./view/hud";
import { CHAMPION_FACESETS, emoteSrc } from "./view/sprites";
import { statColor } from "./view/stats";
import {
  describeItem,
  formatTime,
  ITEM_ICONS,
  itemColor,
  itemEffects,
  itemStatTexts,
  preventFocus,
} from "./view/hudText";

export function Meter({
  value,
  max,
  color,
  label,
}: {
  value: number;
  max: number;
  color: string;
  label?: string;
}) {
  return (
    <div className="hud-meter">
      <div
        className="fill"
        style={{
          width: `${max > 0 ? (value / max) * 100 : 0}%`,
          background: color,
        }}
      />
      {label && <div className="label">{label}</div>}
    </div>
  );
}

function ItemIcon({ item }: { item: ItemId }) {
  return (
    <i className={ITEM_ICONS[item]} style={{ color: itemColor(item) }}></i>
  );
}

export function Items({ hud, level }: { hud: HudState; level: MainLevel }) {
  return (
    <div className="hud-items">
      {hud.items.map((item, slot) => (
        <button
          key={slot}
          className="hud-item"
          disabled={item == null || !hud.canShop}
          onMouseDown={preventFocus}
          onClick={() => level.sell(slot)}
          title={
            item
              ? `${ITEMS[item].name}: ${describeItem(item)}${
                  hud.canShop ? " (click to sell)" : ""
                }`
              : undefined
          }
        >
          {item && <ItemIcon item={item} />}
        </button>
      ))}
    </div>
  );
}

export function Shop({ hud, level }: { hud: HudState; level: MainLevel }) {
  const touch = useTouch();
  const full = !hud.items.includes(null);
  return (
    <div className="hud-panel hud-shop">
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <b>Shop</b>
        <span className="hud-dim">
          {hud.canShop ? "" : "Go back to base to buy · "}
          <button onMouseDown={preventFocus} onClick={() => level.toggleShop()}>
            Close{touch ? "" : " (P)"}
          </button>
        </span>
      </div>
      {touch && <Items hud={hud} level={level} />}
      {ITEM_IDS.map((id) => (
        <div className="hud-shop-row" key={id}>
          <ItemIcon item={id} />
          <div>
            <div>{ITEMS[id].name}</div>
            <div>
              {itemStatTexts(id).map(({ stat, text }, i) => (
                <span key={stat}>
                  {i > 0 && ", "}
                  <span style={{ color: statColor(stat) }}>{text}</span>
                </span>
              ))}
            </div>
            <div className="hud-dim">{itemEffects(id)}</div>
          </div>
          <span className="hud-gold">{ITEMS[id].cost}</span>
          <button
            disabled={!hud.canShop || full || hud.gold < ITEMS[id].cost}
            onMouseDown={preventFocus}
            onClick={() => level.buy(id)}
          >
            Buy
          </button>
        </div>
      ))}
    </div>
  );
}

// covers as much of the screen as a square this size
const MINIMAP_SIZE = 176;

// The scene draws into the canvas every frame; this handles the clicks.
// Left-click (or drag) looks there, right-click moves there.
export function Minimap({ level }: { level: MainLevel }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    level.attachMinimap(canvasRef.current);
    return () => level.attachMinimap(null);
  }, [level]);
  const fractions = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    return [
      clamp((e.clientX - rect.left) / rect.width),
      clamp((e.clientY - rect.top) / rect.height),
    ] as const;
  };
  const stretch = Math.sqrt(level.minimapAspect);
  return (
    <canvas
      ref={canvasRef}
      className="hud-panel hud-minimap"
      width={Math.round(MINIMAP_SIZE * stretch)}
      height={Math.round(MINIMAP_SIZE / stretch)}
      style={{ "--stretch": stretch } as React.CSSProperties}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button === 0) {
          e.currentTarget.setPointerCapture(e.pointerId);
          level.minimapPeek(...fractions(e));
        } else if (e.button === 2) {
          level.minimapMove(...fractions(e));
        }
      }}
      onPointerMove={(e) => {
        if (e.buttons & 1) {
          level.minimapPeek(...fractions(e));
        }
      }}
      onPointerUp={(e) => {
        if (e.button === 0) {
          level.minimapRelease();
        }
      }}
    />
  );
}

export function EndScreen({ hud, level }: { hud: HudState; level: MainLevel }) {
  const won = hud.winner === hud.team;
  return (
    <div className="hud-overlay">
      <div className="hud-panel hud-end">
        <h1 className={won ? "victory" : "defeat"}>
          {won ? "Victory" : "Defeat"}
        </h1>
        <div>Game length {formatTime(hud.gameTime)}</div>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>Level</th>
              <th>Kills / deaths</th>
              <th>Minions</th>
              <th>Damage to champions</th>
              <th>Damage taken</th>
              <th>Healed</th>
              <th>Gold</th>
            </tr>
          </thead>
          <tbody>
            {hud.scores.map((s) => (
              <tr key={s.playerId} className={s.own ? "own" : undefined}>
                <th className={`team-${s.team}`}>
                  <img src={CHAMPION_FACESETS[s.champion]} alt="" />
                  {s.name}
                </th>
                <td>{s.level}</td>
                <td>
                  {s.kills} / {s.deaths}
                </td>
                <td>{s.creepScore}</td>
                <td>{s.stats?.championDamage.toLocaleString()}</td>
                <td>{s.stats?.damageTaken.toLocaleString()}</td>
                <td>{s.stats?.healing.toLocaleString()}</td>
                <td>{s.stats?.gold.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <button onClick={() => level.restart()}>Play again</button>
      </div>
    </div>
  );
}

// "First blood!" and the like
export function Announcer({ hud }: { hud: HudState }) {
  const { announcement } = hud;
  return announcement ? (
    <div
      key={announcement.id}
      role="status"
      className={`hud-announcement ${announcement.tone}`}
    >
      {announcement.text}
    </div>
  ) : null;
}

export function MuteButton() {
  const muted = useMuted();
  return (
    <button
      aria-label={muted ? "Turn sound on" : "Turn sound off"}
      title={muted ? "Turn sound on" : "Turn sound off"}
      onMouseDown={preventFocus}
      onClick={() => audio.toggleMuted()}
    >
      <i className={muted ? "ri-volume-mute-line" : "ri-volume-up-line"}></i>
    </button>
  );
}

// emotes, and pointing things out to teammates
export function SocialButton({ level }: { level: MainLevel }) {
  const [open, setOpen] = useState(false);
  const touch = useTouch();
  return (
    <div className="hud-social">
      <button
        aria-label="Emotes"
        title="Emotes (1–6) and ping (G)"
        aria-expanded={open}
        onMouseDown={preventFocus}
        onClick={() => setOpen(!open)}
      >
        <i className="ri-emotion-laugh-line"></i>
      </button>
      {open && (
        <div className="hud-panel hud-emotes">
          {EMOTES.map((emote, i) => (
            <button
              key={emote}
              aria-label={emote}
              title={touch ? undefined : `${emote} (${i + 1})`}
              onMouseDown={preventFocus}
              onClick={() => {
                level.emote(emote);
                setOpen(false);
              }}
            >
              <img src={emoteSrc(emote)} alt="" />
            </button>
          ))}
          <button
            className="hud-ping"
            onMouseDown={preventFocus}
            onClick={() => {
              level.ping();
              setOpen(false);
            }}
          >
            <i className="ri-map-pin-line"></i> Come here!
          </button>
        </div>
      )}
    </div>
  );
}
