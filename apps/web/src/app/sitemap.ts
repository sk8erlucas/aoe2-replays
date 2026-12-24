import type { MetadataRoute } from "next";
import { GUIDES } from "@/i18n/messages";
import { matchCatalog } from "@/lib/catalog";
import { db } from "@/lib/db";
import { MIN_INDEXED } from "@/lib/matchCatalog";
import { matchPath } from "@/lib/matchSlug";
import { SITE_URL } from "@/lib/site";
import { sitemapPlayers } from "@/lib/sitemapPlayers";
import { isHiddenProfile } from "@/lib/validate";

// Read SITE_URL and the matches at request time, not at build time.
export const dynamic = "force-dynamic";

const MAX_MATCHES = 1000;

// Only online matches, which are public. Uploaded replays never go here.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const matches = await Promise.resolve(
    db()
      .orm.public.Match.orderBy((m) => m.importedAt.desc())
      .limit(MAX_MATCHES)
      .select("id", "importedAt", "mapName", "sourceProfileId", "players")
      .all(),
  ).catch(() => []);
  const { maps, civs } = await matchCatalog().catch(() => ({ maps: [], civs: [] }));
  const groups = [...maps.map((g) => ({ ...g, path: "maps" })), ...civs.map((g) => ({ ...g, path: "civs" }))];
  return [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/tools`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/guides`, changeFrequency: "monthly", priority: 0.6 },
    ...GUIDES.map((slug) => ({ url: `${SITE_URL}/guides/${slug}`, changeFrequency: "monthly" as const, priority: 0.6 })),
    { url: `${SITE_URL}/maps`, changeFrequency: "daily", priority: 0.6 },
    { url: `${SITE_URL}/civs`, changeFrequency: "daily", priority: 0.6 },
    ...groups
      .filter((g) => g.games >= MIN_INDEXED)
      .map((g) => ({ url: `${SITE_URL}/${g.path}/${g.slug}`, changeFrequency: "daily" as const, priority: 0.5 })),
    { url: `${SITE_URL}/stats`, changeFrequency: "daily", priority: 0.3 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    ...matches.map((m) => ({ url: `${SITE_URL}${matchPath(m.id, m.mapName, m.players)}`, lastModified: m.importedAt, priority: 0.5 })),
    ...sitemapPlayers(matches)
      .filter((id) => !isHiddenProfile(id))
      .map((id) => ({ url: `${SITE_URL}/p/${id}`, changeFrequency: "daily" as const, priority: 0.4 })),
  ];
}
