/**
 * Style editor — the Caret section: its shape and, for a custom caret,
 * what it does when idle and how strong its glow is. Its colours are in
 * the colour table (style-modal-colors.js); the readers the editor paints
 * from are in editor/cursor-options.js.
 *
 * The draft keeps the retired `cursorBlink` switch in lockstep with the
 * idle animation (off only for "none"), as `blockCursor` shadows
 * `cursorMode`, so an older client reading the same JSON still draws a
 * caret as close to this one as it can.
 */
import { CURSOR_MODES, CURSOR_MODE_LABELS, resolveCursorMode } from "./styles-panel-shared.js";
import {
  hasAnyGlow, glowIntensity, effectiveIdleAnimation, IDLE_ANIMATIONS, GLOW_INTENSITY_MIN, GLOW_INTENSITY_MAX,
} from "../editor/cursor-options.js";
import { onSelect, onSlider, selectField, sliderField } from "./style-form.js";

const times = (v) => `${v.toFixed(2)}×`;

export function renderCursorSection(draft, settings) {
  const mode = resolveCursorMode(draft, settings);
  const intensity = glowIntensity(draft);
  return `<section class="style-section">
    <h3 class="ui-label">Caret</h3>
    ${selectField("style-cursor-mode", "Shape", CURSOR_MODES.map((m) => [m, CURSOR_MODE_LABELS[m]]), mode)}
    ${mode === "system" ? "" : selectField("style-cursor-idle", "When idle", IDLE_ANIMATIONS.map((a) => [a.value, a.label]), effectiveIdleAnimation(draft, settings))}
    ${mode !== "system" && hasAnyGlow(draft) ? sliderField("style-cursor-glow-intensity", "Glow strength", {
      min: GLOW_INTENSITY_MIN, max: GLOW_INTENSITY_MAX, step: 0.05, value: intensity, text: times(intensity) }) : ""}
  </section>`;
}

/** `render` rebuilds the form (rows come and go with the shape); `onLive`
 *  repaints the preview and schedules a save. */
export function bindCursorSection(root, draft, { render, onLive, scheduleSave }) {
  onSelect(root, "#style-cursor-mode", (mode) => {
    draft.cursorMode = mode;
    draft.blockCursor = mode === "block";
    // The system caret wears no glow, and the switches for it go with
    // the shape: leaving them set would hide a state you can't reach.
    if (mode === "system") Object.assign(draft, { cursorGlow: false, cursorGlowLight: false, cursorGlowDark: false });
    render();
    scheduleSave();
  });
  onSelect(root, "#style-cursor-idle", (idle) => {
    draft.cursorIdleAnimation = idle;
    draft.cursorBlink = idle !== "none";
    onLive();
  });
  onSlider(root, "#style-cursor-glow-intensity", times, (v) => { draft.cursorGlowIntensity = v; onLive(); });
}
