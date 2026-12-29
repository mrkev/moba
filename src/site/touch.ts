import { useSyncExternalStore } from "react";

// Whether to use the touch controls. Starts with a guess, and then follows
// what the player actually uses: phones can't be trusted to describe
// themselves (Samsung's say they have a mouse that hovers).
// Add ?touch to the URL to always use them.
const forced = new URLSearchParams(location.search).has("touch");

let touch =
  forced ||
  matchMedia("(pointer: coarse)").matches ||
  /Android|iPhone|iPad|Mobile/.test(navigator.userAgent);

const listeners = new Set<() => void>();

function update(value: boolean) {
  if (value !== touch) {
    touch = value;
    listeners.forEach((listener) => listener());
  }
}

window.addEventListener(
  "pointerdown",
  (e) => update(forced || e.pointerType !== "mouse"),
  { capture: true }
);

export const isTouch = () => touch;

export function onTouchChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useTouch = () => useSyncExternalStore(onTouchChange, isTouch);
