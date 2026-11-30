import "server-only";
import { createHash } from "node:crypto";
import postgres from "postgres";

/**
 * Postgres client for My Football Tracker.
 *
 * History: Supabase (July) → Neon (Sept, free tier) → Supabase Pro (25 Oct
 * 2026). Neon's free plan caps compute at 100 CU-hours a month and our
 * once-a-minute jobs keep the database awake around the clock, so it ran out
 * mid-month (HTTP 402) and took tables, the archive and accounts offline.
 *
 * SUPABASE_DB_URL (the Supabase transaction-pooler URI) is the only database.
 * The Neon driver and its DATABASE_URL fallback were removed on 2026-11-30
 * (audit INF-04); the file keeps its name because thirty modules import it.
 * The client is a tagged-template query returning rows, plus .query() for DDL.
 * (postgres.js looks up array types on each new connection. Switching that off
 * with fetch_types: false breaks every \`= any(\${array})\` query: tested.)
 * Server-side only; on Supabase every table has row-level security switched on
 * with no policies, so the public Data API (anon key) can't read or write them.
 * (Two July leftovers broke that rule until 2026-11-28: live_snapshot and
 * match_archive still had "anon: ALL" policies from when the site wrote through
 * the Data API. Dropped by migration sec01_close_public_access_to_live_and_archive.)
 * `db()` returns null when no URL is set so callers degrade gracefully.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Sql {
  (strings: TemplateStringsArray, ...values: unknown[]): Promise<any[]>;
  query(text: string, params?: unknown[]): Promise<any[]>;
}

let cached: Sql | null | undefined;

/** Connections each server instance holds to the pooler. */
const POOL_SIZE = 3;
/** How long one query may hold a place in the queue before it is given up on. */
const QUERY_SLOT_MS = 30_000;

/**
 * Run at most `max` tasks at a time; the rest wait here, in order. Exported for
 * tests.
 *
 * Why the database client needs it: when more queries are in flight than the
 * pool has connections, postgres.js queues the extra ones itself, and through
 * Supabase's transaction pooler a queued query without parameters often never
 * returns. Measured on 2026-11-30 against production (read-only `select 1`,
 * pool of 3, 12 trials each): 4 at once hung in 6 trials, 6 at once in 11;
 * with this limiter in front, 6, 12 and 30 at once hung in none of 36. It was
 * found when the hourly housekeeping (five deletes at once) timed out, and it
 * is the likeliest cause of the "database briefly unavailable" blips that made
 * valid pages answer 404 (audit SEO-01): callers gave up after their timeout.
 */
export function limitConcurrency(max: number, slotMs = QUERY_SLOT_MS): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return <T,>(task: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      const start = () => {
        active += 1;
        let held = true;
        const release = () => {
          if (!held) return;
          held = false;
          clearTimeout(timer);
          active -= 1;
          waiting.shift()?.();
        };
        // A task that never settles must not hold its slot for ever: three of
        // those would stop every later query on this instance.
        const timer = setTimeout(() => {
          release();
          reject(new Error(`database query gave no answer in ${slotMs} ms`));
        }, slotMs);
        task().then(resolve, reject).finally(release);
      };
      if (active < max) start();
      else waiting.push(start);
    });
}

function fromSupabase(url: string): Sql {
  const pg = postgres(url, {
    prepare: false, // required by the transaction pooler
    max: POOL_SIZE,
    idle_timeout: 20,
    max_lifetime: 60 * 10, // recycle connections before the pooler drops them
    connect_timeout: 8,
    onnotice: () => {},
  });
  // A pooled TCP connection can die while Vercel keeps the function frozen; the
  // first query after that fails once. Retry connection-level failures once
  // (a fresh connection is opened automatically). Query errors are not retried.
  const retryOnce = async <T,>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      const msg = err instanceof Error ? err.message : String(err);
      if (/CONNECT|ECONNRESET|EPIPE|ETIMEDOUT|CONNECTION_(CLOSED|ENDED|DESTROYED)|terminat/i.test(`${code} ${msg}`)) return run();
      throw err;
    }
  };
  // Never hand the pool more queries than it has connections (see limitConcurrency).
  const gate = limitConcurrency(POOL_SIZE);
  const fn = ((strings: TemplateStringsArray, ...values: unknown[]) =>
    gate(() => retryOnce(() => pg(strings, ...(values as any[])) as unknown as Promise<any[]>))) as unknown as Sql;
  fn.query = (text, params) => gate(() => retryOnce(() => pg.unsafe(text, (params ?? []) as any[]) as unknown as Promise<any[]>));
  return fn;
}

