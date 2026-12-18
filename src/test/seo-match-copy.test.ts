import { describe, it, expect } from "vitest";
import { previewText, reportText, resultFor, seoMatchDescription, seoMatchTitle } from "@/lib/seo/matchCopy";
import type { Match, MatchEvent, Standing } from "@/lib/providers/types";

const m = (over: Partial<Match> = {}): Match => ({
  id: 9, slug: "paris-saint-germain-barcelona-9", competitionId: 2, seasonYear: 2026, round: "League Stage - 3",
  kickoffUtc: "2026-10-21T19:00:00Z", status: "scheduled", homeTeamId: 85, awayTeamId: 529,
  homeTeam: { id: 85, slug: "psg-85", name: "Paris Saint Germain" }, awayTeam: { id: 529, slug: "barcelona-529", name: "Barcelona" },
  competition: { id: 2, slug: "champions-league", name: "UEFA Champions League" }, venueName: "Parc des Princes", city: "Paris", ...over,
});
const res = (id: number, h: number, a: number, homeId: number, awayId: number): Match =>
  m({ id, status: "finished", homeScore: h, awayScore: a, homeTeamId: homeId, awayTeamId: awayId, kickoffUtc: "2025-04-16T19:00:00Z",
      homeTeam: { id: homeId, slug: "x", name: homeId === 85 ? "Paris Saint Germain" : "Barcelona" }, awayTeam: { id: awayId, slug: "y", name: awayId === 85 ? "Paris Saint Germain" : "Barcelona" } });

