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

/**
 * Best attack, best defence, most wins and best goal difference. Ties go to
 * the team placed higher in the table. Empty until at least four teams have
 * played (a new season would otherwise crown whoever played first).
 */
export function teamRecords(rows: Standing[]): TeamRecord[] {
  const list = teams(rows).sort((a, b) => a.position - b.position);
  if (list.length < 4) return [];
  const best = (score: (r: Standing) => number) => list.reduce((top, r) => (score(r) > score(top) ? r : top), list[0]);
  const attack = best((r) => r.gf);
  const defence = best((r) => -r.ga);
  const wins = best((r) => r.won);
  const gd = best((r) => r.gd);
  const games = (r: Standing) => plural(r.played, "match", "matches");
  return [
    { label: "Most goals scored", teamId: attack.teamId, teamName: attack.team!.name, value: `${attack.gf} in ${games(attack)}` },
    { label: "Fewest goals conceded", teamId: defence.teamId, teamName: defence.team!.name, value: `${defence.ga} in ${games(defence)}` },
    { label: "Most wins", teamId: wins.teamId, teamName: wins.team!.name, value: `${wins.won} of ${wins.played}` },
    { label: "Best goal difference", teamId: gd.teamId, teamName: gd.team!.name, value: `${gd.gd > 0 ? "+" : ""}${gd.gd}` },
  ];
}

/** Leaders by a metric; several players when they are level. */
function leaders(rows: TopScorer[], metric: (r: TopScorer) => number): { names: string[]; value: number } | undefined {
  const named = rows.filter((r) => r.player?.name);
  if (!named.length) return undefined;
  const value = Math.max(...named.map(metric));
  if (value <= 0) return undefined;
  const names = named.filter((r) => metric(r) === value).map((r) => `${r.player!.name}${r.team?.name ? ` (${r.team.name})` : ""}`);
  return { names, value };
}

const joinNames = (names: string[]) =>
  names.length <= 3
    ? names.length <= 1
      ? names.join("")
      : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
    : `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`;

/** Every player in either list, with goals and assists merged. */
function merged(scorers: TopScorer[], assists: TopScorer[]): TopScorer[] {
  const byId = new Map<number, TopScorer>();
  for (const r of [...scorers, ...assists]) {
    const prev = byId.get(r.playerId);
    byId.set(r.playerId, prev ? { ...prev, goals: Math.max(prev.goals, r.goals), assists: Math.max(prev.assists, r.assists) } : r);
  }
  return [...byId.values()];
}

/**
 * "Kylian Mbappé (Real Madrid) leads the UEFA Champions League scoring charts
 * with 9 goals. Most assists: … (5). Best attack: Arsenal, 20 goals in 6 matches."
 * Each sentence appears only when its data exists; "" when there is nothing.
 */
export function statsSummary(competitionName: string, season: string, scorers: TopScorer[], assists: TopScorer[], standings: Standing[]): string {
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
  const records = teamRecords(standings);
  const attack = records.find((r) => r.label === "Most goals scored");
  const defence = records.find((r) => r.label === "Fewest goals conceded");
  if (attack) out.push(`Best attack: ${attack.teamName}, ${attack.value}.`);
  if (defence) out.push(`Best defence: ${defence.teamName}, ${defence.value.replace(/^(\d+) in/, (_, n) => `${plural(Number(n), "goal")} conceded in`)}.`);
  return out.join(" ");
}

/** Meta description: the leaders first, then what the page holds. */
export function statsDescription(competitionName: string, season: string, scorers: TopScorer[], assists: TopScorer[]): string {
  const all = merged(scorers, assists);
  const goals = leaders(all, (r) => r.goals);
  const helpers = leaders(all, (r) => r.assists);
  const lead = [
    goals ? `Top scorer: ${joinNames(goals.names.map((n) => n.replace(/ \(.*\)$/, "")))} (${goals.value})` : null,
    helpers ? `most assists: ${joinNames(helpers.names.map((n) => n.replace(/ \(.*\)$/, "")))} (${helpers.value})` : null,
  ].filter(Boolean);
  const tail = `${competitionName} stats for ${season}: top scorers, assists, goals plus assists and team records, updated after every match.`;
  return lead.length ? `${lead.join(", ")}. ${tail}` : tail;
}
