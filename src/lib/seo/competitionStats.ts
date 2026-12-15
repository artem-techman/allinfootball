import type { Standing, TopScorer } from "@/lib/providers/types";

/**
 * The competition stats page (/competition/{slug}/scorers) in words, built
 * only from data we already hold: the top-scorer and top-assist lists and the
 * table. Pure, unit tested.
 *
 * Search Console (28 days to 13 Dec 2026): "champions league stats" had 2,999
 * impressions on the Champions League scorers page and no clicks; the page
 * was titled "top scorers" and had no text. People searching "stats" want who
 * leads each category, so the page now answers that first.
 */

export interface TeamRecord {
  label: string;
  teamId: number;
  teamName: string;
  value: string;
}

/** A team appears once even when the table is split into groups. */
function teams(rows: Standing[]): Standing[] {
  const seen = new Map<number, Standing>();
  for (const r of rows) if (r.played > 0 && r.team?.name && !seen.has(r.teamId)) seen.set(r.teamId, r);
  return [...seen.values()];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Where team records come from: a league's whole season, or a cup's league phase. */
export type RecordScope = "season" | "league phase";

/** The scope a competition's table covers: domestic leagues are their whole season. */
export function recordScope(type: "league" | "cup" | "international"): RecordScope {
  return type === "league" ? "season" : "league phase";
}

/** Whether a competition can show team records at all (tournaments play in groups, then knockouts). */
export function hasTeamRecords(type: "league" | "cup" | "international"): boolean {
  return type !== "international";
}

/** Fewer matches than this in the table and records would crown whoever played first. */
const RECORDS_MIN_PLAYED = 3;

/**
 * Best attack, best defence, most wins and best goal difference. A cup's or
 * tournament's group tables (World Cup, Nations League) give none: groups play
 * different numbers of matches, so "best" across them means little, and they
 * leave out the knockout rounds. Ties go to the team placed higher. A record nobody has yet (no wins, no positive goal difference)
 * is left out. Empty until teams have played RECORDS_MIN_PLAYED matches.
 */
export function teamRecords(rows: Standing[], scope: RecordScope = "season"): TeamRecord[] {
  // A domestic league split into conferences (MLS: East and West) plays one
  // schedule, so its records span both; cup and tournament groups do not.
  if (scope !== "season" && new Set(rows.map((r) => r.groupLabel ?? "")).size > 1) return [];
  // Ties go to the team placed higher (the league's own tie-breaks, e.g. head
  // to head in La Liga); across conferences, where positions restart, by
  // points, then goal difference, then goals scored.
  const split = new Set(rows.map((r) => r.groupLabel ?? "")).size > 1;
  const list = teams(rows).sort((a, b) =>
    split ? b.points - a.points || b.gd - a.gd || b.gf - a.gf || a.position - b.position : a.position - b.position,
  );
  if (list.length < 4) return [];
  const maxPlayed = Math.max(...list.map((r) => r.played));
  if (maxPlayed < RECORDS_MIN_PLAYED) return [];
  // A team with a game in hand would win "fewest conceded" by playing less.
  const full = list.filter((r) => r.played >= maxPlayed - 1);
  const best = (pool: Standing[], score: (r: Standing) => number) => pool.reduce((top, r) => (score(r) > score(top) ? r : top), pool[0]);
  const attack = best(list, (r) => r.gf);
  const defence = best(full, (r) => -r.ga);
  const wins = best(list, (r) => r.won);
  const gd = best(list, (r) => r.gd);
  const games = (r: Standing) => plural(r.played, "match", "matches");
  const out: TeamRecord[] = [];
  if (attack.gf > 0) out.push({ label: "Most goals scored", teamId: attack.teamId, teamName: attack.team!.name, value: `${attack.gf} in ${games(attack)}` });
  out.push({ label: "Fewest goals conceded", teamId: defence.teamId, teamName: defence.team!.name, value: `${defence.ga} in ${games(defence)}` });
  if (wins.won > 0) out.push({ label: "Most wins", teamId: wins.teamId, teamName: wins.team!.name, value: `${wins.won} of ${wins.played}` });
  if (gd.gd > 0) out.push({ label: "Best goal difference", teamId: gd.teamId, teamName: gd.team!.name, value: `+${gd.gd}` });
  return out;
}

/** Most players we name as joint leaders; beyond this the provider's short lists may hide more who are level. */
const MAX_JOINT_LEADERS = 4;

/** Leaders by a metric; several players when they are level, none when too many are. */
function leaders(rows: TopScorer[], metric: (r: TopScorer) => number): { names: string[]; value: number } | undefined {
  const named = rows.filter((r) => r.player?.name);
  if (!named.length) return undefined;
  const value = Math.max(...named.map(metric));
  if (value <= 0) return undefined;
  const names = named.filter((r) => metric(r) === value).map((r) => `${r.player!.name}${r.team?.name ? ` (${r.team.name})` : ""}`);
  if (names.length > MAX_JOINT_LEADERS) return undefined;
  return { names, value };
}

const joinNames = (names: string[]) =>
  names.length <= 3
    ? names.length <= 1
      ? names.join("")
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
    : `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`;

/** Every player in either list, with goals and assists merged (the named copy wins). */
function merged(scorers: TopScorer[], assists: TopScorer[]): TopScorer[] {
  const byId = new Map<number, TopScorer>();
  for (const r of [...scorers, ...assists]) {
    const prev = byId.get(r.playerId);
    const base = prev && (prev.player?.name || !r.player?.name) ? prev : r;
    byId.set(r.playerId, prev ? { ...base, goals: Math.max(prev.goals, r.goals), assists: Math.max(prev.assists, r.assists) } : r);
  }
  return [...byId.values()];
}

/**
 * "Kylian Mbappé (Real Madrid) leads the UEFA Champions League scoring charts
 * with 9 goals. Most assists: … (5). Best attack: Arsenal, 20 goals in 6 matches."
 * Each sentence appears only when its data exists; "" when there is nothing.
 */
export function statsSummary(
  competitionName: string,
  season: string,
  scorers: TopScorer[],
  assists: TopScorer[],
  standings: Standing[],
  scope: RecordScope = "season",
): string {
  const all = merged(scorers, assists);
  const goals = leaders(all, (r) => r.goals);
  const helpers = leaders(all, (r) => r.assists);
  const both = leaders(all, (r) => r.goals + r.assists);
  const out: string[] = [];
  if (goals) {
    out.push(
      goals.names.length === 1
        ? `${goals.names[0]} leads the ${competitionName} scoring charts for ${season} with ${plural(goals.value, "goal")}.`
        : `${joinNames(goals.names)} share the lead in the ${competitionName} scoring charts for ${season} with ${plural(goals.value, "goal")} each.`,
    );
  }
  if (helpers) out.push(`Most assists: ${joinNames(helpers.names)}, ${helpers.value}${helpers.names.length > 1 ? " each" : ""}.`);
  if (both && goals && both.value > goals.value) {
    out.push(`Most goals and assists combined: ${joinNames(both.names)}, ${both.value}${both.names.length > 1 ? " each" : ""}.`);
  }
  const records = teamRecords(standings, scope);
  const attack = records.find((r) => r.label === "Most goals scored");
  const defence = records.find((r) => r.label === "Fewest goals conceded");
  const phase = scope === "league phase" ? " in the league phase" : "";
  if (attack) out.push(`Best attack${phase}: ${attack.teamName}, ${attack.value}.`);
  if (defence) out.push(`Best defence${phase}: ${defence.teamName}, ${defence.value.replace(/^(\d+) in/, (_, n) => `${plural(Number(n), "goal")} conceded in`)}.`);
  return out.join(" ");
}

/** Meta description: the leaders first, then what the page holds. */
export function statsDescription(
  competitionName: string,
  season: string,
  scorers: TopScorer[],
  assists: TopScorer[],
  withRecords = true,
): string {
  const all = merged(scorers, assists);
  const goals = leaders(all, (r) => r.goals);
  const helpers = leaders(all, (r) => r.assists);
  const bare = (names: string[]) => joinNames(names.map((n) => n.replace(/ \(.*\)$/, "")));
  const lead = [
    goals ? `${goals.names.length > 1 ? "top scorers" : "top scorer"}: ${bare(goals.names)} (${goals.value})` : null,
    helpers ? `most assists: ${bare(helpers.names)} (${helpers.value})` : null,
  ].filter((x): x is string => Boolean(x));
  const tail = `${competitionName} stats for ${season}: top scorers, assists, goals plus assists${withRecords ? " and team records" : ""}, updated after every match.`;
  if (!lead.length) return tail;
  const first = lead.join(", ");
  return `${first[0].toUpperCase()}${first.slice(1)}. ${tail}`;
}
