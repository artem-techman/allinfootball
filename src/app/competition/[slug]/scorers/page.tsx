import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { notFound } from "next/navigation";
import { CompetitionLayout } from "@/components/competition/CompetitionLayout";
import { TopScorersTable } from "@/components/tables/TopScorersTable";
import { Crest } from "@/components/primitives/Crest";
import { provider } from "@/lib/providers";
import { getCompetitionBySlug } from "@/lib/constants/competitions";
import { currentSeasonYear } from "@/lib/season";
import { competitionTabMetadata, seasonLabel } from "@/lib/seo/competition";
import { hasTeamRecords, recordScope, statsDescription, statsSummary, teamRecords } from "@/lib/seo/competitionStats";
import { entitySlug } from "@/lib/utils/slug";

export const dynamic = "force-dynamic";

/**
 * The competition's stats page (URL kept as /scorers, which Google already
 * ranks): who leads each category in words, team records from the table, then
 * the scorers / assists / goals-plus-assists rankings. Same data the scorers
 * and table pages already load, so no extra provider requests.
 */
const loadStats = cache(async (slug: string) => {
  const comp = getCompetitionBySlug(slug);
  if (!comp) return undefined;
  const season = await currentSeasonYear(comp);
  const [scorers, assists, standings] = await Promise.all([
    provider.getTopScorers(comp.leagueId, season).catch(() => []),
    provider.getTopAssists(comp.leagueId, season).catch(() => []),
    provider.getStandings(comp.leagueId, season).catch(() => []),
  ]);
  return { comp, scorers, assists, standings };
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadStats(slug);
  const description = data
    ? statsDescription(data.comp.name, seasonLabel(data.comp), data.scorers, data.assists, hasTeamRecords(data.comp.type))
    : undefined;
  return competitionTabMetadata(slug, "scorers", description);
}

export default async function CompetitionScorersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await loadStats(slug);
  if (!data) notFound();
  const { comp, scorers, assists, standings } = data;
  const scope = recordScope(comp.type);
  const withRecords = hasTeamRecords(comp.type);
  const summary = statsSummary(comp.name, seasonLabel(comp), scorers, assists, withRecords ? standings : [], scope);
  const records = withRecords ? teamRecords(standings, scope) : [];

  return (
    <CompetitionLayout slug={slug} active="scorers">
      <div className="space-y-5">
        {summary && <p className="px-1 text-body leading-relaxed text-text-secondary">{summary}</p>}
        {records.length > 0 && (
          <section className="rounded-card border border-hairline bg-card p-card">
            <h2 className="mb-3 text-cardtitle text-text-primary">{scope === "season" ? "Team records" : "League phase records"}</h2>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {records.map((r) => (
                <div key={r.label} className="rounded-tile border border-hairline bg-card-2 p-3">
                  <dt className="text-[10px] uppercase tracking-wide text-text-muted">{r.label}</dt>
                  <dd className="mt-1 flex items-center justify-between gap-3">
                    <Link
                      href={`/team/${entitySlug(r.teamName, r.teamId)}`}
                      className="inline-flex min-w-0 items-center gap-2 text-body font-semibold text-text-primary hover:text-accent-lime"
                    >
                      <Crest src={`https://media.api-sports.io/football/teams/${r.teamId}.png`} name={r.teamName} size={20} />
                      <span className="truncate">{r.teamName}</span>
                    </Link>
                    <span className="tabular shrink-0 text-meta text-text-secondary">{r.value}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <section>
          <h2 className="mb-3 px-1 text-cardtitle text-text-primary">Top scorers and assists</h2>
          <TopScorersTable scorers={scorers} assists={assists} />
        </section>
      </div>
    </CompetitionLayout>
  );
}
