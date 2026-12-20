import type { Match } from "./types";

/** Pre-match prices are asked for from a week out; most leagues have none earlier. */
export const ODDS_AHEAD_MS = 7 * 24 * 3600_000;
/** The provider keeps pre-match prices for seven days after kick-off; stay inside that. */
export const ODDS_BEHIND_MS = 6 * 24 * 3600_000;

/**
 * Where a match's pre-match odds may come from.
 *  - "fetch": still ahead: the provider's current prices (cached three hours).
 *  - "saved-first": kicked off: the prices can't change any more, so our saved
 *    copy answers; the provider only if we never saved one.
 *  - "saved": too long ago for the provider to still have them.
 *  - "none": not a match with prices (called off, or too far ahead).
 *
 * Decided by the clock as well as the status: the season lists can still say
 * "scheduled" for half an hour after kick-off.
 */
export type OddsSource = "fetch" | "saved-first" | "saved" | "none";

export function oddsSource(match: Pick<Match, "status" | "kickoffUtc"> | undefined, now = Date.now()): OddsSource {
  if (!match) return "none";
  if (match.status === "postponed" || match.status === "cancelled") return "none";
  const toKickoff = Date.parse(match.kickoffUtc) - now;
  if (Number.isNaN(toKickoff) || toKickoff > ODDS_AHEAD_MS) return "none";
  if (match.status === "scheduled" && toKickoff > 0) return "fetch";
  return toKickoff < -ODDS_BEHIND_MS ? "saved" : "saved-first";
}
