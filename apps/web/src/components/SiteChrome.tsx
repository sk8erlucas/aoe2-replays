"use client";

import { usePathname } from "next/navigation";

/** The site's header and footer: everywhere except the viewer embedded in other sites. */
export function SiteChrome({ children }: { children: React.ReactNode }) {
  return usePathname().startsWith("/embed/") ? null : children;
}
