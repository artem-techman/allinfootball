import type { Match } from "@/lib/providers/types";

const IN_PLAY_MS = 30_000;
const LEAD_MS = 5 * 60_000; // start watching five minutes before a kick-off
const OVERDUE_MS = 4 * 60 * 60_000; // "scheduled" long past kick-off: a stale copy or a delayed start
const OVERDUE_FAST_MS = 15 * 60_000; // a late start usually flips within minutes…
const OVERDUE_SLOW_MS = 5 * 60_000; // …after that (called off, time to be confirmed) check now and then
const SUSPENDED_MS = 60_000; // a suspended match is re-read on each minute mark
const HORIZON_MS = 24 * 60 * 60_000; // a kick-off further off than this isn't watched

/**
 * How long the match list waits before its next refresh, or null when nothing
 * on the day can change soon. Between matches it makes no requests at all: the
 * wait runs until five minutes before the next kick-off. Every wait is anchored
 * to the clock (it shrinks as time passes), so the caller can re-read it often. The list used to poll only if a match was
 * already live when the page opened, and stopped when the last live one ended:
 * opened at 14:50, the 15:00 games never went live (audit 2026-11-28, BUG-03).
 * Pure, exported for tests.
 */
export function calendarPollDelay(matches: Pick<Match, "status" | "kickoffUtc">[], now: number): number | null {
  let nextKickoff = Infinity;
  let stuckWait = Infinity;
  let suspended = false;
  for (const m of matches) {
    if (m.status === "live" || m.status === "ht") return IN_PLAY_MS;
    const ko = Date.parse(m.kickoffUtc);
    // A suspended match can resume: check once a minute while a same-day restart is plausible.
    if (m.status === "suspended" && Number.isFinite(ko) && now - ko < OVERDUE_MS) suspended = true;
    if (m.status !== "scheduled") continue;
    if (!Number.isFinite(ko) || ko < now - OVERDUE_MS) continue;
    if (ko - now > LEAD_MS) {
      if (ko < nextKickoff) nextKickoff = ko;
    } else if (now - ko <= OVERDUE_FAST_MS) {
      return IN_PLAY_MS; // about to start, or due and not flipped yet
    } else {
      // Still "scheduled" 15+ minutes after kick-off: check on the 5-minute marks
      // after that (20', 25', … past kick-off), so the wait counts down on the clock.
      const wait = OVERDUE_SLOW_MS - ((now - ko - OVERDUE_FAST_MS) % OVERDUE_SLOW_MS);
      if (wait < stuckWait) stuckWait = wait;
    }
  }
  const untilNext = nextKickoff - now > HORIZON_MS ? null : nextKickoff - now - LEAD_MS; // null also covers "nothing left to play"
  if (suspended) stuckWait = Math.min(stuckWait, SUSPENDED_MS - (now % SUSPENDED_MS));
  if (stuckWait === Infinity) return untilNext;
  return untilNext == null ? stuckWait : Math.min(untilNext, stuckWait);
}
