// Whether to use the touch controls: when the main way to point is a finger.
// Add ?touch to the URL to try them elsewhere.
export const IS_TOUCH =
  new URLSearchParams(location.search).has("touch") ||
  matchMedia("(hover: none) and (pointer: coarse)").matches;
