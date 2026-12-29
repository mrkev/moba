import { useState } from "react";
import "./championSelect.css";
import type { AppState, GameApp } from "./GameApp";
import { ConnectionError, InviteLink } from "./Lobby";
import {
  HOST,
  LobbyState,
  MAX_NAME,
  MAX_TEAM_SIZE,
  PersonId,
  Seat,
  seatOf,
  teamSize,
} from "./lobbyState";
import { MAP_IDS, MAPS } from "./maps";
import { CHAMPION_NAMES, ChampionDef, CHAMPIONS } from "./sim/constants";
import { KITS } from "./sim/kits";
import {
  AbilitySlot,
  BOT_LEVELS,
  BotLevel,
  ChampionName,
  TEAMS,
} from "./sim/types";
import { ABILITY_ICONS } from "./view/abilityIcons";
import { CHAMPION_FACESETS } from "./view/sprites";
import { STAT_NAMES, statColor } from "./view/stats";

const STATS: {
  label: string;
  color: string;
  of: (def: ChampionDef) => number;
}[] = [
  {
    label: "Health",
    color: statColor("maxHp"),
    of: (def) => def.base.maxHp * (1 + def.base.armor / 100),
  },
  {
    label: "Attacks",
    color: statColor("attackDamage"),
    of: (def) => def.base.attackDamage * def.base.attackSpeed,
  },
  {
    label: "Abilities",
    color: statColor("abilityPower"),
    of: (def) => 40 + def.base.abilityPower,
  },
  { label: "Range", color: "#c8ccd4", of: (def) => def.attackRange },
  {
    label: "Speed",
    color: statColor("moveSpeed"),
    of: (def) => def.moveSpeed - 45,
  },
];

// compared to the champion who's best at it
const BEST = STATS.map(({ of }) =>
  Math.max(...CHAMPION_NAMES.map((name) => of(CHAMPIONS[name])))
);

