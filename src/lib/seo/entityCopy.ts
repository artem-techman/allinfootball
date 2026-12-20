import type { Lineup, Match, MatchEvent, PlayerProfile, PlayerStatLine, Standing } from "@/lib/providers/types";
import { goalEvents } from "@/lib/utils/match";
import { withUnit } from "@/lib/utils/units";
import { competitionRef } from "@/lib/utils/names";

export { withUnit };

/**
 * Plain sentences for player and team pages, built only from data we hold
 * (pure: data in, text out, unit tested). Search Console listed 520 pages as
 * "Crawled, currently not indexed", almost all player pages with about 30 words
 * such as "1 Appearances 0 Goals 0 Assists 10 Minutes"; team pages promised a
 * position and form in their description and showed neither (audit 2026-11-28,
 * SEO-03, SEO-10, AEO-02).
 */

/**
 * Which player pages are offered to search engines: regular starters, proven
 * contributors and first-choice keepers. Until 2026-12-20 the bar was 450
 * minutes or a single goal or assist, which listed 4,877 templated pages (62% of
 * the sitemap) that had brought next to no search traffic; on 11 December Google
 * stopped showing nearly the whole site. The pages below the bar still exist for
 * visitors. `savedPlayers` (the sitemap) applies the same rule in SQL.
 */
export const PLAYER_INDEX = { contributions: 5, minutes: 1500, keeperMinutes: 900 } as const;

/** Whether a player page has enough to say to be listed in search and the sitemap. */
export function playerIndexable(stats: PlayerStatLine, position?: string): boolean {
  const minutes = stats.minutes ?? 0;
  return (
    (stats.goals ?? 0) + (stats.assists ?? 0) >= PLAYER_INDEX.contributions ||
    minutes >= PLAYER_INDEX.minutes ||
    (/^goalkeeper$/i.test(position ?? "") && minutes >= PLAYER_INDEX.keeperMinutes)
  );
}

/**
 * August to January: a regular reaches a season's worth of minutes only around
 * the New Year, so until then last season's record counts too. Without it every
 * regular's page would leave the index each August and come back in winter.
 */
export function lastSeasonCounts(now = new Date()): boolean {
  const month = now.getUTCMonth();
  return month >= 7 || month === 0;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ordinal = (n: number) => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};
const list = (parts: string[]) =>
  parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/** Whether the profile is a goalkeeper's (their page leads with saves and clean sheets). */
export function isGoalkeeper(profile: PlayerProfile): boolean {
  return /goalkeeper/i.test(profile.player.position ?? "");
}

/** A goalkeeper's clean sheets, counted from saved line-ups in our competitions. */
export interface KeeperRecord {
  /** Matches in our competitions this season that the keeper started and that have a saved line-up. */
  starts: number;
  cleanSheets: number;
  /** The competitions those starts came in, busiest first ("Premier League", "UEFA Champions League"). */
  competitions: string[];
}

/**
 * Clean sheets: matches the player started in which their team conceded
 * nothing. `starters` maps a fixture id to who started it (from the archive);
 * matches with no saved line-up are left out rather than guessed. Pure.
 */
export function keeperRecord(playerId: number, teamId: number, matches: Match[], starters: Map<number, Set<number>>): KeeperRecord {
  let starts = 0;
  let cleanSheets = 0;
  const comps = new Map<string, number>();
  for (const m of matches) {
    if (m.status !== "finished" || m.homeScore == null || m.awayScore == null) continue;
    if (!starters.get(m.id)?.has(playerId)) continue;
    const conceded = m.homeTeamId === teamId ? m.awayScore : m.homeScore;
    starts += 1;
    if (conceded === 0) cleanSheets += 1;
    const name = m.competition?.name;
    if (name) comps.set(name, (comps.get(name) ?? 0) + 1);
  }
  return { starts, cleanSheets, competitions: [...comps.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n) };
}

/** "the Premier League and the UEFA Champions League" */
export const compList = (names: string[]) => list(names.map(competitionRef));

