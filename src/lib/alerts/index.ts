import "server-only";
import { escapeHtml, layout, sendEmail } from "@/lib/email";
import { readyDb } from "@/lib/db/neon";
import { alertWindowKey, type Problem } from "./checks";

/**
 * Emails to the site's owner when something breaks (ALERT_EMAIL). The same
 * problem is mailed once per window: the window is part of the idempotency key,
 * so Resend drops repeats even when the database, where a "sent" flag would
 * otherwise live, is the thing that is down. Every problem is also logged.
 */

export function alertRecipient(): string | null {
  return process.env.ALERT_EMAIL?.trim() || null;
}

/** Windows this instance has already mailed: no second call to the email provider. */
const mailed = new Set<string>();

export async function alertOwner(p: Problem, now = Date.now()): Promise<boolean> {
  const windowKey = alertWindowKey(p.key, p.everyHours ?? 6, now);
  if (mailed.has(windowKey)) return false;
  console.error(`[alert] ${p.key}: ${p.subject}. ${p.detail}`);
  const to = alertRecipient();
  if (!to) return false;
  mailed.add(windowKey);
  if (mailed.size > 500) mailed.clear();
  const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short" }).format(new Date(now));
  try {
    return await sendEmail({
      to,
      subject: `[My Football Tracker] ${p.subject}`,
      html: layout(
        `<h1 style="margin:0 0 10px;font-size:20px">${escapeHtml(p.subject)}</h1>
         <p style="margin:0;font-size:14px;line-height:1.6;color:#c9ccd1">${escapeHtml(p.detail)}</p>`,
        `Noticed ${escapeHtml(when)} (UK). The same problem is mailed at most once every ${p.everyHours ?? 6} hours.`,
      ),
      text: `${p.subject}\n\n${p.detail}\n\nNoticed ${when} (UK).`,
      idempotencyKey: windowKey,
    });
  } catch (err) {
    console.error("[alert] could not send:", err);
    return false;
  }
}

/** How many runs in a row must fail before the owner is told. */
export const JOB_FAILS_BEFORE_ALERT = 3;

/**
 * For a job's catch block: count the failure and mail the owner once it has
 * failed several times in a row. Never throws.
 */
export async function jobFailed(job: string, err: unknown): Promise<void> {
  const message = (err instanceof Error ? err.message : String(err)).slice(0, 400);
  console.error(`[cron:${job}] failed:`, err);
  try {
    const sql = await readyDb(3_000);
    let fails = JOB_FAILS_BEFORE_ALERT; // no database to count in: say so now
    if (sql) {
      const rows = (await sql`
        insert into job_health (job, fails, last_error) values (${job}, 1, ${message})
        on conflict (job) do update set fails = job_health.fails + 1, last_error = excluded.last_error, updated_at = now()
        returning fails
      `) as { fails: number }[];
      fails = Number(rows[0]?.fails ?? 1);
    }
    if (fails >= JOB_FAILS_BEFORE_ALERT) {
      await alertOwner({
        key: `job-failed:${job}`,
        subject: `Background job "${job}" keeps failing`,
        detail: `${fails} runs in a row have failed. Last error: ${message}`,
      });
    }
  } catch (e) {
    console.error("[alert] could not record a job failure:", e);
  }
}

/** For a job's success path: clear the failure count. Never throws. */
export async function jobOk(job: string): Promise<void> {
  try {
    const sql = await readyDb(3_000);
    if (sql) await sql`update job_health set fails = 0, updated_at = now() where job = ${job} and fails > 0`;
  } catch {
    /* counting is best effort */
  }
}
