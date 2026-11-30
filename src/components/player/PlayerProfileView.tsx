import Link from "next/link";
import type { PlayerProfile } from "@/lib/providers/types";
import { Crest } from "@/components/primitives/Crest";
import { entitySlug } from "@/lib/utils/slug";
import { crestUrl } from "@/lib/utils/crest";
import type { PlayerMatchRow } from "@/lib/seo/entityCopy";

/** Player profile (CLAUDE.md section 8): header + season stat tiles. */
export function PlayerProfileView({
  profile,
  teamLinkable = true,
  summary,
  log = [],
}: {
  profile: PlayerProfile;
  teamLinkable?: boolean;
  /** One or two plain sentences stating who the player is and the season so far. */
  summary?: string;
  /** The club's recent matches and what the player did in each. */
  log?: PlayerMatchRow[];
}) {
  const { player, stats } = profile;
  const photo = profile.photo ?? `https://media.api-sports.io/football/players/${player.id}.png`;
  const meta = [profile.teamName, player.position, player.nationality].filter(Boolean).join(" · ");

  const tiles: { label: string; value: string }[] = [
    { label: "Appearances", value: numOrDash(stats.appearances) },
    { label: "Goals", value: numOrDash(stats.goals) },
    { label: "Assists", value: numOrDash(stats.assists) },
    { label: "Minutes", value: numOrDash(stats.minutes) },
    { label: "Yellow", value: numOrDash(stats.yellow) },
    { label: "Red", value: numOrDash(stats.red) },
    { label: "Rating", value: stats.rating != null ? stats.rating.toFixed(2) : "-" },
  ];

  return (
    <div className="space-y-5">
      <header className="flex items-center gap-4 rounded-card border border-hairline bg-card p-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={crestUrl(photo, 80)}
          alt={profile.displayName ?? player.name}
          width={80}
          height={80}
          fetchPriority="high"
          className="h-20 w-20 shrink-0 rounded-full bg-card-2 object-cover"
        />
        <div className="min-w-0">
          <h1 className="text-greeting text-text-primary">{profile.displayName ?? player.name}</h1>
          <p className="mt-0.5 text-meta text-text-secondary">{meta}</p>
          <p className="mt-1 text-meta text-text-muted">
            {[profile.age ? `Age ${profile.age}` : null, profile.height, profile.weight].filter(Boolean).join(" · ")}
          </p>
          {profile.teamName && profile.teamId && teamLinkable && (
            <Link
              href={`/team/${entitySlug(profile.teamName, profile.teamId)}`}
              className="mt-2 inline-flex items-center gap-1.5 text-meta font-semibold text-text-primary hover:text-accent-lime"
            >
              <Crest src={`https://media.api-sports.io/football/teams/${profile.teamId}.png`} name={profile.teamName} size={16} />
              {profile.teamName}
            </Link>
          )}
          {/* A club outside our competitions has no team page: name it, don't link it. */}
          {profile.teamName && profile.teamId && !teamLinkable && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-meta font-semibold text-text-primary">
              <Crest src={`https://media.api-sports.io/football/teams/${profile.teamId}.png`} name={profile.teamName} size={16} />
              {profile.teamName}
            </p>
          )}
        </div>
      </header>

      {summary && <p className="px-1 text-body leading-relaxed text-text-secondary">{summary}</p>}

      <section className="rounded-card border border-hairline bg-card p-card">
        <h2 className="mb-3 text-cardtitle text-text-primary">
          {profile.seasonLabel ? `${profile.seasonLabel} season stats` : "Season stats"}
        </h2>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {tiles.map((t) => (
            <div key={t.label} className="rounded-tile border border-hairline bg-card-2 p-3 text-center">
              <div className="tabular text-section font-bold text-text-primary">{t.value}</div>
              <div className="mt-1 text-[10px] uppercase tracking-wide text-text-muted">{t.label}</div>
            </div>
          ))}
        </div>
      </section>

      {log.length > 0 && (
        <section className="rounded-card border border-hairline bg-card p-card">
          <h2 className="mb-1 text-cardtitle text-text-primary">
            {profile.teamName ? `Last ${log.length === 1 ? "match" : `${log.length} matches`} for ${profile.teamName}` : "Recent matches"}
          </h2>
          <ul className="divide-y divide-hairline">
            {log.map((row) => (
              <li key={row.match.id}>
                <Link href={`/match/${row.match.slug}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 hover:bg-card-2">
                  <span className="min-w-0 text-body text-text-primary">
                    {row.match.homeTeam?.name ?? "Home"}{" "}
                    <span className="tabular font-semibold">
                      {row.match.homeScore ?? "-"}–{row.match.awayScore ?? "-"}
                    </span>{" "}
                    {row.match.awayTeam?.name ?? "Away"}
                  </span>
                  <span className="text-meta text-text-secondary">{logLine(row)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const ROLE: Record<PlayerMatchRow["role"], string> = {
  started: "Started",
  sub: "Came on as a substitute",
  bench: "Unused substitute",
  absent: "Not in the squad",
  unknown: "",
};

/** "Started · 2 goals · 1 assist · yellow card" */
function logLine(row: PlayerMatchRow): string {
  const n = (count: number, one: string) => (count === 1 ? `1 ${one}` : `${count} ${one}s`);
  return [
    ROLE[row.role],
    row.goals ? n(row.goals, "goal") : null,
    row.assists ? n(row.assists, "assist") : null,
    row.yellow ? "yellow card" : null,
    row.red ? "red card" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function numOrDash(n?: number): string {
  return n != null ? String(n) : "-";
}
