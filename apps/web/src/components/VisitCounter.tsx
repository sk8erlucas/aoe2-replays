"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { sendVisit } from "@/lib/sendVisit";
import { sectionOf } from "@/lib/statsSummary";

/** Counts each page opened, by section: the address itself isn't sent. */
export function VisitCounter() {
  const pathname = usePathname();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    const section = sectionOf(pathname);
    if (section) sendVisit({ section });
  }, [pathname]);
  return null;
}
