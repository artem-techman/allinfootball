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