const positionNoun = (profile: PlayerProfile) => profile.player.position?.toLowerCase() ?? "footballer";

/**
 * Search title, written for what people type: the name first, then club and
 * role, then what they look for in that role. Keepers are searched for clean
 * sheets and saves, not goals ("david raya": 5,757 impressions at position
 * 11.5 in Search Console, 28 days to 13 Dec 2026, under a "goals, assists" title).
 */
export function playerTitle(profile: PlayerProfile): string {
  const name = profile.displayName ?? profile.player.name;
  const role = [profile.teamName, positionNoun(profile)].filter(Boolean).join(" ");
  const season = profile.seasonLabel ? ` ${profile.seasonLabel}` : "";
  const tail = isGoalkeeper(profile)
    ? "clean sheets, saves & age"
    : /defender/i.test(profile.player.position ?? "")
      ? "appearances, goals & age"
      : "goals, assists & age";
  return `${name}: ${role} stats${season}, ${tail}`;
}

/** Answer-first description: the season's headline numbers in one sentence. */
export function playerDescription(profile: PlayerProfile, keeper?: KeeperRecord): string {
  const name = profile.displayName ?? profile.player.name;
  const { stats } = profile;
  const who = [name + (profile.age ? `, ${profile.age}` : ""), profile.player.nationality].filter(Boolean).join(", ");
  const apps = stats.appearances ?? 0;
  const season = profile.seasonLabel ? ` in ${profile.seasonLabel}` : " this season";
  if (apps === 0) return `${who}: ${positionNoun(profile)}${profile.teamName ? ` at ${profile.teamName}` : ""}. Profile, club and season stats.`;
  const numbers = isGoalkeeper(profile)
    ? [
        plural(apps, "appearance"),
        keeper && keeper.starts > 0 ? plural(keeper.cleanSheets, "clean sheet") : null,
        stats.saves ? plural(stats.saves, "save") : null,
        stats.conceded != null ? `${stats.conceded} conceded` : null,
      ]
    : [plural(apps, "appearance"), plural(stats.goals ?? 0, "goal"), plural(stats.assists ?? 0, "assist")];
  return `${who}: ${list(numbers.filter((x): x is string => Boolean(x)))}${profile.teamName ? ` for ${profile.teamName}` : ""}${season}. Match-by-match record, competitions and profile.`;
}

