import { NextResponse } from "next/server";
import { bearerMatches, secretMatches } from "@/lib/auth/secret";
import { brownoutLevel, lastPlan, lastStatusProblem } from "@/lib/providers/apiFootball";
import { readLiveSnapshot } from "@/lib/db/matchStore";
import { db as rawDb, dbProvider, lastDbError, readyDb } from "@/lib/db/neon";
import { redis, getJson } from "@/lib/store/redis";
import { K, type LiveSnapshot } from "@/lib/store/keys";

/** The ingest worker's heartbeat: seconds since its last run and since the live
 *  list was written. null when the store isn't configured. */
async function workerStatus(): Promise<{ lastRunS: number | null; liveAgeS: number | null } | null> {
  const r = redis();
  if (!r) return null;
  try {
    const [lastRun, live] = await Promise.all([
      r.cmd<string | null>("HGET", K.meta, "lastRun"),
      getJson<LiveSnapshot>(r, K.live),
    ]);
    const age = (t: number | null | undefined) => (t ? Math.round((Date.now() - Number(t)) / 1000) : null);
    return { lastRunS: age(lastRun ? Number(lastRun) : null), liveAgeS: age(live?.updatedAt) };
  } catch {
    return { lastRunS: null, liveAgeS: null };
  }
}

/**
 * GET /api/health — for an uptime monitor. Costs no provider quota (/status is
 * free). Public answer is coarse on purpose (exact quota numbers would help an
 * attacker time a drain): status ok | degraded | brownout | down. With
 * `?token=` matching HEALTH_TOKEN it adds usage, budget and snapshot age.
 * Returns 503 when the provider is closed or the database is unreachable, so a
 * plain HTTP monitor alerts without parsing anything.
 */
export const dynamic = "force-dynamic";

const LEVELS = ["ok", "shedding odds/H2H", "shedding team/player detail", "live scores only", "provider closed"];

export async function GET(request: Request) {
  const [brownout, sql, snapshot, worker] = await Promise.all([
    brownoutLevel().catch(() => ({ level: 4, used: null, budget: 0 })),
    readyDb(3_000).catch(() => null),
    readLiveSnapshot().catch(() => null),
    workerStatus(),
  ]);
  const db = sql != null;
  // Once the site reads from the store, a worker that hasn't run for 3 minutes
  // means data is going stale: report "down" so the uptime monitor alerts.
  const storeMode = process.env.DATA_SOURCE === "store";
  const workerStalled = storeMode && (worker?.lastRunS == null || worker.lastRunS > 180);
  const status =
    brownout.level >= 4 || !db || workerStalled
      ? "down"
      : brownout.level >= 2
        ? "brownout"
        : brownout.level === 1
          ? "degraded"
          : "ok";

  // The token is accepted as a Bearer header (preferred: a query string ends up
  // in logs) or as ?token= for a plain uptime monitor; compared in constant time.
  const token = process.env.HEALTH_TOKEN;
  const authed = bearerMatches(request, token) || secretMatches(new URL(request.url).searchParams.get("token"), token);
  const body = {
    status,
    db,
    quota: LEVELS[brownout.level],
    source: storeMode ? "store" : "provider",
    workerLastRunSeconds: worker?.lastRunS ?? null,
    ...(authed
      ? {
          used: brownout.used,
          budget: brownout.budget,
          liveSnapshotAgeSeconds: snapshot ? Math.round(snapshot.ageSeconds) : null,
          storeLiveAgeSeconds: worker?.liveAgeS ?? null,
          providerProblem: lastStatusProblem,
          plan: lastPlan,
          dbPingMs: sql ? await pingMs(sql) : null,
          dbProvider: dbProvider(),
          dbError: db ? null : (lastDbError ?? (await probeDb())),
        }
      : {}),
  };
  return NextResponse.json(body, {
    status: status === "down" ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}

/** The median round trip of five trivial queries: the function-to-database distance. */
async function pingMs(sql: NonNullable<Awaited<ReturnType<typeof readyDb>>>): Promise<number | null> {
  try {
    const times: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const t = performance.now();
      await sql`select 1`;
      times.push(performance.now() - t);
    }
    return Math.round(times.sort((a, b) => a - b)[2] * 10) / 10;
  } catch {
    return null;
  }
}

/** Why the database is unreachable (private health check only). */
async function probeDb(): Promise<string> {
  const sql = rawDb();
  if (!sql) return "no SUPABASE_DB_URL";
  try {
    await sql`select 1`;
    return "select 1 ok (schema setup slow or failing)";
  } catch (err) {
    return err instanceof Error ? err.message.slice(0, 300) : String(err);
  }
}
