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

  it("warns four days before the plan ends, once a day, and not earlier", () => {
    const now = Date.parse("2026-12-30T12:00:00Z");
    const ending = (end: string) => findProblems({ ...healthy, plan: { plan: "Pro", end, active: true } }, now);
    expect(ending("2027-01-10T00:00:00+00:00")).toEqual([]);
    const [p] = ending("2027-01-02T21:50:00+00:00");
    expect(p.key).toBe("plan-ending");
    expect(p.everyHours).toBe(24);
    expect(p.subject).toMatch(/^API-Football plan ends in 3 days \(Saturday 2 January\)$/);
    expect(ending("2026-12-30T20:00:00+00:00")[0].subject).toMatch(/within a day/);
    expect(ending("2026-12-29T00:00:00+00:00")).toEqual([]); // already past: the "dropped" alerts take over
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

describe("database query limiter", async () => {
  const { limitConcurrency } = await import("@/lib/db/neon");

  it("never runs more than the limit at once, and runs everything in order", async () => {
    const gate = limitConcurrency(3);
    let running = 0;
    let peak = 0;
    const started: number[] = [];
    const task = (i: number) => async () => {
      started.push(i);
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5));
      running -= 1;
      return i * 2;
    };
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => gate(task(i))));
    expect(peak).toBe(3);
    expect(started).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(results).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
  });

  it("frees the place of a task that never answers", async () => {
    const gate = limitConcurrency(1, 20);
    const stuck = gate(() => new Promise<string>(() => {}));
    const after = gate(async () => "next");
    await expect(stuck).rejects.toThrow(/gave no answer/);
    expect(await after).toBe("next");
  });

  it("keeps going after a task fails", async () => {
    const gate = limitConcurrency(1);
    const failed = gate(async () => {
      throw new Error("query failed");
    });
    const after = gate(async () => "next");
    await expect(failed).rejects.toThrow("query failed");
    expect(await after).toBe("next");
  });
});

describe("bearer secrets", async () => {
  const { bearerMatches, secretMatches } = await import("@/lib/auth/secret");
  const req = (authorization?: string) => new Request("https://x.test/", { headers: authorization ? { authorization } : {} });

  it("accepts only 'Bearer <secret>'", () => {
    expect(bearerMatches(req("Bearer s3cret"), "s3cret")).toBe(true);
    expect(bearerMatches(req("bearer   s3cret"), "s3cret")).toBe(true);
    expect(bearerMatches(req("s3cret"), "s3cret")).toBe(false); // no scheme
    expect(bearerMatches(req("Basic s3cret"), "s3cret")).toBe(false);
    expect(bearerMatches(req("Bearer wrong"), "s3cret")).toBe(false);
    expect(bearerMatches(req(), "s3cret")).toBe(false);
  });

  it("never matches when the secret is not configured", () => {
    expect(bearerMatches(req("Bearer undefined"), undefined)).toBe(false);
    expect(bearerMatches(req("Bearer "), "")).toBe(false);
    expect(secretMatches("", "")).toBe(false);
    expect(secretMatches(null, "x")).toBe(false);
  });
});