describe("match SEO copy", () => {
  it("titles follow the search intent of each state", () => {
    expect(seoMatchTitle(m())).toBe("Paris Saint Germain vs Barcelona: kick-off time, team news & lineups (21 Oct)");
    expect(seoMatchTitle(m({ status: "live", homeScore: 1, awayScore: 0 }))).toContain("Paris Saint Germain vs Barcelona LIVE 1–0");
    // The date is added when the title still fits what Google shows; long names keep the keywords instead.
    const short = { homeTeam: { id: 496, slug: "juventus-496", name: "Juventus" }, awayTeam: { id: 492, slug: "napoli-492", name: "Napoli" } };
    expect(seoMatchTitle(m({ ...short, status: "finished", homeScore: 2, awayScore: 0 }))).toBe("Juventus vs Napoli 2–0: stats, lineups & timeline (21 Oct 2026)");
    expect(seoMatchTitle(m({ status: "finished", homeScore: 2, awayScore: 1 }))).toBe("Paris Saint Germain vs Barcelona 2–1: stats, lineups & timeline");
    expect(seoMatchTitle(m({ status: "finished", homeScore: 1, awayScore: 1, homePenalty: 4, awayPenalty: 3 }))).toBe(
      "Paris Saint Germain vs Barcelona 1–1 (4–3 pens): stats, lineups & timeline",
    );
  });
  it("a finished match's description names the scorers, the year, and no shootout kicks", () => {
    const ev = (type: MatchEvent["type"], minute: number, playerName: string) => ({ type, minute, playerName }) as MatchEvent;
    const done = m({ status: "finished", homeScore: 1, awayScore: 1, homePenalty: 4, awayPenalty: 3 });
    const d = seoMatchDescription(done, [ev("goal", 70, "Dembélé"), ev("own_goal", 12, "Araujo"), ev("penalty", 120, "Hakimi")]);
    expect(d).toBe(
      "Paris Saint Germain 1–1 (4–3 pens) Barcelona, UEFA Champions League, Wednesday 21 October 2026. Goals: Araujo 12' (og), Dembélé 70'. Full lineups, match stats and timeline.",
    );
    expect(seoMatchDescription(m({ status: "finished", homeScore: 0, awayScore: 0 }))).not.toContain("Goals:");
    // A goal-fest lists the scorers that fit and says there were more; nothing is cut mid-name.
    const many = Array.from({ length: 9 }, (_, i) => ev("goal", 10 + i * 9, `Scorer Number${i + 1}`));
    const long = seoMatchDescription(m({ status: "finished", homeScore: 5, awayScore: 4 }), many);
    expect(long.split(" Full lineups")[0].length).toBeLessThanOrEqual(160);
    expect(long).toMatch(/Goals: Scorer Number1 10'.* and more\. Full lineups/);
  });
  it("descriptions carry UK kick-off time and land in Google's length range", () => {
    const d = seoMatchDescription(m());
    expect(d).toContain("20:00 UK time");
    expect(d.length).toBeGreaterThan(110);
    expect(d.length).toBeLessThan(175);
  });
  it("preview: venue, form, table and head-to-head in plain sentences", () => {
    const table = [
      { teamId: 85, position: 2, points: 9, groupLabel: null },
      { teamId: 529, position: 5, points: 7, groupLabel: null },
    ] as unknown as Standing[];
    const p = previewText({
      match: m(),
      homeForm: [res(1, 2, 0, 85, 1), res(2, 1, 1, 85, 2), res(3, 0, 1, 85, 3)],
      awayForm: [res(4, 3, 0, 529, 4)],
      h2h: [res(5, 1, 4, 85, 529), res(6, 2, 2, 529, 85)],
      table,
    }).join(" ");
    expect(p).toContain("at Parc des Princes, Paris");
    expect(p).toContain("1 win from their last 3 (W D L)");
    expect(p).toContain("sit 2nd on 9 points");
    expect(p).toContain("Paris Saint Germain won 0, Barcelona won 1 and 1 ended level");
  });
  it("report: winner, scorers in order, penalties and own goals named", () => {
    const ev = [
      { id: "a", matchId: 9, minute: 6, type: "penalty", teamId: 85, playerName: "Dembélé" },
      { id: "b", matchId: 9, minute: 70, type: "own_goal", teamId: 529, playerName: "Koundé" },
      { id: "c", matchId: 9, minute: 80, type: "goal", teamId: 529, playerName: "Yamal" },
      { id: "d", matchId: 9, minute: 85, type: "red", teamId: 529, playerName: "Gavi" },
    ] as MatchEvent[];
    const r = reportText(m({ status: "finished", homeScore: 2, awayScore: 1 }), ev).join(" ");
    expect(r).toContain("Paris Saint Germain edged Barcelona 2–1");
    expect(r).toContain("Dembélé opened the scoring from the penalty spot after 6 minutes");
    expect(r).toContain("an own goal by Koundé (70')");
    expect(r).toContain("Gavi (85') was sent off");
  });
  it("result helper respects the provider's winner flag (penalty shootouts)", () => {
    expect(resultFor(m({ status: "finished", homeScore: 1, awayScore: 1, winnerTeamId: 529 }), 85)).toBe("L");
    expect(resultFor(m({ status: "finished", homeScore: 1, awayScore: 1 }), 85)).toBe("D");
  });
});

describe("kick-off around the world and competition names", () => {
  it("gives the kick-off in Lagos, Johannesburg, Nairobi and New York", async () => {
    const { kickoffAround } = await import("@/lib/seo/matchCopy");
    // 20:00 UK in December (UTC+0).
    expect(kickoffAround("2026-12-19T20:00:00Z")).toBe("21:00 in Lagos, 22:00 in Johannesburg, 23:00 in Nairobi and 15:00 in New York");
    // British Summer Time: Lagos matches the UK clock but is still listed.
    expect(kickoffAround("2026-08-22T14:00:00Z")).toBe("15:00 in Lagos, 16:00 in Johannesburg, 17:00 in Nairobi and 10:00 in New York");
    // A late MLS kick-off: still Saturday evening in New York, Sunday in the UK.
    expect(kickoffAround("2026-12-20T00:30:00Z")).toBe("01:30 in Lagos, 02:30 in Johannesburg, 03:30 in Nairobi and 19:30 Saturday in New York");
    // 21:00 UK in winter is midnight in Nairobi, the next day.
    expect(kickoffAround("2026-12-19T21:00:00Z")).toBe("22:00 in Lagos, 23:00 in Johannesburg, 00:00 Sunday in Nairobi and 16:00 in New York");
  });
});

describe("competition names in match copy", () => {
  it("writes 'in La Liga' but 'in the UEFA Champions League', and adds kick-off around the world", () => {
    const laLiga = m({ competition: { id: 140, slug: "la-liga", name: "La Liga" } } as Partial<Match>);
    const p = previewText({ match: laLiga, homeForm: [], awayForm: [], h2h: [], table: [] }).join(" ");
    expect(p).toContain("in La Liga");
    expect(p).not.toContain("in the La Liga");
    expect(p).toMatch(/Kick-off is \d\d:\d\d in Lagos/);
    const ucl = previewText({ match: m(), homeForm: [], awayForm: [], h2h: [], table: [] }).join(" ");
    expect(ucl).toContain("in the UEFA Champions League");
    expect(seoMatchDescription({ ...laLiga, status: "live" } as Match)).toContain("as they happen in La Liga");
    expect(seoMatchDescription({ ...laLiga, status: "postponed", competition: undefined } as Match)).not.toContain(" in the ");
  });
});
