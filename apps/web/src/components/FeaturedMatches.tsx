// Home: the stored matches with the highest ratings. Rendered on the server.
import Link from "next/link";
import { formatTime } from "@aoe2-replays/viewer";
import { matchCatalog } from "@/lib/catalog";
import { serverMessages } from "@/lib/pageMeta";

/** With fewer there is no section. */
const MIN_SHOWN = 3;

export async function FeaturedMatches() {
  const featured = await matchCatalog().then((c) => c.featured, () => []);
  if (featured.length < MIN_SHOWN) return null;
  const t = await serverMessages();
  return (
    <section className="section container narrow">
      <h2 className="section-title">{t.home.featuredTitle}</h2>
      <div className="ornament" aria-hidden="true">
        ◆
      </div>
      <p className="section-lead">{t.home.featuredLead}</p>
      <ul className="guide-list catalog-matches">
        {featured.map((m) => (
          <li key={m.id}>
            <Link href={m.path} prefetch={false}>
              {[m.map ?? t.common.unknownMap, m.size, formatTime(m.durationMs), t.home.featuredRating(m.rating)].filter(Boolean).join(" · ")}
            </Link>
            <p className="muted">{m.civs.join(", ")}</p>
          </li>
        ))}
      </ul>
      <p className="tools-more">
        <Link href="/maps">{t.catalog.mapsTitle}</Link> · <Link href="/civs">{t.catalog.civsTitle}</Link>
      </p>
    </section>
  );
}
