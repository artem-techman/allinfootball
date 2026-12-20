import "server-only";
import { getCompetitionBySlug } from "@/lib/constants/competitions";
import { seasonYearFor } from "@/lib/season";
import { readyDb, withTimeout } from "@/lib/db/neon";
import { PLAYER_INDEX, lastSeasonCounts } from "./entityCopy";
import { entitySlug } from "@/lib/utils/slug";

/**
 * Player pages for search. The SEO job saves every squad player's season profile
 * (from `/players?team=`, ~2 requests per team) under `player:{id}:{season}`;
 * player pages read that copy for robots, so crawling them costs no quota.
 */

/** The season player pages show (the page and the warm-up job must agree). */
export function playerSeason(): number {
  return seasonYearFor(getCompetitionBySlug("premier-league")!);
}

export interface SavedPlayer {
  id: number;
  name: string;
  appearances: number;
  contributions: number;
}

/**
 * Saved players with enough of a season to be worth a search result (the same
 * rule the page uses for noindex: playerIndexable, with last season's record
 * counting early in a new one), most goals + assists first.
 */
export async function savedPlayers(season = playerSeason(), opts: { strict?: boolean } = {}): Promise<SavedPlayer[]> {
  const sql = await readyDb(3_000);
  // `strict` (the sitemap): "could not read" must not look like "no players",
  // or a database hiccup publishes a sitemap missing thousands of URLs.
  if (!sql) {
    if (opts.strict) throw new Error("saved players: database unavailable");
    return [];
  }
  try {
    const seasons = lastSeasonCounts() ? [season, season - 1] : [season];
    const rows = (await withTimeout(
      sql`
        select (body->'player'->>'id')::int as id,
               body->'player'->>'name' as name,
               coalesce((body->'stats'->>'appearances')::int, 0) as apps,
               coalesce((body->'stats'->>'goals')::int, 0) + coalesce((body->'stats'->>'assists')::int, 0) as ga
        from provider_cache
        where key like any(${seasons.map((s) => `player:%:${s}`)})
          and coalesce((body->'stats'->>'appearances')::int, 0) > 0
          and (coalesce((body->'stats'->>'goals')::int, 0) + coalesce((body->'stats'->>'assists')::int, 0) >= ${PLAYER_INDEX.contributions}
               or coalesce((body->'stats'->>'minutes')::int, 0) >= ${PLAYER_INDEX.minutes}
               or (lower(coalesce(body->'player'->>'position', '')) = 'goalkeeper'
                   and coalesce((body->'stats'->>'minutes')::int, 0) >= ${PLAYER_INDEX.keeperMinutes}))
        order by split_part(key, ':', 3) desc, ga desc, apps desc
        limit 20000
      ` as unknown as Promise<{ id: number; name: string; apps: number; ga: number }[]>,
      8_000,
      null as unknown as { id: number; name: string; apps: number; ga: number }[],
    )) as { id: number; name: string; apps: number; ga: number }[] | null;
    if (!rows) throw new Error("saved players: query timed out");
    const seen = new Set<number>(); // one entry per player, this season's first
    return rows
      .filter((r) => r.id && r.name && !seen.has(r.id) && seen.add(r.id))
      .map((r) => ({ id: r.id, name: r.name, appearances: r.apps, contributions: r.ga }));
  } catch (err) {
    if (opts.strict) throw err;
    return [];
  }
}

/**
 * The page slug of each of these players we hold a saved profile for (this
 * season or last). Match pages link only these: a robot is served saved
 * profiles only, so any other player link would be a 404 for it. One query.
 */
export async function savedPlayerSlugs(ids: number[], season = playerSeason()): Promise<Record<number, string>> {
  const unique = [...new Set(ids.filter((id) => Number.isFinite(id) && id > 0))];
  if (!unique.length) return {};
  const sql = await readyDb(3_000);
  if (!sql) return {};
  try {
    const keys = unique.flatMap((id) => [`player:${id}:${season}`, `player:${id}:${season - 1}`]);
    const rows = (await withTimeout(
      sql`
        select (body->'player'->>'id')::int as id, body->'player'->>'name' as name
        from provider_cache where key = any(${keys})
      ` as unknown as Promise<{ id: number; name: string }[]>,
      3_000,
      [],
    )) as { id: number; name: string }[];
    const out: Record<number, string> = {};
    for (const r of rows) if (r.id && r.name) out[r.id] = entitySlug(r.name, r.id);
    return out;
  } catch {
    return {};
  }
}

/**
 * Whether a saved profile exists for this player (this season or last): true,
 * false, or null when the database could not be asked. A robot's 404 must rest
 * on a read that succeeded and found nothing, not on a read that failed.
 * `only`: ask about that one season.
 */
export async function savedProfileExists(id: number, season = playerSeason(), opts: { only?: boolean } = {}): Promise<boolean | null> {
  const sql = await readyDb(3_000);
  if (!sql) return null;
  const keys = [`player:${id}:${season}`, ...(opts.only ? [] : [`player:${id}:${season - 1}`])];
  try {
    const rows = await withTimeout(
      sql`select 1 from provider_cache where key = any(${keys}) limit 1` as unknown as Promise<unknown[]>,
      3_000,
      null as unknown as unknown[],
    );
    return rows ? rows.length > 0 : null;
  } catch {
    return null;
  }
}