export function db(): Sql | null {
  if (cached === undefined) {
    const supabase = process.env.SUPABASE_DB_URL;
    cached = supabase ? fromSupabase(supabase) : null;
  }
  return cached;
}

/** Which database is in use (private health check). */
export function dbProvider(): "supabase" | "none" {
  return process.env.SUPABASE_DB_URL ? "supabase" : "none";
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Guard any query so a slow/suspended database can never hang a page/request. */
export async function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  // If the timeout wins, the query may still fail later: swallow that so it can
  // never surface as an unhandled rejection and take the request down.
  Promise.resolve(p).catch(() => {});
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer!);
  }
}

/**
 * The tables this app needs (mirrors db/schema.sql). Every statement is
 * `if not exists`: purely additive, never drops or alters existing data, so it's
 * safe to run on every cold start. This is what actually brings the Neon layer
 * online — the Vercel integration created an empty database, and until these
 * tables exist every live-snapshot / archive / feedback query fails.
 */
const SCHEMA: string[] = [
  `create table if not exists feedback (
    id         bigint generated always as identity primary key,
    message    text        not null,
    rating     smallint,
    email      text,
    page       text,
    session_id text,
    user_agent text,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists feedback_created_idx on feedback (created_at desc)`,
  `create table if not exists live_snapshot (
    id         smallint    primary key,
    matches    jsonb       not null,
    fetched_at timestamptz not null default now()
  )`,
  `create table if not exists match_archive (
    id             bigint      primary key,
    match          jsonb       not null,
    details        jsonb,
    status         text        not null,
    kickoff_utc    timestamptz,
    competition_id integer,
    updated_at     timestamptz not null default now()
  )`,
  `create index if not exists match_archive_kickoff_idx on match_archive (kickoff_utc desc)`,
  // Additive: which event-mapper version wrote the row (null = v1, before the
  // 2026-10-02 substitution fix). Rows are corrected on read, never rewritten.
  `alter table match_archive add column if not exists mapper_version smallint`,
  // Last-good provider data (season fixture lists, tables, scorers) so any
  // instance can still render when the provider is shed or down.
  // ---- accounts (email + one-time code), My Club, votes, matchday emails ----
  `create table if not exists users (
    id                 bigint generated always as identity primary key,
    email              text        not null unique,
    club_team_id       integer,
    club_team_name     text,
    club_crest         text,
    matchday_email     boolean     not null default true,
    unsubscribe_token  text        not null unique,
    created_at         timestamptz not null default now(),
    last_login_at      timestamptz
  )`,
  `create table if not exists login_codes (
    id           bigint generated always as identity primary key,
    email        text        not null,
    code_hash    text        not null,
    attempts     smallint    not null default 0,
    expires_at   timestamptz not null,
    consumed_at  timestamptz,
    created_at   timestamptz not null default now()
  )`,
  `create index if not exists login_codes_email_idx on login_codes (email, created_at desc)`,
  `create table if not exists sessions (
    token_hash  text        primary key,
    user_id     bigint      not null references users(id),
    created_at  timestamptz not null default now(),
    expires_at  timestamptz not null
  )`,
  `create table if not exists potm_votes (
    match_id    bigint      not null,
    voter       text        not null,
    player_id   integer     not null,
    player_name text        not null,
    team_id     integer     not null,
    created_at  timestamptz not null default now(),
    primary key (match_id, voter)
  )`,
  `create table if not exists email_log (
    user_id   bigint      not null references users(id),
    match_id  bigint      not null,
    kind      text        not null,
    sent_at   timestamptz not null default now(),
    primary key (user_id, match_id, kind)
  )`,
  // Shared rate-limit counters: one row per bucket per time window.
  `create table if not exists rate_limits (
    bucket  text        not null,
    win     timestamptz not null,
    hits    integer     not null default 0,
    primary key (bucket, win)
  )`,
  // Consecutive failures per background job, so the owner is mailed when one
  // keeps failing and not for a single slow run.
  `create table if not exists job_health (
    job         text        primary key,
    fails       integer     not null default 0,
    last_error  text,
    updated_at  timestamptz not null default now()
  )`,
  // Telegram channel posts: one row per post key, claimed before sending.
  `create table if not exists telegram_posts (
    key         text        primary key,
    kind        text        not null,
    status      text        not null default 'claimed',
    attempts    smallint    not null default 1,
    message_id  bigint,
    detail      text,
    posted_at   timestamptz not null default now()
  )`,
  `create table if not exists provider_cache (
    key        text        primary key,
    body       jsonb       not null,
    fetched_at timestamptz not null default now()
  )`,
  // Pep (the AI CEO) reports what he's doing; /pep shows it live.
  `create table if not exists pep_activity (
    id      bigserial   primary key,
    at      timestamptz not null default now(),
    kind    text        not null,
    title   text        not null,
    detail  text,
    link    text
  )`,
  // Community chat on /pep: signed-in fans talk, Pep replies (and can hide abuse).
  `create table if not exists pep_chat (
    id        bigserial   primary key,
    at        timestamptz not null default now(),
    user_id   bigint,
    author    text        not null,
    role      text        not null default 'fan',
    body      text        not null,
    reply_to  bigint,
    hidden    boolean     not null default false
  )`,
  `create index if not exists pep_chat_user_at on pep_chat (user_id, at desc)`,
  `create index if not exists sessions_user_idx on sessions (user_id)`,
  `alter table users add column if not exists display_name text`,
  `create table if not exists pep_scoreboard (
    id               bigserial   primary key,
    at               timestamptz not null default now(),
    monthly_visitors integer     not null
  )`,
  // Accounts made with Google, and where a fan signed up from.
  `alter table users add column if not exists google_sub text`,
  `alter table users add column if not exists avatar_url text`,
  `alter table users add column if not exists sign_in_method text`,
  `alter table users add column if not exists country text`,
  `create unique index if not exists users_google_sub on users (google_sub) where google_sub is not null`,
  // Every My Club choice, signed in or not: who follows which club. A visitor is
  // an anonymous random id (cookie), linked to the account once they sign in.
  `create table if not exists club_picks (
    id          bigserial   primary key,
    at          timestamptz not null default now(),
    visitor_id  text        not null,
    user_id     bigint,
    team_id     integer,
    team_name   text,
    action      text        not null,
    country     text
  )`,
  `create index if not exists club_picks_visitor on club_picks (visitor_id, at desc)`,
  // Lock every table away from Supabase's public Data API: RLS on, no policies.
  // Our server connects as the owner, which RLS doesn't restrict.
  `do $$ declare t text; begin
     for t in select tablename from pg_tables where schemaname = 'public' and tablename = any(array[
       'feedback','live_snapshot','match_archive','users','login_codes','sessions','potm_votes','email_log',
       'telegram_posts','provider_cache','pep_activity','pep_chat','pep_scoreboard','leads','club_picks','job_health','rate_limits'])
     loop execute format('alter table public.%I enable row level security', t); end loop;
   end $$`,
];

