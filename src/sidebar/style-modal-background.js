/**
 * Style editor — Background layers, and exporting a style as JSON.
 *
 * A style's `backgroundLayers` is an ordered array (index 0 = back) of
 * layer objects, each `{ id, type: "image" | "gradient" | "webgl" |
 * "caret", enabled, blend, ...type-specific }`:
 *   - image:    { src, fit, repeat, lightOpacity, darkOpacity,
 *                 lightInvert, darkInvert }
 *   - gradient: { nodes: [{x, y, color}], animate, light/darkOpacity }
 *   - webgl:    { effectId, intensity, options }
 *   - caret:    { preset, light/darkColor, light/darkBlend,
 *                 light/darkOpacity } — follows the text cursor
 * `backgroundLayersEnabled === false` switches the whole stack off
 * without discarding it.
 *
 * The list is shared with Effects (style-layer-ui.js). The gradient's and
 * the shader layers' settings are in style-modal-gradient.js and
 * style-modal-webgl.js.
 */
import { escAttr } from "./styles-panel-shared.js";
import { button, slider } from "../ui/controls.js";
import { WEBGL_BG_EFFECTS, CARET_PRESETS, defaultGradientNodes } from "../background-layers/effects-registry.js";
import { renderGradientOptions, bindGradientOptions } from "./style-modal-gradient.js";
import { renderWebglOptions, bindWebglOptions, renderCaretOptions, bindCaretOptions } from "./style-modal-webgl.js";
import { appearanceTable, field, onSlider, percent, selectField } from "./style-form.js";
import { bindFields, blendField, fieldSwitch, layerSection, newLayerId, opacityRow } from "./style-layer-ui.js";

// ── runtime preview plumbing ─────────────────────────────────────────────
let _bgModulePromise = null;
let _runtime = null;
function loadRuntime() {
  if (!_bgModulePromise) {
    _bgModulePromise = import("../background-layers/index.js").then(m => (_runtime = m));
  }
  return _bgModulePromise;
}

let _previewing = false;
let _appearance = () => "light"; // which half the preview shows
function pushLayersPreview(draft, root) {
  const previewPane = root.querySelector("#style-preview-pane");
  if (!previewPane) return;
  const layers = draft.backgroundLayersEnabled !== false
    ? (draft.backgroundLayers || []).filter(l => l && l.enabled !== false)
    : [];
  loadRuntime().then(m => {
    m.setScopedPreviewLock(true);
    _previewing = true;
    m.applyBackgroundLayers({
      layers,
      appearance: _appearance(),
      container: previewPane,
      // The pane's own painted colour is what the blend modes composite
      // against — read live so a theme / colour edit re-bases them.
      backdropColor: getComputedStyle(previewPane).backgroundColor,
    });
  }).catch(() => {});
}

/** Tear down any modal-scoped layer preview and release the lock that
 *  kept editor-context applies at bay. Called from the modal's close();
 *  the caller re-runs applyActiveStyle afterwards, which re-mounts the
 *  active style's layers behind the editor. */
export function endBackgroundPreview() {
  if (!_bgModulePromise) return;
  if (_runtime) {
    _runtime.setScopedPreviewLock(false);
    if (_previewing) _runtime.unmountBackgroundLayers();
  } else {
    _bgModulePromise.then(m => {
      m.setScopedPreviewLock(false);
      m.unmountBackgroundLayers();
    }).catch(() => {});
  }
  _previewing = false;
}

// ── the section ──────────────────────────────────────────────────────────

const nameOf = (list, id) => list.find((x) => x.id === id)?.name;

function describe(layer) {
  const badge = layer.type !== "caret" && layer.blend && layer.blend !== "normal" ? layer.blend : "";
  if (layer.type === "image") return { title: "Image", badge, thumb: layer.src };
  if (layer.type === "gradient") return { title: "Gradient", badge };
  if (layer.type === "caret") return { title: "Caret", badge: nameOf(CARET_PRESETS, layer.preset) };
  const v = layer.intensity ?? 0.5;
  return {
    title: nameOf(WEBGL_BG_EFFECTS, layer.effectId) || "WebGL",
    main: slider({ min: 0, max: 1, step: 0.01, value: v, text: percent(v), attrs: { "data-intensity": true, "aria-label": "Strength" } }),
  };
}

function imageOptions(layer) {
  return field("Image", `${button(layer.src ? "Replace" : "Choose", { attrs: { "data-image": "choose" } })}${
      layer.src ? button("Remove", { kind: "quiet", attrs: { "data-image": "clear" } }) : ""}<input type="file" accept="image/*" hidden />`)
    + (layer.src ? `<img class="style-image-preview" src="${escAttr(layer.src)}" alt="" />` : "")
    + selectField("style-image-fit", "Display", [["cover", "Cover"], ["contain", "Contain"], ["100% 100%", "Stretch"], ["auto", "Original size"]], layer.fit || "cover")
      .replace("<select", '<select data-layer-field="fit"')
    + selectField("style-image-repeat", "Repeat", [["no-repeat", "Don’t repeat"], ["repeat", "Tile"], ["repeat-x", "Tile across"], ["repeat-y", "Tile down"]], layer.repeat || "no-repeat")
      .replace("<select", '<select data-layer-field="repeat"')
    + blendField(layer)
    + appearanceTable([opacityRow(layer),
      ["Invert", fieldSwitch("lightInvert", layer.lightInvert, "Invert, light"), fieldSwitch("darkInvert", layer.darkInvert, "Invert, dark")]]);
}

