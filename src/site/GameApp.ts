import * as ex from "excalibur";
import { audio } from "./audio";
import { loader } from "./excalibur";
import {
  canStart,
  createLobby,
  HOST,
  LobbyAction,
  lobbyPlayers,
  LobbyState,
  nextRound,
  playerIdOf,
  seatOf,
  teamSize,
  updateLobby,
} from "./lobbyState";
import { MainLevel } from "./MainLevel";
import { LocalMatch } from "./match";
import {
  isHosting,
  randomId,
  rememberHosting,
  roomFromHash,
  roomHash,
  tabToken,
} from "./net/invite";
import {
  INITIAL_SESSION,
  SavedSession,
  Session,
  SessionState,
} from "./net/session";
import { trysteroTransport } from "./net/transport";
import { loadPreferences, storePreferences } from "./preferences";
import { load, store } from "./storage";

export type AppState =
  | { mode: "menu" }
  | { mode: "solo"; lobby: LobbyState; playing: boolean }
  | {
      mode: "online";
      role: "host" | "guest";
      inviteUrl: string;
      session: SessionState;
    };

// Everyone must run the same code to stay in sync. In a production build the
// file name has a hash of the contents.
const BUILD = new URL(import.meta.url).pathname.split("/").pop() ?? "";

const TITLE = "MOBA";

// how often the host saves the game, in ms, in case the tab crashes
const SAVE_EVERY = 5000;
const savedKey = (roomId: string) => `moba-game-${roomId}`;

function loadSession(roomId: string): SavedSession | null {
  const saved = load("session", savedKey(roomId));
  if (!saved) {
    return null;
  }
  const { build, session } = JSON.parse(saved) as {
    build: string;
    session: SavedSession;
  };
  // another version would replay the game differently
  return build === BUILD ? session : null;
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
      state.mode === "solo"
        ? state.playing
        : state.mode === "online" && ["playing", "paused", "host-left"].includes(state.session.status);
    audio.playMusic(playing ? "battle" : "menu");
    this.listeners.forEach((listener) => listener());
  }

  playSolo() {
    const { name, botLevel, map, pickMode, size } = loadPreferences();
    this.setState({
      mode: "solo",
      lobby: createLobby({
        online: false,
        map,
        pickMode,
        size,
        name,
        botLevel,
      }),
      playing: false,
    });
    // load while they choose
    void this.startEngine();
  }

  // Something the player did in champion select.
  act(action: LobbyAction) {
    const { state } = this;
    if (state.mode === "menu") {
      return;
    }
    if (state.mode === "online") {
      this.session?.act(action);
    } else if (!state.playing) {
      const lobby = updateLobby(state.lobby, HOST, action);
      const playing = canStart(lobby);
      this.setState({ mode: "solo", lobby, playing });
      if (playing) {
        this.level.startMatch(
          new LocalMatch(
            lobby.map,
            playerIdOf(lobby, HOST)!,
            lobbyPlayers(lobby),
            () =>
              this.setState({
                mode: "solo",
                lobby: nextRound(lobby),
                playing: false,
              })
          )
        );
      }
    }
    this.remember(action);
  }

  private remember(action: LobbyAction) {
    const { state } = this;
    if (action.type === "name") {
      storePreferences({ name: action.name });
    } else if (state.mode === "solo") {
      const { map, pickMode } = state.lobby;
      storePreferences({
        map,
        pickMode,
        size: teamSize(state.lobby),
        ...(action.type === "seat" &&
          action.bot && { botLevel: action.bot }),
      });
    }
  }

  // Online, for the host: bots play for whoever is missing.
  continueWithBots() {
    this.session?.continueWithBots();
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
    // so people notice from another tab
    const updateTitle = () => {
      const { state } = this;
      const waitingForUs =
        state.mode === "online" &&
        state.session.status === "lobby" &&
        state.session.lobby != null &&
        !seatOf(state.session.lobby, state.session.you)?.ready &&
        state.session.lobby.seats.filter((s) => s.kind === "player").length > 1;
      document.title =
        waitingForUs && document.visibilityState === "hidden"
          ? "● Your friends are here!"
          : TITLE;
    };
    document.addEventListener("visibilitychange", updateTitle);
    onChange(INITIAL_SESSION);

    const engine = this.startEngine();
    const saved = role === "host" ? loadSession(roomId) : null;
    if (role === "guest" || saved?.game) {
      // Load first: after a refresh, the game goes on once we connect.
      await engine;
    }
    const { name, map, pickMode } = loadPreferences();

    const session = new Session({
      role,
      build: BUILD,
      token: tabToken(),
      name,
      lobby: createLobby({
        online: true,
        map,
        pickMode,
        size: 1,
        name,
        botLevel: "normal",
      }),
      saved,
      connect: (handlers) => trysteroTransport(roomId, handlers),
      onMatch: (match) => this.level.startMatch(match),
      onChange,
    });
    this.session = session;
    const save = () => {
      store(
        "session",
        savedKey(roomId),
        JSON.stringify({ build: BUILD, session: session.save() })
      );
    };
    window.addEventListener("pagehide", () => {
      if (role === "host") save();
      session.leave();
    });

    if (role === "host") {
      setInterval(save, SAVE_EVERY);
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
