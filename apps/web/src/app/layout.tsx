import type { Metadata } from "next";
import Image from "next/image";
import localFont from "next/font/local";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { AccountControls } from "@/components/AccountControls";
import { AccountProvider } from "@/components/AccountProvider";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { LegalNotice } from "@/components/LegalNotice";
import { PlayerSearch } from "@/components/PlayerSearch";
import { SiteChrome } from "@/components/SiteChrome";
import { VisitCounter } from "@/components/VisitCounter";
import { I18nProvider } from "@/i18n/I18nProvider";
import { MESSAGES, REPO_URL, pickLocale } from "@/i18n/messages";
import { currentSession, publicAccount } from "@/lib/auth";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

// Variable fonts (latin subset) kept in the repo, so the build never depends on
// Google Fonts answering. Both SIL Open Font License (src/fonts/OFL-*.txt).
const cinzel = localFont({
  src: "../fonts/cinzel-latin.woff2",
  weight: "400 900",
  variable: "--font-cinzel",
  display: "swap",
});
const montserrat = localFont({
  src: "../fonts/montserrat-latin.woff2",
  weight: "100 900",
  variable: "--font-montserrat",
  display: "swap",
});

// The user's choice (cookie) wins over the browser's languages.
async function currentLocale() {
  return pickLocale((await cookies()).get("lang")?.value, (await headers()).get("accept-language"));
}

export async function generateMetadata(): Promise<Metadata> {
  const locale = await currentLocale();
  const t = MESSAGES[locale];
  const image = { url: "/images/og.jpg", width: 1200, height: 630, alt: t.meta.imageAlt };
  return {
    metadataBase: new URL(SITE_URL),
    title: "AoE2 Replays",
    description: t.meta.description,
    openGraph: {
      type: "website",
      siteName: "AoE2 Replays",
      title: "AoE2 Replays",
      description: t.meta.description,
      url: "/",
      locale: locale === "es" ? "es_AR" : "en_US",
      images: [image],
    },
    twitter: { card: "summary_large_image", title: "AoE2 Replays", description: t.meta.description, images: [image] },
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const locale = await currentLocale();
  const t = MESSAGES[locale];
  // With the database down the site still works, just logged out.
  const session = await currentSession().catch(() => null);
  return (
    <html lang={locale} className={`${cinzel.variable} ${montserrat.variable}`}>
      <body>
        <I18nProvider initial={locale}>
          <AccountProvider account={session ? publicAccount(session.user) : null}>
          <VisitCounter />
          <div className="app">
            <SiteChrome>
            <header className="topbar">
              <Link href="/" className="brand">
                <Image src="/images/logo.svg" alt="" width={30} height={30} priority />
                AoE2 Replays
              </Link>
              <nav className="topnav">
                <Link href="/#upload">{t.nav.upload}</Link>
                <Link href="/favorites">{t.nav.favorites}</Link>
                <Link href="/tools">{t.nav.tools}</Link>
                <Link href="/stats" className="wide-only">{t.nav.stats}</Link>
                <a href={REPO_URL} className="wide-only">GitHub</a>
              </nav>
              <PlayerSearch />
              <AccountControls />
              <LanguageSwitcher />
            </header>
            </SiteChrome>
            {children}
            <SiteChrome>
            <footer className="legal">
              <LegalNotice />
              <p>
                <span className="legal-project">
                  {t.footer.project} <a href={REPO_URL}>{t.footer.source}</a> ·{" "}
                </span>
                <Link href="/guides">{t.guides.title}</Link> ·{" "}
                <Link href="/maps">{t.catalog.mapsTitle}</Link> · <Link href="/civs">{t.catalog.civsTitle}</Link> ·{" "}
                <Link href="/stats">{t.nav.stats}</Link> · <Link href="/privacy">{t.footer.privacy}</Link>
              </p>
            </footer>
            </SiteChrome>
          </div>
          </AccountProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
