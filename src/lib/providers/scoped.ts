import "server-only";
import { cache, swr, TTL } from "@/lib/cache";
import { COMPETITIONS, getCompetitionByLeagueId, isInScope } from "@/lib/constants/competitions";
import { allowedSeasons, seasonYearFor } from "@/lib/season";
import { toDateKey } from "@/lib/utils/date";
import { getFixtureBundles, isCrawlerRequest, mergeLiveSources, type FixtureBundle } from "./apiFootball";
import { lastGoodSavedAt, readLastGood } from "@/lib/db/lastGood";
import { readArchivedMatch, type ArchivedDetails } from "@/lib/db/matchStore";
import { hit } from "@/lib/ratelimit";
import { isClosing, oddsSource } from "./oddsWindow";
import type { FootballProvider, Match, Odds, PlayerProfile, Team, TeamFixturesOptions } from "./types";

/**
 * The scope guard — the ONLY way pages and routes reach the provider.
 *
 * Before 2026-10-02 every route forwarded whatever id, league, season or date it
 * was given straight to API-Football: one script walking fixture ids could spend
 * the whole daily quota and blank the site until midnight UTC. Now:
 *
 *  1. Allow-list. Our ten competitions' season fixture lists (current + previous
 *     season, refreshed every 30 min) define every fixture, team and date we
 *     serve. Anything outside costs ZERO provider calls and resolves to "not
 *     found" / empty.
 *  2. Most reads are answered from those lists with no extra call at all:
 *     dates, team fixtures, a team list per league, team search, and the match
 *     record itself.
 *  3. Live freshness comes from ONE batched `/fixtures?ids=` call covering every
 *     in-scope fixture inside its live window (90 min before kickoff → 200 min
 *     after). Score, events, lineups and stats for all of them, however many
 *     match pages fans have open — cost per refresh is flat.
 *  4. The global live feed is only polled while some in-scope fixture is in its
 *     window; on a day with nothing on, Live Now costs nothing.
 *
 * SCOPE_ENFORCE=0 bypasses the guard (emergency kill switch).
 */

const WINDOW_BEFORE_MS = 90 * 60_000; // lineups land ~1h before kickoff
const WINDOW_AFTER_MS = 200 * 60_000; // full time + extra time + penalties + delays
/**
 * A match the lists still show in play stays in the refresh set this long after
 * kickoff. The fixed window alone froze anything still running at 200 minutes
 * (a long delay, then extra time and penalties) on its last reading, served
 * from a 30-minute list (audit 2026-11-28, BUG-06).
 */
const WINDOW_OVERRUN_MS = 6 * 60 * 60_000;
/** A match we saw end is trusted as final for this long, then read once more. */
const SETTLED_FOR_MS = 3 * 60 * 60_000;

const isLive = (m: Match) => m.status === "live" || m.status === "ht";
const isOver = (m: Match) => m.status !== "scheduled" && !isLive(m);

/** Pre-match odds for one of our matches, from the right place (see oddsSource). */
export async function oddsFor(match: Match | undefined, id: number, inner: Pick<FootballProvider, "getOdds">): Promise<Odds | undefined> {
  const source = oddsSource(match);
  if (source === "none") return undefined;
  if (source === "fetch") return inner.getOdds(id);
  const key = `odds:${id}`;
  const [saved, savedAt] = await Promise.all([readLastGood<Odds>(key), lastGoodSavedAt([key], 1_500)]);
  if (source === "saved" || (saved?.books?.length && isClosing(savedAt.get(key), match!.kickoffUtc))) return saved;
  // Nothing saved, or saved days before kick-off (or before a postponement): the
  // provider still has the final prices. Failing that, the older copy will do.
  const closing = await inner.getOdds(id).catch(() => undefined);
  return closing?.books.length ? closing : saved;
}

interface TeamEntry {
  team: Team;
  leagues: Set<number>;
}

interface ScopeIndex {
  fixtures: Map<number, Match>;
  teams: Map<number, TeamEntry>;
  /** league id → season → fixtures (in scope only). */
  byLeague: Map<number, Map<number, Match[]>>;
  /** UK date key → fixtures that day, kickoff order. Built ONCE per index:
   *  bucketing on every lookup cost ~460 ms (5,000 date formats) per call. */
  byDate: Map<string, Match[]>;
  /** team id → that team's fixtures. */
  byTeam: Map<number, Match[]>;
  /** Fixtures sorted by kickoff time, for fast live-window scans. */
  byKickoff: { ko: number; m: Match }[];
  /** Season lists that failed to load into this index ("league/season: error"). */
  failed: string[];
}

