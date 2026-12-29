import * as ex from "excalibur";
import { loader } from "./excalibur";
import { MainLevel } from "./MainLevel";
import { BotMatch } from "./match";
import {
  isHosting,
  randomId,
  rememberHosting,
  roomFromHash,
  roomHash,
  tabToken,
} from "./net/invite";
import { Session, SessionState } from "./net/session";
import { trysteroTransport } from "./net/transport";
import { IS_TOUCH } from "./touch";

export type AppState =
  | { mode: "menu" }
  | { mode: "bot" }
  | {
      mode: "online";
      role: "host" | "guest";
      inviteUrl: string;
      session: SessionState;
    };

// Both players must run the same code to stay in sync. In a production build
// the file name has a hash of the contents.
const BUILD = new URL(import.meta.url).pathname.split("/").pop() ?? "";

const TITLE = "MOBA";

// What's going on outside of the game itself: the menu, and starting solo and
// online games. Lives outside of React, which only shows it.
export class GameApp {
  readonly level = new MainLevel();
  private state: AppState = { mode: "menu" };
  private readonly listeners = new Set<() => void>();

  constructor() {
    const roomId = roomFromHash(location.hash);
    if (roomId) {
      void this.online(roomId, isHosting(roomId) ? "host" : "guest");
    }
    // e.g. pasting an invite into a tab that already has the game open
    window.addEventListener("hashchange", () => location.reload());
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getState = (): AppState => this.state;

  private setState(state: AppState) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }

  playBot() {
    this.setState({ mode: "bot" });
    const start = () => this.level.startMatch(new BotMatch(start));
    start();
    void this.startEngine();
  }

  hostOnline() {
    const roomId = randomId();
    rememberHosting(roomId);
    // doesn't trigger hashchange
    history.replaceState(null, "", roomHash(roomId));
    void this.online(roomId, "host");
  }

  quit() {
    history.replaceState(null, "", location.pathname + location.search);
    location.reload();
  }

  private async online(roomId: string, role: "host" | "guest") {
    const onChange = (session: SessionState) => {
      this.setState({ mode: "online", role, inviteUrl: location.href, session });
      // so the host notices from another tab
      document.title =
        session.status === "ready" ? "● Your friend is here!" : TITLE;
    };
    onChange({ status: "waiting", desync: false, error: null });

    const engine = this.startEngine();
    if (role === "guest") {
      // the host starts as soon as the guest connects, so load first
      await engine;
    }

    const session = new Session({
      role,
      build: BUILD,
      token: tabToken(),
      connect: (handlers) => trysteroTransport(roomId, handlers),
      onMatch: (match) => this.level.startMatch(match),
      onChange,
      isVisible: () => document.visibilityState === "visible",
    });
    window.addEventListener("pagehide", () => session.leave());

    if (role === "host") {
      document.addEventListener("visibilitychange", () =>
        session.startIfReady()
      );
      const ticker = new Worker(
        new URL("./net/ticker.worker.ts", import.meta.url),
        { type: "module" }
      );
      ticker.onmessage = () => session.update(performance.now());
    }
  }

  private async startEngine() {
    const engine = new ex.Engine({
      backgroundColor: ex.Color.fromHex("#54C0CA"),
      pixelArt: true,
      antialiasing: false,
      // pixelRatio: 2,
      ...(IS_TOUCH
        ? { displayMode: ex.DisplayMode.FillScreen }
        : {
            width: 400,
            height: 500,
            resolution: { width: 200, height: 250 },
            displayMode: ex.DisplayMode.FitScreen,
          }),
      scenes: { Level: this.level },
      pointerScope: ex.PointerScope.Canvas,
      // the menu already asked
      suppressPlayButton: true,
    });
    await engine.start(loader);
    await engine.goToScene("Level");
  }
}
