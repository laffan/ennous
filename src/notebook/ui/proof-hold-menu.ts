/**
 * The "Split or Grab?" menu a held finger opens on a proofread notebook
 * (see proof-hold.ts). A small pill just above the finger, so the hand
 * doesn't cover it; it reads `state.proofHoldMenu` and nothing else.
 *
 * Choosing commits on `pointerdown`, as every menu floating over a
 * surface does here (README-TECHNICAL, "Editor"): it is the one event
 * guaranteed to arrive while the button is still in the document. A
 * press anywhere else, Escape, or the canvas moving dismisses it.
 */

import type { DrawingState } from "../state";
import { h } from "./dom-helpers";
import { chooseProofHoldAction, dismissProofHoldMenu } from "../proof-hold";

/** Gap (px) between the finger and the menu's bottom edge. */
const LIFT = 56;

export function createProofHoldMenu(state: DrawingState): { el: HTMLElement; destroy(): void } {
  const mkBtn = (text: string, kind: "split" | "grab") => {
    const btn = h("button", { cls: "ui-button quiet", text, attrs: { type: "button", role: "menuitem" } });
    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      chooseProofHoldAction(state, kind);
    });
    return btn;
  };

  const splitBtn = mkBtn("Split", "split");
  const grabBtn = mkBtn("Grab", "grab");
  const root = h("div", {
    cls: "nb-hold-menu ui ui-float ui-bar",
    attrs: { role: "menu", "aria-label": "Split or grab" },
    children: [splitBtn, h("hr"), grabBtn],
  });
  root.hidden = true;

  let shownCamera: DrawingState["camera"] | null = null;

  const onOutsideDown = (e: PointerEvent) => {
    if (!state.proofHoldMenu) return;
    if (e.target instanceof Node && root.contains(e.target)) return;
    // The finger that opened the menu is still down when it appears; only
    // a fresh press dismisses.
    dismissProofHoldMenu(state);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && state.proofHoldMenu) { e.stopPropagation(); dismissProofHoldMenu(state); }
  };

  function update() {
    const m = state.proofHoldMenu;
    if (!m) {
      root.hidden = true;
      shownCamera = null;
      return;
    }
    // The canvas moving under the menu (a pan, a pinch, the scroll wheel)
    // leaves it pointing at nothing — let it go.
    if (shownCamera && shownCamera !== state.camera) { dismissProofHoldMenu(state); return; }
    const host = root.parentElement;
    if (!host) return;
    const box = host.getBoundingClientRect();
    // Anchored by its bottom centre (the transform), kept on screen.
    const x = Math.max(70, Math.min(box.width - 70, m.client.x - box.left));
    const y = Math.max(56, m.client.y - box.top - LIFT);
    root.style.left = `${x}px`;
    root.style.top = `${y}px`;
    root.hidden = false;
    shownCamera = state.camera;
  }

  state.addEventListener("change", update);
  window.addEventListener("pointerdown", onOutsideDown, true);
  window.addEventListener("keydown", onKey, true);
  update();
  return {
    el: root,
    destroy() {
      window.removeEventListener("pointerdown", onOutsideDown, true);
      window.removeEventListener("keydown", onKey, true);
      state.removeEventListener("change", update);
      root.remove();
    },
  };
}
