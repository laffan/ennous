/**
 * Markup for the shared controls (styles/ui.css), as HTML strings — the
 * way the settings tabs and the modals build theirs. Everything passed in
 * as `label`, `help` or `control` is HTML: escape anything a user typed.
 * Attribute values (`id`, `value`, option values) are escaped here.
 */

export const escAttr = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** `{ "data-x": 1, disabled: true, hidden: false }` → an attribute string. */
function attrs(map = {}) {
  return Object.entries(map)
    .filter(([, v]) => v !== false && v != null)
    .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${escAttr(v)}"`))
    .join("");
}

/** A setting: label left, control right, help text under the label and
 *  inside the row, so the divider falls after it. `for` ties the label to
 *  the control's id. */
export function row({ label, control, help, for: forId, className = "", attrs: extra }) {
  return `<div class="ui-row${className ? ` ${className}` : ""}"${attrs(extra)}>
    <label${attrs({ for: forId })}>${label}</label>
    <div class="ui-row-control">${control}</div>
    ${help ? `<p class="ui-help">${help}</p>` : ""}
  </div>`;
}

/** On or off. */
export function switchBox(id, checked, extra) {
  return `<input type="checkbox" role="switch" class="ui-switch"${attrs({ id, checked: !!checked, ...extra })} />`;
}

const fillOf = (min, max, value) => {
  const span = max - min;
  return span > 0 ? Math.min(100, Math.max(0, ((value - min) / span) * 100)) : 0;
};

/** An amount. `text` is the value as it reads beside the track. */
export function slider({ id, min, max, step, value, text, attrs: extra }) {
  return `<span class="ui-slider"><input type="range"${attrs({ id, min, max, step, value, ...extra })} style="--p:${fillOf(min, max, value).toFixed(1)}%" /><output>${text ?? escAttr(value)}</output></span>`;
}

/** Repaint a slider's filled part — after setting `value` from code. */
export function syncSlider(input) {
  input.style.setProperty("--p", `${fillOf(+input.min || 0, input.max === "" ? 100 : +input.max, +input.value).toFixed(1)}%`);
}

/** Keep every slider under `root` filled up to its value as it moves. */
export function installSliderFill(root) {
  root.addEventListener("input", (e) => {
    if (e.target?.matches?.(".ui-slider input[type=range]")) syncSlider(e.target);
  });
}

/** An amount where a full slider doesn't fit: no knob, and the whole cell
 *  is the target. Drag anywhere on it, and on past its end — a unit every
 *  2px, so a short track still sets it finely; a click goes to that point;
 *  the arrow keys work. Give the label to `bindThinSlider`. */
export function thinSlider({ min, max, value, label }) {
  return `<label class="ui-thin"><input type="range"${attrs({ min, max, value, "aria-label": label })} style="--p:${fillOf(min, max, value).toFixed(1)}%" /><output>${escAttr(value)}</output></label>`;
}

/** `onInput(value)` as it moves, `onEnd()` once it is let go. The slider
 *  runs upwards while `isVertical()`. */
export function bindThinSlider(el, { onInput, onEnd, isVertical = () => false }) {
  const input = el.querySelector("input");
  const [min, max] = [+input.min, +input.max];
  const apply = (v) => {
    const next = Math.max(min, Math.min(max, Math.round(v)));
    if (next === +el.dataset.at) return;
    el.dataset.at = next;
    syncThinSlider(el, next);
    onInput(next);
  };
  input.addEventListener("input", () => apply(+input.value));
  input.addEventListener("change", () => onEnd?.());
  el.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault();
    input.focus({ preventScroll: true, focusVisible: false });
    const along = (ev) => (isVertical() ? -ev.clientY : ev.clientX);
    const [from, start] = [along(e), +input.value];
    let moved = false;
    el.dataset.at = start;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      moved ||= Math.abs(along(ev) - from) > 2;
      if (moved) apply(start + (along(ev) - from) / 2);
    };
    const up = (ev) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      const box = input.getBoundingClientRect();
      const at = isVertical() ? (box.bottom + from) / box.height : (from - box.left) / box.width;
      if (!moved && ev.type === "pointerup" && at <= 1) apply(min + at * (max - min));
      onEnd?.();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  });
  el.addEventListener("click", (e) => e.preventDefault());
}

