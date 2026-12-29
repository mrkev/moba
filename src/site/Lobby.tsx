import { useState } from "react";
import { AppState, GameApp } from "./GameApp";
import "./hud.css";
import { useTouch } from "./touch";

export function Menu({ game }: { game: GameApp }) {
  return (
    <div className="hud hud-overlay">
      <div className="hud-panel hud-dialog">
        <h1>MOBA</h1>
        <button onClick={() => game.hostOnline()}>Play with a friend</button>
        <button onClick={() => game.playBot()}>Play against a bot</button>
      </div>
    </div>
  );
}

function InviteLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const touch = useTouch();
  return (
    <div className="hud-invite">
      <input
        readOnly
        value={url}
        aria-label="Invite link"
        onFocus={(e) => e.currentTarget.select()}
      />
      <button
        onClick={() => {
          navigator.clipboard.writeText(url).then(
            () => setCopied(true),
            // not allowed; the link can still be selected
            () => setCopied(false)
          );
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
      {touch && "share" in navigator && (
        <button
          onClick={() => {
            navigator.share({ title: "Play MOBA with me", url }).catch(() => {
              // closed without sharing
            });
          }}
        >
          Share
        </button>
      )}
    </div>
  );
}

const ERRORS = {
  "connect-failed":
    "Found each other, but couldn't connect. One of your networks may be blocking direct connections; try another one, like a phone hotspot.",
  "signaling-failed":
    "Couldn't reach the servers that help players find each other. Check your connection and refresh.",
};

// Everything about the connection, on top of the game.
export function Lobby({
  game,
  state,
}: {
  game: GameApp;
  state: AppState & { mode: "online" };
}) {
  const { role, inviteUrl } = state;
  const { status, desync, error } = state.session;
  const host = role === "host";

  if (status === "playing") {
    return desync ? (
      <div className="hud hud-panel hud-banner">
        {host
          ? "The two games no longer match. Ask your friend to refresh."
          : "The two games no longer match. Refresh to fix it."}
      </div>
    ) : null;
  }

  return (
    <div className="hud hud-overlay">
      <div className="hud-panel hud-dialog">
        {status === "waiting" && host && (
          <>
            <h2>Invite a friend</h2>
            <div>Send them this link. The game starts when they open it.</div>
            <InviteLink url={inviteUrl} />
            <div className="hud-dim">Keep this tab open.</div>
          </>
        )}
        {status === "waiting" && !host && (
          <>
            <h2>Joining your friend’s game…</h2>
            <div className="hud-dim">They need to have the game open.</div>
          </>
        )}
        {status === "ready" && <h2>Your friend is here!</h2>}
        {status === "opponent-left" && (
          <>
            <h2>Your friend disconnected</h2>
            <div>The game is paused until they’re back.</div>
            {host && <InviteLink url={inviteUrl} />}
          </>
        )}
        {status === "full" && <h2>This game already has two players</h2>}
        {status === "build-mismatch" && (
          <>
            <h2>You have different versions of the game</h2>
            <div>Both of you should refresh the page.</div>
          </>
        )}
        {error && <div className="hud-error">{ERRORS[error]}</div>}
        <button onClick={() => game.quit()}>Back to menu</button>
      </div>
    </div>
  );
}
