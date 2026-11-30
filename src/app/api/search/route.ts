import { NextResponse } from "next/server";
import { provider } from "@/lib/providers";
import { searchKnownPlayers } from "@/lib/providers/scoped";
import { COMPETITIONS } from "@/lib/constants/competitions";
import { entitySlug } from "@/lib/utils/slug";
import { parseQuery, type Intent } from "@/lib/search/query";

/**
 * GET /api/search?q=<query> — competitions, teams, players and "a vs b"
 * matches, all matched LOCALLY: teams from our in-scope fixture lists (with nickname aliases — Spurs,
 * Man Utd, PSG, Barça …), players from the competitions' top-scorer lists. A
 * keystroke never costs a provider call (it used to cost one per new string).
 * Returns { results: [{ type, name, href, sublabel }] }; never throws.
 */
export const dynamic = "force-dynamic";

interface Result {
  type: "team" | "player" | "competition" | "match";
  name: string;
  href: string;
  sublabel?: string;
}

const COMPETITION_TAB: Record<Intent, string> = { table: "table", fixtures: "fixtures", results: "fixtures", scorers: "scorers", squad: "table", news: "news" };
const TEAM_TAB: Partial<Record<Intent, string>> = { table: "/table", fixtures: "/fixtures", results: "/results", squad: "/squad" };

export async function GET(request: Request) {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return NextResponse.json({ results: [] });

  const { subject, intent, versus } = parseQuery(q);
  if (versus) {
    const matches = await versusMatches(versus[0], versus[1]).catch(() => [] as Result[]);
    if (matches.length) {
      return NextResponse.json({ results: matches }, { headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300" } });
    }
  }

  const lower = subject.toLowerCase();
  const competitions: Result[] = COMPETITIONS.filter((c) => c.name.toLowerCase().includes(lower)).map((c) => ({
    type: "competition",
    name: intent ? `${c.name} ${intent === "results" ? "fixtures and results" : intent === "squad" ? "table" : intent}` : c.name,
    href: `/competition/${c.slug}/${intent ? COMPETITION_TAB[intent] : "table"}`,
    sublabel: c.country,
  }));

  const [teams, players] = await Promise.all([
    provider.searchTeams(subject).catch(() => []),
    searchKnownPlayers(provider, subject).catch(() => []),
  ]);

  const results: Result[] = [
    ...competitions,
    ...teams.slice(0, 6).map((t) => ({
      type: "team" as const,
      name: intent && TEAM_TAB[intent] ? `${t.name} ${intent}` : t.name,
      href: `/team/${entitySlug(t.name, t.id)}${(intent && TEAM_TAB[intent]) ?? ""}`,
      sublabel: t.country,
    })),
    ...players.slice(0, 4).map((p) => ({
      type: "player" as const,
      name: p.name,
      href: `/player/${entitySlug(p.name, p.id)}`,
      sublabel: p.teamName,
    })),
  ];
  return NextResponse.json(
    { results: results.slice(0, 10) },
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } },
  );
}

/** "a vs b": this season's meetings of the two best-matching teams, next one first. */
async function versusMatches(a: string, b: string): Promise<Result[]> {
  const [as, bs] = await Promise.all([provider.searchTeams(a), provider.searchTeams(b)]);
  const home = as[0];
  const away = bs.find((t) => t.id !== home?.id);
  if (!home || !away) return [];
  const [next, last] = await Promise.all([
    provider.getTeamFixtures(home.id, { next: 60 }).catch(() => []),
    provider.getTeamFixtures(home.id, { last: 60 }).catch(() => []),
  ]);
  const meets = (m: { homeTeamId: number; awayTeamId: number }) => m.homeTeamId === away.id || m.awayTeamId === away.id;
  const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
  return [...next.filter(meets), ...last.filter(meets)].slice(0, 6).map((m) => ({
    type: "match" as const,
    name: `${m.homeTeam?.name ?? "Home"} vs ${m.awayTeam?.name ?? "Away"}`,
    href: `/match/${m.slug}`,
    sublabel:
      m.status === "finished" && m.homeScore != null && m.awayScore != null
        ? `${m.homeScore}–${m.awayScore} · ${day(m.kickoffUtc)}`
        : `${m.competition?.name ? `${m.competition.name} · ` : ""}${day(m.kickoffUtc)}`,
  }));
}