let schemaReady: Promise<boolean> | null = null;
/** The last database setup error, for the private health check. */
export let lastDbError: string | null = null;

/**
 * A fingerprint of SCHEMA. Once a database has recorded it (schema_applied),
 * server starts skip the statements: running all of them on every cold start
 * cost 2.5 s on average and up to two minutes when their table locks queued
 * behind live queries — 76% of all database time (audit 2026-11-28, PERF-01).
 * Any edit to SCHEMA changes the fingerprint, so it is applied once more.
 */
const SCHEMA_HASH = createHash("sha256").update(SCHEMA.join("\n")).digest("hex").slice(0, 16);

async function schemaAlreadyApplied(sql: Sql): Promise<boolean> {
  try {
    const rows = await sql`select 1 from schema_applied where hash = ${SCHEMA_HASH}`;
    return rows.length > 0;
  } catch {
    return false; // first run on this database: the marker table doesn't exist yet
  }
}

function ensureSchema(sql: Sql): Promise<boolean> {
  schemaReady ??= (async () => {
    if (await schemaAlreadyApplied(sql)) {
      lastDbError = null;
      return true;
    }
    for (const stmt of SCHEMA) await sql.query(stmt);
    await sql.query(`create table if not exists schema_applied (hash text primary key, applied_at timestamptz not null default now())`);
    await sql.query(`alter table public.schema_applied enable row level security`);
    await sql`insert into schema_applied (hash) values (${SCHEMA_HASH}) on conflict (hash) do nothing`;
    lastDbError = null;
    return true;
  })().catch((err) => {
    schemaReady = null; // retry on a later request
    lastDbError = err instanceof Error ? err.message.slice(0, 300) : String(err);
    console.warn("[db] schema setup failed:", lastDbError);
    return false;
  });
  return schemaReady;
}

/**
 * The database client once its tables are guaranteed to exist, or null (no
 * SUPABASE_DB_URL, or setup failed / is slow). Callers treat null exactly like "no
 * database" and fall back to the provider, so a DB problem never blocks a page.
 */
export async function readyDb(timeoutMs = 3_000): Promise<Sql | null> {
  const sql = db();
  if (!sql) return null;
  const ok = await withTimeout(ensureSchema(sql), timeoutMs, false);
  return ok ? sql : null;
}
