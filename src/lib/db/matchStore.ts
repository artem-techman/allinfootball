import "server-only";
import { asJson } from "./lastGood";
import { cache as reactCache } from "react";
import { readyDb, withTimeout } from "@/lib/db/neon";
import { cache } from "@/lib/cache";
import { EVENT_MAPPER_VERSION, fixLegacyEvents } from "@/lib/providers/apiFootball";
import type { Lineup, Match, MatchEvent, MatchStats } from "@/lib/providers/types";

/**
 * Neon-backed football data store — the "own database" layer that decouples what
 * visitors see from the provider's daily quota (built after the 2026-07-10 quota
 * exhaustion took the whole site's data down; moved off Supabase 2026-09-20 when
 * its free-tier project kept auto-pausing).
 *
 * Two jobs:
 *  1. live_snapshot — a single shared row holding the latest live fixtures.
 *     Every /api/live request reads it first; only when it's stale does ONE
 *     request refresh upstream and write back. Shared across ALL instances
 *     (unlike a per-lambda memory cache), and it lets us serve last-known scores
 *     (flagged delayed) when the provider is down or the budget is spent.
 *  2. match_archive — finished matches are immutable, so their full detail bundle
 *     (events/lineups/stats/h2h) is written ONCE on first view after the final
 *     whistle and every later view is served from here with zero provider calls.
 *
 * Everything is best-effort: on any DB failure readers return null and writers
 * no-op, so the provider path still works without the DB. Every query is wrapped
 * in a short timeout so a slow/suspended database can never hang a page.
 */

const REQUEST_TIMEOUT_MS = 3_000;
const LIVE_SNAPSHOT_ID = 1;

export interface ArchivedDetails {
  events: MatchEvent[];
  lineups: Lineup[];
  stats: MatchStats[];
  h2h: Match[];
}

export interface ArchivedMatch {
  match: Match;
  details: ArchivedDetails | null;
}

/* --------------------------------- live snapshot --------------------------------- */

export async function readLiveSnapshot(): Promise<{ matches: Match[]; ageSeconds: number } | null> {
  const sql = await readyDb();
  if (!sql) return null;
  try {
    const rows = await withTimeout(
      sql`select matches, fetched_at from live_snapshot where id = ${LIVE_SNAPSHOT_ID}` as unknown as Promise<
        Array<{ matches: Match[]; fetched_at: string }>
      >,
      REQUEST_TIMEOUT_MS,
      [],
    );
    const row = rows[0];
    if (row) row.matches = asJson(row.matches) as typeof row.matches;
    if (!row || !Array.isArray(row.matches)) return null;
    const ageSeconds = (Date.now() - new Date(row.fetched_at).getTime()) / 1000;
    return { matches: row.matches, ageSeconds };
  } catch {
    return null;
  }
}

export async function writeLiveSnapshot(matches: Match[]): Promise<void> {
  const sql = await readyDb();
  if (!sql) return;
  try {
    await withTimeout(
      sql`
        insert into live_snapshot (id, matches, fetched_at)
        values (${LIVE_SNAPSHOT_ID}, ${JSON.stringify(matches)}::text::jsonb, now())
        on conflict (id) do update
          set matches = excluded.matches, fetched_at = excluded.fetched_at
      ` as unknown as Promise<unknown>,
      REQUEST_TIMEOUT_MS,
      undefined,
    );
  } catch {
    /* best-effort */
  }
}

/* --------------------------------- match archive --------------------------------- */

/**
 * Read a match's archived row. react-cached so generateMetadata and the page
 * body share ONE DB round-trip per request.
 */
export const readArchivedMatch = reactCache(async (id: number): Promise<ArchivedMatch | null> => {
  // Archived rows never change, so keep hits in memory for hours; a miss is
  // re-checked after a minute (the match may get archived meanwhile). Saves a
  // database round-trip — up to ~1 s when Neon's idle compute is waking — on
  // every match page view.
  const memo = cache.get<{ hit: ArchivedMatch | null }>(`archive:${id}`);
  if (memo) return memo.hit;
  const hit = await readArchivedRow(id);
  cache.set(`archive:${id}`, { hit }, hit ? 6 * 60 * 60 : 60);
  return hit;
});

async function readArchivedRow(id: number): Promise<ArchivedMatch | null> {
  const sql = await readyDb();
  if (!sql || !Number.isFinite(id)) return null;
  try {
    const rows = await withTimeout(
      sql`select match, details, mapper_version from match_archive where id = ${id}` as unknown as Promise<
        Array<{ match: Match; details: ArchivedDetails | null; mapper_version: number | null }>
      >,
      REQUEST_TIMEOUT_MS,
      [],
    );
    const row = rows[0];
    if (!row?.match) return null;
    row.match = asJson(row.match) as typeof row.match;
    row.details = asJson(row.details) as typeof row.details;
    const details = row.details
      ? { ...row.details, events: fixLegacyEvents(row.details.events ?? [], row.mapper_version) }
      : null;
    return { match: withResultType(row.match, details?.events ?? []), details };
  } catch {
    return null;
  }
}


/** How long after kickoff an incomplete bundle is held back from the archive. */
const ARCHIVE_WAIT_MS = 24 * 60 * 60_000;
/** How long after kickoff a page view may still try to complete a saved bundle. */
export const ARCHIVE_REPAIR_MS = 14 * 24 * 60 * 60_000;

/** Both teams' lineups and both teams' stats are present. Pure, exported for tests. */
export function detailsComplete(d: Pick<ArchivedDetails, "lineups" | "stats">): boolean {
  return d.lineups.length >= 2 && d.stats.length >= 2;
}

