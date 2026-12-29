import { useSyncExternalStore } from "react";
import "./App.css";
import { ChampionSelect } from "./ChampionSelect";
import { AppState, GameApp } from "./GameApp";
import { Connection, Menu } from "./Lobby";
import { HOST } from "./lobbyState";
import { PlayerHUD } from "./PlayerHUD";

function championSelect(state: AppState) {
  if (state.mode === "solo" && !state.playing) {
    return { lobby: state.lobby, you: HOST };
  }
  if (state.mode === "online" && state.session.status === "lobby") {
    const { lobby, you } = state.session;
    return lobby && { lobby, you, online: state };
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
      {state.mode === "online" && <Connection game={game} state={state} />}
    </>
  );
}
