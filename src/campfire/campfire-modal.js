/**
 * Campfire Cursor Options — the text's opacity away from the light, the
 * light's brightness and range, whether only the caret's line is lit,
 * and whether the lit text takes the caret's colour. Every change is
 * drawn at once on the doc behind (the page only just dims); Cancel puts
 * back what was there. While the campfire is lit it opens on its options,
 * with Apply in place of Begin and a Turn off beside them.
 */
import { row, slider, switchBox, syncSlider } from "../ui/controls.js";
import { openDialog } from "../ui/dialog.js";
import { LIMITS, readDeskCampfireOptions, isCampfireOn, campfireAvailable } from "./campfire-store.js";
import { previewCampfire, cancelCampfirePreview, beginCampfire, endCampfire } from "./campfire.js";

const SLIDERS = [
  { key: "baseOpacity", label: "Text opacity", step: 0.005, show: (v) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%` },
  { key: "brightness", label: "Brightness", step: 0.05, show: (v) => `${Math.round(v * 100)}%` },
  { key: "range", label: "Range", step: 0.5, show: (v) => `${v} ln` },
];

export function openCampfireModal(state) {
  const on = isCampfireOn(state);
  // Opens on what this desk last began.
  const draft = readDeskCampfireOptions(state.settings, state.settings?.activeDeskId);
  const available = campfireAvailable(state.settings);

  const dialog = openDialog({
    title: "Campfire Cursor",
    width: 420,
    light: true,
    onCancel: () => cancelCampfirePreview(state),
    body: `${available ? "" : `<p class="ui-help" style="margin-bottom:8px">Campfire Cursor needs a Block, Underline or Thick Line cursor. Choose one in Styles → Cursor; these options are kept until then.</p>`}
      <div style="--ui-form-label:112px">${SLIDERS.map((s) => row({
        label: s.label, className: "is-form", for: `cf-${s.key}`,
        control: slider({ id: `cf-${s.key}`, min: LIMITS[s.key][0], max: LIMITS[s.key][1], step: s.step, value: draft[s.key], text: s.show(draft[s.key]), attrs: { "data-key": s.key } }),
      })).join("")}</div>
      ${row({ label: "Light only the current line", for: "cf-line", control: switchBox("cf-line", draft.currentLine) })}
      ${row({ label: "Glow in the cursor's colour", for: "cf-match", control: switchBox("cf-match", draft.matchCursor) })}`,
    buttons: [
      ...(on ? [{ id: "off", label: "Turn off", kind: "quiet", start: true, run: () => endCampfire(state) }] : []),
      { id: "ok", label: on ? "Apply" : "Begin", kind: "primary", disabled: !available, run: () => { beginCampfire(state, draft); } },
    ],
  });
  previewCampfire(state, draft);
  dialog.el.addEventListener("input", (e) => {
    const s = SLIDERS.find((x) => x.key === e.target.dataset.key);
    if (s) {
      draft[s.key] = parseFloat(e.target.value);
      syncSlider(e.target);
      e.target.nextElementSibling.textContent = s.show(draft[s.key]);
    } else if (e.target.id === "cf-match") draft.matchCursor = e.target.checked;
    else if (e.target.id === "cf-line") draft.currentLine = e.target.checked;
    previewCampfire(state, draft);
  });
  (available ? dialog.button("ok") : dialog.el.querySelector("[data-cancel]")).focus();
}
