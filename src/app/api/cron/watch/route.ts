import { NextResponse } from "next/server";
import { dailyUsage, effectiveBudget, lastPlan, lastStatusProblem } from "@/lib/providers/apiFootball";
import { lastDbError, readyDb } from "@/lib/db/neon";
import { alertOwner, alertRecipient } from "@/lib/alerts";
import { findProblems } from "@/lib/alerts/checks";

/**
 * GET /api/cron/watch — every 5 minutes (Vercel Cron, CRON_SECRET). Reads the
 * provider's free /status and pings the database, and emails the owner when the
 * plan has lapsed or shrunk, the day's quota is nearly spent, or the database
 * is unreachable. Costs no provider quota. `?test=1` sends one test email.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The daily limit of the plan the site is built for (API-Football Pro). */
const EXPECTED_LIMIT = 7_500;

export async function GET(request: Request) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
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
  // Housekeeping: counters from finished windows are of no further use.
  if (sql) await sql`delete from rate_limits where win < now() - interval '2 days'`.catch(() => undefined);

  let mailed = 0;
  for (const p of problems) if (await alertOwner(p)) mailed += 1;
  return NextResponse.json({ problems: problems.map((p) => p.key), mailed });
}
