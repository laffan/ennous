/**
 * The Edge Lights modal — shape (Polar, Scuba, Thrum, Thrum Dark), fill
 * (Colors, a Blur of what the shape lies over, or an Animation of
 * particles), colour, saturation, opacity (the blur's strength),
 * depth and speed, then Begin or Cancel, with the
 * saved presets in a rail on the left (edge-lights-presets.js). Custom's
 * colours are a row of two to six wells, shown while Custom is chosen.
 * Every change is drawn at once on the overlay behind it (the backdrop is
 * kept light so it can be seen); Cancel puts back what was there before. While the lights are on it opens on their
 * options, with Apply in place of Begin and a Turn off beside them.
 */
import { button, row, select, slider, syncSlider } from "../ui/controls.js";
import { openDialog } from "../ui/dialog.js";
import { installColorPickers } from "../ui/color-picker.js";
import {
  KINDS, FILLS, ANIMATIONS, PALETTES, LIMITS, MIN_COLORS, MAX_COLORS,
  readDeskOptions, paletteColors, nextCustomColor, isEdgeLightsOn,
} from "./edge-lights-store.js";
import {
  previewEdgeLights, cancelEdgeLightsPreview, beginEdgeLights, endEdgeLights,
} from "./edge-lights.js";
import { mountPresetRail } from "./edge-lights-presets.js";

const SLIDERS = [
  { key: "saturation", label: "Saturation", step: 0.01 },
  { key: "opacity", label: "Opacity", step: 0.01 },
  { key: "depth", label: "Depth", step: 0.01 },
  { key: "speed", label: "Speed", step: 0.01 },
];

const pct = (v) => `${Math.round(v * 100)}%`;

const names = (list) => list.map((x) => [x.id, x.name]);
const gradient = (colors) => `linear-gradient(135deg, ${colors.join(", ")})`;
const setSlider = (input, value, text) => {
  input.value = String(value);
  syncSlider(input);
  input.nextElementSibling.textContent = text;
};

/** The custom palette's wells, with + and − to add or drop a colour. */
function customRowHtml(colors) {
  return `${colors.map((c, i) => `<input type="color" class="ui-swatch" data-index="${i}" value="${c}" aria-label="Colour ${i + 1}" />`).join("")}
    ${button("−", { attrs: { "data-step": -1, "aria-label": "Remove the last colour", disabled: colors.length <= MIN_COLORS } })}
    ${button("+", { attrs: { "data-step": 1, "aria-label": "Add a colour", disabled: colors.length >= MAX_COLORS } })}`;
}