/** Quick facts as label/value pairs, only those we know. */
export function playerFacts(profile: PlayerProfile): { label: string; value: string }[] {
  const born = profile.birthDate
    ? `${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${profile.birthDate}T00:00:00Z`))}${
        profile.age ? ` (age ${profile.age})` : ""
      }`
    : profile.age
      ? `Age ${profile.age}`
      : undefined;
  const rows: [string, string | undefined][] = [
    ["Full name", profile.fullName],
    ["Born", born],
    ["Place of birth", profile.birthPlace],
    ["Nationality", profile.player.nationality],
    ["Club", profile.teamName],
    ["Position", profile.player.position],
    ["Shirt number", profile.number != null ? String(profile.number) : undefined],
    ["Height", withUnit(profile.height, "cm")],
    ["Weight", withUnit(profile.weight, "kg")],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1])).map(([label, value]) => ({ label, value }));
}

/** "Erling Haaland is a 26-year-old attacker from Norway who plays for Manchester City. …" */
export function playerSummary(profile: PlayerProfile, keeper?: KeeperRecord): string {
  const name = profile.displayName ?? profile.player.name;
  const { stats } = profile;
  const position = profile.player.position?.toLowerCase();
  const who = [profile.age ? `${profile.age}-year-old` : null, position ?? "footballer"].filter(Boolean).join(" ");
  const article = /^[aeiou8]/i.test(who) || /^(11|18)-/.test(who) ? "an" : "a";
  const first = `${name} is ${article} ${who}${profile.player.nationality ? ` from ${profile.player.nationality}` : ""}${
    profile.teamName ? ` who plays for ${profile.teamName}` : ""
  }.`;

  const apps = stats.appearances ?? 0;
  if (apps === 0) return `${first} No appearances${profile.seasonLabel ? ` in ${profile.seasonLabel}` : " this season"} so far.`;
  const gk = isGoalkeeper(profile);
  const facts = [
    plural(apps, "appearance"),
    stats.minutes != null ? `${stats.minutes.toLocaleString("en-GB")} minutes` : null,
    ...(gk
      ? [stats.saves ? plural(stats.saves, "save") : null, stats.conceded != null ? `${plural(stats.conceded, "goal")} conceded` : null]
      : [plural(stats.goals ?? 0, "goal"), plural(stats.assists ?? 0, "assist")]),
  ].filter((x): x is string => Boolean(x));
  const cards = [stats.yellow ? plural(stats.yellow, "yellow card") : null, stats.red ? plural(stats.red, "red card") : null].filter(
    (x): x is string => Boolean(x),
  );
  const second = `${profile.seasonLabel ? `${profile.seasonLabel} club season` : "This club season"}: ${list(facts)}${
    cards.length ? `, with ${list(cards)}` : ""
  }${stats.rating ? `. Average rating ${stats.rating.toFixed(2)}` : ""}.`;
  const third =
    gk && keeper && keeper.starts > 0
      ? ` ${name} has kept ${plural(keeper.cleanSheets, "clean sheet")} in ${plural(keeper.starts, "start")}${
          keeper.competitions.length ? ` in ${compList(keeper.competitions)}` : ""
        }.`
      : "";
  return `${first} ${second}${third}`;
}

export interface PlayerMatchRow {
  match: Match;
  /** What the player did, or why there is nothing to show. */
  role: "started" | "sub" | "bench" | "absent" | "unknown";
  goals: number;
  assists: number;
  yellow: number;
  red: number;
}

/**
 * One row per team match: did the player start, come on, stay on the bench or
 * miss out, and what happened. `details` are the saved match bundles (undefined
 * where a match has none saved, which reads as "unknown").
 */
export function playerMatchLog(
  playerId: number,
  matches: Match[],
  details: ({ events: MatchEvent[]; lineups: Lineup[] } | undefined)[],
): PlayerMatchRow[] {
  return matches.map((match, i) => {
    const d = details[i];
    const mine = (d?.events ?? []).filter((e) => e.playerId === playerId);
    // goalEvents drops penalty-shootout kicks, which the feed reports as penalties.
    const scored = goalEvents(match, d?.events ?? []).filter((e) => e.type !== "own_goal");
    const row: PlayerMatchRow = {
      match,
      role: "unknown",
      goals: scored.filter((e) => e.playerId === playerId).length,
      assists: scored.filter((e) => e.relatedPlayerId === playerId).length,
      yellow: mine.filter((e) => e.type === "yellow").length,
      red: mine.filter((e) => e.type === "red").length,
    };
    if (!d || d.lineups.length === 0) return row;
    const started = d.lineups.some((l) => l.starters.some((p) => p.playerId === playerId));
    const benched = d.lineups.some((l) => l.bench.some((p) => p.playerId === playerId));
    // A substitution names the player in one of its two slots, whichever way the feed orders them.
    const cameOn = (d.events ?? []).some((e) => e.type === "sub" && (e.playerId === playerId || e.relatedPlayerId === playerId));
    row.role = started ? "started" : benched ? (cameOn ? "sub" : "bench") : "absent";
    return row;
  });
}

const ukDate = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long", year: "numeric" })
    .format(new Date(iso))
    .replace(",", "");
const ukTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/**
 * "Arsenal sit 1st in the Premier League with 30 points from 13 matches: …
 * Form: W, W, D, W, L. Next match: away to Chelsea on Saturday 5 December 2026,
 * 17:30 UK time." Each sentence appears only when its data exists.
 */
export function teamSummary(input: {
  teamId: number;
  name: string;
  competitionName?: string;
  standing?: Standing;
  next?: Match;
  last?: Match;
}): string {
  const { name, standing: s, next, last } = input;
  const out: string[] = [];
  if (s && s.played > 0) {
    // Only a real group ("Group C") adds anything: for a league the provider's
    // label is the league's own name again.
    const where = [input.competitionName, s.groupLabel && /^group\b/i.test(s.groupLabel) ? s.groupLabel : null].filter(Boolean).join(", ");
    out.push(
      `${name} sit ${ordinal(s.position)}${where ? ` in ${competitionRef(where)}` : ""} with ${plural(s.points, "point")} from ${plural(s.played, "match", "matches")}: ${list([
        plural(s.won, "win"),
        plural(s.drawn, "draw"),
        plural(s.lost, "defeat"),
      ])}, goal difference ${s.gd > 0 ? "+" : ""}${s.gd}.`,
    );
    if (s.form.length) out.push(`Form in the last ${s.form.length === 1 ? "match" : `${s.form.length} matches`}: ${s.form.join(", ")}.`);
  }
  if (last && last.status === "finished" && last.homeScore != null && last.awayScore != null) {
    out.push(`Last result: ${last.homeTeam?.name ?? "Home"} ${last.homeScore}–${last.awayScore} ${last.awayTeam?.name ?? "Away"} on ${ukDate(last.kickoffUtc)}.`);
  }
  if (next) {
    const home = next.homeTeamId === input.teamId;
    const opponent = (home ? next.awayTeam : next.homeTeam)?.name;
    if (opponent) {
      out.push(
        `Next match: ${home ? "at home to" : "away to"} ${opponent}${next.competition?.name ? ` in ${competitionRef(next.competition.name)}` : ""} on ${ukDate(next.kickoffUtc)}, ${ukTime(next.kickoffUtc)} UK time.`,
      );
    }
  }
  return out.join(" ");
}

/** Whether a team sub-page has anything on it (empty ones stay out of the index). */
export function teamTabHasContent(tab: "overview" | "fixtures" | "results" | "squad" | "table", counts: { upcoming: number; recent: number; squad: number }): boolean {
  if (tab === "fixtures") return counts.upcoming > 0;
  if (tab === "results") return counts.recent > 0;
  if (tab === "squad") return counts.squad > 0;
  return true;
}

/**
 * A league table in words: who leads and by how much, who follows, who is at the
 * bottom. Only for a single table with at least four clubs that have played
 * (not groups, not a new season with nothing played). The table page was a bare
 * table with no text (audit 2026-11-28, SEO-08).
 */
export function tableSummary(competitionName: string, rows: Standing[], asOf: string): string {
  const groups = new Set(rows.map((r) => r.groupLabel ?? ""));
  const table = [...rows].sort((a, b) => a.position - b.position);
  if (groups.size > 1 || table.length < 4 || !table.some((r) => r.played > 0)) return "";
  const name = (r: Standing) => r.team?.name ?? "";
  if (table.some((r) => !name(r))) return "";
  const [first, second, third] = table;
  const gap = first.points - second.points;
  const lead =
    gap > 0
      ? `${name(first)} lead ${competitionRef(competitionName)} with ${plural(first.points, "point")} from ${plural(first.played, "match", "matches")}, ${plural(gap, "point")} clear of ${name(second)}`
      : `${name(first)} top ${competitionRef(competitionName)} with ${plural(first.points, "point")} from ${plural(first.played, "match", "matches")}, level on points with ${name(second)} and ahead on ${first.gd !== second.gd ? "goal difference" : "goals scored"}`;
  const bottom = table.slice(-3);
  return `${lead}. ${name(third)} are third on ${first.points === third.points ? "the same total" : plural(third.points, "point")}. The bottom three are ${list(
    bottom.map((r) => `${name(r)} (${r.points})`),
  )}. Table as it stands on ${asOf}.`;
}
