import "server-only";
import { createHmac } from "node:crypto";
import { readyDb } from "@/lib/db/neon";
import { windowStart } from "./window";

/**
 * Rate limits that hold across every server instance: a counter per bucket per
 * time window in the database (table rate_limits). The limits that existed
 * before lived in each instance's memory, so they multiplied with the number of
 * instances and reset on every cold start (audit 2026-11-28, SEC-03, SEC-05).
 */

/**
 * Who is asking, as a stable opaque key. Vercel sets x-real-ip itself, so a
 * client cannot forge it. The address is hashed: raw IPs are never stored.
 */
export function clientKey(request: Request): string {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  return createHmac("sha256", process.env.AUTH_SECRET ?? "mft").update(ip).digest("hex").slice(0, 20);
}

/**
 * Count one use of `bucket` in the current window and return the total so far,
 * or null when the database cannot be reached.
 */
export async function hit(bucket: string, windowSeconds: number, now = Date.now()): Promise<number | null> {
  try {
    const sql = await readyDb(2_000);
    if (!sql) return null;
    const rows = (await sql`
      insert into rate_limits (bucket, win, hits)
      values (${bucket}, ${new Date(windowStart(now, windowSeconds)).toISOString()}::timestamptz, 1)
      on conflict (bucket, win) do update set hits = rate_limits.hits + 1
      returning hits
    `) as { hits: number }[];
    return Number(rows[0]?.hits ?? 1);
  } catch {
    return null;
  }
}

/**
 * Whether one more use fits under `max` per window. `whenUnknown` decides what
 * happens without a database: true lets the request through (reads), false
 * refuses it (anything that sends email or spends quota).
 */
export async function allow(bucket: string, windowSeconds: number, max: number, whenUnknown = true): Promise<boolean> {
  const n = await hit(bucket, windowSeconds);
  return n == null ? whenUnknown : n <= max;
}

/** The count so far in the current window, without adding to it; null without a database. */
export async function peek(bucket: string, windowSeconds: number, now = Date.now()): Promise<number | null> {
  try {
    const sql = await readyDb(2_000);
    if (!sql) return null;
    const rows = (await sql`
      select hits from rate_limits
      where bucket = ${bucket} and win = ${new Date(windowStart(now, windowSeconds)).toISOString()}::timestamptz
    `) as { hits: number }[];
    return Number(rows[0]?.hits ?? 0);
  } catch {
    return null;
  }
}
