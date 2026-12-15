import { describe, expect, it } from "vitest";
import { recordScope, statsDescription, statsSummary, teamRecords } from "@/lib/seo/competitionStats";
import type { Standing, TopScorer } from "@/lib/providers/types";

const scorer = (playerId: number, name: string, team: string, goals: number, assists: number): TopScorer =>
  ({ competitionId: 2, seasonYear: 2026, playerId, teamId: playerId * 10, goals, assists, rank: 1, player: { id: playerId, slug: "", name }, team: { id: playerId * 10, slug: "", name: team } }) as TopScorer;

const row = (teamId: number, name: string, position: number, s: Partial<Standing>): Standing => ({
  competitionId: 2,
  seasonYear: 2026,
  groupLabel: null,
  position,
  teamId,
  played: 6,
  won: 0,
  drawn: 0,
  lost: 0,
  gf: 0,
  ga: 0,
  gd: 0,
  points: 0,
  form: [],
  team: { id: teamId, slug: "", name } as Standing["team"],
  ...s,
});

const table = [
  row(1, "Arsenal", 1, { won: 5, gf: 20, ga: 4, gd: 16 }),
  row(2, "Bayern", 2, { won: 5, gf: 22, ga: 8, gd: 14 }),
  row(3, "Inter", 3, { won: 4, gf: 10, ga: 2, gd: 8 }),
  row(4, "Lille", 4, { won: 1, gf: 5, ga: 15, gd: -10 }),
];

describe("competition stats page", () => {
  it("names the team records, ties going to the team placed higher", () => {
    expect(teamRecords(table)).toEqual([
      { label: "Most goals scored", teamId: 2, teamName: "Bayern", value: "22 in 6 matches" },
      { label: "Fewest goals conceded", teamId: 3, teamName: "Inter", value: "2 in 6 matches" },
      { label: "Most wins", teamId: 1, teamName: "Arsenal", value: "5 of 6" },
      { label: "Best goal difference", teamId: 1, teamName: "Arsenal", value: "+16" },
    ]);
  });

  it("says nothing about teams before four have played", () => {
    expect(teamRecords(table.slice(0, 3))).toEqual([]);
    expect(teamRecords(table.map((r) => ({ ...r, played: 0 })))).toEqual([]);
  });

  it("leads with who tops each category", () => {
    const scorers = [scorer(1, "K. Mbappé", "Real Madrid", 9, 2), scorer(2, "H. Kane", "Bayern", 7, 6)];
    const assists = [scorer(2, "H. Kane", "Bayern", 7, 6), scorer(3, "B. Saka", "Arsenal", 3, 5)];
    expect(statsSummary("UEFA Champions League", "2026/27", scorers, assists, table)).toBe(
      "K. Mbappé (Real Madrid) leads the UEFA Champions League scoring charts for 2026/27 with 9 goals. Most assists: H. Kane (Bayern), 6. Most goals and assists combined: H. Kane (Bayern), 13. Best attack: Bayern, 22 in 6 matches. Best defence: Inter, 2 goals conceded in 6 matches.",
    );
    expect(statsDescription("UEFA Champions League", "2026/27", scorers, assists)).toBe(
      "Top scorer: K. Mbappé (9), most assists: H. Kane (6). UEFA Champions League stats for 2026/27: top scorers, assists, goals plus assists and team records, updated after every match.",
    );
  });

  it("shares the lead between level players and stays quiet with no data", () => {
    const level = [scorer(1, "A", "X", 4, 0), scorer(2, "B", "Y", 4, 0)];
    expect(statsSummary("Serie A", "2026/27", level, [], [])).toBe("A (X) and B (Y) share the lead in the Serie A scoring charts for 2026/27 with 4 goals each.");
    expect(statsSummary("Serie A", "2026/27", [], [], [])).toBe("");
    expect(statsDescription("Serie A", "2026/27", [], [])).toBe(
      "Serie A stats for 2026/27: top scorers, assists, goals plus assists and team records, updated after every match.",
    );
  });

  it("gives no records for group tables or before three matches, and leaves out records nobody holds", () => {
    const grouped = table.map((r, i) => ({ ...r, groupLabel: i < 2 ? "Group A" : "Group B" }));
    expect(teamRecords(grouped, "league phase")).toEqual([]);
    expect(teamRecords(table.map((r) => ({ ...r, played: 2 })))).toEqual([]);
    const goalless = table.map((r) => ({ ...r, played: 3, won: 0, drawn: 3, gf: 0, ga: 0, gd: 0 }));
    expect(teamRecords(goalless)).toEqual([{ label: "Fewest goals conceded", teamId: 1, teamName: "Arsenal", value: "0 in 3 matches" }]);
  });

  it("does not give 'fewest conceded' to a team that has played less", () => {
    const rows = [...table.slice(0, 3), row(4, "Lille", 4, { played: 3, won: 1, gf: 5, ga: 0, gd: 5 })];
    expect(teamRecords(rows).find((r) => r.label === "Fewest goals conceded")?.teamName).toBe("Inter");
  });

  it("says a cup's records cover the league phase", () => {
    expect(recordScope("cup")).toBe("league phase");
    expect(recordScope("league")).toBe("season");
    expect(statsSummary("UEFA Europa League", "2026/27", [], [], table, "league phase")).toBe(
      "Best attack in the league phase: Bayern, 22 in 6 matches. Best defence in the league phase: Inter, 2 goals conceded in 6 matches.",
    );
  });

  it("names no leaders when too many are level, and writes the description in proper case", () => {
    const crowd = [1, 2, 3, 4, 5].map((i) => scorer(i, `P${i}`, "T", 1, 0));
    expect(statsSummary("UEFA Nations League", "2026/27", crowd, [], [])).toBe("");
    expect(statsDescription("MLS", "2026", [], [scorer(3, "B. Saka", "Arsenal", 0, 5)])).toBe(
      "Most assists: B. Saka (5). MLS stats for 2026: top scorers, assists, goals plus assists and team records, updated after every match.",
    );
    const pair = [scorer(1, "A", "X", 4, 0), scorer(2, "B", "Y", 4, 0)];
    expect(statsDescription("Serie A", "2026/27", pair, [])).toMatch(/^Top scorers: A and B \(4\)\./);
  });

  it("spans both conferences of a split domestic league (MLS)", () => {
    const conferences = table.map((r, i) => ({ ...r, groupLabel: i % 2 ? "Western Conference" : "Eastern Conference", position: i < 2 ? 1 : 2 }));
    expect(teamRecords(conferences, "season").map((r) => r.teamName)).toEqual(["Bayern", "Inter", "Arsenal", "Arsenal"]);
  });

  it("does not promise team records for tournaments", () => {
    expect(statsDescription("FIFA World Cup", "2026", [], [], false)).toBe(
      "FIFA World Cup stats for 2026: top scorers, assists, goals plus assists, updated after every match.",
    );
  });
});

