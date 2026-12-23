/**
 * Book view's style — the popover behind the "Aa" button: the book's
 * face (four serifs, each named in itself), type size, line height,
 * heading size and the page's inner margin. Every change shows at once;
 * book-view.js re-lays the pages and writes the style, debounced.
 */
import { BOOK_FONTS, BOOK_STYLE_LIMITS, BOOK_STYLE_DEFAULTS } from "./book-model.js";
import { fontFallbacks } from "../theme-colors.js";
import { button, escAttr, installSliderFill, row, slider } from "../ui/controls.js";
import { openPopover } from "../ui/popover.js";

const ROWS = [
  { key: "fontSize", label: "Size", step: 1, fmt: (v) => `${v}px` },
  { key: "lineHeight", label: "Line height", step: 0.05, fmt: (v) => v.toFixed(2) },
  { key: "headingSize", label: "Headings", step: 0.05, fmt: (v) => (v ? `${Math.round(v * 100)}%` : "Body size") },
  { key: "margin", label: "Margins", step: 2, fmt: (v) => `${v}px` },
];

export function createStylePanel(anchorEl, hooks) {
  let style = { ...BOOK_STYLE_DEFAULTS };
  let popover = null;

  const html = () => `<div class="ui-list bk-style-fonts">${BOOK_FONTS.map((f) =>
    `<button type="button" data-font="${escAttr(f)}"${f === style.font ? ' aria-current="true"' : ""} style="font-family: ${escAttr(fontFallbacks[f] || f)}">${escAttr(f)}</button>`).join("")}</div>${
    ROWS.map(({ key, label, step, fmt }) => row({ label, for: `bk-${key}`, control: slider({
      id: `bk-${key}`, min: BOOK_STYLE_LIMITS[key][0], max: BOOK_STYLE_LIMITS[key][1], step, value: style[key], text: fmt(style[key]), attrs: { "data-key": key } }) })).join("")}
    <div class="bk-style-foot">${button("Reset", { attrs: { "data-reset": true } })}</div>`;

  function change(patch) {
    style = { ...style, ...patch };
    hooks.onChange?.(style);
  }

  anchorEl.addEventListener("click", () => {
    const panel = document.createElement("div");
    panel.innerHTML = html();
    installSliderFill(panel);
    panel.addEventListener("input", (e) => {
      const { fmt, key } = ROWS.find((r) => r.key === e.target.dataset.key);
      e.target.nextElementSibling.textContent = fmt(Number(e.target.value));
      change({ [key]: Number(e.target.value) });
    });
    panel.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      change("reset" in b.dataset ? BOOK_STYLE_DEFAULTS : { font: b.dataset.font });
      panel.innerHTML = html();
    });
    popover = openPopover(anchorEl, panel, { label: "Book style", onClose: () => { popover = null; } });
  });

  return {
    setStyle(s) { style = { ...s }; },
    destroy() { popover?.close(); },
  };
}
