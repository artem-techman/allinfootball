import type { MetadataRoute } from "next";
import { COMPETITIONS } from "@/lib/constants/competitions";
import { provider } from "@/lib/providers";
import { seasonYearFor } from "@/lib/season";
import { toDateKey } from "@/lib/utils/date";
import { entitySlug } from "@/lib/utils/slug";
import { savedPlayers } from "@/lib/seo/players";
import { lastIndexError } from "@/lib/providers/scoped";
import { groupRounds, indexableRounds } from "@/lib/seo/rounds";
import type { Match } from "@/lib/providers/types";

const SITE = "https://myfootballtracker.com";
const DAY = 24 * 3600_000;

/**
 * Sitemap: current-season match pages (results, plus fixtures in the next 3
 * weeks — search demand for a fixture peaks in the days before kick-off, and
 * Google needs those days to find it), every team, matchday pages (last week → next month), competitions, the
 * static pages, and every saved player who has played this season. Built from the saved season fixture lists: when a crawler
 * fetches this, no provider request is made (robots get saved data only).
 */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = Date.now();
  const today = new Date(now);
  const entries: MetadataRoute.Sitemap = [
    { url: `${SITE}/`, lastModified: today, changeFrequency: "hourly", priority: 1 },
    { url: `${SITE}/matches/today`, lastModified: today, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE}/feed`, lastModified: today, changeFrequency: "hourly", priority: 0.6 },
    { url: `${SITE}/news`, lastModified: today, changeFrequency: "hourly", priority: 0.6 },
    { url: `${SITE}/about`, changeFrequency: "monthly", priority: 0.2 },
    { url: `${SITE}/privacy`, changeFrequency: "yearly", priority: 0.1 },
    { url: `${SITE}/terms`, changeFrequency: "yearly", priority: 0.1 },
  ];
  const lists = await Promise.all(
    COMPETITIONS.map((c) => provider.getFixturesByLeague(c.leagueId, seasonYearFor(c)).catch(() => [] as Match[])),
  );
  const fixtures = lists.flat();
  // A failed fixture list reads as an empty one. Publishing what is left would
  // hand Google a sitemap missing a league, or everything, with status 200; an
  // error makes it keep the last good copy and come back (audit 2026-11-28,
  // SEO-13). Other callers (the IndexNow job) catch this.
  if (fixtures.length === 0 || lastIndexError) {
    throw new Error(`sitemap: fixture lists incomplete (${lastIndexError ?? "all empty"})`);
  }

  // lastmod is when a page's content really changed, roughly the last full time
  // that touches it. It used to be "now" for 7,000 of 8,500 URLs, which teaches
  // Google and Bing to ignore it (2026-11 audit). Unknown → left out.
  const ko = (m: Match) => Date.parse(m.kickoffUtc);
  const fullTime = (m: Match) => new Date(Math.min(now, ko(m) + 3 * 3600_000));
  const lastPlayed = (ms: Match[]) => {
    let latest: Match | undefined;
    for (const m of ms) if (m.status === "finished" && (!latest || ko(m) > ko(latest))) latest = m;
    return latest ? fullTime(latest) : undefined;
  };

  COMPETITIONS.forEach((c, i) => {
    const changed = lastPlayed(lists[i] ?? []);
    for (const tab of ["table", "fixtures", "scorers", "news"]) {
      entries.push({ url: `${SITE}/competition/${c.slug}/${tab}`, lastModified: tab === "news" ? today : changed, changeFrequency: "daily", priority: tab === "table" ? 0.8 : 0.6 });
    }
  });

  // Matches: soonest upcoming first, then results.
  const soon = fixtures.filter((m) => m.status !== "finished" && ko(m) >= now - 3 * 3600_000 && ko(m) <= now + 21 * DAY).sort((a, b) => ko(a) - ko(b));
  const played = fixtures.filter((m) => m.status === "finished").sort((a, b) => ko(b) - ko(a));
  for (const m of soon) entries.push({ url: `${SITE}/match/${m.slug}`, lastModified: today, changeFrequency: "hourly", priority: 0.9 });
  // Fixtures more than three weeks away are left out: their pages are templated
  // previews with nothing to say yet, and Google declined to crawl them (1,127
  // URLs sat under "Discovered, currently not indexed"; audit 2026-11-28, SEO-04).
  // Each one enters the sitemap as its kick-off comes within 21 days.
  for (const m of played) entries.push({ url: `${SITE}/match/${m.slug}`, lastModified: fullTime(m), changeFrequency: "monthly", priority: 0.6 });

  // Teams: they change when the team plays.
  const teams = new Map<number, { slug: string; matches: Match[] }>();
  for (const m of fixtures) {
    for (const t of [m.homeTeam, m.awayTeam]) {
      if (!t) continue;
      const entry = teams.get(t.id) ?? { slug: t.slug, matches: [] };
      entry.matches.push(m);
      teams.set(t.id, entry);
    }
  }
  for (const { slug, matches } of teams.values()) {
    const changed = lastPlayed(matches);
    entries.push({ url: `${SITE}/team/${slug}`, lastModified: changed, changeFrequency: "daily", priority: 0.6 });
    // One URL per search intent ("arsenal fixtures", "arsenal results", "arsenal squad").
    // A tab with nothing on it is noindex (SEO-10), so it is not listed either.
    if (matches.some((m) => m.status === "scheduled" || m.status === "live" || m.status === "ht")) {
      entries.push({ url: `${SITE}/team/${slug}/fixtures`, lastModified: changed, changeFrequency: "daily", priority: 0.6 });
    }
    if (matches.some((m) => m.status === "finished")) {
      entries.push({ url: `${SITE}/team/${slug}/results`, lastModified: changed, changeFrequency: "daily", priority: 0.6 });
    }
    entries.push({ url: `${SITE}/team/${slug}/squad`, changeFrequency: "weekly", priority: 0.5 });
  }

  // Round pages: every round played or in play, plus the next two.
  COMPETITIONS.forEach((c, i) => {
    for (const r of indexableRounds(groupRounds(c.slug, lists[i] ?? []))) {
      const live = r.state !== "complete";
      entries.push({
        url: `${SITE}/competition/${c.slug}/round/${r.slug}`,
        lastModified: live ? today : new Date(Math.min(now, Date.parse(r.endUtc) + 3 * 3600_000)),
        changeFrequency: live ? "hourly" : "monthly",
        priority: live ? 0.8 : 0.6,
      });
    }
  });

  // Matchday pages with fixtures: the last week and the next month. A day's page
  // last changed at its final full time (or now, while it's being played).
  const days = new Map<string, Match[]>();
  for (const m of fixtures) {
    if (ko(m) < now - 7 * DAY || ko(m) > now + 30 * DAY) continue;
    const d = toDateKey(new Date(m.kickoffUtc));
    (days.get(d) ?? days.set(d, []).get(d)!).push(m);
  }
  for (const d of [...days.keys()].sort()) {
    const started = days.get(d)!.filter((m) => ko(m) <= now);
    const changed = started.length ? new Date(Math.min(now, Math.max(...started.map(ko)) + 3 * 3600_000)) : undefined;
    entries.push({ url: `${SITE}/matches/${d}`, lastModified: changed, changeFrequency: "daily", priority: 0.5 });
  }

  // Players who have played this season (saved by the SEO job), most goals + assists first.
  for (const p of await savedPlayers(undefined, { strict: true })) {
    entries.push({ url: `${SITE}/player/${entitySlug(p.name, p.id)}`, changeFrequency: "weekly", priority: p.contributions > 0 ? 0.6 : 0.4 });
  }

  return entries;
}
