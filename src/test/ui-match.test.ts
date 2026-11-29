import { describe, it, expect } from "vitest";
import { defaultTab, parseTab } from "@/components/match/matchTabs";
import { tickMinute, periodCap } from "@/components/primitives/liveClock";
import { pitchName } from "@/components/match/pitchName";
import { goalEvents, liveMinuteLabel } from "@/lib/utils/match";
import type { Lineup, MatchStats } from "@/lib/providers/types";

const stats = [{ matchId: 1, teamId: 10, shots: 3 }] as MatchStats[];
const idOnlyStats = [{ matchId: 1, teamId: 10 }] as MatchStats[];
const lineups = [{ matchId: 1, teamId: 10, starters: [{ playerId: 1, name: "A" }], bench: [] }] as Lineup[];
const none = { stats: [] as MatchStats[], lineups: [] as Lineup[] };

describe("defaultTab (B36)", () => {
  it("opens live/HT matches on Stats when there are stats, else Summary", () => {
    expect(defaultTab("live", { stats, lineups: [] })).toBe("stats");
    expect(defaultTab("ht", { stats, lineups: [] })).toBe("stats");
    expect(defaultTab("live", none)).toBe("summary");
    expect(defaultTab("live", { stats: idOnlyStats, lineups: [] })).toBe("summary");
  });

  it("opens scheduled matches on Lineups only once they're posted, else Head-to-head", () => {
    expect(defaultTab("scheduled", { stats: [], lineups })).toBe("lineups");
    expect(defaultTab("scheduled", none)).toBe("h2h");
  });

  it("opens finished and called-off matches on Summary", () => {
    expect(defaultTab("finished", { stats, lineups })).toBe("summary");
    expect(defaultTab("postponed", none)).toBe("summary");
  });

  it("accepts only known ?tab= values", () => {
    expect(parseTab("odds")).toBe("odds");
    expect(parseTab("nope")).toBeNull();
    expect(parseTab(null)).toBeNull();
  });
});

const live = (minute?: number, extraMinute?: number) => ({ status: "live" as const, minute, extraMinute });
const label = (m: ReturnType<typeof live>, ms: number, floor?: number) => liveMinuteLabel(tickMinute(m, ms, floor));

describe("tickMinute (N7)", () => {
  it("advances one minute per 60s of real time", () => {
    expect(label(live(67), 0)).toBe("67'");
    expect(label(live(67), 59_999)).toBe("67'");
    expect(label(live(67), 60_000)).toBe("68'");
  });

  it("never runs more than 2 minutes ahead of the provider", () => {
    expect(label(live(67), 10 * 60_000)).toBe("69'");
  });

  it("stops at the end of each period until the provider moves on", () => {
    expect(label(live(44), 5 * 60_000)).toBe("45'");
    expect(label(live(89), 5 * 60_000)).toBe("90'");
    expect(label(live(104), 5 * 60_000)).toBe("105'");
    expect(label(live(119), 5 * 60_000)).toBe("120'");
    expect(periodCap(46)).toBe(90);
    expect(periodCap(121)).toBeNull();
  });

  it("does not invent stoppage time, and freezes HT / finished / no-minute readings", () => {
    expect(label(live(90, 3), 5 * 60_000)).toBe("90+3'");
    expect(label(live(undefined), 5 * 60_000)).toBe("LIVE");
    expect(tickMinute({ status: "ht", minute: 45 }, 5 * 60_000).minute).toBe(45);
    expect(tickMinute({ status: "finished", minute: 90 }, 5 * 60_000).minute).toBe(90);
  });

  it("holds the minute already on screen when a lagging reading arrives", () => {
    expect(label(live(68), 0, 69)).toBe("69'");
    // ...but the floor still can't push past provider + 2 or the period cap.
    expect(label(live(68), 0, 75)).toBe("70'");
    expect(label(live(45), 0, 47)).toBe("45'");
  });
});

describe("pitchName (B33)", () => {
  it("shows the surname only, whole", () => {
    expect(pitchName("M. Mittelstädt")).toBe("Mittelstädt");
    expect(pitchName("Maximilian Mittelstädt")).toBe("Mittelstädt");
    expect(pitchName("Rodri")).toBe("Rodri");
  });

  it("keeps particles and suffixes with the surname", () => {
    expect(pitchName("Virgil van Dijk")).toBe("van Dijk");
    expect(pitchName("Kevin De Bruyne")).toBe("De Bruyne");
    expect(pitchName("Marc-André ter Stegen")).toBe("ter Stegen");
    expect(pitchName("Wissam Ben Yedder")).toBe("Ben Yedder");
    expect(pitchName("de Jong")).toBe("de Jong");
    expect(pitchName("Vinícius Jr.")).toBe("Vinícius Jr.");
  });

  it("doesn't mistake a capitalised first name for a particle", () => {
    expect(pitchName("Ben White")).toBe("White");
  });
});

describe("goalEvents (the goals that count towards the score)", () => {
  const ev = (type: string, minute: number) => ({ type, minute }) as { type: "goal" | "penalty" | "own_goal" | "yellow"; minute: number; extraMinute?: number };
  const events = [ev("goal", 12), ev("yellow", 30), ev("penalty", 88), ev("own_goal", 101), ev("penalty", 120), ev("penalty", 120), ev("penalty", 120)];

  it("drops shootout kicks when the tie went to penalties", () => {
    const counted = goalEvents({ homePenalty: 4, awayPenalty: 3 }, events);
    expect(counted.map((e) => `${e.type}@${e.minute}`)).toEqual(["goal@12", "penalty@88", "own_goal@101"]);
  });

  it("keeps a real penalty from extra-time stoppage only when the minute and the score both say so", () => {
    const stoppage = { type: "penalty", minute: 120, extraMinute: 1 } as const;
    // 2–2 after extra time (a penalty at 120+1'), then 4–3 on penalties.
    const tie = [ev("goal", 30), ev("goal", 75), ev("goal", 118), stoppage, ev("penalty", 120), ev("penalty", 120)];
    const counted = goalEvents({ homeScore: 2, awayScore: 2, homePenalty: 4, awayPenalty: 3 }, tie);
    expect(counted).toHaveLength(4);
    expect(counted[3]).toBe(stoppage);
    // The feed is missing a goal (3 of 4 known): a plain 120' kick is still never promoted to a goal.
    expect(goalEvents({ homeScore: 2, awayScore: 2, homePenalty: 4, awayPenalty: 3 }, [ev("goal", 30), ev("goal", 75), ev("goal", 118), ev("penalty", 120)])).toHaveLength(3);
    // The score is already accounted for: even a 120+1' penalty is not added on top.
    expect(goalEvents({ homeScore: 1, awayScore: 1, homePenalty: 4, awayPenalty: 3 }, [ev("goal", 30), ev("goal", 75), stoppage])).toHaveLength(2);
  });

  it("keeps a late penalty when there was no shootout", () => {
    expect(goalEvents({}, events)).toHaveLength(6);
    expect(goalEvents({}, [ev("penalty", 120)])).toHaveLength(1);
  });
});
