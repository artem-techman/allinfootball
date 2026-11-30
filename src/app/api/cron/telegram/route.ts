import { NextResponse } from "next/server";
import { bearerMatches } from "@/lib/auth/secret";
import { runTelegram } from "@/lib/telegram/run";
import { postText, telegramEnabled } from "@/lib/telegram";
import { jobFailed, jobOk } from "@/lib/alerts";

/**
 * GET /api/cron/telegram — the channel bot (Vercel Cron, CRON_SECRET).
 * `?test=1` posts a one-off hello to confirm the bot can write to the channel.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!bearerMatches(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!telegramEnabled()) return NextResponse.json({ skipped: "TELEGRAM_BOT_TOKEN / TELEGRAM_CHANNEL not set" });
  if (new URL(request.url).searchParams.get("test") === "1") {
    try {
      const id = await postText("👋 My Football Tracker bot is connected. Goals, results, highlights and the big stories will appear here.");
      return NextResponse.json({ ok: true, messageId: id });
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
    }
  }
  try {
    const result = await runTelegram();
    await jobOk("telegram");
    return NextResponse.json(result);
  } catch (err) {
    // Nobody reads a cron's response body: four failed runs in a row once left
    // no trace of why (audit 2026-11-28, BUG-14). Logged, counted, and mailed
    // to the owner if it keeps happening.
    await jobFailed("telegram", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
