/**
 * Style editor — how the current line is marked: the marker, and while
 * there is one its colour, and for an underline or a highlight how thick
 * it is and how far it runs.
 *
 * The marker is one value per style; its colour is per appearance and
 * optional (`lightColors.lineIndicator` / `darkColors.lineIndicator`):
 * with no override it takes the caret's, which is what most styles want.
 * "Its own colour" opts in, seeding both halves with the colours they
 * were already resolving to; switching it off drops both.
 */
import { getThemeById } from "../themes/index.js";
import { themeColorFor } from "./style-modal-preview.js";
import { UNDERLINE_THICKNESS_DEFAULT, HIGHLIGHT_THICKNESS_DEFAULT } from "../editor/line-indicator.js";
import { appearanceTable, colorCell, onColor, onSelect, onSlider, onSwitch, selectField, sliderField, switchField } from "./style-form.js";

const MARKERS = [["none", "No marker"], ["left-arrow", "Left arrow"], ["double-arrow", "Double arrow"], ["left-border", "Left border"],
  ["border", "Border"], ["underline", "Underline"], ["highlight", "Highlight"]];

const hasOwnColor = (draft) => !!(draft.lightColors?.lineIndicator || draft.darkColors?.lineIndicator);

/** The colour the marker is drawn in now: its own, else the caret's, else
 *  the theme's heading colour, else its text. */
function markerColor(draft, tab) {
  const colors = (tab === "light" ? draft.lightColors : draft.darkColors) || {};
  const themeId = tab === "light" ? draft.lightThemeId : draft.darkThemeId;
  return colors.lineIndicator || colors.cursor || getThemeById(themeId)?.headingColor || themeColorFor("cursor", themeId, tab);
}

/** The underline's thickness is in px; the highlight's is the share of
 *  the line it covers, up from its foot, so a thin one reads as a
 *  highlighter's stroke rather than a slab. */
const SHAPES = {
  underline: { key: "lineIndicatorUnderlineThickness", unit: "px", min: 1, max: 10, step: 1, fallback: UNDERLINE_THICKNESS_DEFAULT },
  highlight: { key: "lineIndicatorHighlightThickness", unit: "%", min: 10, max: 100, step: 5, fallback: HIGHLIGHT_THICKNESS_DEFAULT },
};

export function renderLineIndicatorRows(draft) {
  const marker = draft.lineIndicator || "none";
  const head = selectField("style-line-indicator", "Current line", MARKERS, marker);
  if (marker === "none") return head;
  const cell = (tab) => colorCell(markerColor(draft, tab), { label: `Current line, ${tab}`, attrs: "data-line-color" });
  const shape = SHAPES[marker];
  const { unit, fallback, key, ...range } = shape || {};
  const thickness = draft[key] ?? fallback;
  return head
    + (shape ? sliderField("style-line-indicator-thickness", "Thickness", { ...range, value: thickness, text: `${thickness}${unit}` })
      + selectField("style-line-indicator-width", "Width", [["normal", "Text column"], ["full", "Full width"]], draft.lineIndicatorFullWidth ? "full" : "normal") : "")
    + switchField("style-line-indicator-custom", "Its own colour", hasOwnColor(draft), hasOwnColor(draft) ? "" : "Off, it takes the caret’s colour.")
    + (hasOwnColor(draft) ? appearanceTable([["Colour", cell("light"), cell("dark")]]) : "");
}

/** `render` rebuilds the form; `onLive` repaints the preview and saves. */
export function bindLineIndicatorRows(root, draft, { render, onLive, scheduleSave, showAppearance }) {
  const rebuild = () => { render(); scheduleSave(); };
  onSelect(root, "#style-line-indicator", (marker) => { draft.lineIndicator = marker; rebuild(); });
  onSwitch(root, "#style-line-indicator-custom", (on) => {
    const light = markerColor(draft, "light");
    const dark = markerColor(draft, "dark");
    draft.lightColors ||= {};
    draft.darkColors ||= {};
    if (on) {
      draft.lightColors.lineIndicator = light;
      draft.darkColors.lineIndicator = dark;
    } else {
      delete draft.lightColors.lineIndicator;
      delete draft.darkColors.lineIndicator;
    }
    rebuild();
  });
  for (const input of root.querySelectorAll("[data-line-color]")) {
    const { appearance } = input.closest("[data-appearance]").dataset;
    onColor(input, (value) => {
      (appearance === "light" ? (draft.lightColors ||= {}) : (draft.darkColors ||= {})).lineIndicator = value;
      showAppearance(appearance);
      onLive();
    });
  }
  const shape = SHAPES[draft.lineIndicator];
  onSlider(root, "#style-line-indicator-thickness", (v) => `${v}${shape.unit}`, (v) => { draft[shape.key] = v; onLive(); });
  onSelect(root, "#style-line-indicator-width", (v) => { draft.lineIndicatorFullWidth = v === "full"; onLive(); });
}
