import "./championSelect.css";
import type { GameApp } from "./GameApp";
import { Selection } from "./match";
import { KITS } from "./sim/kits";
import { CHAMPION_NAMES, ChampionDef, CHAMPIONS } from "./sim/constants";
import {
  AbilitySlot,
  BOT_LEVELS,
  BotLevel,
  ChampionName,
  Team,
} from "./sim/types";
import { ABILITY_ICONS } from "./view/abilityIcons";
import { CHAMPION_FACESETS } from "./view/sprites";

const STATS: { label: string; of: (def: ChampionDef) => number }[] = [
  { label: "Health", of: (def) => def.base.maxHp * (1 + def.base.armor / 100) },
  {
    label: "Attacks",
    of: (def) => def.base.attackDamage * def.base.attackSpeed,
  },
  { label: "Abilities", of: (def) => 40 + def.base.abilityPower },
  { label: "Range", of: (def) => def.attackRange },
  { label: "Speed", of: (def) => def.moveSpeed - 45 },
];

const LEVEL_NAMES: Record<BotLevel, string> = {
  easy: "Easy",
  normal: "Normal",
  hard: "Hard",
};

// compared to the champion who's best at it
const BEST = STATS.map(({ of }) =>
  Math.max(...CHAMPION_NAMES.map((name) => of(CHAMPIONS[name])))
);

function Pick({
  label,
  team,
  champion,
  status,
}: {
  label: string;
  team: Team;
  champion: ChampionName | null;
  status: string;
}) {
  return (
    <div className={`select-pick team-${team}`}>
      {champion ? (
        <img src={CHAMPION_FACESETS[champion]} alt="" />
      ) : (
        <div className="unknown">?</div>
      )}
      <div>
        <div className="hud-dim">{label}</div>
        <b>{champion ? CHAMPIONS[champion].name : "Choosing…"}</b>
        <div className="select-status">{status}</div>
      </div>
    </div>
  );
}

function Details({ champion }: { champion: ChampionName }) {
  const def = CHAMPIONS[champion];
  return (
    <>
      <div>{def.description}</div>
      <div className="select-stats">
        {STATS.map(({ label, of }, i) => (
          <div key={label}>
            <span className="hud-dim">{label}</span>
            <div className="bar">
              <div style={{ width: `${(of(def) / BEST[i]) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
      <ul className="select-abilities">
        {Object.entries(KITS[champion]).map(([slot, ability]) => (
          <li key={slot}>
            <i className={ABILITY_ICONS[champion][slot as AbilitySlot]}></i>
            <div>
              <b>{ability.name}</b>{" "}
              <span className="hud-dim">{ability.description}</span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

// Everyone picks a champion, and the game starts once they're all ready.
export function ChampionSelect({
  game,
  team,
  own,
  opponent,
  botLevel,
}: {
  game: GameApp;
  team: Team;
  own: Selection;
  // null when playing against the bot
  opponent: Selection | null;
  botLevel?: BotLevel;
}) {
  return (
    <div className="hud select">
      <div className="hud-panel select-panel">
        <h2>Choose your champion</h2>
        <div className="select-picks">
          <Pick
            label="You"
            team={team}
            champion={own.champion}
            status={own.ready ? "Ready" : ""}
          />
          <span className="hud-dim">vs</span>
          {opponent ? (
            <Pick
              label="Your friend"
              team={team === "blue" ? "red" : "blue"}
              champion={opponent.champion}
              status={opponent.ready ? "Ready" : ""}
            />
          ) : (
            <div className="select-pick team-red">
              <div className="unknown">?</div>
              <div>
                <div className="hud-dim">Bot</div>
                <div className="select-level" role="group" aria-label="Bot">
                  {BOT_LEVELS.map((level) => (
                    <button
                      key={level}
                      className={level === botLevel ? "chosen" : ""}
                      aria-pressed={level === botLevel}
                      onClick={() => game.setBotLevel(level)}
                    >
                      {LEVEL_NAMES[level]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="select-grid">
          {CHAMPION_NAMES.map((name) => (
            <button
              key={name}
              className={name === own.champion ? "chosen" : ""}
              aria-pressed={name === own.champion}
              disabled={own.ready}
              onClick={() => game.pick(name)}
            >
              <img src={CHAMPION_FACESETS[name]} alt="" />
              {CHAMPIONS[name].name}
            </button>
          ))}
        </div>
        <div className="select-details">
          {own.champion ? (
            <Details champion={own.champion} />
          ) : (
            <div className="hud-dim">
              Pick someone, or leave it to chance.
            </div>
          )}
        </div>
        <div className="select-actions">
          <button onClick={() => game.quit()}>Back to menu</button>
          <button disabled={own.ready} onClick={() => game.pickRandom()}>
            <i className="ri-dice-line"></i> Random champion
          </button>
          <button
            className={own.ready ? "" : "primary"}
            disabled={own.champion == null}
            onClick={() => game.setReady(!own.ready)}
          >
            {own.ready ? "Not ready" : opponent ? "Ready" : "Start"}
          </button>
        </div>
        {opponent && (
          <div className="hud-dim">
            {own.ready
              ? "Waiting for your friend to be ready…"
              : opponent.ready
                ? "Your friend is ready."
                : "The game starts when you’re both ready."}
          </div>
        )}
      </div>
    </div>
  );
}