/** The last failed live batch on this instance (private health check). */
export let lastLiveBatchError: string | null = null;

/**
 * True while this instance's last in-play batch failed: matches in play are
 * then served from their last known reading, and /api/match flags the answer
 * as delayed so the page shows its notice.
 */
export let liveBatchFailing = false;

/** The last index-build failure on this instance (home-page diagnostics). */
export let lastIndexError: string | null = null;

async function buildIndex(inner: FootballProvider): Promise<ScopeIndex> {
  const jobs = COMPETITIONS.flatMap((c) =>
    allowedSeasons(c).map((season) =>
      inner
        .getFixturesByLeague(c.leagueId, season)
        .then((list) => ({ league: c.leagueId, season, list, ok: true }))
        .catch((err) => ({ league: c.leagueId, season, list: [] as Match[], ok: false, error: err instanceof Error ? err.message : String(err) })),
    ),
  );
  const results = await Promise.all(jobs);
  const failed = results.filter((r) => !r.ok).map((r) => `${r.league}/${r.season}: ${"error" in r ? String(r.error).slice(0, 160) : "failed"}`);
  lastIndexError = failed.length ? `${failed.length}/${results.length} lists failed · ${failed[0]}` : null;
  if (!results.some((r) => r.ok)) throw new Error(`scope index: no fixture list could be loaded (${failed[0] ?? "unknown"})`);

  const fixtures = new Map<number, Match>();
  const teams = new Map<number, TeamEntry>();
  const byLeague = new Map<number, Map<number, Match[]>>();
  for (const { league, season, list } of results) {
    const scoped = list.filter((m) => isInScope(m.competitionId, m.round));
    if (!byLeague.has(league)) byLeague.set(league, new Map());
    byLeague.get(league)!.set(season, scoped);
    for (const m of scoped) {
      fixtures.set(m.id, m);
      for (const t of [m.homeTeam, m.awayTeam]) {
        if (!t) continue;
        const entry = teams.get(t.id) ?? { team: t, leagues: new Set<number>() };
        entry.leagues.add(league);
        teams.set(t.id, entry);
      }
    }
  }
  const byDate = new Map<string, Match[]>();
  const byTeam = new Map<number, Match[]>();
  const byKickoff: { ko: number; m: Match }[] = [];
  for (const m of fixtures.values()) {
    const ko = Date.parse(m.kickoffUtc);
    if (!Number.isFinite(ko)) continue;
    byKickoff.push({ ko, m });
    const day = toDateKey(new Date(ko));
    (byDate.get(day) ?? byDate.set(day, []).get(day)!).push(m);
    for (const t of [m.homeTeamId, m.awayTeamId]) (byTeam.get(t) ?? byTeam.set(t, []).get(t)!).push(m);
  }
  byKickoff.sort((a, b) => a.ko - b.ko);
  for (const list of byDate.values()) list.sort((a, b) => a.kickoffUtc.localeCompare(b.kickoffUtc));
  return { fixtures, teams, byLeague, byDate, byTeam, byKickoff, failed };
}

/** In-scope fixtures inside their live window right now (by kickoff time). */
function windowFixtures(index: ScopeIndex, now = Date.now()): Match[] {
  // byKickoff is sorted: binary-search the first kickoff that can still be in
  // its window, then walk forward until kickoffs are too far ahead.
  const list = index.byKickoff;
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].ko < now - WINDOW_AFTER_MS) lo = mid + 1;
    else hi = mid;
  }
  const out: Match[] = [];
  // Past the window but still in play (or suspended) by the list's own account.
  for (let i = lo - 1; i >= 0 && list[i].ko >= now - WINDOW_OVERRUN_MS; i -= 1) {
    const m = list[i].m;
    if (isLive(m) || m.status === "suspended") out.push(m);
  }
  for (let i = lo; i < list.length && list[i].ko - WINDOW_BEFORE_MS <= now; i += 1) {
    const m = list[i].m;
    if (m.status !== "postponed" && m.status !== "cancelled") out.push(m);
  }
  return out;
}

