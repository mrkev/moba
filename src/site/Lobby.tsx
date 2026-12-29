import { useState } from "react";
import { AppState, GameApp } from "./GameApp";
import "./hud.css";
import { useTouch } from "./touch";

export function Menu({ game }: { game: GameApp }) {
  return (
    <div className="hud hud-overlay">
      <div className="hud-panel hud-dialog">
        <h1>MOBA</h1>
        <button onClick={() => game.hostOnline()}>Play with friends</button>
        <button onClick={() => game.playSolo()}>Play against bots</button>
      </div>
    </div>
  );
}

export function InviteLink({ url }: { url: string }) {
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

export function ConnectionError({
  error,
}: {
  error: keyof typeof ERRORS | null;
}) {
  return error && <div className="hud-error">{ERRORS[error]}</div>;
}

const names = new Intl.ListFormat("en", { type: "conjunction" });

// Everything about the connection, on top of the game.
export function Connection({
  game,
  state,
}: {
  game: GameApp;
  state: AppState & { mode: "online" };
}) {
  const { role, inviteUrl } = state;
  const { status, desync, error, missing } = state.session;
  const host = role === "host";

  if (status === "playing") {
    return desync ? (
      <div className="hud hud-panel hud-banner">
        {host
          ? "Someone’s game no longer matches yours. Ask them to refresh."
          : "Your game no longer matches the host’s. Refresh to fix it."}
      </div>
    ) : null;
  }

  return (
    <div className="hud hud-overlay">
      <div className="hud-panel hud-dialog">
        {status === "connecting" && (
          <>
            <h2>Joining your friend’s game…</h2>
            <div className="hud-dim">They need to have the game open.</div>
          </>
        )}
        {status === "paused" && (
          <>
            <h2>{names.format(missing)} disconnected</h2>
            <div>The game is paused until they’re back.</div>
            {host && (
              <>
                <InviteLink url={inviteUrl} />
                <button onClick={() => game.continueWithBots()}>
                  Let a bot play for them
                </button>
                <div className="hud-dim">
                  They can still come back and take over.
                </div>
              </>
            )}
          </>
        )}
        {status === "host-left" && (
          <>
            <h2>The host disconnected</h2>
            <div>The game goes on once they’re back.</div>
          </>
        )}
        {status === "started" && (
          <>
            <h2>They’re in the middle of a game</h2>
            <div>Stay here to join the next one.</div>
          </>
        )}
        {status === "full" && (
          <>
            <h2>This game is full</h2>
            <div>You’ll join if someone leaves.</div>
          </>
        )}
        {status === "build-mismatch" && (
          <>
            <h2>You have different versions of the game</h2>
            <div>Everyone should refresh the page.</div>
          </>
        )}
        <ConnectionError error={error} />
        <button onClick={() => game.quit()}>Back to menu</button>
      </div>
    </div>
  );
}
