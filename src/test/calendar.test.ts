import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { calendarSpansOf, dayRangeOf, outsideCalendar } = await import("@/lib/seo/calendar");

describe("match calendar spans", () => {
  const thisSeason = [{ kickoffUtc: "2026-08-14T19:00:00Z" }, { kickoffUtc: "2027-05-30T15:00:00Z" }, { kickoffUtc: "not a date" }];
  const lastSeason = [{ kickoffUtc: "2025-08-15T19:00:00Z" }, { kickoffUtc: "2026-05-24T15:00:00Z" }];
  const worldCup2022 = [{ kickoffUtc: "2022-11-20T16:00:00Z" }, { kickoffUtc: "2022-12-18T15:00:00Z" }];
  const spans = calendarSpansOf([thisSeason, lastSeason, worldCup2022]);

  it("spans each season from its first to its last fixture, in UK days", () => {
    expect(spans).toEqual([
      { first: "2026-08-14", last: "2027-05-30" },
      { first: "2025-08-15", last: "2026-05-24" },
      { first: "2022-11-20", last: "2022-12-18" },
    ]);
    // 23:30 UTC in June is already the next day in London.
    expect(dayRangeOf([{ kickoffUtc: "2026-06-11T23:30:00Z" }])).toEqual({ first: "2026-06-12", last: "2026-06-12" });
  });

  it("puts far-off days and the gaps between seasons outside", () => {
    expect(outsideCalendar("2096-09-16", spans)).toBe(true);
    expect(outsideCalendar("2019-01-01", spans)).toBe(true);
    expect(outsideCalendar("2026-07-01", spans)).toBe(true); // summer, between seasons
    expect(outsideCalendar("2024-03-10", spans)).toBe(true); // between the 2022 World Cup and 2025/26
  });

  it("keeps quiet days inside this season and the last one", () => {
    expect(outsideCalendar("2026-12-25", spans)).toBe(false);
    expect(outsideCalendar("2025-12-25", spans)).toBe(false);
    expect(outsideCalendar("2022-12-01", spans)).toBe(false);
    expect(outsideCalendar("2027-05-30", spans)).toBe(false);
  });

  it("never 404s on a partial calendar: one missing list means unknown", () => {
    expect(calendarSpansOf([thisSeason, [], worldCup2022])).toBeNull();
    expect(calendarSpansOf([])).toBeNull();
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

  it("sleeps, without polling, until five minutes before the next kick-off", () => {
    // 15:00 is ten minutes away: wake at 14:55.
    expect(calendarPollDelay([at("2026-11-28T12:30:00Z", "finished"), at("2026-11-28T15:00:00Z", "scheduled")], now)).toBe(5 * 60_000);
    // 20:00 is 5h10 away: one sleep of 5h05, no requests in between.
    expect(calendarPollDelay([at("2026-11-28T20:00:00Z", "scheduled")], now)).toBe(305 * 60_000);
  });

  it("does not watch a date whose next kick-off is more than a day away", () => {
    expect(calendarPollDelay([at("2026-12-26T15:00:00Z", "scheduled")], now)).toBeNull();
  });

  it("polls at the live rate when a kick-off is due but not flipped yet", () => {
    expect(calendarPollDelay([at("2026-11-28T14:52:00Z", "scheduled")], now)).toBe(30_000);
    expect(calendarPollDelay([at("2026-11-28T14:40:00Z", "scheduled")], now)).toBe(30_000);
  });

  it("backs off to every five minutes when a match is still \"scheduled\" 15 minutes after kick-off", () => {
    expect(calendarPollDelay([at("2026-11-28T14:30:00Z", "scheduled")], now)).toBe(5 * 60_000);
    expect(calendarPollDelay([at("2026-11-28T14:30:00Z", "scheduled")], now + 2 * 60_000)).toBe(3 * 60_000); // counts down
    // …unless another kick-off is closer than that.
    expect(calendarPollDelay([at("2026-11-28T14:30:00Z", "scheduled"), at("2026-11-28T14:58:00Z", "scheduled")], now)).toBe(3 * 60_000);
  });

  it("stops when nothing can change: all finished, postponed, or scheduled long ago", () => {
    expect(calendarPollDelay([at("2026-11-28T12:30:00Z", "finished"), at("2026-11-28T13:00:00Z", "postponed")], now)).toBeNull();
    expect(calendarPollDelay([at("2026-11-27T20:00:00Z", "scheduled")], now)).toBeNull();
    expect(calendarPollDelay([], now)).toBeNull();
  });
});

describe("calendarPollDelay with a suspended match (BUG-04)", async () => {
  const { calendarPollDelay } = await import("@/components/calendar/pollDelay");
  const now = Date.parse("2026-11-28T15:00:30Z");
  const m = (iso: string, status: "suspended" | "finished") => ({ kickoffUtc: iso, status });
  it("re-reads a match suspended today on the next minute mark", () => {
    expect(calendarPollDelay([m("2026-11-28T14:00:00Z", "suspended")], now)).toBe(30_000);
  });
  it("stops once a same-day restart is no longer plausible", () => {
    expect(calendarPollDelay([m("2026-11-28T09:00:00Z", "suspended")], now)).toBeNull();
  });
});

describe("archive completeness (BUG-08)", async () => {
  const { detailsComplete } = await import("@/lib/db/matchStore");
  it("needs both lineups and both teams' stats", () => {
    const l = [{}, {}] as never[];
    expect(detailsComplete({ lineups: l, stats: l })).toBe(true);
    expect(detailsComplete({ lineups: [], stats: l })).toBe(false);
    expect(detailsComplete({ lineups: l, stats: [{}] as never[] })).toBe(false);
  });
});

describe("seasonIsOver (PERF-07)", async () => {
  const { seasonIsOver } = await import("@/lib/season");
  const { getCompetitionBySlug } = await import("@/lib/constants/competitions");
  const at = (iso: string) => new Date(iso);
  const pl = getCompetitionBySlug("premier-league")!;
  const wc = getCompetitionBySlug("world-cup")!;
  const mls = getCompetitionBySlug("mls")!;

  it("treats the finished World Cup as over, but not during the tournament", () => {
    expect(seasonIsOver(wc, 2026, at("2026-07-10T00:00:00Z"))).toBe(false);
    expect(seasonIsOver(wc, 2026, at("2026-11-30T00:00:00Z"))).toBe(true);
  });

  it("treats a European season as live until July, and over from then until it rolls", () => {
    expect(seasonIsOver(pl, 2026, at("2026-11-30T00:00:00Z"))).toBe(false);
    expect(seasonIsOver(pl, 2026, at("2027-05-20T00:00:00Z"))).toBe(false);
    expect(seasonIsOver(pl, 2026, at("2027-07-10T00:00:00Z"))).toBe(true);
    expect(seasonIsOver(pl, 2025, at("2026-11-30T00:00:00Z"))).toBe(true);
  });

  it("treats MLS as live through the play-offs and over from late December", () => {
    expect(seasonIsOver(mls, 2026, at("2026-12-05T00:00:00Z"))).toBe(false);
    expect(seasonIsOver(mls, 2026, at("2026-12-21T00:00:00Z"))).toBe(true);
    expect(seasonIsOver(mls, 2026, at("2027-01-15T00:00:00Z"))).toBe(true);
  });
});