/** Simple per-instance token bucket for lookups we can't allow-list (players). */
/** Site-wide ceilings on player profiles fetched from the provider. */
export const PLAYER_CALLS_PER_HOUR = 150;
export const PLAYER_CALLS_PER_DAY = 1_200;

export function tokenBucket(perHour: number) {
  let tokens = perHour;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(perHour, tokens + ((now - last) / 3_600_000) * perHour);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

export const TEAM_ALIASES: Record<string, string[]> = {
  spurs: ["tottenham"],
  "man utd": ["manchester united"],
  "man united": ["manchester united"],
  "man city": ["manchester city"],
  psg: ["paris saint germain"],
  barca: ["barcelona"],
  barça: ["barcelona"],
  atleti: ["atletico madrid"],
  juve: ["juventus"],
  inter: ["inter"],
  bayern: ["bayern munchen", "bayern münchen"],
  gladbach: ["borussia monchengladbach", "borussia mönchengladbach"],
  bvb: ["borussia dortmund"],
  wolves: ["wolves", "wolverhampton"],
  villa: ["aston villa"],
  forest: ["nottingham forest"],
  "la galaxy": ["los angeles galaxy", "la galaxy"],
};

/** Lowercase, strip accents and punctuation for forgiving name matching. */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function guardProvider(inner: FootballProvider): FootballProvider {
  if (process.env.SCOPE_ENFORCE === "0") return inner;

  // A complete index keeps 5 minutes; one with missing leagues only 30 seconds,
  // so a single failed list can't hide a whole league on this instance for long.
  const index = () =>
    swr("scope:index", (idx: ScopeIndex) => (idx.failed.length ? 30 : 5 * 60), () => buildIndex(inner));

  /**
   * Final bundles of matches we've seen end (per instance). Once a match is over
   * its record can't change, so it drops out of the refresh set entirely.
   */
  const settled = new Map<number, FixtureBundle>();
  const settledAt = new Map<number, number>();
  /**
   * The last reading of each match in play, kept while its batch is failing:
   * the alternative on a failed batch was the season-list record, which can be
   * half an hour old ("scheduled", 0-0) and came with no delay notice.
   */
  const lastKnown = new Map<number, { bundle: FixtureBundle; at: number }>();
  const LAST_KNOWN_FOR_MS = 15 * 60_000; // the same limit /api/live puts on its snapshot
  // "postponed" is not final: a postponed match is often replayed or restarted
  // the same day, and treating it as settled kept showing "Postponed" for the
  // life of the instance (audit 2026-11-28, BUG-05).
  const SETTLED_STATUSES = new Set<Match["status"]>(["finished", "cancelled", "abandoned"]);

  /**
   * Fresh bundles for the live window, refreshed by need rather than all at
   * once (the 2026-10-06 quota drain: every window fixture — finished ones and
   * ones hours from kickoff included — was refreshed every 45s, next to a
   * separate live=all poll every 30s, for 12+ hours a day):
   *  - kicked off (or about to): one batch every 45s — the live clock and score
   *  - upcoming (lineups not settled yet): one batch every 5 min
   *  - over: never again (kept from the last bundle that showed it ending)
   * `inPlayMissing` = there are in-play fixtures but their batch failed.
   */
  async function windowState(idx: ScopeIndex): Promise<{ bundles: Map<number, FixtureBundle>; inPlay: number; inPlayMissing: boolean }> {
    const now = Date.now();
    for (const [id, at] of settledAt) {
      if (now - at > SETTLED_FOR_MS) {
        settled.delete(id);
        settledAt.delete(id);
      }
    }
    const open = windowFixtures(idx, now).filter((m) => !settled.has(m.id) && !SETTLED_STATUSES.has(m.status));
    const inPlayIds = open.filter((m) => Date.parse(m.kickoffUtc) <= now + 5 * 60_000).map((m) => m.id);
    const upcomingIds = open.filter((m) => Date.parse(m.kickoffUtc) > now + 5 * 60_000).map((m) => m.id);
    const [live, upcoming] = await Promise.all([
      inPlayIds.length
        ? getFixtureBundles(inPlayIds, TTL.liveDetail).catch((err) => {
            lastLiveBatchError = `${new Date().toISOString()} ${inPlayIds.length} ids: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300);
            return null;
          })
        : new Map<number, FixtureBundle>(),
      upcomingIds.length ? getFixtureBundles(upcomingIds, TTL.preMatchDetail).catch(() => null) : new Map<number, FixtureBundle>(),
    ]);
    for (const [id, b] of live ?? []) {
      lastKnown.set(id, { bundle: b, at: now });
      if (!SETTLED_STATUSES.has(b.match.status)) continue;
      settled.set(id, b);
      settledAt.set(id, now);
    }
    liveBatchFailing = inPlayIds.length > 0 && live == null;
    // The batch failed: fall back to what we last saw of each match in play.
    const remembered = new Map<number, FixtureBundle>();
    for (const [id, known] of lastKnown) {
      if (now - known.at > LAST_KNOWN_FOR_MS) lastKnown.delete(id);
      else if (live == null && inPlayIds.includes(id)) remembered.set(id, known.bundle);
    }
    if (settled.size > 1_000) {
      settled.clear(); // bounded memory; lists cover old matches
      settledAt.clear();
    }
    const bundles = new Map<number, FixtureBundle>([...settled, ...(upcoming ?? []), ...remembered, ...(live ?? [])]);
    return { bundles, inPlay: inPlayIds.length, inPlayMissing: inPlayIds.length > 0 && live == null };
  }

  async function windowBundles(idx: ScopeIndex): Promise<Map<number, FixtureBundle>> {
    return (await windowState(idx)).bundles;
  }

  /** Replace list records with fresher ones from the live window, when there are any. */
  async function overlay(idx: ScopeIndex, matches: Match[]): Promise<Match[]> {
    if (windowFixtures(idx).length === 0) return matches;
    const fresh = await windowBundles(idx);
    return matches.map((m) => fresh.get(m.id)?.match ?? m);
  }

  const playerBucket = tokenBucket(240);

  /**
   * Whether one more player profile may be fetched upstream. The per-instance
   * bucket alone allowed 240 an hour on EVERY instance; the shared counters cap
   * the whole site (audit 2026-11-28, SEC-03). Without a database the
   * per-instance bucket is the only limit, as before.
   */
  async function playerCallAllowed(): Promise<boolean> {
    if (!playerBucket()) return false;
    const [hour, day] = await Promise.all([hit("player-calls:hour", 3_600), hit("player-calls:day", 86_400)]);
    return (hour == null || hour <= PLAYER_CALLS_PER_HOUR) && (day == null || day <= PLAYER_CALLS_PER_DAY);
  }

  const guarded: FootballProvider = {
    name: `${inner.name}+scope`,

    getLeagues: () => inner.getLeagues(),
    getCurrentSeason: (id) => inner.getCurrentSeason(id),

    async getFixturesByDate(dateIso) {
      const idx = await index();
      return overlay(idx, idx.byDate.get(dateIso) ?? []);
    },

    async getFixturesByLeague(leagueId, season) {
      const comp = getCompetitionByLeagueId(leagueId);
      if (!comp || !allowedSeasons(comp).includes(season)) return [];
      const idx = await index();
      return overlay(idx, idx.byLeague.get(leagueId)?.get(season) ?? []);
    },

    async getLiveFixtures() {
      // Every in-scope match that can be live is in the in-play batch, which is
      // fresher than the provider's global live=all feed — so that feed (another
      // call every 30s) is no longer polled at all.
      const idx = await index();
      const state = await windowState(idx);
      if (state.inPlay === 0) return []; // nothing of ours has kicked off
      if (state.inPlayMissing) throw new Error("live batch unavailable"); // /api/live serves its last snapshot
      return mergeLiveSources([], idx.fixtures, state.bundles);
    },

    async getMatch(id) {
      const idx = await index();
      const listed = idx.fixtures.get(id);
      if (!listed) {
        // With every list loaded, an unlisted id does not exist (0 calls, the
        // page 404s). With a list missing we cannot know: say so by throwing.
        if (idx.failed.length) throw new Error(`fixture lists incomplete (${idx.failed.length} failed)`);
        return undefined;
      }
      const inWindow = windowFixtures(idx).some((m) => m.id === id);
      if (inWindow) {
        const fresh = (await windowBundles(idx)).get(id)?.match;
        if (fresh) return fresh;
        return inner.getMatch(id).catch(() => listed);
      }
      // Outside the window the season list is accurate enough (refreshed every
      // 30 min; a match leaves the window 200 min after kickoff).
      return listed;
    },

    async getEvents(id) {
      const ctx = await detailContext(id);
      if (ctx.kind === "none") return [];
      if (ctx.kind === "window") return ctx.bundle?.events ?? inner.getEvents(id, TTL.live);
      // An empty archived list means that call failed when the match was saved
      // (the archive is written once): ask the provider instead of serving "none".
      const saved = (await archivedDetails(id))?.events;
      return saved?.length ? saved : inner.getEvents(id);
    },

    async getLineups(id) {
      const ctx = await detailContext(id);
      if (ctx.kind === "none") return [];
      if (ctx.kind === "window") return ctx.bundle?.lineups ?? inner.getLineups(id, TTL.lineups);
      const saved = (await archivedDetails(id))?.lineups;
      return saved?.length ? saved : inner.getLineups(id);
    },

    async getStatistics(id) {
      const ctx = await detailContext(id);
      if (ctx.kind === "none") return [];
      if (ctx.kind === "window") return ctx.bundle?.stats ?? inner.getStatistics(id, TTL.live);
      const saved = (await archivedDetails(id))?.stats;
      return saved?.length ? saved : inner.getStatistics(id);
    },

    async getStandings(leagueId, season) {
      const comp = getCompetitionByLeagueId(leagueId);
      if (!comp || !allowedSeasons(comp).includes(season)) return [];
      return inner.getStandings(leagueId, season);
    },

    async getTopScorers(leagueId, season) {
      const comp = getCompetitionByLeagueId(leagueId);
      if (!comp || !allowedSeasons(comp).includes(season)) return [];
      return inner.getTopScorers(leagueId, season);
    },

    async getTopAssists(leagueId, season) {
      const comp = getCompetitionByLeagueId(leagueId);
      if (!comp || !allowedSeasons(comp).includes(season)) return [];
      return inner.getTopAssists(leagueId, season);
    },

    async getHeadToHead(team1Id, team2Id, limit) {
      const idx = await index();
      if (!idx.teams.has(team1Id) || !idx.teams.has(team2Id)) return [];
      const rows = await inner.getHeadToHead(team1Id, team2Id, limit);
      // Old meetings may be outside our scope: render them as text, not dead links.
      return rows.map((m) => ({ ...m, linkable: idx.fixtures.has(m.id) }));
    },

    async getTeamFixtures(teamId, opts: TeamFixturesOptions) {
      const idx = await index();
      if (!idx.teams.has(teamId)) return [];
      const now = Date.now();
      const mine = idx.byTeam.get(teamId) ?? [];
      if (opts.last) {
        const past = mine
          .filter((m) => Date.parse(m.kickoffUtc) <= now && (isOver(m) || isLive(m)))
          .sort((a, b) => b.kickoffUtc.localeCompare(a.kickoffUtc))
          .slice(0, opts.last);
        return overlay(idx, past);
      }
      const next = mine
        .filter((m) => m.status === "scheduled" || isLive(m))
        .sort((a, b) => a.kickoffUtc.localeCompare(b.kickoffUtc))
        .slice(0, opts.next ?? 8);
      return overlay(idx, next);
    },

    async getOdds(id) {
      const idx = await index();
      return oddsFor(idx.fixtures.get(id), id, inner);
    },

    async getTeam(teamId) {
      const idx = await index();
      const entry = idx.teams.get(teamId);
      if (!entry) {
        if (idx.failed.length) throw new Error(`fixture lists incomplete (${idx.failed.length} failed)`);
        return undefined;
      }
      // A team in the fixture lists exists. If its profile cannot be loaded the
      // page still has the name and crest from the lists: serve that, not a 404.
      const profile = await inner.getTeam(teamId).catch(() => undefined);
      return profile ?? { team: entry.team, partial: true };
    },

    async getSquad(teamId) {
      const idx = await index();
      return idx.teams.has(teamId) ? inner.getSquad(teamId) : [];
    },

    async getTeamTransfers(teamId) {
      const idx = await index();
      return idx.teams.has(teamId) ? inner.getTeamTransfers(teamId) : [];
    },

    async getPlayer(playerId, season) {
      // Players can't be allow-listed without a squad call per team, so they're
      // rate-limited per instance instead, cached 6h, and shed early under quota
      // pressure ("detail" priority).
      const allowed = COMPETITIONS.some((c) => allowedSeasons(c).includes(season));
      if (!allowed) return undefined;
      // Only a real upstream fetch spends the rate limit, not a cache hit.
      // Robots never reach the provider (apiGet refuses them), so they don't
      // spend the rate limit either; when it's spent, fans get the saved copy.
      const cached = cache.getStale(`player:${playerId}:${season}`) != null;
      if (!cached && !(await isCrawlerRequest()) && !(await playerCallAllowed())) {
        const saved = await readLastGood<PlayerProfile>(`player:${playerId}:${season}`);
        // No saved copy and no budget to ask: unknown, not "no such player".
        if (!saved) throw new Error("player profile rate limit reached and no saved copy");
        return saved;
      }
      return inner.getPlayer(playerId, season);
    },

    getCoach: (id) => inner.getCoach(id),
    getVenue: (id) => inner.getVenue(id),

    async searchTeams(query) {
      const q = normalizeName(query);
      if (q.length < 2) return [];
      const idx = await index();
      const needles = [q, ...(TEAM_ALIASES[q] ?? []).map(normalizeName)];
      const hits: { team: Team; score: number }[] = [];
      for (const { team } of idx.teams.values()) {
        const name = normalizeName(team.name);
        let score = -1;
        for (const n of needles) {
          if (name === n) score = Math.max(score, 3);
          else if (name.startsWith(n)) score = Math.max(score, 2);
          else if (name.split(" ").some((w) => w.startsWith(n)) || name.includes(n)) score = Math.max(score, 1);
        }
        if (score >= 0) hits.push({ team, score });
      }
      return hits.sort((a, b) => b.score - a.score || a.team.name.localeCompare(b.team.name)).map((h) => h.team);
    },

    async getTeamsByLeague(leagueId, season) {
      const idx = await index();
      const list = idx.byLeague.get(leagueId)?.get(season) ?? [];
      const seen = new Map<number, Team>();
      for (const m of list) for (const t of [m.homeTeam, m.awayTeam]) if (t) seen.set(t.id, t);
      return [...seen.values()];
    },
  };

  type DetailContext =
    | { kind: "none" }
    | { kind: "window"; bundle?: FixtureBundle }
    | { kind: "past" };

  /**
   * A past match's saved details, when it has been archived (0 provider calls).
   * /api/match and the player-of-the-match vote went straight to the provider:
   * three calls per fixture id, for ids anyone can list, which is ~2,400
   * requests to spend a day's quota (audit 2026-11-28, SEC-02).
   */
  async function archivedDetails(id: number): Promise<ArchivedDetails | null> {
    return (await readArchivedMatch(id).catch(() => null))?.details ?? null;
  }

  /** Where a fixture's detail should come from — or nowhere (0 calls). */
  async function detailContext(id: number): Promise<DetailContext> {
    const idx = await index();
    const m = idx.fixtures.get(id);
    if (!m) return { kind: "none" };
    if (windowFixtures(idx).some((w) => w.id === id)) {
      return { kind: "window", bundle: (await windowBundles(idx)).get(id) };
    }
    // Not yet in its window: nothing exists to fetch (no lineups, events or stats).
    if (Date.parse(m.kickoffUtc) > Date.now()) return { kind: "none" };
    return { kind: "past" };
  }

  return guarded;
}

/** Top scorers we already know of, for player search (current season, cached lists). */
export async function searchKnownPlayers(
  provider: FootballProvider,
  query: string,
): Promise<{ id: number; name: string; teamName?: string }[]> {
  const q = normalizeName(query);
  if (q.length < 3) return [];
  const lists = await Promise.all(
    COMPETITIONS.map((c) => provider.getTopScorers(c.leagueId, seasonYearFor(c)).catch(() => [])),
  );
  const seen = new Map<number, { id: number; name: string; teamName?: string }>();
  for (const list of lists) {
    for (const s of list) {
      const name = s.player?.name;
      if (!name || seen.has(s.playerId)) continue;
      const n = normalizeName(name);
      if (n.split(" ").some((w) => w.startsWith(q)) || n.includes(q)) {
        seen.set(s.playerId, { id: s.playerId, name, teamName: s.team?.name });
      }
    }
  }
  return [...seen.values()];
}
