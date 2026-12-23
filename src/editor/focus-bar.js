/**
 * The bar at the foot of Zen Focus and Selection Focus: a few settings
 * and the way out. A short handle shows when the pointer comes near the
 * bottom of the window (and for a moment on entry, so the bar can be
 * found); touching the bottom edge opens the bar. Moving away closes it,
 * and so does typing.
 *
 * `cells`: `{ label, min, max, step, read(), write(v), format(v) }` for a
 * slider, `{ label, options, read(), write(v) }` for a choice. `read` is
 * asked again whenever the settings change, so the Settings window and
 * the bar agree.
 */
import { button, escAttr, installSliderFill, segmented, slider, syncSlider } from "../ui/controls.js";

/** How far up from the bottom the handle shows, and the bar opens. */
const NEAR_PX = 200;
const EDGE_PX = 36;
const GREETING_MS = 2500;

export function mountFocusBar(overlay, state, { cells, exitKeys, onExit, onDone }) {
  const el = document.createElement("div");
  el.className = "focus-bar-dock ui";
  el.innerHTML = `<div class="focus-bar-handle"></div>
    <div class="focus-bar ui-float ui-bar" role="toolbar" aria-label="Focus settings">
      ${cells.map((c, i) => c.options
        ? `<div class="focus-bar-cell"><span>${c.label}</span>${segmented({ options: c.options.map((o) => [o, o]), value: c.read(), label: c.label, attrs: { "data-cell": i } })}</div>`
        : `<div class="focus-bar-cell"><label for="focus-bar-${i}">${c.label}</label>${slider({ id: `focus-bar-${i}`, min: c.min, max: c.max, step: c.step, value: c.read(), text: c.format(c.read()), attrs: { "data-cell": i } })}</div>`).join("<hr>")}
      <hr>${button(`Exit <kbd>${escAttr(exitKeys)}</kbd>`, { kind: "quiet", attrs: { "data-exit": true } })}
    </div>`;
  overlay.appendChild(el);
  const bar = el.querySelector(".focus-bar");
  installSliderFill(bar);

  const show = (near, open) => {
    el.classList.toggle("is-near", near);
    el.classList.toggle("is-open", open);
  };
  let held = false; // a slider mid-drag, wherever the pointer has got to
  const onMove = (e) => {
    clearTimeout(greeting);
    if (held) return;
    const up = window.innerHeight - e.clientY;
    const isOpen = el.classList.contains("is-open");
    const reach = isOpen ? window.innerHeight - bar.getBoundingClientRect().top + 12 : EDGE_PX;
    show(up <= NEAR_PX, up <= reach);
  };
  const onLeave = () => { if (!held) show(false, false); };
  const onKey = (e) => { if (!bar.contains(e.target)) show(false, false); };
  show(true, false);
  const greeting = setTimeout(() => show(false, false), GREETING_MS);

  bar.addEventListener("pointerdown", (e) => {
    e.stopPropagation(); // no drag-select in the editor behind
    held = true;
  });
  const onUp = () => {
    if (!held) return;
    held = false;
    // The keys go back to the text once the mouse is done here; a control
    // reached with the keyboard keeps them.
    setTimeout(() => { if (el.isConnected) onDone(); }, 0);
  };
  bar.addEventListener("input", ({ target }) => {
    const c = cells[target.dataset.cell];
    const v = parseFloat(target.value);
    target.nextElementSibling.textContent = c.format(v);
    c.write(v);
  });
  bar.addEventListener("click", ({ target }) => {
    if (target.closest("[data-exit]")) { onExit(); return; }
    const pick = target.closest("[data-value]");
    if (!pick) return;
    for (const b of pick.parentElement.children) b.setAttribute("aria-pressed", String(b === pick));
    cells[pick.parentElement.dataset.cell].write(Number(pick.dataset.value));
  });
  // A keyboard has no edge to touch: reaching a control opens the bar.
  bar.addEventListener("focusin", () => show(true, true));

  const refresh = () => {
    for (const control of bar.querySelectorAll("[data-cell]")) {
      const c = cells[control.dataset.cell];
      const v = c.read();
      if (c.options) {
        for (const b of control.children) b.setAttribute("aria-pressed", String(Number(b.dataset.value) === v));
      } else if (!held) {
        control.value = String(v);
        control.nextElementSibling.textContent = c.format(v);
        syncSlider(control);
      }
    }
  };
  state.on("settings-changed", refresh);
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerdown", onMove, { passive: true, capture: true });
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onUp, true);
  document.documentElement.addEventListener("mouseleave", onLeave);
  document.addEventListener("keydown", onKey, true);

  return () => {
    clearTimeout(greeting);
    state.off("settings-changed", refresh);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerdown", onMove, { capture: true });
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onUp, true);
    document.documentElement.removeEventListener("mouseleave", onLeave);
    document.removeEventListener("keydown", onKey, true);
    el.remove();
  };
}

/** What Zen's bar changes: the settings Settings → Editor has under Focus
 *  mode and Zen focus, by the same names. */
export function zenCells(state) {
  const number = (key, fallback) => { const v = Number(state.settings[key] ?? fallback); return Number.isFinite(v) ? v : fallback; };
  const cell = (label, key, fallback, [min, max, step], format) => ({
    label, min, max, step, format,
    read: () => Math.min(max, Math.max(min, number(key, fallback))),
    write: (v) => state.updateSettings({ [key]: v }),
  });
  return [
    cell("Dim", "focusModeOpacity", 0.5, [0, 1, 0.05], (v) => `${Math.round(v * 100)}%`),
    cell("Size", "zenFocusFontSize", 30, [18, 72, 1], (v) => `${v}px`),
    cell("Blur", "zenFocusBlur", 1, [0, 5, 0.1], (v) => `${v.toFixed(1)}×`),
    {
      label: "Lines", options: [1, 3, 5, 7],
      read: () => { const n = number("zenFocusWindow", 1); return [3, 5, 7].includes(n) ? n : 1; },
      write: (v) => state.updateSettings({ zenFocusWindow: v }),
    },
  ];
}

/** "Mod+Shift+S" → "⌘⇧S". */
export function shortcutText(shortcut) {
  const isMac = /mac/i.test(navigator.platform || "");
  const names = isMac
    ? { mod: "⌘", cmdorctrl: "⌘", cmd: "⌘", ctrl: "⌃", alt: "⌥", option: "⌥", shift: "⇧" }
    : { mod: "Ctrl", cmdorctrl: "Ctrl", cmd: "Win", ctrl: "Ctrl", alt: "Alt", option: "Alt", shift: "Shift" };
  return String(shortcut || "").split("+").map((p) => p.trim()).filter(Boolean)
    .map((p) => names[p.toLowerCase()] || (p.length === 1 ? p.toUpperCase() : p)).join(isMac ? "" : "+");
}
