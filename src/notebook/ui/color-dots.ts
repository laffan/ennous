/**
 * A row of colours to choose from, as dots (styles/ui.css, `.ui-dots`).
 * "auto" and "heading" follow the theme, so they are letters in the
 * colour they stand for at the moment; "reset" is a slashed dot.
 */
import type { CanvasTheme } from "../themes";
import { COLOR_PALETTE } from "../types";

const NAMES: Record<string, string> = {
  auto: "Text colour", heading: "Heading colour", reset: "None",
  "#111111": "Black", "#e11d48": "Red", "#f59e0b": "Orange", "#16a34a": "Green",
  "#2563eb": "Blue", "#7c3aed": "Purple", "#fde047": "Yellow",
};
export const colorName = (value: string): string =>
  NAMES[value] || value.replace("-", " ").replace(/^\w/, (c) => c.toUpperCase());

/** The dot itself. */
export function dotHtml(value: string, theme: CanvasTheme): string {
  if (value === "reset") return "<i></i>";
  if (value === "auto") return `<i style="color:${theme.foreground}">A</i>`;
  if (value === "heading") return `<i style="color:${theme.headingColor}">H</i>`;
  return `<i style="--c:${COLOR_PALETTE[value] || value}"></i>`;
}

/** The buttons, each with its value in `data-color`. */
export function dotsHtml(values: readonly string[], current: string | undefined, theme: CanvasTheme): string {
  return values.map((v) => `<button type="button" data-color="${v}" title="${colorName(v)}" aria-label="${colorName(v)}" aria-pressed="${v === current}"${
    v === "reset" ? ' class="is-none"' : ""}>${dotHtml(v, theme)}</button>`).join("");
}
