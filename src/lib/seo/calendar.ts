import "server-only";
import { swr } from "@/lib/cache";
import { COMPETITIONS } from "@/lib/constants/competitions";
import { provider } from "@/lib/providers";
import { allowedSeasons } from "@/lib/season";
import { toDateKey } from "@/lib/utils/date";
import type { Match } from "@/lib/providers/types";

/**
 * The days the match calendar covers: for every season we serve, the span from
 * its first to its last fixture. Any YYYY-MM-DD used to return a page linking to
 * seven more days, so the calendar was an endless crawl path (a crawler reached
 * the year 2096; audit 2026-11-28, SEO-05). An empty day outside every span is
 * now a 404, which is where a crawler stops. A quiet day inside a season (this
 * one or the last) still renders "no matches on this day".
 */
export interface DayRange {
  first: string;
  last: string;
}

/** Pure, exported for tests. */
export function dayRangeOf(matches: Pick<Match, "kickoffUtc">[]): DayRange | null {
  let min = Infinity;
  let max = -Infinity;
  for (const m of matches) {
    const t = Date.parse(m.kickoffUtc);
    if (!Number.isFinite(t)) continue;
    if (t < min) min = t;
    if (t > max) max = t;
  }
  return Number.isFinite(min) ? { first: toDateKey(new Date(min)), last: toDateKey(new Date(max)) } : null;
}

/**
 * One span per season list, or null unless EVERY list loaded with fixtures: a
 * calendar built from only the lists that happened to load is too narrow, and
 * would 404 real matchdays. Pure, exported for tests.
 */
export function calendarSpansOf(lists: Pick<Match, "kickoffUtc">[][]): DayRange[] | null {
  const spans = lists.map(dayRangeOf);
  return spans.length > 0 && spans.every((s): s is DayRange => s != null) ? spans : null;
}

/** True when a day is known to lie outside every season. Unknown spans → false. */
export function outsideCalendar(dateKey: string, spans: DayRange[] | null): boolean {
  return spans != null && !spans.some((s) => dateKey >= s.first && dateKey <= s.last);
}

/** From the saved season lists (no provider request for robots). Null if any is missing. */
export function calendarSpans(): Promise<DayRange[] | null> {
  // A complete answer keeps for an hour; an incomplete one is retried in a minute.
  return swr("calendar:spans", (r: DayRange[] | null) => (r ? 60 * 60 : 60), async () => {
    const lists = await Promise.all(
      COMPETITIONS.flatMap((c) => allowedSeasons(c).map((season) => provider.getFixturesByLeague(c.leagueId, season).catch(() => [] as Match[]))),
    );
    return calendarSpansOf(lists);
  });
}
