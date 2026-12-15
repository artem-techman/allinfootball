/**
 * "183" → "183 cm". The provider sends height and weight as bare numbers in
 * some feeds and with units in others; values that carry a unit pass through.
 */
export function withUnit(value: string | null | undefined, unit: string): string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  return /^\d+(\.\d+)?$/.test(v) ? `${v} ${unit}` : v;
}