export function openEdgeLightsModal(state) {
  const on = isEdgeLightsOn(state);
  // Opens on what this desk last began (the lights in use, while on).
  const draft = readDeskOptions(state.settings, state.settings?.activeDeskId);
  const form = (label, id, control, attrs) => row({ label, for: id, control, className: "is-form", attrs });

  const dialog = openDialog({
    title: "Edge Lights",
    className: "edge-lights-modal",
    width: 620,
    light: true,
    onCancel: () => cancelEdgeLightsPreview(state),
    onClose: () => disposePickers(),
    body: `
      <div class="el-rail"></div>
      <div class="el-form">
        ${form("Shape", "el-kind", select("el-kind", names(KINDS), draft.kind))}
        ${form("Fill", "el-fill", select("el-fill", names(FILLS), draft.fill))}
        ${form("Animation", "el-animation", select("el-animation", names(ANIMATIONS), draft.animation), { "data-for": "animation" })}
        ${form("Flake size", "el-size", slider({ id: "el-size", min: LIMITS.flakeSize[0], max: LIMITS.flakeSize[1], step: 0.05, value: 1 }), { "data-for": "animation" })}
        <div class="el-palettes" role="group" aria-label="Colour">
          ${PALETTES.map((p) => `<button type="button" data-palette="${p.id}"><i ${p.colors ? `style="background:${gradient(p.colors)}"` : ""}></i>${p.name}</button>`).join("")}
        </div>
        <div class="el-custom-row" hidden></div>
        ${SLIDERS.map((s) => form(s.label, `el-${s.key}`, slider({ id: `el-${s.key}`, min: LIMITS[s.key][0], max: LIMITS[s.key][1], step: s.step, value: draft[s.key], attrs: { "data-key": s.key } }), { "data-row": s.key })).join("")}
      </div>`,
    buttons: [
      ...(on ? [{ id: "off", label: "Turn off", kind: "quiet", start: true, run: () => endEdgeLights(state) }] : []),
      { id: "ok", label: on ? "Apply" : "Begin", kind: "primary", run: () => { void beginEdgeLights(state, draft); } },
    ],
  });
  const modal = dialog.el;
  const disposePickers = installColorPickers(modal);

  const refreshRail = mountPresetRail(modal.querySelector(".el-rail"), state, {
    getDraft: () => draft,
    // A preset replaces every setting; Object.assign keeps `draft` the
    // one object the closures here hold.
    onPick: (options) => {
      Object.assign(draft, options);
      renderCustomRow();
      sync();
    },
  });

  const kind = modal.querySelector("#el-kind");
  const fill = modal.querySelector("#el-fill");
  const animation = modal.querySelector("#el-animation");
  const size = modal.querySelector("#el-size");
  const palettes = modal.querySelector(".el-palettes");
  const customRow = modal.querySelector(".el-custom-row");
  // Snow's flakes and Hyperspace's rays keep a size each.
  const sizeKey = () => (draft.animation === "snow" ? "flakeSize" : "raySize");
  const renderCustomRow = () => { customRow.innerHTML = customRowHtml(draft.customColors); };
  renderCustomRow();

  const sync = () => {
    kind.value = draft.kind;
    fill.value = draft.fill;
    animation.value = draft.animation;
    modal.querySelectorAll("[data-for]").forEach((r) => { r.hidden = r.dataset.for !== draft.fill; });
    modal.querySelector('label[for="el-size"]').textContent = draft.animation === "snow" ? "Flake size" : "Ray size";
    setSlider(size, draft[sizeKey()], `${draft[sizeKey()].toFixed(1)}×`);
    // A blur has no colour: the palette goes, and opacity is how
    // strongly it blurs what is under it.
    const blurring = draft.fill === "blur";
    palettes.hidden = blurring;
    modal.querySelector('[data-row="saturation"]').hidden = blurring;
    modal.querySelector('label[for="el-opacity"]').textContent = blurring ? "Strength" : "Opacity";
    for (const b of palettes.children) b.setAttribute("aria-pressed", String(b.dataset.palette === draft.palette));
    palettes.querySelector('[data-palette="custom"] i').style.background = gradient(paletteColors({ ...draft, palette: "custom" }));
    customRow.hidden = blurring || draft.palette !== "custom";
    for (const s of SLIDERS) setSlider(modal.querySelector(`#el-${s.key}`), draft[s.key], pct(draft[s.key]));
    refreshRail?.();
    void previewEdgeLights(draft);
  };
  sync();

  palettes.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    draft.palette = b.dataset.palette;
    sync();
  });
  for (const [el, key] of [[kind, "kind"], [fill, "fill"], [animation, "animation"]]) {
    el.addEventListener("change", () => { draft[key] = el.value; sync(); });
  }
  size.addEventListener("input", () => { draft[sizeKey()] = parseFloat(size.value); sync(); });
  modal.querySelectorAll("input[data-key]").forEach((input) => {
    input.addEventListener("input", () => { draft[input.dataset.key] = parseFloat(input.value); sync(); });
  });
  // Delegated: the wells are rebuilt whenever a colour is added or dropped.
  customRow.addEventListener("input", (e) => {
    const well = e.target.closest?.('input[type="color"]');
    if (!well || !/^#[0-9a-f]{6}$/i.test(well.value)) return;
    draft.customColors = draft.customColors.map((c, i) => (i === +well.dataset.index ? well.value.toLowerCase() : c));
    sync();
  });
  customRow.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-step]");
    if (!btn) return;
    const list = draft.customColors;
    draft.customColors = +btn.dataset.step > 0
      ? [...list, nextCustomColor(list)].slice(0, MAX_COLORS)
      : list.slice(0, Math.max(MIN_COLORS, list.length - 1));
    renderCustomRow();
    sync();
  });
  dialog.button("ok").focus();
}
