import "server-only";
import { getCompetitionByLeagueId, type CompetitionConst } from "@/lib/constants/competitions";
import { todayKey } from "@/lib/utils/date";
import type { Match } from "@/lib/providers/types";

/**
 * The season year to display for a competition RIGHT NOW — computed from today's
 * date, NOT from the provider.
 *
 * This must always resolve the live campaign and can never fail the table. Both
 * previous approaches relied on provider signals and both broke: the API `current`
 * flag sat on the just-finished season (Premier League showed last season), and
 * probing /standings for the "most recent populated" season fired a burst that
 * tripped the per-minute rate limit ("table not available"). Date math has none
 * of those failure modes — no API call, nothing to rate-limit, nothing to go
 * stale — and API-Football labels a season by its STARTING year, which is exactly
 * what this computes:
 *   • calendar-year competitions (MLS, World Cup): the current calendar year
 *     (MLS: last year's season through January, before the new one starts).
 *   • split-year competitions (European leagues, UEFA cups, Nations League,
 *     Aug–May): the current year from August onward, else the previous year.
 */
export function seasonYearFor(comp: CompetitionConst, now: Date = new Date()): number {
  const year = now.getUTCFullYear();
  const splitYear = now.getUTCMonth() >= 7 ? year : year - 1; // 7 = August (0-indexed)
  // The World Cup runs every four years (2026, 2030, …): show the latest edition
  // until the next one, never an empty future year (it went blank on 2027-01-01).
  if (comp.slug === "world-cup") return year - (((year - 2026) % 4) + 4) % 4;
  // The Nations League starts in even years (2024, 2026, …) and runs to the
  // following June; odd-year autumns have no new edition.
  if (comp.slug === "nations-league") return splitYear - (((splitYear % 2) + 2) % 2);
  // MLS is a calendar-year league, but its season doesn't start until late
  // February: on 1 January the new year's list is still empty, which blanked the
  // table, scorers and fixtures and dropped every MLS URL from the sitemap. Keep
  // showing last season through January (audit 2026-11-28, BUG-11).
  if (comp.country === "USA") return now.getUTCMonth() === 0 ? year - 1 : year;
  return splitYear;
}

/** The edition before the current one (last season's results, H2H context). */
export function previousSeasonYear(comp: CompetitionConst, now: Date = new Date()): number {
  const current = seasonYearFor(comp, now);
  if (comp.slug === "world-cup") return current - 4;
  if (comp.slug === "nations-league") return current - 2;
  return current - 1;
}

/**
 * Seasons we serve for a competition: the current one and the one before. In
 * January MLS still displays last season (see seasonYearFor), but the new
 * season's schedule is usually out by then, so that list is served as well:
 * without it the opening fixtures stayed hidden until 1 February.
 */
export function allowedSeasons(comp: CompetitionConst, now: Date = new Date()): number[] {
  const seasons = [seasonYearFor(comp, now), previousSeasonYear(comp, now)];
  // Appended, so the first entry is always the displayed season.
  if (comp.country === "USA" && now.getUTCMonth() === 0) seasons.push(now.getUTCFullYear());
  return seasons;
}

/**
 * Whether a season has nothing left to play, by the calendar. Its fixture list
 * then needs no half-hourly refresh. Without this the finished 2026 World Cup
 * was re-requested every 30 minutes (about 48 requests a day) until the 2030
 * edition, and every European league would be through July, after its last
 * match and before the season year rolls over in August (audit 2026-11-28,
 * PERF-07). Dates sit a few weeks after each competition's usual final day.
 */
export function seasonIsOver(comp: CompetitionConst, season: number, now: Date = new Date()): boolean {
  if (season < seasonYearFor(comp, now)) return true;
  const t = now.getTime();
  if (comp.slug === "world-cup") return t >= Date.UTC(season, 7, 15); // final in mid-July
  if (comp.country === "USA") return t >= Date.UTC(season, 11, 20); // MLS Cup in early December
  return t >= Date.UTC(season + 1, 6, 1); // European seasons end by early June
}

/** Async wrapper so existing `await` / `.then()` call sites keep working. */
export async function currentSeasonYear(comp: CompetitionConst): Promise<number> {
  return seasonYearFor(comp);
}

/**
 * Which competition's table to show by default: the one with games being played
 * (or played today), highest-priority first — so the home/calendar Top Table
 * tracks whatever's live, unless the user picks another. Only competitions that
 * actually have a standings table are eligible (the World Cup is a bracket).
 */
const TABLE_PRIORITY = [
  "premier-league",
  "la-liga",
  "serie-a",
  "bundesliga",
  "ligue-1",
  "mls",
  "nations-league",
  "champions-league",
  "europa-league",
];

export function pickActiveTableSlug(matches: Match[], fallback = "premier-league"): string {
  const today = todayKey();
  const live = new Set<string>();
  const todaySet = new Set<string>();
  for (const m of matches) {
    const slug = getCompetitionByLeagueId(m.competitionId)?.slug;
    if (!slug) continue;
    if (m.status === "live" || m.status === "ht") live.add(slug);
    else if (m.kickoffUtc.slice(0, 10) === today) todaySet.add(slug);
  }
  return (
    TABLE_PRIORITY.find((s) => live.has(s)) ??
    TABLE_PRIORITY.find((s) => todaySet.has(s)) ??
    fallback
  );
}
