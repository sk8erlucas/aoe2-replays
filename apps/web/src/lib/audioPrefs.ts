// Music and sound settings of the viewer, kept in this browser.

/** On unless turned off before. */
export function readOn(key: string): boolean {
  try {
    return localStorage.getItem(key) !== "off";
  } catch {
    return true; // storage blocked: the default
  }
}

export function saveOn(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? "on" : "off");
  } catch {
    // storage blocked: lasts this visit
  }
}

export function readVolume(key: string, fallback: number): number {
  try {
    const raw = localStorage.getItem(key);
    const v = Number(raw);
    if (raw !== null && v >= 0 && v <= 1) return v;
  } catch {
    // storage blocked: default volume
  }
  return fallback;
}

export function saveVolume(key: string, v: number) {
  try {
    localStorage.setItem(key, String(v));
  } catch {
    // storage blocked: lasts this visit
  }
}
