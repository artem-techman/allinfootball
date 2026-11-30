/**
 * Crests and player photos are served by the data provider as full-size PNGs
 * (up to 198 KB each) and shown at 12 to 80 px: a page of 60 crests downloaded
 * 2.9 MB (audit 2026-11-28, PERF-02). `/crest/...` (see the route) returns the
 * same image resized to WebP, a few KB each, cached at the CDN.
 */

/** The widths the resizing route serves; anything else is refused. */
export const CREST_SIZES = [48, 96, 128, 192] as const;
export const CREST_KINDS = ["teams", "leagues", "players"] as const;

const SOURCE = /^https:\/\/media(?:-\d+)?\.api-sports\.io\/football\/(teams|leagues|players)\/(\d{1,9})\.png$/;

/** The smallest served width that still looks sharp on a 2x screen. */
export function crestBucket(displayPx: number): (typeof CREST_SIZES)[number] {
  return CREST_SIZES.find((s) => s >= displayPx * 2) ?? CREST_SIZES[CREST_SIZES.length - 1];
}

/**
 * Our resized copy of a provider image, or the URL unchanged when it is not one
 * we resize (flags, news images, anything from another host). Pure, tested.
 */
export function crestUrl(src: string | undefined, displayPx: number): string | undefined {
  if (!src) return src;
  const m = SOURCE.exec(src);
  return m ? `/crest/${crestBucket(displayPx)}/${m[1]}/${m[2]}` : src;
}
