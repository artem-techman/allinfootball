import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Whether a request carries `Authorization: Bearer <secret>`. Compared in
 * constant time, and never true when the secret is not configured: the cron
 * routes used `!==` against a template string, so with CRON_SECRET unset the
 * header "Bearer undefined" was accepted (audit 2026-11-28, SEC-07).
 */
export function bearerMatches(request: Request, secret: string | undefined): boolean {
  const given = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  return secretMatches(given, secret);
}

/** Constant-time comparison of two secrets of any length. */
export function secretMatches(given: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || !given) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(given), digest(secret));
}
