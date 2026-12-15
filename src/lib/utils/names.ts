/**
 * Decode HTML entities the provider sometimes leaves in names ("O&apos;Shea",
 * and doubly escaped "O&amp;apos;Shea"). Pure; safe in client components.
 */
export function decodeName(name: string | null | undefined): string | undefined {
  if (!name) return undefined;
  const once = (s: string) =>
    s
      .replace(/&amp;/g, "&")
      .replace(/&apos;|&#0?39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
  // Twice: a doubly escaped name needs "&amp;apos;" → "&apos;" → "'".
  return once(once(name));
}

/** Competition names used without "the" in English: "in La Liga", "top of Serie A", "in MLS". */
const NO_ARTICLE = /^(La ?Liga|Serie A|Bundesliga|Ligue 1|MLS|Major League Soccer|Eredivisie|Primeira Liga)\b/i;

/**
 * A competition name as it reads inside a sentence: "the Premier League",
 * "the UEFA Champions League", but "La Liga", "Serie A", "MLS". Pure.
 */
export function competitionRef(name: string): string {
  return NO_ARTICLE.test(name.trim()) ? name : `the ${name}`;
}
