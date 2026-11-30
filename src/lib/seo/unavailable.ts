/**
 * "We could not load this" is not "this does not exist". A page that answers
 * 404 because a data call failed tells Google to drop a valid URL: 220 pages
 * sat in Search Console's "Not found" report, most of which load fine (audit
 * 2026-11-28, SEO-01). Loaders throw this when they cannot tell; the response
 * is then a server error, which Google treats as temporary and retries, and
 * the error page retries by itself for a visitor.
 */
export class TemporarilyUnavailable extends Error {
  constructor(what: string, cause?: unknown) {
    super(`${what} is temporarily unavailable${cause instanceof Error ? `: ${cause.message}` : ""}`);
    this.name = "TemporarilyUnavailable";
  }
}

/**
 * Run a loader whose `undefined` means "does not exist" and whose throw means
 * "could not find out", turning the throw into TemporarilyUnavailable.
 */
export async function loadOrUnavailable<T>(what: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (err) {
    if (err instanceof TemporarilyUnavailable) throw err;
    throw new TemporarilyUnavailable(what, err);
  }
}
