// Share links for a page. Plain URLs to each site's share form: no scripts or
// trackers from them are loaded on our pages.

export type ShareSite = "whatsapp" | "x" | "reddit" | "telegram";

export function shareLinks(url: string, title: string): Array<{ site: ShareSite; href: string }> {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  return [
    { site: "whatsapp", href: `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}` },
    { site: "x", href: `https://x.com/intent/post?text=${t}&url=${u}` },
    { site: "reddit", href: `https://www.reddit.com/submit?url=${u}&title=${t}` },
    { site: "telegram", href: `https://t.me/share/url?url=${u}&text=${t}` },
  ];
}

const escapeAttribute = (v: string) =>
  v.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * HTML for putting a match's viewer in another site. The title has player names,
 * which come from the replay: escaped, since it ends up in someone else's page.
 */
export function embedCode(origin: string, matchId: string, title: string): string {
  return `<iframe src="${origin}/embed/m/${matchId}" title="${escapeAttribute(title)}" width="800" height="500" style="border:0;max-width:100%" loading="lazy" allowfullscreen></iframe>`;
}
