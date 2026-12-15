import type { Injury, Match, MatchEvent, Standing } from "@/lib/providers/types";
import { goalEvents } from "@/lib/utils/match";
import { competitionRef } from "@/lib/utils/names";

/**
 * Search-shaped copy for match pages. Pure (data in → strings out), unit tested.
 *
 * One URL per fixture for its whole life; the title and description change with
 * the match state, because people search differently before, during and after a
 * game ("PSG vs Barcelona kick off time" → "PSG Barcelona score" → "PSG Barcelona
 * goals"). The preview / report paragraphs give every match page unique written
 * content built from our own data — no AI, no copied text.
 */

const UK = "Europe/London";
const fmt = (iso: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: UK, ...opts }).format(new Date(iso));
// Dates carry the year: a match page lives for seasons, and "on Monday 15
// September" on last season's page read as this season's (audit 2026-11-28).
const dayMonth = (iso: string) => fmt(iso, { day: "numeric", month: "short" }); // "21 Oct"
const shortDate = (iso: string) => fmt(iso, { day: "numeric", month: "short", year: "numeric" }); // "21 Oct 2026"
const longDate = (iso: string) => `${fmt(iso, { weekday: "long" })} ${fmt(iso, { day: "numeric", month: "long", year: "numeric" })}`; // "Tuesday 21 October 2026"
const ukTime = (iso: string) => fmt(iso, { hour: "2-digit", minute: "2-digit", hour12: false }); // "20:00"
const names = (m: Match) => ({ home: m.homeTeam?.name ?? "Home", away: m.awayTeam?.name ?? "Away" });
/** " in the Premier League", " in La Liga", or "" when the competition is unknown. */
const inComp = (comp: string) => (comp ? ` in ${competitionRef(comp)}` : "");

/**
 * Kick-off in the cities our readers come from, after the UK. Search Console
 * and Analytics put the US, Nigeria, Kenya and South Africa among the top
 * countries, and "kick off time" searches reach these pages.
 */
const KICKOFF_CITIES: [string, string][] = [
  ["Lagos", "Africa/Lagos"],
  ["Johannesburg", "Africa/Johannesburg"],
  ["Nairobi", "Africa/Nairobi"],
  ["New York", "America/New_York"],
];

/**
 * "21:00 in Lagos, 22:00 in Johannesburg, 23:00 in Nairobi and 15:00 in New
 * York". Cities on the same time are grouped. When the local date is not the
 * UK date the weekday is added ("00:00 Sunday in Nairobi", "19:30 Saturday in
 * New York"), since the sentence before gives the UK date.
 */
