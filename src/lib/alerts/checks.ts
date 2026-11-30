/**
 * What counts as a problem worth an email to the owner (pure: readings in,
 * problems out, unit tested). Before these existed, both plan lapses (1 October
 * and 1 November 2026) were found by the owner opening the site.
 */

export interface Problem {
  /** Stable name of the problem; one email per key per `everyHours`. */
  key: string;
  subject: string;
  detail: string;
  /** How often the same problem may be mailed again. Default 6. */
  everyHours?: number;
}

export interface Readings {
  /** From the provider's free /status: null when it could not be read. */
  usage: { used: number; limit: number | null } | null;
  /** Why /status could not be read, if it could not. */
  statusProblem: string | null;
  plan: { plan: string | null; end: string | null; active: boolean } | null;
  /** The budget in force today (plan limit minus the reserve). */
  budget: number;
  /** The daily limit of the plan the site is built for. */
  expectedLimit: number;
  databaseUp: boolean;
  databaseError?: string | null;
}

/** The share of the day's budget at which the owner hears about it. */
export const QUOTA_ALERT_AT = 0.9;

export function findProblems(r: Readings): Problem[] {
  const out: Problem[] = [];

  if (!r.databaseUp) {
    out.push({
      key: "database-down",
      subject: "Database unreachable",
      detail: `The site cannot reach its database${r.databaseError ? ` (${r.databaseError})` : ""}. Pages fall back to live data only: saved matches, sign-in and club picks are unavailable until it returns.`,
    });
  }

  const limitReached = r.usage != null && r.usage.limit == null && /request limit/i.test(r.statusProblem ?? "");
  if (r.plan && !r.plan.active) {
    out.push({
      key: "plan-inactive",
      subject: "API-Football subscription is inactive",
      detail: `The data provider reports the subscription as inactive${r.plan.end ? ` (it ended ${r.plan.end})` : ""}. Live scores stop until it is renewed at dashboard.api-football.com.`,
    });
  } else if (r.usage?.limit != null && r.usage.limit < r.expectedLimit) {
    out.push({
      key: "plan-dropped",
      subject: `API-Football plan dropped to ${r.usage.limit} requests a day`,
      detail: `The site is built for ${r.expectedLimit} requests a day and the provider now allows ${r.usage.limit}${r.plan?.plan ? ` (plan: ${r.plan.plan})` : ""}. This is what happened on 1 October and 1 November: the subscription lapsed. Renew it at dashboard.api-football.com.`,
    });
  } else if (limitReached) {
    out.push({
      key: "plan-limit-reached",
      subject: "API-Football says the daily request limit is reached",
      detail: `The provider refuses requests: ${r.statusProblem}. If today's usage should be nowhere near the limit, the subscription has probably lapsed to the free plan. Check dashboard.api-football.com.`,
    });
  } else if (!r.usage) {
    out.push({
      key: "provider-status-unreadable",
      subject: "API-Football status cannot be read",
      detail: `Two readings of the provider's status failed${r.statusProblem ? `: ${r.statusProblem}` : ""}. While this lasts the site serves saved data and only live scores and fixtures are still requested.`,
    });
  } else if (r.budget > 0 && r.usage.used / r.budget >= QUOTA_ALERT_AT) {
    out.push({
      key: "quota-high",
      subject: `${Math.round((r.usage.used / r.budget) * 100)}% of today's data quota is used`,
      detail: `${r.usage.used} of ${r.budget} requests are used. Team and player detail is now served from saved copies; at 97% fixtures and tables follow, and only live scores keep updating. The count resets at 00:00 UTC.`,
      everyHours: 24,
    });
  }

  return out;
}

/** The dedupe key for one problem in one time window. */
export function alertWindowKey(key: string, everyHours: number, now: number): string {
  return `mft-alert:${key}:${Math.floor(now / (everyHours * 3_600_000))}`;
}
