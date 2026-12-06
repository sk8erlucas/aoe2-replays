import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GUIDES } from "@/i18n/messages";
import { pageMeta, serverMessages } from "@/lib/pageMeta";

type Props = { params: Promise<{ slug: string }> };

const guideOf = (slug: string) => GUIDES.find((g) => g === slug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = guideOf((await params).slug);
  if (!slug) return {};
  const guide = (await serverMessages()).guides.list[slug];
  return pageMeta(guide.title, guide.description, `/guides/${slug}`);
}

export default async function GuidePage({ params }: Props) {
  const slug = guideOf((await params).slug);
  if (!slug) notFound();
  const t = await serverMessages();
  const guide = t.guides.list[slug];
  return (
    <main className="page">
      <article className="prose-page">
        <h1>{guide.title}</h1>
        <p className="guide-lead">{guide.description}</p>
        {guide.sections.map((section) => (
          <section key={section.title}>
            <h2>{section.title}</h2>
            <p>{section.text}</p>
          </section>
        ))}
        <p className="guide-back">
          <Link href="/guides">{t.guides.all}</Link>
        </p>
      </article>
    </main>
  );
}
