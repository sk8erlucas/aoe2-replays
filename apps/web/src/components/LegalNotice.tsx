"use client";

import { useI18n } from "@/i18n/I18nProvider";

const RULES = "Game Content Usage Rules";

/** The notice Microsoft's rules ask for, with its link (docs/LEGAL.md). */
export function LegalNotice({ newTab = false }: { newTab?: boolean }) {
  const { t } = useI18n();
  const [before, after] = t.footer.notice(RULES).split(RULES);
  return (
    <p>
      {before}
      <a href="https://www.xbox.com/en-US/developers/rules" {...(newTab ? { target: "_blank", rel: "noopener" } : {})}>
        {RULES}
      </a>
      {after}
    </p>
  );
}

/** Footer of the embedded viewer. New tab: the rules page can't open inside someone else's frame. */
export function EmbedLegal() {
  return (
    <footer className="legal">
      <LegalNotice newTab />
    </footer>
  );
}
