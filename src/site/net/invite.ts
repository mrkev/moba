// The room is in the URL's hash: https://example.com/#room=abc123

const ROOM_ID = /^#room=([a-z0-9]+)$/;

export function roomFromHash(hash: string): string | null {
  return ROOM_ID.exec(hash)?.[1] ?? null;
}

export function roomHash(roomId: string): string {
  return `#room=${roomId}`;
}

export function randomId(): string {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 16);
}

// Remembers things about this tab across refreshes.

export function rememberHosting(roomId: string) {
  sessionStorage.setItem("moba-hosting", roomId);
}

export function isHosting(roomId: string): boolean {
  return sessionStorage.getItem("moba-hosting") === roomId;
}

export function tabToken(): string {
  const saved = sessionStorage.getItem("moba-tab");
  if (saved) {
    return saved;
  }
  const token = randomId();
  sessionStorage.setItem("moba-tab", token);
  return token;
}
