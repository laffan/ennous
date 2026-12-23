/**
 * Style editor — the settings of the two shader-backed background layers:
 * a WebGL layer (its effect, and that effect's own settings from the
 * registry; its strength is on the row) and a Caret layer (the effect
 * that follows the text cursor).
 *
 * A caret layer has its own colour *and* its own blend mode for each
 * appearance, because the effects are drawn as light on a dark ground:
 * screen is the only blend that reads in dark mode and the only one that
 * can't in light mode (screening onto white returns white).
 */
import { WEBGL_BG_EFFECTS, CARET_PRESETS, resolveEffectOptions } from "../background-layers/effects-registry.js";
import {
  appearanceTable, bindSettings, colorCell, onColor, onSelect, onSlider, onSwitch, selectField, settingField, sliderField, switchField,
} from "./style-form.js";
import { blendSelect, opacityRow } from "./style-layer-ui.js";

const effectOf = (layer) => WEBGL_BG_EFFECTS.find((e) => e.id === layer.effectId) || WEBGL_BG_EFFECTS[0];

export function renderWebglOptions(layer) {
  const effect = effectOf(layer);
  const values = resolveEffectOptions(effect.id, layer.options);
  return selectField("style-webgl-effect", "Effect", WEBGL_BG_EFFECTS.map((e) => [e.id, e.name]), effect.id)
    + (effect.settings || []).map((s) => settingField(s, values[s.id])).join("");
}

export function bindWebglOptions(el, layer, { commit, rerender }) {
  onSelect(el, "#style-webgl-effect", (id) => { layer.effectId = id; rerender(); commit(); });
  bindSettings(el, effectOf(layer).settings || [], (id, v) => { (layer.options ||= {})[id] = v; commit(); });
}

const px = (v) => `${v}px`;
/** Per-preset amounts: `[field, label, range, text]`. */
const PRESET_SLIDERS = {
  // How far a spark hops off the baseline before it winks out.
  sparks: [["sparkHeight", "Height", { min: 2, max: 40, step: 1, value: 12 }, px]],
  underline: [
    ["height", "Height", { min: 1, max: 12, step: 0.5, value: 3 }, px],
    ["trailSeconds", "Trail", { min: 0.5, max: 8, step: 0.1, value: 3.5 }, (v) => `${v.toFixed(1)}s`],
    // A nudge from the preset's resting place, so 0 is the default and
    // the sign carries the meaning.
    ["offsetY", "Offset", { min: -8, max: 12, step: 0.5, value: 0 }, (v) => `${v > 0 ? "+" : ""}${v}px`],
  ],
};
const presetOf = (layer) => layer.preset || "sparks";

export function renderCaretOptions(layer) {
  const color = (tab) => colorCell(layer[`${tab}Color`] || layer.color || (tab === "light" ? "#3b82f6" : "#9ecbff"), { label: `Colour, ${tab}`, attrs: "data-caret-color" });
  // The single `blend` from before the split seeds the dark side only.
  const blend = (tab) => blendSelect(`${tab}Blend`, tab === "light" ? layer.lightBlend || "multiply" : layer.darkBlend || layer.blend || "screen", `Blend, ${tab}`);
  return selectField("style-caret-preset", "Preset", CARET_PRESETS.map((c) => [c.id, c.name]), presetOf(layer))
    + (PRESET_SLIDERS[presetOf(layer)] || []).map(([key, label, range, text]) => {
      const value = typeof layer[key] === "number" ? layer[key] : range.value;
      return sliderField(`style-caret-${key}`, label, { ...range, value, text: text(value) });
    }).join("")
    + switchField("style-caret-match", "Use the caret’s colour", layer.matchCaret)
    + switchField("style-caret-antialias", "Smooth edges", layer.antialias !== false)
    + appearanceTable([...(layer.matchCaret ? [] : [["Colour", color("light"), color("dark")]]), ["Blend", blend("light"), blend("dark")], opacityRow(layer)]);
}

export function bindCaretOptions(el, layer, { commit, rerender }) {
  onSelect(el, "#style-caret-preset", (id) => { layer.preset = id; rerender(); commit(); });
  onSwitch(el, "#style-caret-match", (on) => { layer.matchCaret = on; rerender(); commit(); });
  onSwitch(el, "#style-caret-antialias", (on) => { layer.antialias = on; commit(); });
  for (const input of el.querySelectorAll("[data-caret-color]")) {
    onColor(input, (value) => {
      layer[`${input.closest("[data-appearance]").dataset.appearance}Color`] = value;
      delete layer.color; // ambiguous once the two differ
      commit();
    });
  }
  for (const [key, , , text] of PRESET_SLIDERS[presetOf(layer)] || []) onSlider(el, `#style-caret-${key}`, text, (v) => { layer[key] = v; commit(); });
}
