import type { Section } from "@/lib/statsSummary";

type Visit = { section: Section } | { play: "match" | "embed"; id: string };

/**
 * Tells the server about a visit for the public statistics. Nobody waits for it, and nothing depends on it.
 * Uploaded replays aren't told from here: the server counts them when it hands over the data.
 */
export function sendVisit(visit: Visit) {
  fetch("/api/visits", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(visit),
    keepalive: true,
  }).catch(() => {});
}
