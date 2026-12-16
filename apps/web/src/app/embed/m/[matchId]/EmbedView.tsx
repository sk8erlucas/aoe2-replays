"use client";

import { useState } from "react";
import type { ReplayData } from "@aoe2-replays/shared";
import { EmbedLegal } from "@/components/LegalNotice";
import { ReplayViewer } from "@/components/ReplayViewer";
import { useI18n } from "@/i18n/I18nProvider";
import type { MatchIntro } from "@/lib/matchIntro";
import { readReplayJson } from "@/lib/replayJson";
import { sendVisit } from "@/lib/sendVisit";

type Props = { matchId: string; stored: boolean; path: string; intro: MatchIntro | null };
type Load = { kind: "cover" | "loading" | "error" } | { kind: "ready"; data: ReplayData };

/** A cover until someone presses play: the match and its graphics are several MB the host page shouldn't pay for. */
export function EmbedView({ matchId, stored, path, intro }: Props) {
  const { t } = useI18n();
  const [load, setLoad] = useState<Load>({ kind: "cover" });

  async function start() {
    setLoad({ kind: "loading" });
    try {
      const res = await fetch(`/api/matches/${matchId}/data?stored=1`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setLoad({ kind: "ready", data: await readReplayJson(res) });
      sendVisit({ play: "embed", id: matchId });
    } catch {
      setLoad({ kind: "error" });
    }
  }

  return (
    <div className="embed">
      {load.kind === "ready" ? (
        <ReplayViewer data={load.data} embedPath={path} />
      ) : (
        <>
        <main className="page message-page">
          <h1>{intro?.map ?? t.match.online}</h1>
          {intro && <p className="muted">{intro.description}</p>}
          {load.kind === "error" && <p role="alert">{t.embed.failed}</p>}
          {!stored && <p>{t.embed.notStored}</p>}
          {stored && (
            <p>
              <button type="button" className="primary" onClick={start} disabled={load.kind === "loading"}>
                {load.kind === "loading" ? t.match.loading : t.embed.play}
              </button>
            </p>
          )}
          <a href={path} target="_blank" rel="noopener">
            {t.embed.open}
          </a>
        </main>
        <EmbedLegal />
        </>
      )}
    </div>
  );
}
