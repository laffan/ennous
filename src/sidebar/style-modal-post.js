/**
 * Style editor — Effects: the layers a style puts over the whole window
 * (style-layer-ui.js has the list; post-layers/registry.js the effects).
 *
 * A style's `postLayers` is an ordered array (index 0 = back) of
 * `{ id, type, enabled, blend, ...settings }`, where `type` is a
 * POST_EFFECTS id and the settings live flat on the layer, keyed by the
 * registry's ids. `postProcessingEnabled === false` switches the whole
 * stack off without discarding it.
 *
 * Live edits push a scoped preview into the modal's preview pane; the
 * runtime is `import()`ed on first use so opening the modal doesn't drag
 * the effect code in.
 */
import { POST_EFFECTS, findPostEffect, resolvePostOptions, defaultPostLayer } from "../post-layers/registry.js";
import { bindSettings, settingField, settingSlider } from "./style-form.js";
import { bindFields, blendField, layerSection, newLayerId } from "./style-layer-ui.js";

// ── runtime preview plumbing ─────────────────────────────────────────────
let _modulePromise = null;
let _runtime = null;
function loadRuntime() {
  if (!_modulePromise) {
    _modulePromise = import("../post-layers/index.js").then(m => (_runtime = m));
  }
  return _modulePromise;
}

let _previewing = false;
function pushPreview(draft, root) {
  const previewPane = root.querySelector("#style-preview-pane");
  if (!previewPane) return;
  const layers = draft.postProcessingEnabled !== false
    ? (draft.postLayers || []).filter(l => l && l.enabled !== false)
    : [];
  loadRuntime().then(m => {
    m.setScopedPreviewLock(true);
    _previewing = true;
    m.applyPostLayers({ layers, container: previewPane });
  }).catch(() => {});
}

/** Tear down any modal-scoped post preview and release the lock that
 *  kept editor-context applies at bay, then let the caller re-apply the
 *  active style so its own stack takes the window back. */
export function endPostPreview(applyActiveStyle, state) {
  if (_modulePromise) {
    if (_runtime) {
      _runtime.setScopedPreviewLock(false);
      if (_previewing) _runtime.unmountPostLayers();
    } else {
      _modulePromise.then(m => {
        m.setScopedPreviewLock(false);
        m.unmountPostLayers();
      }).catch(() => {});
    }
    _previewing = false;
  }
  if (applyActiveStyle && state) applyActiveStyle(state);
}

// ── the section ──────────────────────────────────────────────────────────

function layersOf(draft) {
  // A layer of a removed effect (Window Opacity) would show as a blank
  // row; saving the style drops it for good.
  if (!Array.isArray(draft.postLayers)) draft.postLayers = [];
  else if (draft.postLayers.some((l) => !findPostEffect(l?.type))) draft.postLayers = draft.postLayers.filter((l) => findPostEffect(l?.type));
  return draft.postLayers;
}

/** The effect's first amount is on its row; the rest open under it. */
const mainOf = (effect) => effect.settings.find((s) => s.type === "range");
const restOf = (effect) => effect.settings.filter((s) => s !== mainOf(effect));

const section = layerSection({
  id: "style-effects",
  title: "Effects",
  enabledKey: "postProcessingEnabled",
  kinds: POST_EFFECTS.map((e) => ({ type: e.id, label: e.name })),
  layersOf,
  makeLayer: (type) => defaultPostLayer(type, newLayerId()),
  describe(layer) {
    const effect = findPostEffect(layer.type);
    return { title: effect.name, main: settingSlider(mainOf(effect), resolvePostOptions(layer)[mainOf(effect).id]) };
  },
  options(layer) {
    const effect = findPostEffect(layer.type);
    const values = resolvePostOptions(layer);
    const hint = effect.hint || (effect.settings.length === 1 ? "No other settings." : "");
    return restOf(effect).map((s) => settingField(s, values[s.id])).join("") + (effect.blendable ? blendField(layer) : "")
      + (hint ? `<p class="ui-help">${hint}</p>` : "");
  },
  bindMain: (row, layer, commit) => bindSettings(row, [mainOf(findPostEffect(layer.type))], (id, v) => { layer[id] = v; commit(); }),
  bindOptions(el, layer, { commit }) {
    bindSettings(el, restOf(findPostEffect(layer.type)), (id, v) => { layer[id] = v; commit(); });
    bindFields(el, layer, commit);
  },
  preview: pushPreview,
});

export const renderPostSection = section.render;

export function bindPostSection(root, draft, scheduleSave) {
  // Preview straight away, even for a draft with no effects. The
  // background stack lives inside the editor, behind the modal, but
  // effects cover the whole window: the *active* style's would paint a
  // grayscale over the editor you came here to tune. An empty set takes
  // the scoped-preview lock and tears that stack down.
  section.bind(root, draft, scheduleSave)();
}
