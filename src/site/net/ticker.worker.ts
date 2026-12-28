// Timers slow down a lot in background tabs, but not in workers. The host
// uses this to keep the game going for the other player.
setInterval(() => postMessage(null), 15);