export function kickoffAround(iso: string): string {
  const date = new Date(iso);
  const at = (tz: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
  const day = (tz: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long" }).format(date);
  const ukDay = day(UK);
  const byTime = new Map<string, string[]>();
  for (const [city, tz] of KICKOFF_CITIES) {
    const local = day(tz);
    const key = local === ukDay ? at(tz) : `${at(tz)} ${local}`;
    byTime.set(key, [...(byTime.get(key) ?? []), city]);
  }
  const and = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  return and([...byTime.entries()].map(([t, cities]) => `${t} in ${and(cities)}`));
}
const score = (m: Match) => `${m.homeScore ?? 0}–${m.awayScore ?? 0}`;
const minute = (e: MatchEvent) => `${e.minute}${e.extraMinute ? `+${e.extraMinute}` : ""}'`;

/** "2–1", or "1–1 (4–3 pens)" when a shootout settled it. */
const result = (m: Match) =>
  m.homePenalty != null && m.awayPenalty != null ? `${score(m)} (${m.homePenalty}–${m.awayPenalty} pens)` : score(m);

/** Google shows roughly this much of a title; the rest is cut. */
const TITLE_ROOM = 65;
const DESCRIPTION_ROOM = 160;

/**
 * Meta title (absolute — no brand suffix, so the keywords fit Google's ~60 chars).
 * Shaped like the searches that reach these pages: "x vs y stats", "x vs y
 * lineups", "x vs y timeline" ranked around 10th with a 0% click rate while the
 * title said "X 2–1 Y: goals, highlights & stats" (audit 2026-11-28, SEO-07).
 * The keywords come first; the date is added only when it still fits.
 */
export function seoMatchTitle(m: Match): string {
  const { home, away } = names(m);
  const comp = m.competition?.name ?? "";
  switch (m.status) {
    case "finished":
    {
      const core = `${home} vs ${away} ${result(m)}: stats, lineups & timeline`;
      const dated = `${core} (${shortDate(m.kickoffUtc)})`;
      return dated.length <= TITLE_ROOM ? dated : core;
    }
    case "live":
    case "ht":
      return `${home} vs ${away} LIVE ${score(m)}: score, stats & lineups | ${comp}`;
    case "postponed":
      return `${home} vs ${away} postponed | ${comp}`;
    case "scheduled":
      return `${home} vs ${away}: kick-off time, team news & lineups (${dayMonth(m.kickoffUtc)})`;
    default:
      return `${home} vs ${away} | ${comp}`;
  }
}

/** `events` (when known) puts the goalscorers into a finished match's description. */
export function seoMatchDescription(m: Match, events: MatchEvent[] = []): string {
  const { home, away } = names(m);
  const comp = m.competition?.name ?? "football";
  switch (m.status) {
    case "finished": {
      const goals = goalEvents(m, events)
        .sort((x, y) => x.minute - y.minute || (x.extraMinute ?? 0) - (y.extraMinute ?? 0))
        .filter((e) => e.playerName)
        .map((e) => `${e.playerName} ${minute(e)}${e.type === "own_goal" ? " (og)" : ""}`);
      const lead = `${home} ${result(m)} ${away}, ${comp}, ${longDate(m.kickoffUtc)}.`;
      const tail = " Full lineups, match stats and timeline.";
      // As many scorers as fit in what Google shows, never one cut in half. The
      // closing sentence is the part that may fall off the end.
      let shown = 0;
      const scorers = () => (shown ? ` Goals: ${goals.slice(0, shown).join(", ")}${shown < goals.length ? " and more" : ""}.` : "");
      while (shown < goals.length) {
        shown += 1;
        if ((lead + scorers()).length > DESCRIPTION_ROOM) {
          shown -= 1;
          break;
        }
      }
      return lead + scorers() + tail;
    }
    case "live":
    case "ht":
      return `Follow ${home} vs ${away} live: score, goals, cards, lineups and stats as they happen${inComp(m.competition?.name ?? "")}, updated every 30 seconds.`;
    case "scheduled":
      return `${home} vs ${away}, ${comp}, ${longDate(m.kickoffUtc)} at ${ukTime(m.kickoffUtc)} UK time: preview, form, head-to-head, team news and confirmed lineups.`;
    default:
      return `${home} vs ${away}${inComp(m.competition?.name ?? "")}: fixture details, lineups, stats and head-to-head.`;
  }
}

/* ------------------------------- preview ---------------------------------- */

export interface PreviewInput {
  match: Match;
  homeForm: Match[]; // last results, newest first
  awayForm: Match[];
  h2h: Match[];
  table: Standing[];
  /** Missing/doubtful players, when the provider reports them (undefined = unknown). */
  absences?: Injury[];
}

/** "W", "D" or "L" for a team in a finished match. */
export function resultFor(m: Match, teamId: number): "W" | "D" | "L" | null {
  if (m.status !== "finished" || m.homeScore == null || m.awayScore == null) return null;
  const winner = m.winnerTeamId ?? (m.homeScore > m.awayScore ? m.homeTeamId : m.awayScore > m.homeScore ? m.awayTeamId : null);
  if (winner == null) return "D";
  return winner === teamId ? "W" : "L";
}

const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

export function previewText({ match: m, homeForm, awayForm, h2h, table, absences }: PreviewInput): string[] {
  const { home, away } = names(m);
  const comp = m.competition?.name ?? "";
  const round = m.round ? ` (${m.round})` : "";
  const where = m.venueName ? ` at ${m.venueName}${m.city ? `, ${m.city}` : ""}` : "";
  const out: string[] = [
    `${home} host ${away}${inComp(comp)}${round} on ${longDate(m.kickoffUtc)}, kicking off at ${ukTime(m.kickoffUtc)} UK time${where}.`,
    `Kick-off is ${kickoffAround(m.kickoffUtc)}.`,
  ];

  const form = (list: Match[], id: number) => list.map((x) => resultFor(x, id)).filter(Boolean).slice(0, 5) as string[];
  const hf = form(homeForm, m.homeTeamId);
  const af = form(awayForm, m.awayTeamId);
  const wins = (f: string[]) => f.filter((x) => x === "W").length;
  if (hf.length && af.length) {
    out.push(
      `${home} come into the game with ${wins(hf)} win${wins(hf) === 1 ? "" : "s"} from their last ${hf.length} (${hf.join(" ")}), while ${away} have won ${wins(af)} of their last ${af.length} (${af.join(" ")}).`,
    );
  }

  const hr = table.find((r) => r.teamId === m.homeTeamId);
  const ar = table.find((r) => r.teamId === m.awayTeamId);
  if (hr && ar && (!hr.groupLabel || hr.groupLabel === ar.groupLabel)) {
    out.push(`In the table, ${home} sit ${ord(hr.position)} on ${hr.points} points and ${away} are ${ord(ar.position)} on ${ar.points}.`);
  }

  const past = h2h.filter((x) => x.status === "finished" && x.id !== m.id);
  if (past.length) {
    const hw = past.filter((x) => resultFor(x, m.homeTeamId) === "W").length;
    const aw = past.filter((x) => resultFor(x, m.awayTeamId) === "W").length;
    const d = past.length - hw - aw;
    const last = past[0];
    out.push(
      `Of their last ${past.length} meeting${past.length === 1 ? "" : "s"}, ${home} won ${hw}, ${away} won ${aw}${d ? ` and ${d} ended level` : ""}. Most recently, ${last.homeTeam?.name} ${score(last)} ${last.awayTeam?.name} (${fmt(last.kickoffUtc, { month: "long", year: "numeric" })}).`,
    );
  } else {
    out.push(`This will be the first competitive meeting between the two sides in our records.`);
  }
  if (absences) {
    const lines = [absenceText(home, absences.filter((x) => x.teamId === m.homeTeamId)), absenceText(away, absences.filter((x) => x.teamId === m.awayTeamId))].filter(Boolean);
    out.push(lines.length ? lines.join(" ") : `Neither side has reported any injuries or suspensions.`);
  }
  out.push(`Confirmed lineups usually appear about an hour before kick-off and will show here as soon as they are announced.`);
  return out;
}

/* ------------------------------ team news --------------------------------- */

/** Provider reason → readable phrase ("Red Card" → "red card suspension"). */
export function absenceReason(reason: string | undefined): string {
  const r = (reason ?? "").trim();
  if (!r) return "unavailable";
  if (/^red card$/i.test(r)) return "red card suspension";
  if (/^yellow cards?$/i.test(r)) return "yellow card suspension";
  if (/suspen/i.test(r)) return "suspended";
  if (/^inactive$/i.test(r)) return "unavailable";
  return r.toLowerCase();
}

/** "Real Madrid are without Vinícius Júnior (red card suspension) and Carvajal (knee injury); Rodrygo is a doubt." */
export function absenceText(team: string, rows: Injury[]): string {
  const out = rows.filter((x) => x.status === "out");
  const doubt = rows.filter((x) => x.status === "doubt");
  const parts: string[] = [];
  const shown = out.slice(0, 4).map((x) => `${x.name} (${absenceReason(x.reason)})`);
  if (out.length > 4) shown.push(`${out.length - 4} other${out.length - 4 === 1 ? "" : "s"}`);
  if (shown.length) parts.push(`${team} are without ${list(shown)}`);
  if (doubt.length) {
    const names = doubt.slice(0, 3).map((x) => x.name);
    parts.push(`${list(names)} ${doubt.length === 1 ? "is a doubt" : "are doubts"}${shown.length ? "" : ` for ${team}`}`);
  }
  return parts.length ? `${parts.join("; ")}.` : "";
}

/* -------------------------------- report ---------------------------------- */

export function reportText(m: Match, events: MatchEvent[]): string[] {
  const { home, away } = names(m);
  const comp = m.competition?.name ?? "";
  const where = m.venueName ? ` at ${m.venueName}` : "";
  const h = m.homeScore ?? 0;
  const a = m.awayScore ?? 0;
  const pens = m.homePenalty != null && m.awayPenalty != null;
  const aet = m.resultType === "aet" || m.resultType === "pen" || pens;

  let lead: string;
  if (pens) {
    const winner = (m.homePenalty ?? 0) > (m.awayPenalty ?? 0) ? home : away;
    lead = `${home} and ${away} drew ${h}–${a} after extra time${inComp(comp)}${where} on ${longDate(m.kickoffUtc)}, with ${winner} going through ${Math.max(m.homePenalty!, m.awayPenalty!)}–${Math.min(m.homePenalty!, m.awayPenalty!)} on penalties.`;
  } else if (h === a) {
    lead = `${home} and ${away} drew ${h}–${a}${aet ? " after extra time" : ""}${inComp(comp)}${where} on ${longDate(m.kickoffUtc)}.`;
  } else {
    const [w, l, ws, ls] = h > a ? [home, away, h, a] : [away, home, a, h];
    const verb = ws - ls >= 3 ? "thrashed" : ws - ls === 1 ? "edged" : "beat";
    lead = `${w} ${verb} ${l} ${ws}–${ls}${aet ? " after extra time" : ""}${inComp(comp)}${where} on ${longDate(m.kickoffUtc)}.`;
  }
  const out = [lead];

  // Shootout kicks aren't goals (goalEvents drops them).
  const goals = goalEvents(m, events).sort((x, y) => x.minute - y.minute || (x.extraMinute ?? 0) - (y.extraMinute ?? 0));
  if (goals.length) {
    const desc = (e: MatchEvent) => {
      const who = e.playerName ?? "Unknown";
      if (e.type === "own_goal") return `an own goal by ${who} (${minute(e)})`;
      return `${who} (${minute(e)}${e.type === "penalty" ? ", penalty" : ""})`;
    };
    const first = goals[0];
    const opened = first.type === "own_goal" ? `The opening goal was ${desc(first)}` : `${first.playerName ?? "Unknown"} opened the scoring${first.type === "penalty" ? " from the penalty spot" : ""} after ${first.minute} minutes`;
    const rest = goals.slice(1).map(desc);
    out.push(rest.length ? `${opened}, with further goals from ${list(rest)}.` : `${opened}, the only goal of the game.`);
  }

  const reds = events.filter((e) => e.type === "red" && e.playerName);
  if (reds.length) out.push(`${list(reds.map((e) => `${e.playerName} (${minute(e)})`))} ${reds.length === 1 ? "was" : "were"} sent off.`);
  out.push(`Scroll down for the full lineups, match stats and head-to-head record.`);
  return out;
}

function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
