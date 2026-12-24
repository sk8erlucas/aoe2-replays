"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import type { ReplayData } from "@aoe2-replays/shared";
import { ReplayViewer, type PlayerExtra } from "@/components/ReplayViewer";
import { FavoriteButton } from "@/components/FavoriteButton";
import { ShareMenu } from "@/components/ShareMenu";
import { errorText, useI18n } from "@/i18n/I18nProvider";
import type { MatchSummary } from "@/lib/aoe2companion";
import type { MatchIntro } from "@/lib/matchIntro";
import { matchPath } from "@/lib/matchSlug";
import { readReplayJson } from "@/lib/replayJson";
import { sendVisit } from "@/lib/sendVisit";
import { embedCode } from "@/lib/share";

type Load =
  | { kind: "loading"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; data: ReplayData };

/** Ratings and results from aoe2companion, by the replay's player numbers (profile id, else name). */
function playerExtras(data: ReplayData, info: MatchSummary): Map<number, PlayerExtra> {
  const all = info.teams.flatMap((t) => t.players);
  const out = new Map<number, PlayerExtra>();
  for (const p of data.game.players) {
    const hit = all.find((x) => p.profile_id != null && x.profileId === p.profile_id) ?? all.find((x) => x.name === p.name);
    if (hit) out.set(p.number, { rating: hit.rating, ratingDiff: hit.ratingDiff, won: hit.won });
  }
  return out;
}

function Intro({ intro, children }: { intro: MatchIntro | null; children: React.ReactNode }) {
  if (!intro) return <main className="page message-page muted">{children}</main>;
  return (
    <main className="page message-page">
      <h1>{intro.map}</h1>
      <p className="muted">{intro.description}</p>
      {intro.players.length > 0 && (
        <ul className="match-intro-players">
          {intro.players.map((p, i) => (
            <li key={i}>{p.profileId ? <Link href={`/p/${p.profileId}`}>{p.name}</Link> : p.name}</li>
          ))}
        </ul>
      )}
      <p className="muted">{children}</p>
    </main>
  );
}

type PageProps = { matchId: string; intro: MatchIntro | null };

function MatchView({ matchId, intro }: PageProps) {
  const query = useSearchParams();
  const profileId = query.get("p");
  const { t } = useI18n();
  const [load, setLoad] = useState<Load>({ kind: "loading", message: t.match.loading });
  const [notice, setNotice] = useState<string | null>(null);
  const [info, setInfo] = useState<MatchSummary | null>(null);

  // Optional: the match plays fine without it.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/matches/${matchId}/info`)
      .then((res) => (res.ok ? (res.json() as Promise<MatchSummary>) : null))
      .then((m) => {
        if (!cancelled) setInfo(m);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [matchId]);
  const extras = useMemo(() => (info && load.kind === "ready" ? playerExtras(load.data, info) : undefined), [info, load]);

  useEffect(() => {
    let cancelled = false;
    const set = (l: Load) => {
      if (!cancelled) setLoad(l);
    };
    (async () => {
      let res = await fetch(`/api/matches/${matchId}`);
      // A shared link without ?p=: any player of the match has a copy of the replay.
      let source = profileId;
      if (res.status === 404 && !source) {
        const known = await fetch(`/api/matches/${matchId}/info`)
          .then((r) => (r.ok ? (r.json() as Promise<MatchSummary>) : null))
          .catch(() => null);
        const ids = known?.teams.flatMap((team) => team.players.map((p) => p.profileId)) ?? [];
        source = ids.find((id) => id != null)?.toString() ?? null;
      }
      // First visit: download the replay from Microsoft through our server.
      if (res.status === 404 && source) {
        set({ kind: "loading", message: t.match.downloading });
        res = await fetch(`/api/matches/${matchId}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ profileId: source }),
        });
      }
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        set({
          kind: "error",
          message:
            res.status === 404 && (!json?.error?.code || json.error.code === "not_found")
              ? t.match.notFound
              : errorText(t, json?.error?.code, res.status),
        });
        return;
      }
      const dataRes = await fetch(`/api/matches/${matchId}/data`);
      if (!dataRes.ok) {
        set({ kind: "error", message: t.errors.generic(dataRes.status) });
        return;
      }
      const data = await readReplayJson(dataRes);
      if (cancelled) return;
      set({ kind: "ready", data });
      sendVisit({ play: "match", id: matchId });
    })().catch(() => set({ kind: "error", message: t.errors.network }));
    return () => {
      cancelled = true;
    };
    // Texts come from the current language; reloading on a language change is not needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, profileId]);

  if (load.kind === "loading") return <Intro intro={intro}>{load.message}</Intro>;
  if (load.kind === "error") {
    return (
      <main className="page message-page">
        <h1>{t.match.errorTitle}</h1>
        <p className="muted">{load.message}</p>
        {profileId && <Link href={`/p/${profileId}`}>{t.common.backToProfile}</Link>}
      </main>
    );
  }

  const shareTitle = (data: ReplayData) =>
    t.share.matchTitle(data.map.name ?? t.common.mapNumber(data.map.id), data.game.players.map((p) => p.name).join(", "));
  const title = shareTitle(load.data);
  const openingPlayer = load.data.game.players.find((p) => String(p.number) === query.get("bo"))?.number;
  // Theirs are the sounds heard by default: the player whose profile it was opened
  // from (?p=), else the one who recorded it (the profile it was downloaded from).
  const playerOf = (profile: string | number | null | undefined) =>
    profile == null ? undefined : load.data.game.players.find((p) => p.profile_id != null && String(p.profile_id) === String(profile))?.number;
  const owner = playerOf(profileId) ?? playerOf(intro?.recorderProfileId);
  const actions = (
    <div className="replay-actions">
      <span className="badge public">{t.match.online}</span>
      {info?.leaderboardName && <span className="muted">{info.leaderboardName}</span>}
      <FavoriteButton kind="match" targetId={matchId} title={title} onNotice={setNotice} />
      <ShareMenu
        url={`${location.origin}${matchPath(matchId, load.data.map.name, load.data.game.players)}`}
        title={title}
        embed={embedCode(location.origin, matchId, title)}
        onCopied={(what) => setNotice(what === "embed" ? t.share.embedCopied : t.common.linkCopied)}
      />
      {profileId && <Link href={`/p/${profileId}`}>{t.common.backToProfile}</Link>}
      {notice && <p className="notice">{notice}</p>}
    </div>
  );
  return (
    <ReplayViewer data={load.data} actions={actions} extras={extras} openingPlayer={openingPlayer} owner={owner} moment={{ kind: "match", targetId: matchId, title }} />
  );
}

export function MatchPage({ matchId, intro }: PageProps) {
  // useSearchParams needs a Suspense boundary in the App Router.
  return (
    <Suspense fallback={<Intro intro={intro}>…</Intro>}>
      <MatchView matchId={matchId} intro={intro} />
    </Suspense>
  );
}
