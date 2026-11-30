import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CompetitionLayout } from "@/components/competition/CompetitionLayout";
import { StandingsTable } from "@/components/tables/StandingsTable";
import { ThirdPlaceTable } from "@/components/tables/ThirdPlaceTable";
import { WorldCupBracket } from "@/components/cards/WorldCupBracket";
import { EmptyState } from "@/components/primitives/EmptyState";
import { provider } from "@/lib/providers";
import { getCompetitionBySlug } from "@/lib/constants/competitions";
import { currentSeasonYear } from "@/lib/season";
import { competitionTabMetadata } from "@/lib/seo/competition";
import { tableSummary } from "@/lib/seo/entityCopy";
import { formatLongDate, todayKey } from "@/lib/utils/date";
import { loadWorldCupBracket } from "@/lib/worldcup/bracket";
import { PREVIEW_BRACKET } from "@/lib/preview/homePreview";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  return competitionTabMetadata(slug, "table");
}

export default async function CompetitionTablePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const comp = getCompetitionBySlug(slug);
  if (!comp) notFound();

  // The World Cup has reached the knockout stage, so its Table tab shows the same
  // knockout bracket as the home page instead of the now-finished group standings.
  // The demo bracket is for the keyless demo ONLY: with a real key, a transient
  // provider failure previously rendered a fictional bracket (Italy, Wales and
  // Uruguay in a tournament they never entered) indistinguishable from real data.
  // An unavailable bracket now hides the widget instead of inventing one.
  if (slug === "world-cup") {
    const bracket = await loadWorldCupBracket();
    const demo = !process.env.FOOTBALL_API_KEY;
    const rounds = bracket.length > 0 ? bracket : demo ? PREVIEW_BRACKET : [];
    return (
      <CompetitionLayout slug={slug} active="table">
        {rounds.length > 0 ? (
          <WorldCupBracket rounds={rounds} />
        ) : (
          <EmptyState
            title="Bracket temporarily unavailable"
            hint="The knockout bracket couldn't be loaded just now. Please check back shortly."
          />
        )}
      </CompetitionLayout>
    );
  }

  const season = await currentSeasonYear(comp);
  const standings = await provider.getStandings(comp.leagueId, season).catch(() => []);
  const summary = tableSummary(comp.name, standings, formatLongDate(todayKey()).replace(",", ""));

  return (
    <CompetitionLayout slug={slug} active="table">
      <div className="space-y-5">
        {summary && <p className="px-1 text-body leading-relaxed text-text-secondary">{summary}</p>}
        <StandingsTable rows={standings} />
        <ThirdPlaceTable rows={standings} />
      </div>
    </CompetitionLayout>
  );
}
