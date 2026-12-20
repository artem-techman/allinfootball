import { describe, it, expect } from "vitest";
import { impliedSplit } from "@/components/match/impliedOdds";
import { isClosing, oddsSource } from "@/lib/providers/oddsWindow";
import type { MatchStatus } from "@/lib/providers/types";

describe("impliedSplit (B16)", () => {
  it("removes the margin and sums to exactly 100", () => {
    const s = impliedSplit([{ name: "x", home: 1.49, draw: 4.2, away: 7.5 }])!;
    expect(s.home + s.draw + s.away).toBe(100);
    expect(s.home).toBeGreaterThan(s.draw);
    expect(s.draw).toBeGreaterThan(s.away);
  });

  it("takes the median across price lists so one outlier can't swing it", () => {
    const fair = { home: 2.0, draw: 4.0, away: 4.0 }; // 50 / 25 / 25
    const s = impliedSplit([
      { name: "a", ...fair },
      { name: "b", ...fair },
      { name: "c", home: 10, draw: 1.5, away: 10 },
    ])!;
    expect(s).toEqual({ home: 50, draw: 25, away: 25 });
  });

  it("skips incomplete or nonsensical lists, null when nothing is usable", () => {
    expect(impliedSplit([])).toBeNull();
    expect(impliedSplit([{ name: "a", home: 2, draw: 3 }])).toBeNull();
    expect(impliedSplit([{ name: "a", home: 1, draw: 3, away: 3 }])).toBeNull();
  });

  it("rounds three equal thirds to 100, not 99", () => {
    const s = impliedSplit([{ name: "a", home: 3, draw: 3, away: 3 }])!;
    expect(s.home + s.draw + s.away).toBe(100);
  });
});

describe("oddsSource", () => {
  const now = Date.parse("2026-12-20T17:24:00Z");
  const at = (hours: number, status: MatchStatus) => oddsSource({ status, kickoffUtc: new Date(now + hours * 3600_000).toISOString() }, now);

  it("asks the provider only for matches still ahead, within a week", () => {
    expect(at(2, "scheduled")).toBe("fetch");
    expect(at(6 * 24, "scheduled")).toBe("fetch");
    expect(at(8 * 24, "scheduled")).toBe("none");
  });

  it("keeps the pre-match odds during and after the match", () => {
    expect(at(-1, "live")).toBe("saved-first");
    expect(at(-1, "ht")).toBe("saved-first");
    expect(at(-30, "finished")).toBe("saved-first");
    expect(at(-30 * 24, "finished")).toBe("saved");
  });

  it("trusts the clock when the list still says scheduled after kick-off", () => {
    expect(at(-0.2, "scheduled")).toBe("saved-first");
  });

  it("takes saved prices as final only when they were saved near kick-off", () => {
    const ko = "2026-12-20T16:30:00Z";
    expect(isClosing(Date.parse("2026-12-20T14:00:00Z"), ko)).toBe(true);
    expect(isClosing(Date.parse("2026-12-20T17:00:00Z"), ko)).toBe(true);
    expect(isClosing(Date.parse("2026-12-15T14:00:00Z"), ko)).toBe(false);
    expect(isClosing(undefined, ko)).toBe(false);
  });

  it("has none for a match that is called off or unknown", () => {
    expect(at(5, "postponed")).toBe("none");
    expect(oddsSource(undefined, now)).toBe("none");
  });
});