function bindImage(el, layer, { commit, rerender }) {
  const file = el.querySelector('input[type="file"]');
  el.querySelector('[data-image="choose"]').addEventListener("click", () => file.click());
  file.addEventListener("change", () => {
    if (!file.files?.[0]) return;
    const reader = new FileReader();
    reader.onload = () => { layer.src = String(reader.result || ""); rerender(); commit(); };
    reader.readAsDataURL(file.files[0]);
  });
  el.querySelector('[data-image="clear"]')?.addEventListener("click", () => { delete layer.src; rerender(); commit(); });
}

function defaultLayer(type) {
  const base = { id: newLayerId(), type, enabled: true };
  if (type === "image") {
    return { ...base, blend: "normal", fit: "cover", repeat: "no-repeat", lightOpacity: 1, darkOpacity: 1 };
  }
  if (type === "gradient") {
    return { ...base, blend: "normal", nodes: defaultGradientNodes(), animate: false, lightOpacity: 1, darkOpacity: 1 };
  }
  if (type === "caret") {
    return {
      ...base, preset: "sparks",
      // Screen is the only blend that reads on a dark ground and the
      // only one that *can't* read on a light one, so the two halves
      // start from opposite defaults.
      darkBlend: "screen", lightBlend: "multiply",
      // Off by default: the pickers below are the point of the Color
      // block, and matching the caret hides them.
      matchCaret: false, lightColor: "#3b82f6", darkColor: "#9ecbff",
      height: 3, sparkHeight: 12, trailSeconds: 3.5, offsetY: 0,
      antialias: true, lightOpacity: 1, darkOpacity: 1,
    };
  }
  return {
    ...base, blend: "screen", effectId: WEBGL_BG_EFFECTS[0].id,
    intensity: 0.5, options: {},
  };
}

const section = layerSection({
  id: "style-backgrounds",
  title: "Background layers",
  enabledKey: "backgroundLayersEnabled",
  kinds: [{ type: "image", label: "Image" }, { type: "gradient", label: "Gradient" }, { type: "webgl", label: "WebGL" }, { type: "caret", label: "Caret" }],
  layersOf(draft) {
    if (!Array.isArray(draft.backgroundLayers)) draft.backgroundLayers = [];
    return draft.backgroundLayers;
  },
  makeLayer: defaultLayer,
  describe,
  options: (layer) => (layer.type === "image" ? imageOptions(layer)
    : layer.type === "gradient" ? renderGradientOptions(layer) + blendField(layer) + appearanceTable([opacityRow(layer)])
      : layer.type === "caret" ? renderCaretOptions(layer)
        : renderWebglOptions(layer) + blendField(layer)),
  bindMain: (row, layer, commit) => onSlider(row, "[data-intensity]", percent, (v) => { layer.intensity = v; commit(); }),
  bindOptions(el, layer, ctx) {
    bindFields(el, layer, (name) => {
      if (name === "blend") ctx.rerender(); // the row says which
      if (name.endsWith("Blend")) delete layer.blend; // the single one from before the split
      ctx.commit();
    });
    const bind = { image: bindImage, gradient: bindGradientOptions, caret: bindCaretOptions }[layer.type] || bindWebglOptions;
    bind(el, layer, ctx);
  },
  preview: pushLayersPreview,
});

export const renderBackgroundSection = section.render;

/** `appearance()` is the half of the style the preview shows. Returns the
 *  function that pushes the layers to it. */
export function bindBackgroundSection(root, draft, scheduleSave, appearance) {
  _appearance = appearance;
  const preview = section.bind(root, draft, scheduleSave);
  // A style that already has layers shows them at once. One that has
  // none pushes the empty set only if the runtime is loaded: that clears
  // the style shown before it, and stops its animation.
  if ((draft.backgroundLayers || []).some((l) => l && l.enabled !== false) || _bgModulePromise) preview();
  return preview;
}

/** Serialize a style draft to a JSON file download (drops the id so an
 *  import always lands as a fresh style). Deep-cloned so nested layer
 *  objects (with their data-URL `src`) are captured by value. */
export function downloadStyleJson(draft) {
  const style = JSON.parse(JSON.stringify(draft));
  delete style.id;
  delete style._migrated;
  const payload = { format: "ennous-style", version: 1, style };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(draft.name || "style").replace(/[^\w.-]+/g, "-") || "style"}.ennous-style.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
