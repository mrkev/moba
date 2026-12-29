import { useSyncExternalStore } from "react";
import { AbilitySlot, ChampionName, ZoneLook } from "./sim/types";

const SOUNDS = [
  "hit",
  "swing",
  "slash",
  "thud",
  "explosion",
  "collapse",
  "fireball",
  "magic",
  "heal",
  "coin",
  "kill",
  "dash",
  "levelUp",
  "pickup",
  "alert",
  "victory",
  "defeat",
  "vanish",
  "click",
  "ready",
] as const;
export type SoundName = (typeof SOUNDS)[number];
export type MusicName = "menu" | "battle";

const VOLUME: Partial<Record<SoundName, number>> = {
  hit: 0.25,
  swing: 0.3,
  coin: 0.3,
  dash: 0.5,
  click: 0.5,
  heal: 0.5,
};
const MUSIC_VOLUME = 0.22;
// the same sound doesn't play again sooner than this, in ms
const MIN_GAP = 70;

export const CAST_SOUNDS: Record<
  ChampionName,
  Record<AbilitySlot, SoundName>
> = {
  cavegirl2: { q: "swing", w: "levelUp", e: "dash", r: "magic" },
  caveman2: { q: "thud", w: "heal", e: "dash", r: "dash" },
  hunter: { q: "swing", w: "click", e: "dash", r: "slash" },
  knight: { q: "thud", w: "magic", e: "dash", r: "slash" },
  samurai: { q: "slash", w: "magic", e: "slash", r: "slash" },
  ninja: { q: "swing", w: "vanish", e: "vanish", r: "magic" },
  sorcerer: { q: "fireball", w: "magic", e: "vanish", r: "magic" },
  monk: { q: "thud", w: "heal", e: "dash", r: "heal" },
};

export const BLAST_SOUNDS: Record<ZoneLook, SoundName | null> = {
  meteor: "explosion",
  slam: "collapse",
  trap: "slash",
  ice: null,
  lightning: "explosion",
  healing: null,
  spin: "swing",
  mark: "explosion",
};

const STORAGE_KEY = "moba-muted";

function storedMuted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

// Sounds and music. Browsers only allow them after the player clicked, tapped
// or typed something.
class GameAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer>>();
  private readonly lastPlayed = new Map<SoundName, number>();
  private wantedMusic: MusicName | null = null;
  private music: { name: MusicName; stop(): void } | null = null;
  private muted = storedMuted();
  private readonly listeners = new Set<() => void>();

  constructor() {
    const unlock = () => this.unlock();
    window.addEventListener("pointerup", unlock);
    window.addEventListener("keydown", unlock);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) void this.context?.suspend();
      else void this.context?.resume();
    });
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly isMuted = () => this.muted;

  toggleMuted() {
    this.muted = !this.muted;
    try {
      localStorage.setItem(STORAGE_KEY, this.muted ? "1" : "0");
    } catch {
      // not allowed to remember it
    }
    if (this.master) {
      this.master.gain.value = this.muted ? 0 : 1;
    }
    this.listeners.forEach((listener) => listener());
  }

  private unlock() {
    if (this.context == null) {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : 1;
      this.master.connect(this.context.destination);
      SOUNDS.forEach((name) => void this.load(name));
      void this.updateMusic();
    }
    if (this.context.state !== "running" && !document.hidden) {
      void this.context.resume();
    }
  }

  private load(name: string): Promise<AudioBuffer> {
    let buffer = this.buffers.get(name);
    if (!buffer) {
      buffer = fetch(`assets/rift/Audio/${name}.mp3`)
        .then((response) => response.arrayBuffer())
        .then((data) => this.context!.decodeAudioData(data));
      buffer.catch((error: unknown) =>
        console.warn("[audio] could not load", name, error)
      );
      this.buffers.set(name, buffer);
    }
    return buffer;
  }

  private async start(name: string, volume: number, loop: boolean) {
    const buffer = await this.load(name);
    const source = this.context!.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const gain = this.context!.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(this.master!);
    source.start();
    return source;
  }

  // volume from 0 to 1, e.g. for things far away
  play(name: SoundName, volume = 1) {
    const { context } = this;
    if (context?.state !== "running" || this.muted || volume <= 0.02) {
      return;
    }
    const now = performance.now();
    if (now - (this.lastPlayed.get(name) ?? -Infinity) < MIN_GAP) {
      return;
    }
    this.lastPlayed.set(name, now);
    this.start(name, volume * (VOLUME[name] ?? 0.6), false).catch(() => {
      // already reported by load
    });
  }

  playMusic(name: MusicName | null) {
    this.wantedMusic = name;
    void this.updateMusic();
  }

  private async updateMusic() {
    if (this.context == null || this.music?.name === this.wantedMusic) {
      return;
    }
    this.music?.stop();
    this.music = null;
    const name = this.wantedMusic;
    if (name == null) {
      return;
    }
    let stopped = false;
    let source: AudioBufferSourceNode | null = null;
    this.music = {
      name,
      stop() {
        stopped = true;
        source?.stop();
      },
    };
    try {
      source = await this.start(name, MUSIC_VOLUME, true);
      // changed while loading
      if (stopped) {
        source.stop();
      }
    } catch {
      // already reported by load
    }
  }
}

export const audio = new GameAudio();

export function useMuted(): boolean {
  return useSyncExternalStore(audio.subscribe, audio.isMuted);
}
