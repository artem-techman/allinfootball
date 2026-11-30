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
