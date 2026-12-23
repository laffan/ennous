/**
 * The style editor's two stacks of layers — Effects over the page and
 * Background layers behind it. Both are the same: an ordered list (index
 * 0 = back, painted first), shown front-most first, a row each, with a
 * grip to reorder, the layer's name, the one amount it is mostly about,
 * an eye and a remove button. Its name opens the rest of its settings
 * under the row. The section's title has the on/off switch for the whole
 * stack and an Add menu.
 *
 * A section is `layerSection(config)`; what differs is the config:
 *   - `id`, `title`, `listKey` / `enabledKey` (where it is on the draft)
 *   - `kinds`: `[{ type, label }]`, for Add
 *   - `layersOf(draft)` → the array, made if missing
 *   - `makeLayer(type)` → a fresh layer
 *   - `describe(layer)` → `{ title, badge?, thumb?, main? }`; `main` is
 *     the row's own control, as markup
 *   - `options(layer)` → the markup under an open row
 *   - `bindMain(row, layer, commit)`, `bindOptions(el, layer, { preview,
 *     commit, rerender })`
 *   - `preview(draft)` → push the stack to the preview pane
 */
import { escAttr, escHtml } from "./styles-panel-shared.js";
import { select, slider, switchBox } from "../ui/controls.js";
import { ICON_CLOSE, ICON_EYE, ICON_EYE_OFF, ICON_GRIP, ICON_PLUS, iconButton } from "../ui/icons.js";
import { openMenu } from "../ui/menu.js";
import { percent, selectField } from "./style-form.js";

const cap = (s) => s.replace("-", " ").replace(/^\w/, (c) => c.toUpperCase());
const BLENDS = ["normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light",
  "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"].map((b) => [b, cap(b)]);

export const newLayerId = () => `layer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

/** One blend mode for the layer (`data-layer-field`, bound by
 *  `bindFields` with everything else that is a plain field). */
export const blendField = (layer) => selectField(`style-blend-${layer.id}`, "Blend", BLENDS, layer.blend || "normal")
  .replace("<select", '<select data-layer-field="blend"');
export const blendSelect = (field, value, label) => select(null, BLENDS, value, { "data-layer-field": field, "aria-label": label });
export const fieldSwitch = (field, checked, label) => switchBox(null, checked, { "data-layer-field": field, "aria-label": label });

/** The opacity row of a layer's Light / Dark table. `opacity` is the
 *  single value from before the split and seeds both halves. */
export function opacityRow(layer) {
  const cell = (tab) => {
    const v = layer[`${tab}Opacity`] ?? layer.opacity ?? 1;
    return slider({ min: 0, max: 1, step: 0.05, value: v, text: percent(v), attrs: { "data-layer-field": `${tab}Opacity`, "aria-label": `Opacity, ${tab}` } });
  };
  return ["Opacity", cell("light"), cell("dark")];
}

/** Every `data-layer-field` control writes its value straight onto the
 *  layer; `onField(name)` hears about each. */
export function bindFields(el, layer, onField) {
  for (const input of el.querySelectorAll("[data-layer-field]")) {
    const range = input.type === "range";
    input.addEventListener(range ? "input" : "change", () => {
      layer[input.dataset.layerField] = range ? parseFloat(input.value) : input.type === "checkbox" ? input.checked : input.value;
      if (range) input.nextElementSibling.textContent = percent(parseFloat(input.value));
      onField(input.dataset.layerField);
    });
  }
}

export function layerSection(config) {
  const { id, title, enabledKey, layersOf, describe } = config;
  let openId = null; // the row whose settings show

  const rowHtml = (layer) => {
    const { title: name, badge, thumb, main = "" } = describe(layer);
    const off = layer.enabled === false;
    const isOpen = layer.id === openId;
    return `<div class="style-layer${off ? " is-off" : ""}" data-layer-id="${escAttr(layer.id)}">
      <div class="style-layer-row">
        <span class="style-layer-grip" title="Drag to reorder" aria-hidden="true">${ICON_GRIP}</span>
        <button type="button" class="style-layer-name" aria-expanded="${isOpen}">${
          thumb ? `<i style="background-image:url('${escAttr(thumb)}')"></i>` : ""}<span>${escHtml(name)}</span>${badge ? `<small class="ui-help">${escHtml(cap(badge))}</small>` : ""}</button>
        ${main}
        ${iconButton(off ? ICON_EYE_OFF : ICON_EYE, off ? "Show layer" : "Hide layer", { attrs: "data-layer-eye" })}
        ${iconButton(ICON_CLOSE, `Remove ${escAttr(name)}`, { attrs: "data-layer-remove" })}
      </div>
      ${isOpen ? `<div class="style-layer-options">${config.options(layer)}</div>` : ""}
    </div>`;
  };

  const innerHtml = (draft) => {
    const layers = layersOf(draft);
    const on = draft[enabledKey] !== false; // absent = on
    return `<h3 class="ui-label"><span>${title}</span>${iconButton(ICON_PLUS, `Add to ${title.toLowerCase()}`, { attrs: 'data-layer-add aria-haspopup="menu"' })}${
      switchBox(`${id}-on`, on, { "aria-label": title })}</h3>
      ${!on ? "" : layers.length ? `<div class="style-layer-list">${layers.slice().reverse().map(rowHtml).join("")}</div>` : `<p class="ui-help">None yet.</p>`}`;
  };

  function bind(root, draft, scheduleSave) {
    const el = root.querySelector(`#${id}`);
    const layers = () => layersOf(draft);
    const preview = () => config.preview(draft, root);
    const commit = () => { preview(); scheduleSave(); };
    const rerender = () => { el.innerHTML = innerHtml(draft); bindSection(); };
    const change = () => { rerender(); commit(); };
    const showOpen = () => el.querySelector(".style-layer-options")?.parentElement.scrollIntoView({ block: "nearest" });

    function bindSection() {
      el.querySelector(`#${id}-on`).addEventListener("change", (e) => { draft[enabledKey] = e.target.checked; change(); });
      const add = el.querySelector("[data-layer-add]");
      add.addEventListener("click", () => openMenu(add, config.kinds.map((k) => ({
        label: k.label,
        onPick: () => {
          const layer = config.makeLayer(k.type);
          layers().push(layer); // front-most
          openId = layer.id;
          draft[enabledKey] = true; // else it would land somewhere invisible
          change();
          showOpen();
        },
      })), { label: `Add to ${title.toLowerCase()}` }));

      for (const row of el.querySelectorAll(".style-layer")) {
        const layer = layers().find((l) => l.id === row.dataset.layerId);
        row.querySelector(".style-layer-name").addEventListener("click", () => { openId = openId === layer.id ? null : layer.id; rerender(); showOpen(); });
        row.querySelector("[data-layer-eye]").addEventListener("click", () => { layer.enabled = layer.enabled === false; change(); });
        row.querySelector("[data-layer-remove]").addEventListener("click", () => { layers().splice(layers().indexOf(layer), 1); change(); });
        config.bindMain?.(row.querySelector(".style-layer-row"), layer, commit);
        const options = row.querySelector(".style-layer-options");
        if (options) config.bindOptions(options, layer, { preview, commit, rerender });
      }
      bindDrag(el, layers, change);
    }
    bindSection();
    return preview;
  }

  return { render: (draft) => `<section class="style-section" id="${id}">${innerHtml(draft)}</section>`, bind };
}

