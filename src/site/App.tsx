import { useSyncExternalStore } from "react";
import "./App.css";
import { ChampionSelect } from "./ChampionSelect";
import { AppState, GameApp } from "./GameApp";
import { Lobby, Menu } from "./Lobby";
import { teamOf } from "./match";
import { PlayerHUD } from "./PlayerHUD";

function championSelect(state: AppState) {
  if (state.mode === "bot" && !state.playing) {
    return {
      team: teamOf(0),
      own: state.own,
      opponent: null,
      botLevel: state.level,
    };
  }
  if (state.mode === "online" && state.session.status === "select") {
    const { own, opponent } = state.session;
    return { team: teamOf(state.role === "host" ? 0 : 1), own, opponent };
  }
  return null;
}

export function App({ game }: { game: GameApp }) {
  const state = useSyncExternalStore(game.subscribe, game.getState);
  const select = championSelect(state);
  if (select) {
    return <ChampionSelect game={game} {...select} />;
  }
  return (
    <>
      <PlayerHUD level={game.level} />
      {state.mode === "menu" && <Menu game={game} />}
      {state.mode === "online" && <Lobby game={game} state={state} />}
    </>
  );
}
