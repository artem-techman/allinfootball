import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { AppShell } from "@/components/shell/AppShell";
import { PlayerProfileView } from "@/components/player/PlayerProfileView";
import { provider } from "@/lib/providers";
import { entitySlug, idFromSlug } from "@/lib/utils/slug";
import { playerSeason, savedProfileExists } from "@/lib/seo/players";
import { JsonLd, person } from "@/components/seo/JsonLd";
import type { Match, PlayerProfile } from "@/lib/providers/types";
import { buildMetadata } from "@/lib/seo/metadata";
import { cache } from "react";
import { playerIndexable, playerMatchLog, playerSummary } from "@/lib/seo/entityCopy";
import { readArchivedMatch } from "@/lib/db/matchStore";
import { isCrawlerRequest } from "@/lib/providers/apiFootball";
import { TemporarilyUnavailable } from "@/lib/seo/unavailable";

export const dynamic = "force-dynamic";

/**
 * Robots get the copy the SEO job saved from the player's squad listing (no
 * provider request); fans get a live profile, cached for hours.
 *
 * This season's profile (it was pinned to 2025, so Haaland showed last season's
 * 58 apps / 43 goals as if current). Early in a season a player can have no
 * stat lines yet; then fall back to last season — the page labels which season
 * it shows (profile.season).
 */
async function loadProfile(id: number): Promise<PlayerProfile | undefined> {
  const current = playerSeason();
  let failed: unknown;
  const attempt = (season: number) =>
    provider.getPlayer(id, season).catch((err) => {
      failed = err;
      return undefined;
    });
  const profile = await attempt(current);
  if (profile && (profile.stats.appearances ?? 0) > 0) return profile;
  const found = (await attempt(current - 1)) ?? profile;
  // Nothing found AND a lookup failed: we do not know that the player does not
  // exist, so this must not be a 404 (audit 2026-11-28, SEO-01).
  if (!found && failed) {
    // A robot is only ever served saved profiles. When the database answers
    // that nothing is saved for this id, there is no such page for it: a real
    // 404. If a profile IS saved (the read just failed) or the database could
    // not be asked, it is a temporary failure.
    if ((await isCrawlerRequest()) && (await savedProfileExists(id)) === false) return undefined;
    throw new TemporarilyUnavailable("This player", failed);
  }
  return found;
}

/** One lookup per request: metadata and the page share it. */
const profileOf = cache(loadProfile);

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const id = idFromSlug(slug);
  const profile = id ? await profileOf(id) : undefined;
  if (!profile || !id) notFound(); // real 404 status (metadata is blocking)
  const season = profile.seasonLabel ? ` ${profile.seasonLabel}` : "";
  const name = profile.displayName ?? profile.player.name;
  return buildMetadata({
    title: `${name} stats${season}: goals, assists & profile`,
    description: `${name}${profile.teamName ? ` (${profile.teamName})` : ""}: appearances, goals, assists, minutes and cards for the${season} season, plus position, age and nationality.`,
    path: `/player/${entitySlug(profile.player.name, id)}`,
    // A player with a few minutes and no goal or assist has nothing worth a
    // search result: such pages were 59% of the sitemap and the bulk of what
    // Google crawled and declined to index (audit 2026-11-28, SEO-03).
    ...(playerIndexable(profile.stats) ? {} : { robots: { index: false, follow: true } }),
  });
}

export default async function PlayerPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const id = idFromSlug(slug);
  if (!id) notFound();

  const profile = await profileOf(id);
  if (!profile) notFound();
  const canonical = entitySlug(profile.player.name, id);
  if (canonical !== slug) permanentRedirect(`/player/${canonical}`);

  // Link the club only when it has a page: players who moved to a club outside
  // our competitions linked to a 404 (audit 2026-11-28, SEO-11). Read from the
  // saved fixture index, so it costs no provider request.
  const teamLinkable = profile.teamId
    ? (
        await Promise.all([
          provider.getTeamFixtures(profile.teamId, { last: 1 }).catch(() => []),
          provider.getTeamFixtures(profile.teamId, { next: 1 }).catch(() => []),
        ])
      ).some((list) => list.length > 0)
    : false;

  // The club's last five matches with what this player did in each, from the
  // saved fixture lists and the match archive: no provider request.
  const recent = teamLinkable && profile.teamId ? await provider.getTeamFixtures(profile.teamId, { last: 5 }).catch(() => [] as Match[]) : [];
  const finished = recent.filter((m) => m.status === "finished");
  const saved = await Promise.all(finished.map((m) => readArchivedMatch(m.id).catch(() => null)));
  const log = playerMatchLog(
    id,
    finished,
    saved.map((a) => (a?.details ? { events: a.details.events ?? [], lineups: a.details.lineups ?? [] } : undefined)),
  );

  return (
    <AppShell>
      <JsonLd data={person(profile, canonical)} />
      <PlayerProfileView profile={profile} teamLinkable={teamLinkable} summary={playerSummary(profile)} log={log} />
    </AppShell>
  );
}
