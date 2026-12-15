import type { Match, MatchEvent, PlayerProfile, TeamProfile } from "@/lib/providers/types";
import { getCompetitionBySlug } from "@/lib/constants/competitions";
import { SITE_URL as SITE, SITE_NAME } from "@/lib/seo/metadata";

/** Inline JSON-LD <script> (CLAUDE.md section 13). */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      // JSON.stringify escapes quotes, but a "</script>" inside a team/article
      // name would still close the tag — escape "<" so nothing can break out.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}

/**
 * schema.org EventStatusType. There is no "completed" status: a finished match
 * is still EventScheduled (it happened as scheduled). Suspended/abandoned map
 * to the closest available values.
 */
const EVENT_STATUS: Record<Match["status"], string> = {
  scheduled: "https://schema.org/EventScheduled",
  live: "https://schema.org/EventScheduled",
  ht: "https://schema.org/EventScheduled",
  finished: "https://schema.org/EventScheduled",
  postponed: "https://schema.org/EventPostponed",
  cancelled: "https://schema.org/EventCancelled",
  abandoned: "https://schema.org/EventCancelled",
  suspended: "https://schema.org/EventPostponed",
};

function team(name: string | undefined, crest: string | undefined, slug?: string): Record<string, unknown> {
  // `url` ties the team in a match to its own page (audit 2026-11-28, SEO-14).
  return { "@type": "SportsTeam", name, ...(crest ? { logo: crest } : {}), ...(slug ? { url: `${SITE}/team/${slug}` } : {}) };
}

/**
 * SportsEvent for a match page (B19). The competition is expressed as the
 * event's `organizer` (a SportsOrganization is a valid Organization) — NOT as
 * `superEvent`, which must be an Event. Teams appear both as home/away and as
 * `competitor`, which is what Google's event validators read.
 */
export function sportsEvent(match: Match, slug: string): Record<string, unknown> {
  const home = team(match.homeTeam?.name, match.homeTeam?.crest, match.homeTeam?.slug);
  const away = team(match.awayTeam?.name, match.awayTeam?.crest, match.awayTeam?.slug);
  const comp = match.competition ? getCompetitionBySlug(match.competition.slug) : undefined;
  return {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    name: `${match.homeTeam?.name} vs ${match.awayTeam?.name}`,
    sport: "Soccer",
    startDate: match.kickoffUtc,
    eventStatus: EVENT_STATUS[match.status],
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    url: `${SITE}/match/${slug}`,
    homeTeam: home,
    awayTeam: away,
    competitor: [home, away],
    // Finished: the result card (the card route 404s otherwise), the final score
    // in words for assistants that quote it, and an approximate end time.
    ...(match.status === "finished"
      ? {
          image: `${SITE}/match/${slug}/card/square`,
          ...(match.homeScore != null && match.awayScore != null
            ? {
                description: `Full time: ${match.homeTeam?.name} ${match.homeScore}–${match.awayScore} ${match.awayTeam?.name}${
                  match.homePenalty != null && match.awayPenalty != null ? `, ${match.homePenalty}–${match.awayPenalty} on penalties` : ""
                }${comp ? ` (${comp.name})` : ""}.`,
              }
            : {}),
          endDate: new Date(Date.parse(match.kickoffUtc) + 115 * 60_000).toISOString(),
        }
      : {}),
    ...(match.competition
      ? {
          organizer: {
            "@type": "SportsOrganization",
            name: comp?.name ?? match.competition.name,
            ...(comp ? { url: `${SITE}/competition/${comp.slug}/table` } : {}),
          },
        }
      : {}),
    ...(match.venueName
      ? {
          location: {
            "@type": "Place",
            name: match.venueName,
            ...(match.city ? { address: { "@type": "PostalAddress", addressLocality: match.city } } : {}),
          },
        }
      : {}),
  };
}

export function sportsTeam(profile: TeamProfile, slug: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "SportsTeam",
    name: profile.team.name,
    sport: "Soccer",
    url: `${SITE}/team/${slug}`,
    logo: profile.team.crest,
    ...(profile.founded ? { foundingDate: String(profile.founded) } : {}),
    ...(profile.country ? { location: { "@type": "Country", name: profile.country } } : {}),
  };
}

/** Site-wide publisher identity — helps Google associate the name, logo and
 *  favicon, and is a building block for rich/knowledge results. */
export function organization(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: SITE,
    logo: `${SITE}/icon-512.png`,
  };
}

/** WebSite identity. (No SearchAction — there is no on-site search results page
 *  to point it at; advertising one Google can't use would be misleading.) */
