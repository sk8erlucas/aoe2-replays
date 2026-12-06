"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { EmbedLegal } from "@/components/LegalNotice";
import { PlayerSearch } from "@/components/PlayerSearch";
import { useI18n } from "@/i18n/I18nProvider";

export default function NotFound() {
  const { t } = useI18n();
  // Inside another site's frame: no links that would open the rest of the site in it.
  if (usePathname().startsWith("/embed/")) {
    return (
      <div className="embed">
        <main className="page message-page">
          <h1>{t.notFound.title}</h1>
          <a href="/" target="_blank" rel="noopener">
            {t.embed.open}
          </a>
        </main>
        <EmbedLegal />
      </div>
    );
  }
  return (
    <main className="page message-page">
      <h1>{t.notFound.title}</h1>
      <p className="muted">{t.notFound.text}</p>
      <div className="not-found-search">
        <PlayerSearch size="large" />
      </div>
      <Link href="/">{t.notFound.home}</Link>
    </main>
  );
}
