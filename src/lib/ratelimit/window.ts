/** The start (ms) of the fixed window that `now` falls in. Pure, unit tested. */
export function windowStart(now: number, windowSeconds: number): number {
  const w = windowSeconds * 1000;
  return Math.floor(now / w) * w;
}