export function syncThinSlider(el, value) {
  const input = el.querySelector("input");
  input.value = value;
  el.dataset.at = value;
  syncSlider(input);
  el.querySelector("output").textContent = value;
}

/** One of several, in a menu. `options` is `[[value, label], …]`. */
export function select(id, options, value, extra) {
  return `<select${attrs({ id, ...extra })}>${options.map(([v, label]) =>
    `<option${attrs({ value: v, selected: String(v) === String(value) })}>${label}</option>`).join("")}</select>`;
}

/** One of a few, side by side. The buttons carry `data-value`. Options
 *  that need a line to say what they do (`[value, label, help]`) are
 *  stacked, the line under each label. A fourth item is what only that
 *  option needs: it shows under it, in its shading, while it is pressed. */
export function segmented({ options, value, label, attrs: extra }) {
  const stacked = options.some(([, , help]) => help);
  return `<div class="ui-segmented${stacked ? " is-stacked" : ""}" role="group"${attrs({ "aria-label": label, ...extra })}>${options.map(([v, text, help, more]) =>
    `<button type="button"${attrs({ "data-value": v, "aria-pressed": String(String(v) === String(value)) })}>${text}${help ? `<span class="ui-help">${help}</span>` : ""}</button>${more ? `<div class="ui-segmented-more">${more}</div>` : ""}`).join("")}</div>`;
}

/** Press the button for `value`, and no other. */
export function syncSegmented(el, value) {
  for (const b of el.querySelectorAll("[data-value]")) b.setAttribute("aria-pressed", String(b.dataset.value === String(value)));
}

/** One of a set of colours. `colors` is `[[css colour, name], …]`, null for
 *  none; the buttons carry `data-color`. */
export function colorDots(colors, value, extra) {
  return `<div class="ui-dots" role="group"${attrs({ "aria-label": "Colour", ...extra })}>${colors.map(([c, name]) =>
    `<button type="button"${c ? "" : ' class="is-none"'}${attrs({ "data-color": c || "", title: name, "aria-label": name, "aria-pressed": String((c || "") === (value || "")) })}><i${c ? ` style="--c:${escAttr(c)}"` : ""}></i></button>`).join("")}</div>`;
}

/** A whole number to type, and its unit. */
export function numberField({ id, value, unit = "", digits = 4, attrs: extra }) {
  return `<input class="ui-field ui-number" type="text" inputmode="numeric" autocomplete="off"${attrs({ id, value, maxlength: digits, ...extra })} />${unit ? `<span class="ui-help">${unit}</span>` : ""}`;
}

/** Digits only in every number field under `root`; the arrow keys step
 *  it by `data-step`. */
export function installNumberFields(root) {
  root.addEventListener("input", (e) => {
    if (!e.target.matches?.(".ui-number")) return;
    const digits = e.target.value.replace(/\D+/g, "").replace(/^0+(?=\d)/, "");
    if (digits !== e.target.value) e.target.value = digits;
  }, true);
  root.addEventListener("keydown", (e) => {
    if (!e.target.matches?.(".ui-number") || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const by = (+e.target.dataset.step || 1) * (e.key === "ArrowUp" ? 1 : -1);
    e.target.value = String(Math.max(0, (parseInt(e.target.value, 10) || 0) + by));
    e.target.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** `kind`: "" | "primary" | "quiet" | "danger". */
export function button(label, { id, kind = "", attrs: extra } = {}) {
  return `<button type="button" class="ui-button${kind ? ` ${kind}` : ""}"${attrs({ id, ...extra })}>${label}</button>`;
}
