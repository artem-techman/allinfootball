import Link from "next/link";
import type { PlayerProfile } from "@/lib/providers/types";
import { Crest } from "@/components/primitives/Crest";
import { entitySlug } from "@/lib/utils/slug";
import { crestUrl } from "@/lib/utils/crest";
import { isGoalkeeper, withUnit, type KeeperRecord, type PlayerMatchRow } from "@/lib/seo/entityCopy";
import { competitionRef } from "@/lib/utils/names";

/** Player profile (CLAUDE.md section 8): header + season stat tiles. */
export function PlayerProfileView({
  profile,
  teamLinkable = true,
  summary,
  log = [],
  facts = [],
  keeper,
}: {
  profile: PlayerProfile;
  teamLinkable?: boolean;
  /** One or two plain sentences stating who the player is and the season so far. */
  summary?: string;
  /** The club's recent matches and what the player did in each. */
  log?: PlayerMatchRow[];
  /** Quick facts (born, height, shirt number …), only those we know. */
  facts?: { label: string; value: string }[];
  /** A goalkeeper's clean sheets, counted from saved line-ups. */
  keeper?: KeeperRecord;
}) {
  const { player, stats } = profile;
  const photo = profile.photo ?? `https://media.api-sports.io/football/players/${player.id}.png`;
  const meta = [profile.teamName, player.position, player.nationality].filter(Boolean).join(" · ");
  const gk = isGoalkeeper(profile);

  // Each position's tiles lead with what fans look up for it. Fields that
  // older saved profiles lack are left out rather than shown as "-".
  const tile = (label: string, value: number | undefined, always = false) =>
    value != null || always ? [{ label, value: numOrDash(value) }] : [];
  const tiles: { label: string; value: string }[] = gk
    ? [
        ...tile("Appearances", stats.appearances, true),
        ...(keeper ? [{ label: "Clean sheets", value: String(keeper.cleanSheets) }] : []),
        ...tile("Saves", stats.saves),
        ...tile("Conceded", stats.conceded),
        ...tile("Minutes", stats.minutes, true),
        ...tile("Yellow", stats.yellow, true),
        { label: "Rating", value: stats.rating != null ? stats.rating.toFixed(2) : "-" },
      ]
    : [
        ...tile("Appearances", stats.appearances, true),
        ...tile("Starts", stats.starts),
        ...tile("Goals", stats.goals, true),
        ...tile("Assists", stats.assists, true),
        ...tile("Minutes", stats.minutes, true),
        ...tile("Shots", stats.shots),
        ...tile("On target", stats.shotsOnTarget),
        ...tile("Key passes", stats.keyPasses),
        ...tile("Yellow", stats.yellow, true),
        ...tile("Red", stats.red, true),
        { label: "Rating", value: stats.rating != null ? stats.rating.toFixed(2) : "-" },
      ];
  // Club competitions first, then national-team games, each busiest first.
  const comps = (profile.competitions ?? [])
    .filter((c) => (c.stats.appearances ?? 0) > 0)
    .sort((a, b) => Number(a.national) - Number(b.national) || (b.stats.appearances ?? 0) - (a.stats.appearances ?? 0));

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
            {[profile.age ? `Age ${profile.age}` : null, withUnit(profile.height, "cm"), withUnit(profile.weight, "kg")].filter(Boolean).join(" · ")}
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
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {tiles.map((t) => (
            <div key={t.label} className="rounded-tile border border-hairline bg-card-2 p-3 text-center">
              <div className="tabular text-section font-bold text-text-primary">{t.value}</div>
              <div className="mt-1 text-[10px] uppercase tracking-wide text-text-muted">{t.label}</div>
            </div>
          ))}
        </div>
        {gk && keeper && (
          <p className="mt-3 text-meta text-text-muted">
            Clean sheets: matches started with no goal conceded, in{" "}
            {keeper.competitions.length ? keeper.competitions.map(competitionRef).join(" and ") : "the competitions we cover"}.
          </p>
        )}
      </section>

      {comps.length > 1 && (
        <section className="rounded-card border border-hairline bg-card p-card">
          <h2 className="mb-3 text-cardtitle text-text-primary">By competition</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="border-b border-hairline text-left text-meta text-text-muted">
                  <th scope="col" className="py-2 pr-3 font-medium">Competition</th>
                  <th scope="col" className="tabular px-2 py-2 text-right font-medium">Apps</th>
                  <th scope="col" className="tabular px-2 py-2 text-right font-medium">Mins</th>
                  {gk ? (
                    <>
                      <th scope="col" className="tabular px-2 py-2 text-right font-medium">Saves</th>
                      <th scope="col" className="tabular px-2 py-2 text-right font-medium">Conceded</th>
                    </>
                  ) : (
                    <>
                      <th scope="col" className="tabular px-2 py-2 text-right font-medium">Goals</th>
                      <th scope="col" className="tabular px-2 py-2 text-right font-medium">Assists</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {comps.map((c) => (
                  <tr key={`${c.leagueId ?? c.competition}-${c.teamId ?? c.team}`}>
                    <th scope="row" className="py-2 pr-3 text-left font-normal text-text-primary">
                      {c.competition}
                      {c.national || c.team !== profile.teamName ? <span className="text-text-muted"> · {c.team}</span> : null}
                    </th>
                    <td className="tabular px-2 py-2 text-right">{numOrDash(c.stats.appearances)}</td>
                    <td className="tabular px-2 py-2 text-right">{numOrDash(c.stats.minutes)}</td>
                    <td className="tabular px-2 py-2 text-right">{numOrDash(gk ? c.stats.saves : c.stats.goals)}</td>
                    <td className="tabular px-2 py-2 text-right">{numOrDash(gk ? c.stats.conceded : c.stats.assists)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {facts.length > 0 && (
        <section className="rounded-card border border-hairline bg-card p-card">
          <h2 className="mb-3 text-cardtitle text-text-primary">Quick facts</h2>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            {facts.map((f) => (
              <div key={f.label} className="flex justify-between gap-4 border-b border-hairline py-1.5">
                <dt className="text-meta text-text-secondary">{f.label}</dt>
                <dd className="text-right text-body text-text-primary">{f.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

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
