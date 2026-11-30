import { describe, expect, it } from "vitest";
import { alertWindowKey, findProblems, type Readings } from "@/lib/alerts/checks";

const healthy: Readings = {
  usage: { used: 1200, limit: 7500 },
  statusProblem: null,
  plan: { plan: "Pro", end: "2026-12-31T00:00:00+00:00", active: true },
  budget: 7350,
  expectedLimit: 7500,
  databaseUp: true,
};
const keys = (r: Partial<Readings>) => findProblems({ ...healthy, ...r }).map((p) => p.key);

describe("owner alerts", () => {
  it("says nothing when everything is healthy", () => {
    expect(keys({})).toEqual([]);
  });

  it("reports a plan that fell to the free tier, as on 1 October and 1 November", () => {
    const [p] = findProblems({ ...healthy, usage: { used: 100, limit: 100 }, plan: { plan: "Free", end: null, active: true }, budget: 90 });
    expect(p.key).toBe("plan-dropped");
    expect(p.subject).toContain("100 requests a day");
  });

  it("reports an inactive subscription ahead of anything else about the plan", () => {
    expect(keys({ plan: { plan: "Pro", end: "2026-11-30", active: false }, usage: { used: 100, limit: 100 } })).toEqual(["plan-inactive"]);
  });

  it("reports the provider refusing requests when it gives no numbers", () => {
    expect(keys({ usage: { used: 7350, limit: null }, statusProblem: 'no usage in /status: {"requests":"You have reached the request limit for the day"}' })).toEqual([
      "plan-limit-reached",
    ]);
  });

  it("reports an unreadable status only as its own problem", () => {
    expect(keys({ usage: null, statusProblem: "HTTP 500" })).toEqual(["provider-status-unreadable"]);
  });

  it("reports the quota once a day from 90% of the budget", () => {
    expect(keys({ usage: { used: 6614, limit: 7500 } })).toEqual([]);
    const [p] = findProblems({ ...healthy, usage: { used: 6615, limit: 7500 } });
    expect(p.key).toBe("quota-high");
    expect(p.everyHours).toBe(24);
    expect(p.subject).toBe("90% of today's data quota is used");
  });

  it("reports the database alongside a plan problem", () => {
    expect(keys({ databaseUp: false, databaseError: "timeout", usage: { used: 10, limit: 100 } })).toEqual(["database-down", "plan-dropped"]);
  });

  it("uses one key per problem per window", () => {
    const h = 3_600_000;
    expect(alertWindowKey("x", 6, 0)).toBe(alertWindowKey("x", 6, 6 * h - 1));
    expect(alertWindowKey("x", 6, 0)).not.toBe(alertWindowKey("x", 6, 6 * h));
    expect(alertWindowKey("x", 6, 0)).not.toBe(alertWindowKey("y", 6, 0));
  });
});

describe("rate-limit windows", () => {
  it("puts every moment of an hour in the same window and the next hour in another", async () => {
    const { windowStart } = await import("@/lib/ratelimit/window");
    const t = Date.UTC(2026, 10, 30, 14, 0, 0);
    expect(windowStart(t, 3_600)).toBe(t);
    expect(windowStart(t + 3_599_999, 3_600)).toBe(t);
    expect(windowStart(t + 3_600_000, 3_600)).toBe(t + 3_600_000);
    expect(windowStart(t + 5 * 3_600_000, 86_400)).toBe(Date.UTC(2026, 10, 30));
  });
});
