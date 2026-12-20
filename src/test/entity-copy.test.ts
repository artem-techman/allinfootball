import { describe, expect, it } from "vitest";
import {
  keeperRecord,
  playerDescription,
  playerFacts,
  lastSeasonCounts,
  playerIndexable,
  playerMatchLog,
  playerSummary,
  playerTitle,
  tableSummary,
  teamSummary,
  teamTabHasContent,
} from "@/lib/seo/entityCopy";
import type { Lineup, Match, MatchEvent, PlayerProfile, Standing } from "@/lib/providers/types";

const profile = (over: Partial<PlayerProfile> = {}): PlayerProfile => ({
  player: { id: 1100, slug: "e-haaland-1100", name: "E. Haaland", position: "Attacker", nationality: "Norway" },
  displayName: "Erling Haaland",
  age: 26,
  teamName: "Manchester City",
  teamId: 50,
  seasonLabel: "2026/27",
  stats: { appearances: 13, minutes: 1120, goals: 14, assists: 3, yellow: 1, rating: 7.854 },
  ...over,
});

describe("player pages", () => {
  it("offers search engines regular starters, contributors and first-choice keepers only", () => {
    expect(playerIndexable({ appearances: 5, minutes: 450 })).toBe(false);
    expect(playerIndexable({ appearances: 12, minutes: 700, goals: 2, assists: 2 })).toBe(false);
    expect(playerIndexable({ appearances: 12, minutes: 740, goals: 2, assists: 3 })).toBe(true);
    expect(playerIndexable({ appearances: 17, minutes: 1499 }, "Defender")).toBe(false);
    expect(playerIndexable({ appearances: 17, minutes: 1500 }, "Defender")).toBe(true);
    expect(playerIndexable({ appearances: 10, minutes: 900 }, "Goalkeeper")).toBe(true);
    expect(playerIndexable({ appearances: 10, minutes: 900 }, "Midfielder")).toBe(false);
  });

  it("lets last season's record count from August to January only", () => {
    expect(lastSeasonCounts(new Date("2027-07-31T12:00:00Z"))).toBe(false);
    expect(lastSeasonCounts(new Date("2027-08-01T12:00:00Z"))).toBe(true);
    expect(lastSeasonCounts(new Date("2027-12-20T12:00:00Z"))).toBe(true);
    expect(lastSeasonCounts(new Date("2028-01-31T12:00:00Z"))).toBe(true);
    expect(lastSeasonCounts(new Date("2028-02-01T12:00:00Z"))).toBe(false);
  });

  it("states who the player is and the season so far", () => {
    expect(playerSummary(profile())).toBe(
      "Erling Haaland is a 26-year-old attacker from Norway who plays for Manchester City. 2026/27 club season: 13 appearances, 1,120 minutes, 14 goals and 3 assists, with 1 yellow card. Average rating 7.85.",
    );
  });

  it("copes with missing details and a player yet to feature", () => {
    const p = profile({ displayName: undefined, age: undefined, teamName: undefined, seasonLabel: undefined, stats: {}, player: { id: 1, slug: "x-1", name: "X" } });
    expect(playerSummary(p)).toBe("X is a footballer. No appearances this season so far.");
    expect(playerSummary(profile({ age: 18, stats: { appearances: 1, goals: 1 } }))).toContain("is an 18-year-old attacker");
  });

  it("does not count a penalty-shootout kick as a goal in the match log", () => {
    const tie = { id: 9, slug: "a-b-9", status: "finished", homeScore: 1, awayScore: 1, homePenalty: 4, awayPenalty: 3 } as Match;
    const events = [
      { type: "goal", playerId: 5, minute: 30 },
      { type: "goal", playerId: 6, minute: 80 },
      { type: "penalty", playerId: 1100, minute: 120 }, // a shootout kick
    ] as MatchEvent[];
    expect(playerMatchLog(1100, [tie], [{ events, lineups: [] }])[0].goals).toBe(0);
    expect(playerMatchLog(5, [tie], [{ events, lineups: [] }])[0].goals).toBe(1);
  });

  it("builds a match log from saved lineups and events", () => {
    const match = { id: 9, slug: "a-b-9", status: "finished", homeScore: 2, awayScore: 1 } as Match;
    const lineups = [{ starters: [{ playerId: 1100, name: "E. Haaland" }], bench: [{ playerId: 7, name: "Sub" }] }] as unknown as Lineup[];
    const events = [
      { type: "goal", playerId: 1100 },
      { type: "penalty", playerId: 1100 },
      { type: "goal", playerId: 3, relatedPlayerId: 1100 },
      { type: "yellow", playerId: 1100 },
      { type: "sub", playerId: 7, relatedPlayerId: 1100 },
    ] as MatchEvent[];
    const [row, benched, absent, unknown] = [
      playerMatchLog(1100, [match], [{ events, lineups }])[0],
      playerMatchLog(7, [match], [{ events: [], lineups }])[0],
      playerMatchLog(99, [match], [{ events, lineups }])[0],
      playerMatchLog(1100, [match], [undefined])[0],
    ];
    expect(row).toMatchObject({ role: "started", goals: 2, assists: 1, yellow: 1, red: 0 });
    expect(playerMatchLog(7, [match], [{ events, lineups }])[0].role).toBe("sub");
    expect(benched.role).toBe("bench");
    expect(absent.role).toBe("absent");
    expect(unknown.role).toBe("unknown");
  });
});

