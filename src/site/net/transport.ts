import { joinRoom } from "trystero";
import { Selection } from "../match";
import { PlayerSetup } from "../sim/game";
import { Command, PlayerId } from "../sim/types";
import { Vec } from "../sim/vec";
import { Turn } from "./lockstep";

export type PeerId = string;

export type Message =
  // guest to host
  | {
      type: "hello";
      build: string;
      // identifies the browser tab, to give it its seat back after a refresh
      token: string;
      // what it already has, when reconnecting
      match: string | null;
      nextTurn: number;
      selection: Selection;
    }
  | { type: "input"; match: string; move: Vec; commands: Command[] }
  | { type: "checksum"; match: string; tick: number; hash: number }
  | { type: "rematch"; match: string }
  // both ways, in champion select. From the host it also means that's where
  // we are, e.g. after a game.
  | { type: "select"; selection: Selection }
  // host to guest
  | {
      type: "start";
      match: string;
      playerId: PlayerId;
      players: PlayerSetup[];
      // the game so far: turns with inputs, out of all those before `until`
      turns: Turn[];
      until: number;
    }
  | { type: "turn"; match: string; turn: Turn }
  | { type: "reject"; reason: "full" | "build" }
  | { type: "desync"; match: string };

export interface TransportHandlers {
  onJoin(peer: PeerId): void;
  onLeave(peer: PeerId): void;
  onMessage(peer: PeerId, message: Message): void;
  onError(error: "connect-failed" | "signaling-failed"): void;
}

// Reliable, ordered messages between everyone in a room.
export interface Transport {
  send(peer: PeerId, message: Message): void;
  leave(): void;
}

// Peer to peer over WebRTC. Trystero uses public Nostr relays so browsers in
// the same room can find each other; the game itself doesn't go through them.
export function trysteroTransport(
  roomId: string,
  handlers: TransportHandlers
): Transport {
  const room = joinRoom(
    // a new identity per tab, so two tabs in one browser can play each other
    { appId: "mrkev/moba", identity: "none" },
    roomId
  );
  const action = room.makeAction<Message>("game");
  action.onMessage((message, { peerId }) =>
    handlers.onMessage(peerId, message)
  );
  room.onPeerJoin(({ peerId }) => handlers.onJoin(peerId), { replay: true });
  room.onPeerLeave(({ peerId }) => handlers.onLeave(peerId));
  room.onError((error) => {
    console.warn("[net]", error.code, error.message);
    if (error.code === "peer-connect-failed") {
      handlers.onError("connect-failed");
    } else if (error.code === "relay-failed") {
      handlers.onError("signaling-failed");
    }
  });
  return {
    send(peer, message) {
      action.send(message, { target: peer }).catch((error: unknown) => {
        // the peer left; onPeerLeave deals with that
        console.warn("[net] could not send", message.type, error);
      });
    },
    leave() {
      void room.leave();
    },
  };
}
