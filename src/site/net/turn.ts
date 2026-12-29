// Some networks (offices, some phone carriers) block direct connections. A
// TURN server relays the game for them. Set these when building the site; see
// the README.
const {
  VITE_TURN_URLS: urls,
  VITE_TURN_USERNAME: username,
  VITE_TURN_CREDENTIAL: credential,
} = import.meta.env as Record<string, string | undefined>;

export const TURN_SERVERS = urls
  ? [{ urls: urls.split(","), username, credential }]
  : undefined;
