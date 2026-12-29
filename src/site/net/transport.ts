import { joinRoom } from "trystero";
import { LobbyAction, LobbyState, MapId, PersonId } from "../lobbyState";
import { PlayerSetup } from "../sim/game";
import { ChampionName, Command, PlayerId } from "../sim/types";
import { Vec } from "../sim/vec";
import { Turn } from "./lockstep";
import { TURN_SERVERS } from "./turn";

export type PeerId = string;

export type Message =
  // guest to host
  | {
      type: "hello";
      build: string;
      // identifies the browser tab, to give it its seat back after a refresh
      token: string;
      name: string;
      // what it already has, when reconnecting
      match: string | null;
      nextTurn: number;
      champion: ChampionName | null;
    }
  | { type: "action"; action: LobbyAction }
  | { type: "input"; match: string; move: Vec; commands: Command[] }
  | { type: "checksum"; match: string; tick: number; hash: number }
  | { type: "rematch"; match: string }
  // host to guest
  // means the lobby is where we are, e.g. after a game
  | { type: "lobby"; lobby: LobbyState; you: PersonId }
  | {
      type: "start";
      match: string;
      map: MapId;
      playerId: PlayerId;
      players: PlayerSetup[];
      // the game so far: turns with inputs, out of all those before `until`
      turns: Turn[];
      until: number;
      lobby: LobbyState;
      you: PersonId;
    }
  | { type: "turn"; match: string; turn: Turn }
  // paused while there's anyone
  | { type: "waiting-for"; missing: string[] }
  | { type: "reject"; reason: "full" | "started" | "build" }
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
    {
      appId: "mrkev/moba",
      identity: "none",
      ...(TURN_SERVERS && { turnConfig: TURN_SERVERS }),
    },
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
