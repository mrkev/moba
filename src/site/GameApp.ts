import * as ex from "excalibur";
import { audio } from "./audio";
import { loader } from "./excalibur";
import { MainLevel } from "./MainLevel";
import { BotMatch, NO_SELECTION, Selection, setup } from "./match";
import {
  isHosting,
  randomId,
  rememberHosting,
  roomFromHash,
  roomHash,
  tabToken,
} from "./net/invite";
import { INITIAL_SESSION, Session, SessionState } from "./net/session";
import { trysteroTransport } from "./net/transport";
import { CHAMPION_NAMES } from "./sim/constants";
import { BOT_LEVELS, BotLevel, ChampionName } from "./sim/types";

export type AppState =
  | { mode: "menu" }
  | { mode: "bot"; own: Selection; level: BotLevel; playing: boolean }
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

const BOT_LEVEL_KEY = "moba-bot-level";

function storedBotLevel(): BotLevel {
  try {
    const stored = localStorage.getItem(BOT_LEVEL_KEY);
    return BOT_LEVELS.find((level) => level === stored) ?? "normal";
  } catch {
    return "normal";
  }
}

function botSetup(champion: ChampionName, level: BotLevel) {
  const [player, bot] = setup([champion, randomChampion(champion)]);
  return [player, { ...bot, bot: level }];
}

function randomChampion(except: ChampionName | null = null): ChampionName {
  const options = CHAMPION_NAMES.filter((name) => name !== except);
  return options[Math.floor(Math.random() * options.length)];
}

// What's going on outside of the game itself: the menu, and starting solo and
// online games. Lives outside of React, which only shows it.
export class GameApp {
  readonly level = new MainLevel();
  private state: AppState = { mode: "menu" };
  private session: Session | null = null;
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
    const playing =
      state.mode === "bot"
        ? state.playing
        : state.mode === "online" && state.session.status === "playing";
    audio.playMusic(playing ? "battle" : "menu");
    this.listeners.forEach((listener) => listener());
  }

  playBot() {
    this.setState({
      mode: "bot",
      own: NO_SELECTION,
      level: storedBotLevel(),
      playing: false,
    });
    // load while they choose
    void this.startEngine();
  }

  // Champion select.

  pick(champion: ChampionName) {
    this.select({ champion });
  }

  // a different one each time, so it's clear that something happened
  pickRandom() {
    const own =
      this.state.mode === "bot"
        ? this.state.own
        : this.state.mode === "online"
          ? this.state.session.own
          : NO_SELECTION;
    this.select({ champion: randomChampion(own.champion) });
  }

  setReady(ready: boolean) {
    this.select({ ready });
  }

  setBotLevel(level: BotLevel) {
    if (this.state.mode === "bot" && !this.state.playing) {
      this.setState({ ...this.state, level });
      try {
        localStorage.setItem(BOT_LEVEL_KEY, level);
      } catch {
        // not allowed to remember it
      }
    }
  }

  private select(change: Partial<Selection>) {
    this.session?.select(change);
    if (this.state.mode !== "bot" || this.state.playing) {
      return;
    }
    const own = { ...this.state.own, ...change };
    if (!own.ready || own.champion == null) {
      this.setState({ ...this.state, own });
      return;
    }
    // the bot is always ready
    const { level } = this.state;
    this.setState({ ...this.state, own, playing: true });
    this.level.startMatch(
      new BotMatch(botSetup(own.champion, level), () =>
        this.setState({
          mode: "bot",
          own: { ...own, ready: false },
          level,
          playing: false,
        })
      )
    );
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
      updateTitle();
    };
    // so the host notices from another tab
    const updateTitle = () => {
      const waitingForUs =
        this.state.mode === "online" && this.state.session.status === "select";
      document.title =
        waitingForUs && document.visibilityState === "hidden"
          ? "● Your friend is here!"
          : TITLE;
    };
    document.addEventListener("visibilitychange", updateTitle);
    onChange(INITIAL_SESSION);

    const engine = this.startEngine();
    if (role === "guest") {
      // Load first: after a refresh, the game goes on once we connect.
      await engine;
    }

    const session = new Session({
      role,
      build: BUILD,
      token: tabToken(),
      connect: (handlers) => trysteroTransport(roomId, handlers),
      onMatch: (match) => this.level.startMatch(match),
      onChange,
    });
    this.session = session;
    window.addEventListener("pagehide", () => session.leave());

    if (role === "host") {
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
      displayMode: ex.DisplayMode.FillScreen,
      scenes: { Level: this.level },
      pointerScope: ex.PointerScope.Canvas,
      // the menu already asked
      suppressPlayButton: true,
    });
    await engine.start(loader);
    await engine.goToScene("Level");
  }
}
