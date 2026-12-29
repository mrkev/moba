# MOBA

A small MOBA for the browser, for up to three players a side: https://aykev.dev/moba/

- `pnpm dev` runs it locally
- `pnpm test` runs the tests, most of them on the simulation in `src/site/sim`
- every push to `main` is checked and published to GitHub Pages

## Playing online

Games are peer to peer. Opening the invite link is enough on most networks, but
some (offices, some phone carriers) block direct connections. A TURN server gets
around that by relaying the game. To use one, set these repository variables
(Settings > Secrets and variables > Actions > Variables) and deploy again:

- `TURN_URLS`, separated by commas, e.g. `turn:turn.example.com:3478,turns:turn.example.com:5349`
- `TURN_USERNAME`
- `TURN_CREDENTIAL`

They end up in the published site, where anyone can read them, so use
credentials made just for this, with a usage limit.

---

# Template for a library with React + TypeScript + Vite

- `build:site` build the website to `docs`, so it can be served on Github Pages
- `build:lib` build the library to `dist`, where `package.json` is configured to expect it

**NOTE: Make sure to search and replace all instances of `"NEW_LIB"` with the appropriate value for your library**
