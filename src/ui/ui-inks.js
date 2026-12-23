/**
 * The strengths the shared controls (styles/ui.css) draw a style's text
 * colour at. A fixed grey or a fixed opacity can't serve every style —
 * #888 is under the 4.5:1 small text needs on most of the themes — so
 * secondary text is worked out for the pair of colours in use.
 */

const MIN_CONTRAST = 4.5;
/** Secondary text is never stronger than it has to be, nor fainter than this. */
const FAINTEST = 70;

const channels = (hex) => {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
/** CSS `color-mix(in srgb, a pct%, b)`. */
const mix = (a, b, pct) => a.map((v, i) => (v * pct + b[i] * (100 - pct)) / 100);

const relativeLuminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * `fg` and `bg` as hex → `{ lift, ink2, contrast }`: how far a floating
 * surface is raised off the page and how strong secondary text is, both
 * as a percentage of the text colour, and the contrast that text ends up
 * with on a raised surface. On a dark page a shadow can't be seen, so
 * the surface is lightened instead, a little more when it is near black.
 */
export function uiInks(fg, bg) {
  const ink = channels(fg);
  const page = channels(bg);
  const pageLuminance = relativeLuminance(page);
  const lift = pageLuminance > 0.18 ? 0 : pageLuminance < 0.005 ? 9 : 7;
  const surface = mix(ink, page, lift);
  let ink2 = FAINTEST;
  while (ink2 < 100 && contrast(mix(ink, page, ink2), surface) < MIN_CONTRAST) ink2 += 1;
  return { lift, ink2, contrast: contrast(mix(ink, page, ink2), surface) };
}

/** Publish them for styles/ui.css, on `style` (a CSSStyleDeclaration). */
export function applyUiInks(style, fg, bg) {
  const { lift, ink2 } = uiInks(fg, bg);
  style.setProperty("--ui-lift", `${lift}%`);
  style.setProperty("--ui-ink-2-strength", `${ink2}%`);
  style.setProperty("--ui-danger", lift ? "#ff8a80" : "#c4262e");
  style.setProperty("--ui-on-danger", lift ? "#220000" : "#ffffff");
}
