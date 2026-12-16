import type { PlayKind, Section } from "@/lib/statsSummary";

type Visit = { section: Section } | { play: PlayKind; id: string };

/** Tells the server about a visit for the public statistics. Nobody waits for it, and nothing depends on it. */
export function sendVisit(visit: Visit) {
  fetch("/api/visits", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(visit),
    keepalive: true,
  }).catch(() => {});
}
