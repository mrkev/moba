import { useSyncExternalStore } from "react";
import "./hud.css";
import { Announcer, EndScreen, Items, Meter, Minimap, MuteButton, Shop, SocialButton } from "./HudParts";
import type { MainLevel } from "./MainLevel";
import { useTouch } from "./touch";
import { TouchHUD } from "./TouchHUD";
import { AbilityHud } from "./view/hud";
import { formatTime, preventFocus } from "./view/hudText";
import { CHAMPION_FACESETS } from "./view/sprites";
import { statColor } from "./view/stats";

function AbilityButton({
  ability,
  level,
}: {
  ability: AbilityHud;
  level: MainLevel;
}) {
  const key = ability.slot.toUpperCase();
  const classes = ["hud-ability"];
  if (ability.rank === 0) classes.push("unlearned");
  else if (!ability.castable && ability.cooldown === 0) classes.push("no-mana");
  return (
    <div style={{ position: "relative" }}>
      {ability.canLevel && (
        <button
          className="hud-level-up"
          onMouseDown={preventFocus}
          onClick={() => level.levelAbility(ability.slot)}
          title={`Level up ${ability.name} (Ctrl+${key})`}
        >
          +
        </button>
      )}
      <button
        className={classes.join(" ")}
        disabled={!ability.castable}
        onMouseDown={preventFocus}
        onClick={() => level.cast(ability.slot)}
        title={`${ability.name} (${key}): ${ability.description}${
          ability.rank > 0 ? ` Costs ${ability.manaCost} mana.` : ""
        }`}
      >
        <i className={ability.icon}></i>
        <span className="key">{key}</span>
        {ability.rank > 0 && <span className="cost">{ability.manaCost}</span>}
        {ability.cooldown > 0 && (
          <span className="cooldown">{ability.cooldown.toFixed(1)}</span>
        )}
      </button>
      <div className="hud-pips">
        {Array.from({ length: ability.maxRank }, (_, i) => (
          <span key={i} className={i < ability.rank ? "on" : ""} />
        ))}
      </div>
    </div>
  );
}

export function PlayerHUD({ level }: { level: MainLevel }) {
  const hud = useSyncExternalStore(level.subscribe, level.getHud);
  const touch = useTouch();
  if (hud == null) {
    return null;
  }
  if (touch) {
    return <TouchHUD hud={hud} level={level} />;
  }

  return (
    <div className="hud">
      <div className="hud-panel hud-stats">
        <span title="Attack damage" style={{ color: statColor("attackDamage") }}>
          <i className="ri-sword-fill"></i> {hud.stats.attackDamage}
        </span>
        <span title="Ability power" style={{ color: statColor("abilityPower") }}>
          <i className="ri-fire-fill"></i> {hud.stats.abilityPower}
        </span>
        <span title="Armor" style={{ color: statColor("armor") }}>
          <i className="ri-shield-fill"></i> {hud.stats.armor}
        </span>
        <span title="Move speed" style={{ color: statColor("moveSpeed") }}>
          <i className="ri-run-fill"></i> {hud.stats.moveSpeed}
        </span>
        <span title="Attacks per second" style={{ color: statColor("attackSpeed") }}>
          <i className="ri-timer-flash-line"></i> {hud.stats.attackSpeed}
        </span>
      </div>

      <div className="hud-panel hud-score">
        <div className="hud-score-row">
          <b>{formatTime(hud.gameTime)}</b>
          <label className="hud-debug" style={{ marginLeft: "auto" }}>
            <input
              type="checkbox"
              checked={hud.debug}
              onMouseDown={preventFocus}
              onChange={() => level.toggleDebug()}
            />
            Debug (`)
          </label>
        </div>
        {hud.scores.map((s) => (
          <div className="hud-score-row" key={s.playerId}>
            <img
              src={CHAMPION_FACESETS[s.champion]}
              width={16}
              height={16}
              style={{
                imageRendering: "pixelated",
                filter: s.dead ? "grayscale(1)" : undefined,
              }}
            />
            <span className={`team-${s.team} hud-name`}>{s.name}</span>
            <span>{s.level}</span>
            <span>
              {s.kills}/{s.deaths}
            </span>
            <span className="hud-dim">{s.creepScore} cs</span>
          </div>
        ))}
      </div>

      <div className="hud-panel hud-bar">
        <div>
          <div className="hud-portrait">
            <img
              src={CHAMPION_FACESETS[hud.champion]}
              style={{ filter: hud.dead ? "grayscale(1)" : undefined }}
            />
            {hud.dead && <div className="hud-respawn">{hud.respawnIn}</div>}
            <span className="hud-level">{hud.level}</span>
          </div>
          <div style={{ marginTop: 6 }}>
            <Meter
              value={hud.xp}
              max={hud.xpToNext}
              color="var(--xp)"
              label={hud.abilityPoints > 0 ? `${hud.abilityPoints} pts` : ""}
            />
          </div>
        </div>

        <div className="hud-center">
          <div className="hud-abilities">
            {hud.abilities.map((ability) => (
              <AbilityButton
                key={ability.slot}
                ability={ability}
                level={level}
              />
            ))}
          </div>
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
          {hud.recallProgress != null && (
            <Meter
              value={hud.recallProgress}
              max={1}
              color="#7fa0ff"
              label="Recalling"
            />
          )}
        </div>

        <div className="hud-right">
          <Items hud={hud} level={level} />
          <span className="hud-gold">
            <i className="ri-copper-coin-fill"></i> {hud.gold}
          </span>
          <div className="hud-small-buttons">
            <button
              onMouseDown={preventFocus}
              onClick={() => level.toggleShop()}
            >
              Shop (P)
            </button>
            <SocialButton level={level} />
            <MuteButton />
            {hud.canRecall && (
              <button onMouseDown={preventFocus} onClick={() => level.recall()}>
                Recall (B)
              </button>
            )}
          </div>
        </div>
      </div>

      <Announcer hud={hud} />
      <Minimap level={level} />
      {hud.shopOpen && <Shop hud={hud} level={level} />}
      {hud.winner && <EndScreen hud={hud} level={level} />}
    </div>
  );
}