/**
 * Persist a finished match with its detail bundle. A saved row is replaced only
 * by a strictly fuller one (more lineups or stats, nothing lost), so a later
 * bad fetch can't replace a good archive — other corrections happen on read. Callers must only pass finished
 * matches with a non-empty bundle — archiving an empty bundle (e.g. fetched
 * during a provider outage) would freeze the emptiness forever.
 */
export async function archiveFinishedMatch(match: Match, details: ArchivedDetails): Promise<void> {
  const sql = await readyDb();
  if (!sql || match.status !== "finished") return;
  const hasSubstance = details.events.length + details.lineups.length + details.stats.length > 0;
  if (!hasSubstance) return;
  // The archive is written once and served forever, so it must be COMPLETE: if
  // the events feed is still a few seconds behind the final score (a late goal
  // not in it yet), skip — the next view archives the settled version instead.
  const goals = details.events.filter((e) => e.type === "goal" || e.type === "own_goal" || e.type === "penalty").length;
  if (goals < (match.homeScore ?? 0) + (match.awayScore ?? 0)) return;
  // Lineups and stats count too: one failed call on the first view after full
  // time used to freeze "Lineups unavailable" on that match for good (audit
  // 2026-11-28, BUG-08). A day after kickoff we stop waiting and save what
  // exists; a later, fuller reading may still replace it (see the upsert).
  if (!detailsComplete(details) && Date.now() - Date.parse(match.kickoffUtc) < ARCHIVE_WAIT_MS) return;
  try {
    await withTimeout(
      sql`
        insert into match_archive (id, match, details, status, kickoff_utc, competition_id, updated_at, mapper_version)
        values (
          ${match.id},
          ${JSON.stringify(match)}::text::jsonb,
          ${JSON.stringify(details)}::text::jsonb,
          ${match.status},
          ${match.kickoffUtc},
          ${match.competitionId},
          now(),
          ${EVENT_MAPPER_VERSION}
        )
        on conflict (id) do update set
          match = excluded.match,
          details = excluded.details || jsonb_build_object('h2h',
            case when jsonb_array_length(coalesce(excluded.details->'h2h', '[]'::jsonb)) > 0
              then excluded.details->'h2h' else coalesce(match_archive.details->'h2h', '[]'::jsonb) end),
          updated_at = now(),
          mapper_version = excluded.mapper_version
        where jsonb_array_length(coalesce(excluded.details->'events', '[]'::jsonb))
                >= jsonb_array_length(coalesce(match_archive.details->'events', '[]'::jsonb))
          and jsonb_array_length(coalesce(excluded.details->'lineups', '[]'::jsonb))
                >= jsonb_array_length(coalesce(match_archive.details->'lineups', '[]'::jsonb))
          and jsonb_array_length(coalesce(excluded.details->'stats', '[]'::jsonb))
                >= jsonb_array_length(coalesce(match_archive.details->'stats', '[]'::jsonb))
          and jsonb_array_length(coalesce(excluded.details->'lineups', '[]'::jsonb))
              + jsonb_array_length(coalesce(excluded.details->'stats', '[]'::jsonb))
                > jsonb_array_length(coalesce(match_archive.details->'lineups', '[]'::jsonb))
              + jsonb_array_length(coalesce(match_archive.details->'stats', '[]'::jsonb))
      ` as unknown as Promise<unknown>,
      REQUEST_TIMEOUT_MS,
      undefined,
    );
    cache.delete(`archive:${match.id}`); // next view reads the fresh row
  } catch {
    /* best-effort */
  }
}

/**
 * Rows archived before `resultType` existed: infer extra time from the events
 * (an event in minutes 91–120 means extra time was played) and penalties from a
 * recorded shootout score, so "FULL TIME" isn't shown for a 1-0 AET final.
 */
export function withResultType(match: Match, events: MatchEvent[]): Match {
  if (match.status !== "finished" || match.resultType) return match;
  if (match.homePenalty != null && match.awayPenalty != null) return { ...match, resultType: "pen" };
  if (events.some((e) => e.minute > 90)) return { ...match, resultType: "aet" };
  return { ...match, resultType: "ft" };
}

/** Which of these fixture ids are already archived (one query). */
export async function archivedIds(ids: number[]): Promise<Set<number>> {
  const out = new Set<number>();
  if (!ids.length) return out;
  const sql = await readyDb();
  if (!sql) return out;
  try {
    const rows = (await sql`select id from match_archive where id = any(${ids})`) as { id: string | number }[];
    for (const r of rows) out.add(Number(r.id));
  } catch {
    /* treat as none archived */
  }
  return out;
}

/**
 * Who started each of these archived matches: fixture id → starting player ids
 * (both teams). One query that pulls only the ids out of the saved line-ups.
 * Used to count a goalkeeper's clean sheets without a provider request.
 */
export async function startersByMatch(ids: number[]): Promise<Map<number, Set<number>>> {
  const out = new Map<number, Set<number>>();
  if (!ids.length) return out;
  const sql = await readyDb();
  if (!sql) return out;
  try {
    const rows = (await withTimeout(
      // Rows written 25–31 Oct 2026 hold the bundle as a jsonb string (see
      // asJson in lastGood.ts): unwrap those before reading the line-ups.
      sql`select id, jsonb_path_query_array(
            (case when jsonb_typeof(details) = 'string' then (details #>> '{}')::jsonb else details end)->'lineups',
            '$[*].starters[*].playerId') as starters
          from match_archive where id = any(${ids})` as unknown as Promise<{ id: string | number; starters: unknown }[]>,
      REQUEST_TIMEOUT_MS,
      [],
    )) as { id: string | number; starters: unknown }[];
    for (const r of rows) {
      const list = asJson(r.starters);
      if (Array.isArray(list) && list.length) out.set(Number(r.id), new Set(list.map(Number)));
    }
  } catch {
    /* treat as none saved */
  }
  return out;
}