describe("team pages", () => {
  const standing = { position: 1, played: 13, won: 9, drawn: 3, lost: 1, gd: 18, points: 30, form: ["W", "W", "D", "W", "L"], groupLabel: null } as Standing;
  const next = {
    homeTeamId: 49,
    awayTeamId: 42,
    homeTeam: { id: 49, slug: "chelsea-49", name: "Chelsea" },
    awayTeam: { id: 42, slug: "arsenal-42", name: "Arsenal" },
    kickoffUtc: "2026-12-05T17:30:00Z",
    competition: { name: "Premier League" },
  } as unknown as Match;

  it("states position, record, form and the next match in UK time", () => {
    expect(teamSummary({ teamId: 42, name: "Arsenal", competitionName: "Premier League", standing, next })).toBe(
      "Arsenal sit 1st in the Premier League with 30 points from 13 matches: 9 wins, 3 draws and 1 defeat, goal difference +18. Form in the last 5 matches: W, W, D, W, L. Next match: away to Chelsea in the Premier League on Saturday 5 December 2026, 17:30 UK time.",
    );
  });

  it("names a group but never repeats the league's own name", () => {
    expect(teamSummary({ teamId: 42, name: "Arsenal", competitionName: "Premier League", standing: { ...standing, groupLabel: "Premier League" } })).toContain(
      "sit 1st in the Premier League with",
    );
    expect(teamSummary({ teamId: 1, name: "Spain", competitionName: "World Cup", standing: { ...standing, groupLabel: "Group C" } })).toContain(
      "sit 1st in the World Cup, Group C with",
    );
  });

  it("says nothing it has no data for", () => {
    expect(teamSummary({ teamId: 42, name: "Arsenal" })).toBe("");
    expect(teamSummary({ teamId: 42, name: "Arsenal", standing: { ...standing, played: 0 } })).toBe("");
  });

  it("uses the right ordinal and singulars", () => {
    const s = teamSummary({ teamId: 1, name: "X", standing: { ...standing, position: 12, points: 1, played: 1, won: 0, drawn: 1, lost: 0, gd: 0, form: ["D"] } });
    expect(s).toBe("X sit 12th with 1 point from 1 match: 0 wins, 1 draw and 0 defeats, goal difference 0. Form in the last match: D.");
    expect(teamSummary({ teamId: 1, name: "X", standing: { ...standing, position: 22 } })).toContain("sit 22nd");
    expect(teamSummary({ teamId: 1, name: "X", standing: { ...standing, position: 3 } })).toContain("sit 3rd");
  });

  it("marks empty tabs as having no content", () => {
    const none = { upcoming: 0, recent: 0, squad: 0 };
    expect(teamTabHasContent("fixtures", none)).toBe(false);
    expect(teamTabHasContent("results", { ...none, recent: 3 })).toBe(true);
    expect(teamTabHasContent("squad", none)).toBe(false);
    expect(teamTabHasContent("overview", none)).toBe(true);
  });
});

