/**
 * The grab's control bar, fixed at the top centre of the canvas.
 *
 * A grab is the one canvas gesture that spans two pointer interactions
 * with a live buffer in between, so it needs somewhere permanent to say
 * what stage it is in and how to get out. Canvas chrome couldn't do that
 * job: it would scroll away the moment the user panned to find a landing
 * spot, which is exactly what the place stage asks them to do.
 *
 * The bar reads `state.grab` and nothing else, so it stays correct
 * through undo and redo — those restore the session along with the
 * shapes (see undo-manager.ts).
 */

import type { DrawingState } from "../state";
import { h } from "./dom-helpers";
import { applyGrab, cancelGrab } from "../state-splits";

export function createGrabPopup(state: DrawingState): HTMLElement {
  const label = h("span", { cls: "nb-notice-text" });
  const applyBtn = h("button", { cls: "ui-button primary", text: "Apply grab", attrs: { type: "button" }, onClick: () => applyGrab(state) });
  const cancelBtn = h("button", { cls: "ui-button quiet", text: "Cancel", attrs: { type: "button" }, onClick: () => cancelGrab(state) });
  const root = h("div", { cls: "nb-notice nb-grab-bar ui ui-float ui-bar", attrs: { role: "status" }, children: [label, applyBtn, cancelBtn] });

  function update() {
    const g = state.grab;
    // Hidden while the band is actively being swept — the pill would
    // otherwise flicker in under the cursor on every drag.
    const visible = !!g && !state.grabBandDrag;
    root.hidden = !visible;
    if (!visible || !g) return;
    if (g.stage === "band") {
      label.textContent = "Adjust the grab, then apply";
      applyBtn.hidden = false;
    } else {
      label.textContent = `Click to place ${g.buffer.length} item${g.buffer.length === 1 ? "" : "s"}`;
      applyBtn.hidden = true;
    }
  }

  state.addEventListener("change", update);
  update();
  return root;
}
