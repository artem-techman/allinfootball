import type { Match } from "@/lib/providers/types";

const IN_PLAY_MS = 30_000;
const LEAD_MS = 5 * 60_000; // start watching five minutes before a kick-off
const OVERDUE_MS = 4 * 60 * 60_000; // "scheduled" long past kick-off: a stale copy or a delayed start
const MAX_SLEEP_MS = 10 * 60_000;

/**
 * How long the match list waits before its next refresh, or null when nothing
 * on the day can change any more. The list used to poll only if a match was
 * already live when the page opened, and stopped when the last live one ended:
 * opened at 14:50, the 15:00 games never went live (audit 2026-11-28, BUG-03).
 * Pure, exported for tests.
 */
export function calendarPollDelay(matches: Pick<Match, "status" | "kickoffUtc">[], now: number): number | null {
  let nextKickoff = Infinity;
  for (const m of matches) {
    if (m.status === "live" || m.status === "ht") return IN_PLAY_MS;
    if (m.status !== "scheduled") continue;
    const ko = Date.parse(m.kickoffUtc);
    if (!Number.isFinite(ko) || ko < now - OVERDUE_MS) continue;
    if (ko - now <= LEAD_MS) return IN_PLAY_MS; // about to start, or due and not flipped yet
    if (ko < nextKickoff) nextKickoff = ko;
  }
  if (nextKickoff === Infinity) return null;
  return Math.min(nextKickoff - now - LEAD_MS, MAX_SLEEP_MS);
}
