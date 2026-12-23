import type { DrawingState } from "../state";
import { h } from "./dom-helpers";

/** Says what dragging does while a drag area is being reordered, and has the
 *  way out — as do Escape and the toolbar's own Arrange. */
export function createReorderBanner(state: DrawingState): HTMLElement {
  const label = h("span", { cls: "nb-notice-text" });
  const done = h("button", { cls: "ui-button", text: "Done", attrs: { type: "button" }, onClick: () => state.exitReorderMode() });
  const container = h("div", { cls: "nb-notice ui ui-float ui-bar", attrs: { role: "status" }, children: [label, done] });

  function update() {
    container.hidden = !state.reorderDragAreaId;
    label.textContent = state.reorderMode === "ripple"
      ? "Drop one thing on another to put it there"
      : "Drop one thing on another to swap them";
  }

  state.addEventListener("change", update);
  update();
  return container;
}