describe("image helpers (PERF-02, PERF-03)", async () => {
  const { crestBucket, crestUrl } = await import("@/lib/utils/crest");
  const { heroSrcSet } = await import("@/lib/utils/heroImage");

  it("maps a provider crest to our resized copy, sized for a 2x screen", () => {
    expect(crestUrl("https://media.api-sports.io/football/teams/42.png", 24)).toBe("/crest/48/teams/42");
    expect(crestUrl("https://media.api-sports.io/football/teams/42.png", 56)).toBe("/crest/128/teams/42");
    expect(crestUrl("https://media-4.api-sports.io/football/leagues/39.png", 12)).toBe("/crest/48/leagues/39");
    expect(crestUrl("https://media.api-sports.io/football/players/1100.png", 80)).toBe("/crest/192/players/1100");
    expect(crestBucket(400)).toBe(192);
  });

  it("leaves anything else untouched", () => {
    expect(crestUrl("https://media.api-sports.io/flags/gb.svg", 24)).toBe("https://media.api-sports.io/flags/gb.svg");
    expect(crestUrl("https://evil.example/football/teams/42.png", 24)).toBe("https://evil.example/football/teams/42.png");
    expect(crestUrl("/crest/48/teams/42", 24)).toBe("/crest/48/teams/42");
    expect(crestUrl(undefined, 24)).toBeUndefined();
  });

  it("offers smaller BBC photos to small screens and nothing for other sources", () => {
    expect(heroSrcSet("https://ichef.bbci.co.uk/ace/standard/976/cpsprodpb/ab12/live/x.jpg")).toBe(
      "https://ichef.bbci.co.uk/ace/standard/480/cpsprodpb/ab12/live/x.jpg 480w, https://ichef.bbci.co.uk/ace/standard/800/cpsprodpb/ab12/live/x.jpg 800w, https://ichef.bbci.co.uk/ace/standard/976/cpsprodpb/ab12/live/x.jpg 976w",
    );
    expect(heroSrcSet("https://e0.365dm.com/26/11/1920x1080/skysports-x_7416949.jpg?20261126110535")).toBe(
      "https://e0.365dm.com/26/11/768x432/skysports-x_7416949.jpg?20261126110535 768w, https://e0.365dm.com/26/11/1600x900/skysports-x_7416949.jpg?20261126110535 1600w",
    );
    expect(heroSrcSet("https://i.guim.co.uk/img/media/abc/master/x.jpg?width=700&s=sig")).toBeUndefined();
  });

  it("asks for a news photo at the size of the card it sits in", async () => {
    const { sizedImage } = await import("@/lib/utils/heroImage");
    expect(sizedImage("https://ichef.bbci.co.uk/ace/standard/976/cpsprodpb/ab12/live/x.jpg", 96)).toBe("https://ichef.bbci.co.uk/ace/standard/240/cpsprodpb/ab12/live/x.jpg");
    expect(sizedImage("https://ichef.bbci.co.uk/ace/standard/976/cpsprodpb/ab12/live/x.jpg", 320)).toBe("https://ichef.bbci.co.uk/ace/standard/800/cpsprodpb/ab12/live/x.jpg");
    expect(sizedImage("https://e0.365dm.com/26/11/1920x1080/skysports-x_1.jpg?2", 320)).toBe("https://e0.365dm.com/26/11/768x432/skysports-x_1.jpg?2");
    expect(sizedImage("https://i.guim.co.uk/img/x.jpg?width=700&s=sig", 96)).toBe("https://i.guim.co.uk/img/x.jpg?width=700&s=sig");
    expect(sizedImage(undefined, 96)).toBeUndefined();
  });
});

describe("league table in words (SEO-08)", () => {
  const row = (position: number, name: string, points: number, gd = 0, played = 12): Standing =>
    ({ position, points, gd, played, groupLabel: "Premier League", team: { id: position, slug: `t-${position}`, name } }) as Standing;
  const table = [row(1, "Arsenal", 29, 10), row(2, "Manchester City", 26, 12), row(3, "Liverpool", 24), row(4, "Chelsea", 20), row(18, "Leeds", 8), row(19, "Burnley", 7), row(20, "Luton", 5)];

  it("names the leader, the gap, third place and the bottom three", () => {
    expect(tableSummary("Premier League", table, "Monday 30 November 2026")).toBe(
      "Arsenal lead the Premier League with 29 points from 12 matches, 3 points clear of Manchester City. Liverpool are third on 24 points. The bottom three are Leeds (8), Burnley (7) and Luton (5). Table as it stands on Monday 30 November 2026.",
    );
  });

  it("handles a tie at the top", () => {
    const tied = [row(1, "Arsenal", 29, 10), row(2, "Manchester City", 29, 8), ...table.slice(2)];
    expect(tableSummary("Premier League", tied, "x")).toContain("level on points with Manchester City and ahead on goal difference");
  });

  it("says nothing for groups, a tiny table or a season not started", () => {
    expect(tableSummary("World Cup", [...table.slice(0, 4), { ...row(1, "Spain", 9), groupLabel: "Group B" }], "x")).toBe("");
    expect(tableSummary("Premier League", table.slice(0, 3), "x")).toBe("");
    expect(tableSummary("MLS", table.map((r) => ({ ...r, played: 0 })), "x")).toBe("");
  });
});

describe("search queries (UX-05)", async () => {
  const { parseQuery } = await import("@/lib/search/query");
  it("separates what is wanted from whose", () => {
    expect(parseQuery("premier league table")).toEqual({ subject: "premier league", intent: "table" });
    expect(parseQuery("arsenal fixtures")).toEqual({ subject: "arsenal", intent: "fixtures" });
    expect(parseQuery("la liga top scorers")).toEqual({ subject: "la liga", intent: "scorers" });
    expect(parseQuery("haaland")).toEqual({ subject: "haaland" });
  });
  it("recognises a match-up", () => {
    expect(parseQuery("real madrid vs barcelona").versus).toEqual(["real madrid", "barcelona"]);
    expect(parseQuery("Juventus v Napoli").versus).toEqual(["Juventus", "Napoli"]);
    expect(parseQuery("table").intent).toBeUndefined(); // an intent word alone is just a word
  });
});