export function website(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE,
    publisher: { "@type": "Organization", name: SITE_NAME, logo: `${SITE}/icon-512.png` },
  };
}

export interface Crumb {
  name: string;
  path: string;
}

/**
 * Breadcrumb for a competition: its Table page. The bare /competition/[slug]
 * URL is a redirect, and crumbs must point at pages that answer 200 (B19).
 * Out-of-scope competitions have no page at all, so they get no crumb.
 */
export function competitionTableCrumb(competition: { slug: string; name: string }): Crumb[] {
  const comp = getCompetitionBySlug(competition.slug);
  return comp ? [{ name: comp.name, path: `/competition/${comp.slug}/table` }] : [];
}

/**
 * BreadcrumbList. Only pass crumbs whose paths render 200 — there is no /teams
 * or /players index, and /competition/[slug] redirects (B19).
 */
export function breadcrumb(items: Crumb[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: `${SITE}${it.path}`,
    })),
  };
}

/** Person for a player page: name, photo, nationality and current club. */
export function person(profile: PlayerProfile, slug: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Person",
    name: profile.displayName ?? profile.player.name,
    ...(profile.displayName && profile.displayName !== profile.player.name ? { alternateName: profile.player.name } : {}),
    url: `${SITE}/player/${slug}`,
    ...(profile.photo ? { image: profile.photo } : {}),
    ...(profile.player.nationality ? { nationality: { "@type": "Country", name: profile.player.nationality } } : {}),
    ...(profile.teamName ? { affiliation: { "@type": "SportsTeam", name: profile.teamName } } : {}),
    ...(profile.player.position ? { jobTitle: `Professional footballer (${profile.player.position})` } : { jobTitle: "Professional footballer" }),
    ...(profile.birthDate ? { birthDate: profile.birthDate } : {}),
    ...(profile.birthPlace ? { birthPlace: { "@type": "Place", name: profile.birthPlace } } : {}),
    ...(profile.height && /^\d+ cm$/.test(profile.height) ? { height: { "@type": "QuantitativeValue", value: Number.parseInt(profile.height, 10), unitCode: "CMT" } } : {}),
  };
}


const EVENT_HEADLINE: Partial<Record<MatchEvent["type"], string>> = {
  goal: "GOAL",
  penalty: "GOAL (penalty)",
  own_goal: "OWN GOAL",
  red: "RED CARD",
  missed_penalty: "PENALTY MISSED",
};

/**
 * LiveBlogPosting for a match in play: makes the page eligible for Google's
 * red "LIVE" badge. Each goal / red card is an update; its time is estimated
 * from the kick-off and match minute (+15 for half-time after the 45th).
 */
export function liveBlog(match: Match, slug: string, events: MatchEvent[]): Record<string, unknown> {
  const ko = Date.parse(match.kickoffUtc);
  const at = (e: MatchEvent) => new Date(ko + ((e.minute ?? 0) + (e.extraMinute ?? 0) + ((e.minute ?? 0) > 45 ? 15 : 0)) * 60_000).toISOString();
  const name = (id: number) => (id === match.homeTeamId ? match.homeTeam?.name : match.awayTeam?.name);
  const updates = events
    .filter((e) => EVENT_HEADLINE[e.type])
    .sort((a, b) => b.minute - a.minute || (b.extraMinute ?? 0) - (a.extraMinute ?? 0))
    .map((e) => ({
      "@type": "BlogPosting",
      headline: `${EVENT_HEADLINE[e.type]} ${e.minute}${e.extraMinute ? `+${e.extraMinute}` : ""}': ${e.playerName ?? ""}${e.teamId ? ` (${name(e.teamId)})` : ""}`.trim(),
      datePublished: at(e),
    }));
  const title = `${match.homeTeam?.name} vs ${match.awayTeam?.name} live`;
  return {
    "@context": "https://schema.org",
    "@type": "LiveBlogPosting",
    headline: `${title}: score & updates`,
    url: `${SITE}/match/${slug}`,
    datePublished: match.kickoffUtc,
    dateModified: new Date().toISOString(),
    coverageStartTime: match.kickoffUtc,
    coverageEndTime: new Date(ko + 135 * 60_000).toISOString(),
    author: { "@type": "Organization", name: SITE_NAME, url: SITE },
    publisher: { "@type": "Organization", name: SITE_NAME, logo: { "@type": "ImageObject", url: `${SITE}/icon-512.png` } },
    about: { "@type": "SportsEvent", name: `${match.homeTeam?.name} vs ${match.awayTeam?.name}`, startDate: match.kickoffUtc },
    liveBlogUpdate: updates,
  };
}
