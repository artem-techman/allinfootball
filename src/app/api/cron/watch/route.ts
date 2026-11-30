import { NextResponse } from "next/server";
import { bearerMatches } from "@/lib/auth/secret";
import { dailyUsage, effectiveBudget, lastPlan, lastStatusProblem } from "@/lib/providers/apiFootball";
import { lastDbError, readyDb } from "@/lib/db/neon";
import { alertOwner, alertRecipient } from "@/lib/alerts";
import { findProblems } from "@/lib/alerts/checks";

/**
 * GET /api/cron/watch — every 5 minutes (Vercel Cron, CRON_SECRET). Reads the
 * provider's free /status and pings the database, and emails the owner when the
 * plan has lapsed or shrunk, the day's quota is nearly spent, or the database
 * is unreachable. Once an hour it also deletes expired rows. Costs no provider
 * quota. `?test=1` sends one test email; `?tidy=1` runs the housekeeping now.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The daily limit of the plan the site is built for (API-Football Pro). */
const EXPECTED_LIMIT = 7_500;

export async function GET(request: Request) {
  if (!bearerMatches(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (new URL(request.url).searchParams.get("test") === "1") {
    const sent = await alertOwner({
      key: `test:${Date.now()}`,
      subject: "Alerts are connected",
      detail: "This is a test. You will get an email like this one when the data plan lapses or shrinks, the day's data quota is nearly used, the database is unreachable or a background job keeps failing.",
    });
    return NextResponse.json({ recipient: Boolean(alertRecipient()), sent });
  }

  let usage = await dailyUsage();
  // One failed reading is common (a slow answer); only two in a row is news.
  if (!usage) {
    await new Promise((r) => setTimeout(r, 20_000));
    usage = await dailyUsage();
  }
  const sql = await readyDb(8_000).catch(() => null);

  const problems = findProblems({
    usage,
    statusProblem: lastStatusProblem,
    plan: lastPlan,
    budget: effectiveBudget(usage?.limit ?? null),
    expectedLimit: EXPECTED_LIMIT,
    databaseUp: sql != null,
    databaseError: sql ? null : lastDbError,
  });
  // Housekeeping, once an hour: rows that can never be used again. Sign-in
  // codes and sessions were never pruned before (audit 2026-11-28, SEC-07).
  let tidied: number | null = null;
  if (sql && (new Date().getUTCMinutes() < 5 || new URL(request.url).searchParams.get("tidy") === "1")) {
    tidied = await Promise.all([
      sql`delete from rate_limits where win < now() - interval '2 days'`,
      sql`delete from login_codes where expires_at < now() - interval '1 day'`,
      sql`delete from sessions where expires_at < now()`,
      sql`delete from provider_cache where key like 'diag:%' and fetched_at < now() - interval '7 days'`,
      sql`delete from provider_cache where (key like 'injuries:%' or key like 'h2hchecked:%' or key like 'archivewait:%' or key like 'archiverepair:%') and fetched_at < now() - interval '45 days'`,
    ]).then(
      (done) => done.length,
      (err) => {
        console.error("[cron:watch] housekeeping failed:", err);
        return null;
      },
    );
  }

  let mailed = 0;
  for (const p of problems) if (await alertOwner(p)) mailed += 1;
  return NextResponse.json({ problems: problems.map((p) => p.key), mailed, ...(tidied != null ? { tidied } : {}) });
}
