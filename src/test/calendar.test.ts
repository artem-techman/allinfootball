import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { dayRangeOf, outsideCalendar } = await import("@/lib/seo/calendar");

describe("match calendar range", () => {
  const range = dayRangeOf([
    { kickoffUtc: "2026-08-14T19:00:00Z" },
    { kickoffUtc: "2026-02-21T20:30:00Z" },
    { kickoffUtc: "2027-05-30T15:00:00Z" },
    { kickoffUtc: "not a date" },
  ]);

  it("spans the first to the last fixture, in UK days", () => {
    expect(range).toEqual({ first: "2026-02-21", last: "2027-05-30" });
    // 23:30 UTC in June is already the next day in London.
    expect(dayRangeOf([{ kickoffUtc: "2026-06-11T23:30:00Z" }])).toEqual({ first: "2026-06-12", last: "2026-06-12" });
  });

  it("puts far-off days outside, and days within the seasons inside", () => {
    expect(outsideCalendar("2096-09-16", range)).toBe(true);
    expect(outsideCalendar("2019-01-01", range)).toBe(true);
    expect(outsideCalendar("2026-02-20", range)).toBe(true);
    expect(outsideCalendar("2026-02-21", range)).toBe(false);
    expect(outsideCalendar("2026-12-25", range)).toBe(false);
    expect(outsideCalendar("2027-05-30", range)).toBe(false);
  });

  it("never 404s when the range is unknown (lists failed to load)", () => {
    expect(dayRangeOf([])).toBeNull();
    expect(outsideCalendar("2096-09-16", null)).toBe(false);
  });
});

describe("calendarPollDelay (when the match list refreshes)", async () => {
  const { calendarPollDelay } = await import("@/components/calendar/pollDelay");
  const now = Date.parse("2026-11-28T14:50:00Z");
  const at = (iso: string, status: string) => ({ kickoffUtc: iso, status }) as { kickoffUtc: string; status: "scheduled" | "live" | "ht" | "finished" | "postponed" };

  it("polls every 30s while a match is live or at half time", () => {
    expect(calendarPollDelay([at("2026-11-28T12:30:00Z", "finished"), at("2026-11-28T14:00:00Z", "live")], now)).toBe(30_000);
    expect(calendarPollDelay([at("2026-11-28T14:00:00Z", "ht")], now)).toBe(30_000);
  });

  it("sleeps until five minutes before the next kick-off, ten minutes at most", () => {
    // 15:00 is ten minutes away: wake at 14:55.
    expect(calendarPollDelay([at("2026-11-28T12:30:00Z", "finished"), at("2026-11-28T15:00:00Z", "scheduled")], now)).toBe(5 * 60_000);
    expect(calendarPollDelay([at("2026-11-28T20:00:00Z", "scheduled")], now)).toBe(10 * 60_000);
  });

  it("polls at the live rate when a kick-off is due but not flipped yet", () => {
    expect(calendarPollDelay([at("2026-11-28T14:52:00Z", "scheduled")], now)).toBe(30_000);
    expect(calendarPollDelay([at("2026-11-28T14:30:00Z", "scheduled")], now)).toBe(30_000);
  });

  it("stops when nothing can change: all finished, postponed, or scheduled long ago", () => {
    expect(calendarPollDelay([at("2026-11-28T12:30:00Z", "finished"), at("2026-11-28T13:00:00Z", "postponed")], now)).toBeNull();
    expect(calendarPollDelay([at("2026-11-27T20:00:00Z", "scheduled")], now)).toBeNull();
    expect(calendarPollDelay([], now)).toBeNull();
  });
});
