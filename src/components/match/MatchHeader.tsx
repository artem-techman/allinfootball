import Link from "next/link";
import type { Match, MatchEvent } from "@/lib/providers/types";
import { Crest } from "@/components/primitives/Crest";
import { LocalTime } from "@/components/primitives/LocalTime";
import { LiveMinute } from "@/components/primitives/LiveMinute";
import { goalEvents, hasShootout } from "@/lib/utils/match";

/**
 * Match center header (CLAUDE.md section 8): competition/round breadcrumb, both
 * teams + crests, score with live-aware status (pulsing minute for live, "HT",
 * "FT", or kickoff time for scheduled — never a minute for postponed etc.), and
 * scorers with minute under each side.
 */
export function MatchHeader({
  match,
  events,
  playerSlugs = {},
}: {
  match: Match;
  events: MatchEvent[];
  /** Player id → page slug, for scorers who have a page. */
  playerSlugs?: Record<number, string>;
}) {
  const goals = goalEvents(match, events);
  // A goal benefits the scorer's team, except own goals which benefit the opponent.
  const homeScorers = goals.filter((e) =>
    e.type === "own_goal" ? e.teamId === match.awayTeamId : e.teamId === match.homeTeamId,
  );
  const awayScorers = goals.filter((e) =>
    e.type === "own_goal" ? e.teamId === match.homeTeamId : e.teamId === match.awayTeamId,
  );

  return (
    <section className="overflow-hidden rounded-card border border-hairline bg-surface-dark p-6 text-text-on-dark">
      {/* The page's one h1 (B18). The names are already shown under the crests, so it's for assistive tech + crawlers. */}
      <h1 className="sr-only">
        {match.homeTeam?.name ?? "Home"} vs {match.awayTeam?.name ?? "Away"}
      </h1>
      <div className="mb-5 flex items-center justify-center gap-1.5 text-[11px] text-text-on-dark-dim">
        {match.competition && (
          <Link href={`/competition/${match.competition.slug}/table`} className="hover:text-text-on-dark">
            {match.competition.name}
          </Link>
        )}
        {match.round && <span>· {match.round}</span>}
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
        <TeamCol team={match.homeTeam} />
        <ScoreCol match={match} />
        <TeamCol team={match.awayTeam} />
      </div>

      {(homeScorers.length > 0 || awayScorers.length > 0) && (
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-white/10 pt-4 text-[11px]">
          <ScorerList events={homeScorers} align="right" playerSlugs={playerSlugs} />
          <ScorerList events={awayScorers} align="left" playerSlugs={playerSlugs} />
        </div>
      )}

    </section>
  );
}

/** Crest and name, linked to the team's page: the way on from a match page. */
function TeamCol({ team }: { team?: Match["homeTeam"] }) {
  const inner = (
    <>
      <Crest src={team?.crest} name={team?.name ?? "Team"} size={56} priority />
      <span className="text-cardtitle font-semibold">{team?.name}</span>
    </>
  );
  if (!team?.slug) return <div className="flex flex-col items-center gap-2 text-center">{inner}</div>;
  return (
    <Link href={`/team/${team.slug}`} className="flex flex-col items-center gap-2 text-center hover:text-accent-lime">
      {inner}
    </Link>
  );
}

function ScoreCol({ match }: { match: Match }) {
  if (match.status === "scheduled") {
    return (
      <div className="px-4 text-center">
        <div className="text-[11px] text-text-on-dark-dim">
          <LocalTime iso={match.kickoffUtc} mode="date" />
        </div>
        <div className="tabular text-[22px] font-bold">
          <LocalTime iso={match.kickoffUtc} mode="time" />
        </div>
      </div>
    );
  }
  const hasScore = match.homeScore != null && match.awayScore != null;
  const pens = hasShootout(match);
  return (
    <div className="px-4 text-center">
      <div className="tabular whitespace-nowrap text-[32px] font-bold leading-none min-[420px]:text-[40px]">
        {hasScore ? `${match.homeScore} - ${match.awayScore}` : "-"}
      </div>
      {pens && (
        <div className="mt-1 tabular text-[13px] font-semibold text-text-on-dark-dim">
          Penalties {match.homePenalty} - {match.awayPenalty}
        </div>
      )}
      <div className="mt-2 flex justify-center">{statusBadge(match)}</div>
    </div>
  );
}

function statusBadge(match: Match) {
  switch (match.status) {
    case "live":
      return <LiveMinute match={match} className="tabular animate-live-pulse text-meta font-bold text-live-minute" />;
    case "ht":
      return <span className="text-meta font-bold text-live-red">HALF TIME</span>;
    case "finished":
      return (
        <span className="text-meta font-medium text-text-on-dark-dim">
          {hasShootout(match) || match.resultType === "pen"
            ? "AFTER PENALTIES"
            : match.resultType === "aet"
              ? "AFTER EXTRA TIME"
              : "FULL TIME"}
        </span>
      );
    case "postponed":
      return <span className="text-meta font-medium text-text-on-dark-dim">POSTPONED</span>;
    case "cancelled":
      return <span className="text-meta font-medium text-text-on-dark-dim">CANCELLED</span>;
    case "abandoned":
      return <span className="text-meta font-medium text-text-on-dark-dim">ABANDONED</span>;
    case "suspended":
      return <span className="text-meta font-medium text-text-on-dark-dim">SUSPENDED</span>;
    default:
      return null;
  }
}

function ScorerList({ events, align, playerSlugs }: { events: MatchEvent[]; align: "left" | "right"; playerSlugs: Record<number, string> }) {
  return (
    <ul className={`space-y-1 ${align === "right" ? "text-right" : "text-left"}`}>
      {events.map((e) => {
        const slug = e.playerId ? playerSlugs[e.playerId] : undefined;
        return (
        <li key={e.id} className="text-text-on-dark-dim">
          {slug ? (
            <Link href={`/player/${slug}`} prefetch={false} className="text-text-on-dark hover:underline">
              {e.playerName ?? "—"}
            </Link>
          ) : (
            <span className="text-text-on-dark">{e.playerName ?? "—"}</span>
          )}{" "}
          {e.minute}
          {e.extraMinute ? `+${e.extraMinute}` : ""}&rsquo;
          {e.type === "own_goal" ? " (OG)" : e.type === "penalty" ? " (P)" : ""}
        </li>
        );
      })}
    </ul>
  );
}
