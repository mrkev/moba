import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import "remixicon/fonts/remixicon.css";
import { App } from "./App";
import { GameApp } from "./GameApp";
import "./index.css";
import { Netplay } from "./Netplay";
import { IS_TOUCH } from "./touch";

document.documentElement.classList.toggle("touch", IS_TOUCH);

const game = new GameApp();

ReactDOM.createRoot(document.getElementById("reactRoot")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="netplay" element={<Netplay />} />
        {/* wherever the site is hosted, e.g. under /moba/ */}
        <Route path="*" element={<App game={game} />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
