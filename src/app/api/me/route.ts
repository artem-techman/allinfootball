import { NextResponse } from "next/server";
import { currentUser, sameOrigin, updateUser } from "@/lib/auth";
import { clubFromCookie, resolveClub, setClubCookie } from "@/lib/club";
import { recordClubPick } from "@/lib/club/picks";
import { signInMethods } from "@/lib/auth/methods";
import { allow, clientKey } from "@/lib/ratelimit";

/**
 * GET  /api/me → { user: {email, matchdayEmail} | null, club, signIn: {google, email} }
 * POST /api/me { clubId?: number | null, matchdayEmail?: boolean } → updates the
 *   club (cookie, and the account when signed in) and email preference. Every
 *   club change is also logged in club_picks.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const [user, club] = await Promise.all([currentUser(), clubFromCookie()]);
  return NextResponse.json(
    {
      user: user ? { email: user.email, matchdayEmail: user.matchdayEmail } : null,
      club,
      signIn: signInMethods(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { clubId?: unknown; matchdayEmail?: unknown };
  const user = await currentUser();
  // Only club picks are limited (they are what a script would inflate). The
  // email preference of a signed-in fan must always go through: a refused
  // "switch off" would leave the emails coming.
  const picksClub = body.clubId === null || typeof body.clubId === "number";
  const clubRefused = picksClub && !(await allow(`club-ip:${clientKey(request)}`, 3_600, 20));
  if (clubRefused && typeof body.matchdayEmail !== "boolean") {
    return NextResponse.json({ error: "too_many" }, { status: 429 });
  }

  let club = await clubFromCookie();
  if (clubRefused) {
    // Over the limit: the club stays as it was; the email preference below is still saved.
  } else if (body.clubId === null) {
    club = null;
    await setClubCookie(null);
    if (user) await updateUser(user.id, { club: null });
    await recordClubPick("clear", null, user?.id ?? null);
  } else if (typeof body.clubId === "number") {
    const resolved = await resolveClub(body.clubId);
    if (!resolved) return NextResponse.json({ error: "unknown_club" }, { status: 400 });
    club = resolved;
    await setClubCookie(resolved);
    if (user) await updateUser(user.id, { club: resolved });
    await recordClubPick("pick", resolved, user?.id ?? null);
  }
  if (typeof body.matchdayEmail === "boolean") {
    if (!user) return NextResponse.json({ error: "sign_in_required" }, { status: 401 });
    await updateUser(user.id, { matchdayEmail: body.matchdayEmail });
  }
  return NextResponse.json({ ok: true, club, ...(clubRefused ? { clubUnchanged: "too_many" } : {}) });
}
