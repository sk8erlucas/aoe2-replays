"use client";

import { formatTime, visibleFeed, type FeedEntry } from "@aoe2-replays/viewer";
import { useI18n } from "@/i18n/I18nProvider";

const MAX_LINES = 6;

/**
 * Chat, age arrivals and resignations over the map, like the game shows them:
 * each line stays a few seconds (of real time) and fades out. Chat is user
 * content: only ever rendered as text.
 */
export function ChatOverlay({
  feed,
  t,
  windowMs,
  name,
  color,
}: {
  feed: FeedEntry[];
  t: number;
  windowMs: number;
  name: (player: number | null) => string;
  color: (player: number | null) => string | undefined;
}) {
  const { t: tr } = useI18n();
  const lines = visibleFeed(feed, t, { windowMs, max: MAX_LINES });
  if (lines.length === 0) return null;
  const o = tr.chat.overlay;
  return (
    <ol className="chat-overlay" aria-label={o.label}>
      {lines.map((e) => {
        const swatch = color(e.player);
        return (
          <li key={e.id} className={e.kind} style={{ opacity: e.fade }}>
            <span className="time">{formatTime(e.t)}</span>
            {swatch && <span className="swatch" style={{ background: swatch }} aria-hidden="true" />}
            <span className="who">{e.player == null ? tr.chat.system : name(e.player)}</span>
            {e.kind === "chat" && e.team && <span className="team"> {tr.chat.team}</span>}
            {e.kind === "chat" ? ": " : " "}
            <span className="text">
              {e.kind === "chat" ? e.text : e.kind === "age" ? o.advanced(o.ages[e.age ?? 2] ?? "") : o.resigned}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
