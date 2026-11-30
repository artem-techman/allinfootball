"use client";

import { useState } from "react";
import { crestUrl } from "@/lib/utils/crest";

/**
 * Team/competition crest. Crests come from the data API's logo URLs (legally
 * clean — CLAUDE.md section 11).
 *
 * Size: the provider's originals are full-size PNGs (up to 198 KB) shown at 12
 * to 64 px, so they are loaded through /crest (our resized WebP copy, a few KB,
 * see lib/utils/crest). If that copy cannot be made the route redirects to the
 * original, and a load error falls back to the neutral monogram, so a crest
 * never renders blank. `crossOrigin="anonymous"` keeps a CORS-clean copy in the
 * browser cache, so the bracket can be captured to a canvas for Share.
 *
 * `priority` is for the one or two crests that are the page's main image (a
 * match or team header): they load at once instead of lazily.
 */
export function Crest({
  src,
  name,
  size = 24,
  priority = false,
}: {
  src?: string;
  name: string;
  size?: number;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const initials = name.slice(0, 2).toUpperCase();
    return (
      <span
        aria-label={name}
        role="img"
        style={{ width: size, height: size }}
        className="grid shrink-0 place-items-center rounded-full bg-hairline text-[10px] font-semibold text-text-secondary"
      >
        {initials}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={crestUrl(src, size)}
      alt={`${name} crest`}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      crossOrigin="anonymous"
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      onError={() => setFailed(true)}
      className="shrink-0 object-contain"
    />
  );
}
