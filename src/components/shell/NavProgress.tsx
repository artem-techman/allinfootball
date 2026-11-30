"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * A thin bar across the top of the page from the moment an internal link is
 * clicked until the next page is on screen. Pages are rendered on demand, and
 * most have no loading placeholder (one would hide their content from crawlers
 * that do not run scripts: audit 2026-11-28, SEO-09), so without this a click
 * gave no sign of life until the new page arrived.
 */
export function NavProgress() {
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);

  // The new page is on screen: the route changed.
  useEffect(() => {
    setBusy(false);
  }, [pathname]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return; // same page (a tab or filter in the query)
      setBusy(true);
    };
    // Capture phase: Next's <Link> calls preventDefault() in its own click
    // handler, so by the bubble phase every in-app navigation looks cancelled.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Never leave the bar on screen if a navigation is abandoned.
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setBusy(false), 8_000);
    return () => clearTimeout(t);
  }, [busy]);

  if (!busy) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden">
      <div className="h-full w-full origin-left animate-nav-progress bg-accent-gradient motion-reduce:animate-none" />
    </div>
  );
}
