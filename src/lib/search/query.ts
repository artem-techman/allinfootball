export type Intent = "table" | "fixtures" | "results" | "scorers" | "squad" | "news";
const INTENTS: [RegExp, Intent][] = [
  [/\b(table|standings|league position)\b/i, "table"],
  [/\b(fixtures?|schedule|next (match|game))\b/i, "fixtures"],
  [/\b(results?|scores?)\b/i, "results"],
  [/\b(top )?(goal ?)?scorers?\b/i, "scorers"],
  [/\b(squad|players|roster)\b/i, "squad"],
  [/\bnews\b/i, "news"],
];

/**
 * What the visitor is after, apart from whose: "premier league table" is the
 * Premier League plus the table. Search used to match the whole string against
 * names, so that query, and "real madrid vs barcelona", found nothing (audit
 * 2026-11-28, UX-05). Pure, exported for tests.
 */
export function parseQuery(q: string): { subject: string; intent?: Intent; versus?: [string, string] } {
  const versus = /^(.{2,}?)\s+(?:vs?\.?|versus|-|–)\s+(.{2,})$/i.exec(q.trim());
  if (versus) return { subject: q.trim(), versus: [versus[1].trim(), versus[2].trim()] };
  for (const [pattern, intent] of INTENTS) {
    if (pattern.test(q)) {
      const subject = q.replace(pattern, " ").replace(/\s+/g, " ").trim();
      if (subject.length >= 2) return { subject, intent };
    }
  }
  return { subject: q.trim() };
}
