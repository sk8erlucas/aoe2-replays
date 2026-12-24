// Each civilization's faded emblem (tools/sprites/ui.py), the watermark the game
// puts on its selection panel. The files are named after the civilization, mostly
// as the replay names it; a few differ.
const ALIASES: Record<string, string> = { hindustanis: "indians" };

let names: Promise<Set<string>> | null = null;
function emblemNames(): Promise<Set<string>> {
  names ??= fetch("/sprites/ui/emblems.json")
    .then((r) => (r.ok ? (r.json() as Promise<string[]>) : []))
    .then((list) => new Set(list))
    .catch(() => new Set<string>());
  return names;
}

/** The emblem file a civilization name maps to, among the known ones (pure, for tests). */
export function emblemName(civ: string | null | undefined, known: Set<string>): string | null {
  if (!civ) return null;
  const n = civ.toLowerCase().replace(/[^a-z]/g, "");
  for (const c of [n, ALIASES[n], n.replace(/s$/, "")]) if (c && known.has(c)) return c;
  return null;
}

/** The URL of a civilization's emblem, or null if there is none. */
export async function emblemUrl(civ: string | null | undefined): Promise<string | null> {
  const name = emblemName(civ, await emblemNames());
  return name ? `/sprites/ui/emblems/${name}.webp` : null;
}
