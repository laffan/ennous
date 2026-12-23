/**
 * The versions of what is open: its snapshots on the left, the one under
 * the pointer (or picked) as it was on the right, and at the foot what can
 * be done with the picked one. The list and preview are versions-panel.js.
 */

import { openDialog } from "../ui/dialog.js";
import { cleanupVersionsPanel, createVersionsPanel, getActiveFileName, newFileFromSnapshot, restoreSnapshot } from "./versions-panel.js";

let open = null;

export function openVersionsModal(state) {
  if (open) { closeVersionsModal(); return; }
  let picked = null;
  const act = (run) => () => {
    const snap = picked;
    open?.close();
    void run(snap, state);
  };
  const d = openDialog({
    title: `Versions of “${getActiveFileName(state) || "Untitled"}”`,
    width: 1100, tall: true, className: "versions", cancelLabel: "Close",
    body: `<div class="ui-panes"><div class="versions-side"></div><div class="versions-preview"></div></div>`,
    buttons: [
      { id: "new", label: "New file from this", disabled: true, run: act(newFileFromSnapshot) },
      { id: "restore", label: "Restore", kind: "primary", disabled: true, run: act(restoreSnapshot) },
    ],
    onClose: () => { cleanupVersionsPanel(); open = null; },
  });
  open = d;
  createVersionsPanel(d.el.querySelector(".versions-side"), state, {
    keysFrom: d.el,
    previewHost: d.el.querySelector(".versions-preview"),
    onPick: (snap) => {
      picked = snap;
      d.button("new").disabled = d.button("restore").disabled = !snap;
    },
  });
}

export function closeVersionsModal() {
  open?.close();
}
