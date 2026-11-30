/**
 * Width choices for a news photo, where the source can serve them, so a phone
 * takes a small file instead of the full one. BBC images (ichef) carry the
 * width in the path; Sky Sports images (365dm) carry width x height (checked on
 * 2026-11-30: 768x432 is 31 KB where 1920x1080 is 205 KB). Other sources have
 * signed or fixed URLs and are left alone (undefined). Pure, unit tested.
 */
const ICHEF = /^(https:\/\/ichef\.bbci\.co\.uk\/(?:ace\/)?(?:standard|ws))\/\d+\/(.+)$/;
const ICHEF_WIDTHS = [480, 800, 976];
const SKY = /^(https:\/\/e\d\.365dm\.com\/\d+\/\d+)\/\d+x\d+\/(.+)$/;
const SKY_SIZES: [number, number][] = [
  [768, 432],
  [1600, 900],
];

export function heroSrcSet(url: string): string | undefined {
  const bbc = ICHEF.exec(url);
  if (bbc) return ICHEF_WIDTHS.map((w) => `${bbc[1]}/${w}/${bbc[2]} ${w}w`).join(", ");
  const sky = SKY.exec(url);
  if (sky) return SKY_SIZES.map(([w, h]) => `${sky[1]}/${w}x${h}/${sky[2]} ${w}w`).join(", ");
  return undefined;
}
