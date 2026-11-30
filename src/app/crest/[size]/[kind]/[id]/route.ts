import sharp from "sharp";
import { CREST_KINDS, CREST_SIZES } from "@/lib/utils/crest";

/**
 * GET /crest/{size}/{kind}/{id} — a club crest, competition logo or player
 * photo from the data provider's image CDN, resized to WebP. The response is
 * cached at the CDN for 30 days, so each image is resized about once a month.
 * Only the fixed sizes and kinds are accepted: this is not an open image proxy.
 * If the original cannot be fetched or resized, the browser is sent to it
 * directly, so an image is never broken by this route.
 */
export const runtime = "nodejs";

const CACHE = "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=31536000";

export async function GET(_request: Request, { params }: { params: Promise<{ size: string; kind: string; id: string }> }) {
  const { size, kind, id } = await params;
  const width = Number(size);
  // The size is matched as written: "48.0", "048" or "0x30" also equal 48 as
  // numbers, and each spelling would be its own cache entry and its own resize.
  if (!(CREST_SIZES as readonly number[]).some((s) => String(s) === size) || !(CREST_KINDS as readonly string[]).includes(kind) || !/^[1-9]\d{0,8}$/.test(id)) {
    return new Response("Not found", { status: 404 });
  }
  const source = `https://media.api-sports.io/football/${kind}/${id}.png`;
  try {
    const res = await fetch(source, { cache: "no-store", signal: AbortSignal.timeout(6_000) });
    if (!res.ok) throw new Error(`source ${res.status}`);
    const out = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize(width, width, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    return new Response(new Uint8Array(out), {
      headers: { "Content-Type": "image/webp", "Cache-Control": CACHE, "Access-Control-Allow-Origin": "*" },
    });
  } catch {
    return new Response(null, { status: 302, headers: { Location: source, "Cache-Control": "public, max-age=60, s-maxage=300" } });
  }
}
