import { NextResponse } from "next/server";
import { accountExists, createLoginCode, normalizeEmail, sameOrigin } from "@/lib/auth";
import { emailEnabled, escapeHtml, layout, sendEmail } from "@/lib/email";
import { allow, clientKey, hit, peek } from "@/lib/ratelimit";
import { alertOwner } from "@/lib/alerts";

/**
 * Sign-in codes one address may ask for in an hour, across any number of email
 * addresses. The per-address limit alone let a script mail unlimited strangers
 * from our domain (audit 2026-11-28, SEC-05).
 */
const CODES_PER_IP_PER_HOUR = 8;
/** …and in a day: far below the site-wide ceiling, so one address cannot reach it alone. */
const CODES_PER_IP_PER_DAY = 12;
/**
 * Sign-in emails the whole site sends in a day to addresses WITHOUT an account,
 * to protect the sending allowance and the domain's reputation. Fans who
 * already have an account are never refused by it: otherwise anyone who used
 * up the ceiling would switch sign-in off for everybody.
 */
const CODES_PER_DAY = Number(process.env.LOGIN_EMAILS_PER_DAY) || 80;

/** POST /api/auth/start {email} — email a 6-digit sign-in code. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { email?: unknown };
  const email = normalizeEmail(body.email);
  if (!email) return NextResponse.json({ error: "invalid_email" }, { status: 400 });
  if (!emailEnabled() && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "email_unavailable" }, { status: 503 });
  }
  try {
    // No database means no count: refuse, since this route sends email.
    const who = clientKey(request);
    if (!(await allow(`login-ip:${who}`, 3_600, CODES_PER_IP_PER_HOUR, false)) || !(await allow(`login-ip-day:${who}`, 86_400, CODES_PER_IP_PER_DAY, false))) {
      return NextResponse.json({ error: "too_many" }, { status: 429 });
    }
    const known = await accountExists(email);
    // The site-wide cap is checked BEFORE a code is created: a code that is
    // created and then not emailed would replace the fan's earlier, valid one.
    const sentToday = known ? 0 : await peek("login-all", 86_400);
    if (sentToday != null && sentToday >= CODES_PER_DAY) {
      await alertOwner({
        key: "login-cap",
        subject: "The daily cap on sign-in emails was reached",
        detail: `${CODES_PER_DAY} sign-in codes were sent today to addresses without an account, the site's ceiling. New sign-ups are refused until 00:00 UTC; fans who already have an account can still sign in. Unless sign-ups really jumped, somebody is using the form to send email.`,
        everyHours: 24,
      });
      return NextResponse.json({ error: "too_many" }, { status: 429 });
    }
    const issued = await createLoginCode(email);
    if ("error" in issued) return NextResponse.json({ error: issued.error }, { status: 429 });
    if (!known) await hit("login-all", 86_400); // codes actually issued to new addresses
    const code = issued.code;
    const sent = await sendEmail({
      to: email,
      subject: `${code} is your My Football Tracker code`,
      text: `Your sign-in code is ${code}. It expires in 10 minutes. If you didn't ask for it, ignore this email.`,
      html: layout(
        `<p style="margin:0 0 14px;font-size:15px">Your sign-in code:</p>
         <p style="margin:0 0 18px;font-size:38px;font-weight:800;letter-spacing:.18em;color:#cdf24a">${escapeHtml(code)}</p>
         <p style="margin:0;font-size:14px;color:#a8adb5">It expires in 10 minutes.</p>`,
        "If you didn't ask for this code, you can ignore this email.",
      ),
    });
    // Never say "code sent" when it wasn't (sendEmail reports failures instead of throwing).
    if (!sent && process.env.NODE_ENV === "production") return NextResponse.json({ error: "unavailable" }, { status: 503 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
