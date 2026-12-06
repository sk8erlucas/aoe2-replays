import type { Metadata } from "next";
import Link from "next/link";
import { GUIDES } from "@/i18n/messages";
import { pageMeta, serverMessages } from "@/lib/pageMeta";

export async function generateMetadata(): Promise<Metadata> {
  const t = await serverMessages();
  return pageMeta(t.guides.title, t.guides.lead, "/guides");
}

export default async function GuidesPage() {
  const t = await serverMessages();
  return (
    <main className="page">
      <article className="prose-page">
        <h1>{t.guides.title}</h1>
        <p className="guide-lead">{t.guides.lead}</p>
        <ul className="guide-list">
          {GUIDES.map((slug) => (
            <li key={slug}>
              <h2>
                <Link href={`/guides/${slug}`}>{t.guides.list[slug].title}</Link>
              </h2>
              <p>{t.guides.list[slug].description}</p>
            </li>
          ))}
        </ul>
      </article>
    </main>
  );
}
