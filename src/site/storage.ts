// Things remembered between visits. Browsers can refuse, e.g. in private
// windows; the game works the same without them.

export function load(storage: "local" | "session", key: string): string | null {
  try {
    return (storage === "local" ? localStorage : sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

// null to forget it
export function store(
  storage: "local" | "session",
  key: string,
  value: string | null
) {
  try {
    const place = storage === "local" ? localStorage : sessionStorage;
    if (value == null) place.removeItem(key);
    else place.setItem(key, value);
  } catch {
    // not allowed to, or full
  }
}
