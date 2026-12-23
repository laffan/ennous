/** Starting Ratchet Mode: for how long, and whether to be urged on. */
import { button, row, switchBox } from "../ui/controls.js";
import { openDialog } from "../ui/dialog.js";

// Untimed runs until it is ended by hand — the timer's slot holds an
// "End Ratchet Mode" button instead of a countdown (editor/modes.js).
const DURATIONS = [5, 10, 15, 20, 25, 30, 45, 60];

export function openRatchetDialog(state) {
  const dialog = openDialog({
    title: "Ratchet Mode", width: 320,
    body: `<div class="ratchet-durations">${button("Untimed", { attrs: { "data-min": "" } })}${
      DURATIONS.map((m) => button(m === 60 ? "1 hour" : `${m} min`, { attrs: { "data-min": m } })).join("")}</div>${
      row({ label: "Encourage typing", for: "ratchet-encourage", control: switchBox("ratchet-encourage", state.settings.ratchetEncourageTyping) })}`,
  });
  dialog.el.addEventListener("change", (e) => state.updateSettings({ ratchetEncourageTyping: e.target.checked }));
  dialog.el.addEventListener("click", (e) => {
    const min = e.target.closest("[data-min]")?.dataset.min;
    if (min === undefined) return;
    dialog.close();
    state.startRatchet(min ? Number(min) : null);
  });
}
