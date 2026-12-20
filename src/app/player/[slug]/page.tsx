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
import {
  isGoalkeeper,
  keeperRecord,
  playerDescription,
  playerFacts,
  lastSeasonCounts,
  playerIndexable,
  playerMatchLog,
  playerSummary,
  playerTitle,
  type KeeperRecord,
} from "@/lib/seo/entityCopy";
import { readArchivedMatch, startersByMatch } from "@/lib/db/matchStore";
import { isCrawlerRequest } from "@/lib/providers/apiFootball";
import { readLastGood } from "@/lib/db/lastGood";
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

/**
 * A goalkeeper's clean sheets this season, from the saved fixture lists and the
 * line-ups in the match archive: one database query, no provider request.
 * Calendar-year leagues (MLS) start in January, the rest in July.
 */
async function loadKeeperRecord(profile: PlayerProfile): Promise<KeeperRecord | undefined> {
  if (!isGoalkeeper(profile) || !profile.teamId || profile.season == null) return undefined;
  const teamId = profile.teamId;
  const calendarYear = profile.seasonLabel != null && !profile.seasonLabel.includes("/");
  const from = Date.UTC(profile.season, calendarYear ? 0 : 6, 1);
  const to = Date.UTC(profile.season + 1, calendarYear ? 0 : 6, 1);
  const played = await provider.getTeamFixtures(teamId, { last: 80 }).catch(() => [] as Match[]);
  const season = played.filter((m) => {
    const t = Date.parse(m.kickoffUtc);
    return t >= from && t < to && m.status === "finished";
  });
  if (!season.length) return undefined;
  const starters = await startersByMatch(season.map((m) => m.id));
  const record = keeperRecord(profile.player.id, teamId, season, starters);
  return record.starts > 0 ? record : undefined;
}

const keeperOf = cache(async (id: number) => {
  const profile = await profileOf(id);
  return profile ? loadKeeperRecord(profile).catch(() => undefined) : undefined;
});

/**
 * Whether last season's saved record alone would list this player (no provider
 * request). When the database can't be read we don't know, and the answer is
 * yes: a hiccup must not tell Google to drop a regular's page.
 */
async function regularLastSeason(id: number): Promise<boolean> {
  const season = playerSeason() - 1;
  const last = await readLastGood<PlayerProfile>(`player:${id}:${season}`);
  if (last?.stats) return playerIndexable(last.stats, last.player?.position);
  return (await savedProfileExists(id, season, { only: true })) !== false;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const id = idFromSlug(slug);
  const profile = id ? await profileOf(id) : undefined;
  if (!profile || !id) notFound(); // real 404 status (metadata is blocking)
  const keeper = await keeperOf(id);
  const indexable =
    playerIndexable(profile.stats, profile.player.position) || (lastSeasonCounts() && (await regularLastSeason(id)));
  return buildMetadata({
    title: playerTitle(profile),
    description: playerDescription(profile, keeper),
    path: `/player/${entitySlug(profile.player.name, id)}`,
    // Squad players have too little to say for a search result (see PLAYER_INDEX).
    ...(indexable ? {} : { robots: { index: false, follow: true } }),
  });
}

export default async function PlayerPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const id = idFromSlug(slug);
  if (!id) notFound();

  const [profile, keeper] = await Promise.all([profileOf(id), keeperOf(id)]);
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
      <PlayerProfileView
        profile={profile}
        teamLinkable={teamLinkable}
        summary={playerSummary(profile, keeper)}
        facts={playerFacts(profile)}
        keeper={keeper}
        log={log}
      />
    </AppShell>
  );
}