function Details({ champion }: { champion: ChampionName }) {
  const def = CHAMPIONS[champion];
  return (
    <>
      <div>{def.description}</div>
      <div className="select-stats">
        {STATS.map(({ label, color, of }, i) => (
          <div key={label}>
            <span className="hud-dim">{label}</span>
            <div className="bar">
              <div
                style={{
                  width: `${(of(def) / BEST[i]) * 100}%`,
                  background: color,
                }}
              />
            </div>
          </div>
        ))}
      </div>
      <ul className="select-abilities">
        {Object.entries(KITS[champion]).map(([slot, ability]) => (
          <li key={slot}>
            <i
              className={ABILITY_ICONS[champion][slot as AbilitySlot]}
              style={{
                color: ability.scaling && statColor(ability.scaling[0]),
              }}
            ></i>
            <div>
              <b>{ability.name}</b>{" "}
              <span className="hud-dim">
                {ability.description}
                {ability.scaling && " Grows with "}
                {ability.scaling?.map((stat, i) => (
                  <span key={stat}>
                    {i > 0 && " and "}
                    <span style={{ color: statColor(stat) }}>
                      {STAT_NAMES[stat]}
                    </span>
                  </span>
                ))}
                {ability.scaling && "."}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

const BOT_NAMES: Record<BotLevel, string> = {
  superEasy: "Super easy bot",
  easy: "Easy bot",
  normal: "Normal bot",
  hard: "Hard bot",
};

function NameInput({ game, name }: { game: GameApp; name: string }) {
  // what's being typed, before the host hears about it
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft != null) {
      game.act({ type: "name", name: draft });
      setDraft(null);
    }
  };
  return (
    <input
      className="select-name"
      aria-label="Your name"
      maxLength={MAX_NAME}
      value={draft ?? name}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

function SeatView({
  game,
  seat,
  index,
  online,
  you,
}: {
  game: GameApp;
  seat: Seat;
  index: number;
  online: boolean;
  you: PersonId;
}) {
  const host = you === HOST;
  const own = seat.kind === "player" && seat.person === you;
  return (
    <div className={`select-pick team-${seat.team}${own ? " own" : ""}`}>
      {seat.champion ? (
        <img src={CHAMPION_FACESETS[seat.champion]} alt="" />
      ) : (
        <div className="unknown">?</div>
      )}
      <div>
        {seat.kind === "player" ? (
          <>
            {own ? (
              <NameInput game={game} name={seat.name} />
            ) : (
              <b>{seat.name}</b>
            )}
            <div className="hud-dim">
              {seat.champion ? CHAMPIONS[seat.champion].name : "Choosing…"}
              {seat.ready && <span className="select-ready"> · Ready</span>}
            </div>
          </>
        ) : (
          <>
            {host ? (
              <select
                aria-label="Who plays here"
                value={seat.kind === "bot" ? seat.level : ""}
                onChange={(e) =>
                  game.act({
                    type: "seat",
                    seat: index,
                    bot: BOT_LEVELS.find((l) => l === e.target.value) ?? null,
                  })
                }
              >
                {online && <option value="">Open for a friend</option>}
                {BOT_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {BOT_NAMES[level]}
                  </option>
                ))}
              </select>
            ) : (
              <div className="hud-dim">
                {seat.kind === "bot" ? BOT_NAMES[seat.level] : "Open"}
              </div>
            )}
            <button
              className="select-move"
              onClick={() => game.act({ type: "move", seat: index })}
            >
              Sit here
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Options<T extends string | number>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div className="select-options" role="group" aria-label={label}>
      {options.map(([option, name]) => (
        <button
          key={option}
          className={option === value ? "chosen" : ""}
          aria-pressed={option === value}
          disabled={disabled}
          onClick={() => onChange(option)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

// Everyone picks a champion, and the game starts once they're all ready.
export function ChampionSelect({
  game,
  lobby,
  you,
  online,
}: {
  game: GameApp;
  lobby: LobbyState;
  you: PersonId;
  // null when playing against bots only
  online?: AppState & { mode: "online" };
}) {
  const own = seatOf(lobby, you);
  if (!own) {
    return null;
  }
  const host = you === HOST;
  const random = lobby.pickMode === "random";
  const size = teamSize(lobby);
  const open = lobby.seats.some((s) => s.kind === "open");
  const waitingFor = lobby.seats.filter(
    (s) => s.kind === "player" && !s.ready
  ).length;
  return (
    <div className="hud select">
      <div className="hud-panel select-panel">
        {online && (
          <div className="select-invite">
            <span>Send friends this link to join, up to six players:</span>
            <InviteLink url={online.inviteUrl} />
            {online.session.outdated && (
              <div className="hud-error">
                Someone has a different version of the game. Everyone should
                refresh the page.
              </div>
            )}
            <ConnectionError error={online.session.error} />
          </div>
        )}
        <div className="select-settings">
          <Options
            label="Map"
            value={lobby.map}
            options={MAP_IDS.map((id) => [id, MAPS[id].name])}
            disabled={!host}
            onChange={(map) => game.act({ type: "map", map })}
          />
          <Options
            label="Team size"
            value={size}
            options={Array.from({ length: MAX_TEAM_SIZE }, (_, i) => [
              i + 1,
              `${i + 1}v${i + 1}`,
            ])}
            disabled={!host}
            onChange={(size) => game.act({ type: "teamSize", size })}
          />
          <Options
            label="Champions"
            value={lobby.pickMode}
            options={[
              ["choose", "Choose"],
              ["random", "Random"],
            ]}
            disabled={!host}
            onChange={(pickMode) => game.act({ type: "pickMode", pickMode })}
          />
        </div>
        <div className="select-teams">
          {TEAMS.map((team) => (
            <div key={team}>
              {lobby.seats.map(
                (seat, index) =>
                  seat.team === team && (
                    <SeatView
                      key={index}
                      game={game}
                      seat={seat}
                      index={index}
                      online={lobby.online}
                      you={you}
                    />
                  )
              )}
            </div>
          ))}
        </div>
        {!random && (
          <div className="select-grid">
            {CHAMPION_NAMES.map((name) => (
              <button
                key={name}
                className={name === own.champion ? "chosen" : ""}
                aria-pressed={name === own.champion}
                disabled={own.ready}
                onClick={() => game.act({ type: "pick", champion: name })}
              >
                <img src={CHAMPION_FACESETS[name]} alt="" />
                {CHAMPIONS[name].name}
              </button>
            ))}
          </div>
        )}
        <div className="select-details">
          {own.champion ? (
            <Details champion={own.champion} />
          ) : (
            <div className="hud-dim">Pick someone, or leave it to chance.</div>
          )}
        </div>
        <div className="select-actions">
          <button onClick={() => game.quit()}>Back to menu</button>
          <button
            disabled={own.ready || (random && own.rerolls === 0)}
            onClick={() => game.act({ type: "reroll" })}
          >
            <i className="ri-dice-line"></i>{" "}
            {random ? `Reroll (${own.rerolls} left)` : "Random champion"}
          </button>
          <button
            className={own.ready ? "" : "primary"}
            disabled={own.champion == null}
            onClick={() => game.act({ type: "ready", ready: !own.ready })}
          >
            {own.ready ? "Not ready" : online ? "Ready" : "Start"}
          </button>
        </div>
        {online && (
          <div className="hud-dim">
            {open
              ? host
                ? "The game starts once everyone’s ready. Open seats need a friend or a bot."
                : "Waiting for more friends, or for the host to add bots."
              : own.ready
                ? `Waiting for ${waitingFor} more to be ready…`
                : "The game starts once everyone’s ready."}
          </div>
        )}
      </div>
    </div>
  );
}
