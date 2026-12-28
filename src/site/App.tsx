import { useSyncExternalStore } from "react";
import "./App.css";
import { GameApp } from "./GameApp";
import { Lobby, Menu } from "./Lobby";
import { PlayerHUD } from "./PlayerHUD";

export function App({ game }: { game: GameApp }) {
  const state = useSyncExternalStore(game.subscribe, game.getState);
  return (
    <>
      <PlayerHUD level={game.level} />
      {state.mode === "menu" && <Menu game={game} />}
      {state.mode === "online" && <Lobby game={game} state={state} />}
    </>
  );
}
