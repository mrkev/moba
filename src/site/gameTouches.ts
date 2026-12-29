// a finger that moves further than this in a list is scrolling it
const SCROLL_DISTANCE = 10;

interface Press {
  button: HTMLButtonElement;
  x: number;
  y: number;
  scrollable: boolean;
}

function canScroll(from: Element, root: HTMLElement): boolean {
  for (let el: Element | null = from; el && el !== root; el = el.parentElement) {
    if (
      el.scrollHeight > el.clientHeight &&
      /auto|scroll/.test(getComputedStyle(el).overflowY)
    ) {
      return true;
    }
  }
  return false;
}

// Browsers only click for one finger at a time, so buttons wouldn't work while
// walking, and iPhones magnify what's under a finger that stays down. This
// turns off what browsers do with touches in `root`, and clicks its buttons for
// every finger. Pointer events aren't affected.
export function handleGameTouches(root: HTMLElement): () => void {
  const pressed = new Map<number, Press>();

  const start = (e: TouchEvent) => {
    for (const touch of e.changedTouches) {
      const button =
        touch.target instanceof Element && touch.target.closest("button");
      if (button) {
        pressed.set(touch.identifier, {
          button,
          x: touch.clientX,
          y: touch.clientY,
          scrollable: canScroll(button, root),
        });
      }
    }
    if (
      e.cancelable &&
      !(e.target instanceof Element && canScroll(e.target, root))
    ) {
      e.preventDefault();
    }
  };

  const end = (e: TouchEvent) => {
    // instead of the browser's own click, where it would have made one
    if (e.cancelable) {
      e.preventDefault();
    }
    for (const { identifier, clientX, clientY } of e.changedTouches) {
      const press = pressed.get(identifier);
      pressed.delete(identifier);
      if (!press) {
        continue;
      }
      // what's in a list moves along with the finger
      const scrolled =
        press.scrollable &&
        Math.hypot(clientX - press.x, clientY - press.y) > SCROLL_DISTANCE;
      // sliding off a button before letting go cancels
      if (
        !scrolled &&
        press.button.contains(document.elementFromPoint(clientX, clientY))
      ) {
        press.button.click();
      }
    }
  };

  // also when a touch turns into scrolling
  const cancel = (e: TouchEvent) => {
    for (const { identifier } of e.changedTouches) {
      pressed.delete(identifier);
    }
  };

  // React's own touch listeners can't prevent anything
  root.addEventListener("touchstart", start, { passive: false });
  root.addEventListener("touchend", end, { passive: false });
  root.addEventListener("touchcancel", cancel);
  return () => {
    root.removeEventListener("touchstart", start);
    root.removeEventListener("touchend", end);
    root.removeEventListener("touchcancel", cancel);
  };
}