/**
 * Drag to reorder. The dragged layer moves among its siblings live, so
 * the drop position is the DOM order at release, and what is seen and
 * what is saved can't disagree. The move listeners are on `document`, not
 * on the grip under a pointer capture: moving the row mid-drag re-inserts
 * it, which drops the capture, and the release would never arrive.
 */
function bindDrag(el, layers, onDrop) {
  const list = el.querySelector(".style-layer-list");
  list?.addEventListener("pointerdown", (e) => {
    const row = e.target.closest(".style-layer-grip")?.closest(".style-layer");
    if (!row || layers().length < 2) return;
    e.preventDefault();
    row.classList.add("dragging");
    let moved = false;
    const onMove = ({ clientY }) => {
      const over = [...list.children].find((r) => {
        const box = r.getBoundingClientRect();
        return r !== row && clientY >= box.top && clientY <= box.bottom;
      });
      if (!over) return;
      const box = over.getBoundingClientRect();
      const before = clientY < box.top + box.height / 2;
      if (before ? over.previousElementSibling === row : over.nextElementSibling === row) return;
      over[before ? "before" : "after"](row);
      moved = true;
    };
    const onUp = () => {
      for (const [ev, fn] of [["pointermove", onMove], ["pointerup", onUp], ["pointercancel", onUp]]) document.removeEventListener(ev, fn, true);
      row.classList.remove("dragging");
      if (!moved) return;
      // The list is front-most first; the array is back to front.
      const ids = [...list.children].map((r) => r.dataset.layerId).reverse();
      layers().sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
      onDrop();
    };
    for (const [ev, fn] of [["pointermove", onMove], ["pointerup", onUp], ["pointercancel", onUp]]) document.addEventListener(ev, fn, true);
  });
}
