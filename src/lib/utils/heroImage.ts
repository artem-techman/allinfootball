/**
 * Width choices for a news photo, where the source can serve them. BBC images
 * (ichef) carry the width in the path, so a phone can take the 480 px file
 * instead of the 976 px one. Other sources have signed or fixed URLs and are
 * left alone (undefined). Pure, unit tested.
 */
const ICHEF = /^(https:\/\/ichef\.bbci\.co\.uk\/(?:ace\/)?(?:standard|ws))\/\d+\/(.+)$/;
const WIDTHS = [480, 800, 976];

export function heroSrcSet(url: string): string | undefined {
  const m = ICHEF.exec(url);
  if (!m) return undefined;
  return WIDTHS.map((w) => `${m[1]}/${w}/${m[2]} ${w}w`).join(", ");
}
