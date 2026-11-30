import { NextResponse } from "next/server";
import { provider } from "@/lib/providers";
import { liveBatchFailing } from "@/lib/providers/scoped";

/**
 * GET /api/match?id=<fixtureId> — the live-changing match bundle (match, events,
 * lineups, stats). Used by the match center for client-side polling while a
 * fixture is live. Degrades to a `delayed` flag on provider failure; never
 * crashes (CLAUDE.md section 10).
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = Number(searchParams.get("id"));
  if (!Number.isFinite(id)) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }

  try {
    const [match, events, lineups, stats] = await Promise.all([
      provider.getMatch(id),
      provider.getEvents(id).catch(() => []),
      provider.getLineups(id).catch(() => []),
      provider.getStatistics(id).catch(() => []),
    ]);
    if (!match) return NextResponse.json({ error: "not found" }, { status: 404 });
    // The in-play batch is failing: this is the last known reading, so say so
    // (the page shows its "data may be delayed" notice) and do not cache it.
    if (liveBatchFailing && (match.status === "live" || match.status === "ht" || match.status === "suspended")) {
      return NextResponse.json({ match, events, lineups, stats, delayed: true }, { headers: { "Cache-Control": "no-store" } });
    }
    // Short CDN share: every viewer of a live match polls this same URL. Viewers
    // never step backwards on an older copy (MatchCenter merges monotonically).
    return NextResponse.json(
      { match, events, lineups, stats },
      { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=15" } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    return NextResponse.json(
      { delayed: true, reason: message.includes("FOOTBALL_API_KEY") ? "no_key" : "provider_error" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
}