describe("goalkeeper pages", () => {
  const raya = profile({
    player: { id: 19465, slug: "david-raya-19465", name: "David Raya", position: "Goalkeeper", nationality: "Spain" },
    displayName: "David Raya",
    age: 31,
    teamName: "Arsenal",
    teamId: 42,
    birthDate: "1995-09-15",
    birthPlace: "Barcelona, Spain",
    number: 22,
    height: "183",
    stats: { appearances: 21, minutes: 1874, goals: 0, assists: 0, yellow: 1, saves: 54, conceded: 18 },
  });
  const m = (id: number, home: number, away: number, hs: number, as: number, comp = "Premier League") =>
    ({ id, slug: `m-${id}`, homeTeamId: home, awayTeamId: away, homeScore: hs, awayScore: as, status: "finished", kickoffUtc: "2026-10-01T15:00:00Z", competition: { name: comp } }) as unknown as Match;

  it("counts clean sheets only in matches the keeper started, from the right side", () => {
    const matches = [
      m(1, 42, 7, 2, 0), // home, nothing conceded: clean sheet
      m(2, 7, 42, 0, 1, "UEFA Champions League"), // away, nothing conceded: clean sheet
      m(3, 42, 7, 1, 1), // conceded
      m(4, 42, 7, 3, 0), // clean sheet, but the keeper was on the bench
      m(5, 42, 7, 1, 0), // no saved line-up: left out
    ];
    const starters = new Map([
      [1, new Set([19465])],
      [2, new Set([19465])],
      [3, new Set([19465])],
      [4, new Set([1])],
    ]);
    expect(keeperRecord(19465, 42, matches, starters)).toEqual({
      starts: 3,
      cleanSheets: 2,
      competitions: ["Premier League", "UEFA Champions League"],
    });
  });

  it("writes a keeper's title, description and summary around saves and clean sheets", () => {
    const keeper = { starts: 20, cleanSheets: 9, competitions: ["Premier League", "UEFA Champions League"] };
    expect(playerTitle(raya)).toBe("David Raya: Arsenal goalkeeper stats 2026/27, clean sheets, saves & age");
    expect(playerDescription(raya, keeper)).toBe(
      "David Raya, 31, Spain: 21 appearances, 9 clean sheets, 54 saves and 18 conceded for Arsenal in 2026/27. Match-by-match record, competitions and profile.",
    );
    expect(playerSummary(raya, keeper)).toBe(
      "David Raya is a 31-year-old goalkeeper from Spain who plays for Arsenal. 2026/27 club season: 21 appearances, 1,874 minutes, 54 saves and 18 goals conceded, with 1 yellow card. David Raya has kept 9 clean sheets in 20 starts in the Premier League and the UEFA Champions League.",
    );
  });

  it("names competitions the way English does ('in La Liga', 'the Premier League')", () => {
    const keeper = { starts: 18, cleanSheets: 7, competitions: ["La Liga", "UEFA Champions League"] };
    const oblak = { ...raya, displayName: "Jan Oblak", teamName: "Atletico Madrid", stats: { ...raya.stats, saves: undefined, conceded: undefined } };
    expect(playerSummary(oblak, keeper)).toContain("Jan Oblak has kept 7 clean sheets in 18 starts in La Liga and the UEFA Champions League.");
    // Saves and conceded unknown: say neither rather than "0".
    expect(playerSummary(oblak, keeper)).toContain("21 appearances and 1,874 minutes, with 1 yellow card");
    expect(playerDescription(oblak, keeper)).toBe(
      "Jan Oblak, 31, Spain: 21 appearances and 7 clean sheets for Atletico Madrid in 2026/27. Match-by-match record, competitions and profile.",
    );
  });

  it("keeps outfield titles about goals and assists", () => {
    expect(playerTitle(profile())).toBe("Erling Haaland: Manchester City attacker stats 2026/27, goals, assists & age");
    expect(playerDescription(profile())).toBe(
      "Erling Haaland, 26, Norway: 13 appearances, 14 goals and 3 assists for Manchester City in 2026/27. Match-by-match record, competitions and profile.",
    );
  });

  it("lists only the facts we know, with units", () => {
    expect(playerFacts(raya)).toEqual([
      { label: "Born", value: "15 September 1995 (age 31)" },
      { label: "Place of birth", value: "Barcelona, Spain" },
      { label: "Nationality", value: "Spain" },
      { label: "Club", value: "Arsenal" },
      { label: "Position", value: "Goalkeeper" },
      { label: "Shirt number", value: "22" },
      { label: "Height", value: "183 cm" },
    ]);
  });
});
