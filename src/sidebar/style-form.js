/**
 * The style editor's form: labels in one column, controls in the next,
 * and — for anything a style keeps separately for each appearance — a
 * table with a Light and a Dark column. Markup over ui/controls.js, and
 * the few listeners its sections share.
 */
import { escAttr, row, select, slider, switchBox } from "../ui/controls.js";
import { ICON_CHEVRON_DOWN, ICON_CLOSE, iconButton } from "../ui/icons.js";
import { splitAlphaColor, joinAlphaColor } from "../ui/color-picker.js";

export const percent = (v) => `${Math.round(v * 100)}%`;

/** A label and a control that fills the rest of the line. */
export const field = (label, control, { id, help } = {}) =>
  row({ label, control, for: id, help, className: "is-form" });

export const selectField = (id, label, options, value, attrs) => field(label, select(id, options, value, attrs), { id });
export const sliderField = (id, label, opts) => field(label, slider({ id, ...opts }), { id });
/** On or off: the label is the sentence, so it gets the width. */
export const switchField = (id, label, checked, help) => row({ label, control: switchBox(id, checked), for: id, help });

/** A field that opens a menu of its own making (fonts, themes). */
export const menuField = (id, text, { label, style } = {}) =>
  `<button type="button" class="ui-field style-menu-field" id="${id}" aria-haspopup="menu"${label ? ` aria-label="${escAttr(label)}"` : ""}><span${style ? ` style="${escAttr(style)}"` : ""}>${escAttr(text)}</span>${ICON_CHEVRON_DOWN}</button>`;

/** A colour, with its opacity: `data-alpha` opts the well into the
 *  picker's opacity slider, and `wellColor` folds the two back into the
 *  `#rrggbb` / `#rrggbbaa` the rest of the app reads. */
export function colorWell(value, attrs = "") {
  const { hex, alpha } = splitAlphaColor(value);
  return `<input type="color" class="ui-swatch" value="${escAttr(hex)}" data-alpha="${alpha}" ${attrs} />`;
}
export const wellColor = (input) => joinAlphaColor(input.value, input.dataset.alpha);

/** A cell of the table: the colour, its hex, and a way back to the
 *  theme's while it is something else. */
export function colorCell(value, { label, attrs, reset = false }) {
  return `${colorWell(value, `aria-label="${escAttr(label)}" ${attrs}`)}<code>${escAttr(splitAlphaColor(value).hex)}</code>${
    reset ? iconButton(ICON_CLOSE, `Reset ${label}`, { attrs: `data-reset ${attrs}` }) : ""}`;
}

/** `[[label, lightHtml, darkHtml], …]` under a Light and a Dark heading. */
export function appearanceTable(rows) {
  return `<div class="style-table"><span></span><span class="ui-help">Light</span><span class="ui-help">Dark</span>${
    rows.map(([label, light, dark]) => `<span>${label}</span><div data-appearance="light">${light}</div><div data-appearance="dark">${dark}</div>`).join("")}</div>`;
}

/** Follow a colour well (the picker sends `input`, then `change`). */
export function onColor(input, apply) {
  const run = () => {
    const code = input.closest(".style-table > div")?.querySelector("code");
    if (code) code.textContent = input.value;
    apply(wellColor(input));
  };
  input.addEventListener("input", run);
  input.addEventListener("change", run);
}

/** Follow a slider, keeping the amount beside it. */
export function onSlider(root, selector, format, apply) {
  const input = root.querySelector(selector);
  input?.addEventListener("input", () => {
    const v = parseFloat(input.value);
    input.nextElementSibling.textContent = format(v);
    apply(v);
  });
}

export function onSwitch(root, selector, apply) {
  const input = root.querySelector(selector);
  input?.addEventListener("change", () => apply(input.checked));
}

export function onSelect(root, selector, apply) {
  const input = root.querySelector(selector);
  input?.addEventListener("change", () => apply(input.value));
}

// ── Effect settings, as the effect registries describe them ──
// (`{ id, label, type: "range" | "color", min, max, step, unit }`)

/** Steps of 1 or more read as numbers, anything finer as a percentage. */
const settingText = (s) => (v) => ((s.step ?? 0.01) >= 1 ? `${v}${s.unit || ""}` : percent(v));

export const settingSlider = (s, v) => slider({
  min: s.min ?? 0, max: s.max ?? 1, step: s.step ?? 0.01, value: v, text: settingText(s)(v),
  attrs: { "data-setting": s.id, "aria-label": s.label },
});

export const settingField = (s, v) => field(escAttr(s.label), s.type === "color"
  ? colorWell(v, `data-setting="${escAttr(s.id)}" aria-label="${escAttr(s.label)}"`)
  : settingSlider(s, v));

/** Wire the settings under `root`; `apply(id, value)`. */
export function bindSettings(root, settings, apply) {
  for (const s of settings) {
    const input = root.querySelector(`[data-setting="${s.id}"]`);
    if (!input) continue;
    if (s.type === "color") onColor(input, (v) => apply(s.id, v));
    else onSlider(root, `[data-setting="${s.id}"]`, settingText(s), (v) => apply(s.id, v));
  }
}
