import "server-only";
import { swr } from "@/lib/cache";
import { COMPETITIONS } from "@/lib/constants/competitions";
import { provider } from "@/lib/providers";
import { seasonYearFor } from "@/lib/season";
import { toDateKey } from "@/lib/utils/date";
import type { Match } from "@/lib/providers/types";

/**
 * The span of days the match calendar covers: the first to the last fixture of
 * the current seasons. Any YYYY-MM-DD used to return a page linking to seven
 * more days, so the calendar was an endless crawl path (a crawler reached the
 * year 2096; audit 2026-11-28, SEO-05). Empty days outside this span are now a
 * 404, which is where a crawler stops.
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

/** True when a day is known to lie outside the calendar. Unknown range → false. */
export function outsideCalendar(dateKey: string, range: DayRange | null): boolean {
  return range != null && (dateKey < range.first || dateKey > range.last);
}

/** From the saved season lists (no provider request for robots). Null if none loaded. */
export function calendarRange(): Promise<DayRange | null> {
  return swr("calendar:range", (r: DayRange | null) => (r ? 60 * 60 : 60), async () => {
    const lists = await Promise.all(
      COMPETITIONS.map((c) => provider.getFixturesByLeague(c.leagueId, seasonYearFor(c)).catch(() => [] as Match[])),
    );
    return dayRangeOf(lists.flat());
  });
}
