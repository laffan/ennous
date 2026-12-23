/* src/notebook/ui/bg-settings-fixed-button.ts
 *
 * Fixed canvas-surface chrome — bottom-right corner of the notebook
 * container, just inboard of the shelf. A row of three pieces, right
 * to left:
 *
 *   [rotation °] [rotate toggle] [page rail toggle] [background settings]
 *
 * - Background settings opens the pattern / spacing / opacity popover
 *   (`bg-settings-popup.ts`).
 * - The rotate toggle (icon-only) flips `state.canvasRotationEnabled`
 *   — the two-finger canvas-rotation gesture opt-in.
 * - The rotation readout shows the camera's current rotation in
 *   degrees while the option is on; tapping it snaps the rotation
 *   back to 0. Hidden while the option is off (rotation is forced to
 *   0 there anyway).
 * - The page rail toggle shows / hides a proofread notebook's page
 *   rail (`proof-thumbnails.ts`). Only rendered on a proof — nothing
 *   else has a rail — and it sits here because the rail's own foot
 *   already clears this row, so the control is beside the thing it
 *   controls.
 *
 * This row replaced the bottom toolbar's end-cap so the surface
 * controls are always reachable wherever the toolbar happens to sit.
 */

import type { DrawingState } from "../state";
import { h } from "./dom-helpers";
// @ts-ignore — sibling JS module
import { applyTooltip } from "../../tooltips.js";
import { toolButton } from "./tool-button";
import { emitNotebookBgChange, openBgSettings } from "./bg-settings-popup";

export function createBgSettingsFixedButton(state: DrawingState): HTMLElement {
  // --- rotation readout (leftmost) ---------------------------------
  const rotationReadout = h("button", {
    cls: "ui-button quiet",
    title: "Reset rotation",
    attrs: { type: "button" },
    onClick: (e) => {
      e.stopPropagation();
      if ((state.camera.rotation || 0) === 0) return;
      state.camera = { ...state.camera, rotation: 0 };
      state.notify("camera");
    },
  });

  // --- rotate toggle ------------------------------------------------
  const rotateBtn = toolButton({ iconName: "rotate", label: "Rotate canvas with two-finger pan/zoom" }, () => {
    state.setCanvasRotationEnabled(!state.canvasRotationEnabled);
    // Persist per-notebook alongside the other bg-surface fields.
    emitNotebookBgChange(state);
  });

  // --- page rail toggle (proofread notebooks only) ------------------
  // The rail is an app-wide reading preference, so it rides settings
  // rather than the notebook's own bg-surface fields. Sibling windows
  // pick it up through the ordinary settings broadcast; this canvas
  // repaints off the `interaction` pulse below, which is repaint-only
  // and so can't mark the notebook dirty.
  const railBtn = toolButton({ iconName: "page-rail", label: "Show page rail" }, () => {
    ennousApp()?.updateSettings?.({ notebookProofRailVisible: !railVisible() });
    state.notify("interaction");
    refreshRail();
  });

  // --- background settings (rightmost, the corner anchor) -----------
  const button = toolButton({ iconName: "grid", label: "Background" }, () => openBgSettings(state, button));

  // phone.css hides the row while the shelf is open over the canvas.
  const wrap = h("div", { cls: "notebook-corner-controls ui ui-float ui-bar", children: [rotationReadout, rotateBtn, railBtn, button] });

  function ennousApp() {
    return (window as unknown as {
      __ennousState__?: {
        settings?: { notebookProofRailVisible?: boolean };
        updateSettings?: (p: Record<string, unknown>) => void;
      };
    }).__ennousState__;
  }

  function railVisible(): boolean {
    return ennousApp()?.settings?.notebookProofRailVisible !== false;
  }

  /** The toggle is only on a proof. Runs on every notify, so it writes
   *  only what changed. */
  let _lastRailKey = "";
  function refreshRail(): void {
    const isProof = !!state.proof;
    const on = railVisible();
    const key = `${isProof}:${on}`;
    if (key === _lastRailKey) return;
    _lastRailKey = key;
    railBtn.hidden = !isProof;
    railBtn.setAttribute("aria-pressed", String(on));
    applyTooltip(railBtn, on ? "Hide page rail" : "Show page rail");
  }

  /** Camera rotation, normalized to (-180, 180] whole degrees. The
   *  gesture accumulates rotation across twists, so the raw radians
   *  can wind past ±π. */
  function rotationDegrees(): number {
    const rot = state.camera.rotation || 0;
    let deg = Math.round((rot * 180) / Math.PI) % 360;
    if (deg > 180) deg -= 360;
    if (deg <= -180) deg += 360;
    return deg;
  }

  // Runs on every camera notify (~per pan frame), so skip the DOM work
  // unless the visible state actually changed.
  let _lastKey = "";
  function refreshRotation(): void {
    const enabled = state.canvasRotationEnabled;
    const deg = enabled ? rotationDegrees() : 0;
    const key = `${enabled}:${deg}`;
    if (key === _lastKey) return;
    _lastKey = key;
    rotationReadout.hidden = !enabled;
    rotationReadout.textContent = `${deg}°`;
    rotateBtn.setAttribute("aria-pressed", String(enabled));
  }

  // Gap mirrors the minimap's SHELF_GAP_PX so the spacing between the
  // shelf edge, button, and minimap reads evenly.
  const SHELF_GAP = 10;

  function applyRightInset() {
    // state.rightInset already measures the shelf's left edge against
    // the container's right edge — so when a right-docked pane shifts
    // the shelf left, this picks up the extended distance and the
    // row stays just inboard of the shelf without double counting.
    const ri = state.rightInset || 0;
    // The window's safe-area band is the window form's business; a
    // pane's edges are interior (see `shelf-panel.ts#applyPlacement`).
    const safeRight = state.paneHosted ? "0px" : "env(safe-area-inset-right)";
    const container = wrap.parentElement;
    const minimap = container ? container.querySelector(".notebook-minimap") : null;
    if (minimap && container) {
      // Minimap is visible: sit 10px inboard of the shelf edge (same as
      // the minimap) and stack directly above the minimap with a 10px gap.
      wrap.style.right = `calc(${safeRight} + ${ri + SHELF_GAP}px)`;
      const mmRect = minimap.getBoundingClientRect();
      const cRect = container.getBoundingClientRect();
      wrap.style.bottom = `${Math.round(cRect.bottom - mmRect.top + SHELF_GAP)}px`;
    } else {
      // No minimap: park in the bottom-right corner just inboard of the
      // shelf, centres level with the sidebar footer buttons.
      wrap.style.right = `calc(${safeRight} + ${ri + 16}px)`;
      wrap.style.bottom = "";
    }
  }

  // Single listener — theme, inset, rotation state, and live camera
  // rotation all funnel through the state change event.
  state.addEventListener("change", ((e: CustomEvent) => {
    const keys: string[] = (e.detail && e.detail.keys) || [];
    if (keys.includes("theme")) {
      applyRightInset();
    }
    if (keys.includes("canvasRotationEnabled") || keys.includes("camera")) {
      refreshRotation();
    }
    // A notebook only becomes a proof when its envelope lands, and the
    // rail toggle rides a setting no canvas key names — so this one is
    // re-derived on every notify and guarded by its own key instead.
    refreshRail();
  }) as EventListener);

  window.addEventListener("resize", applyRightInset);
  // Minimap mount / unmount restacks the row above (or away from) it.
  // Self-removing once the row is detached so stale rows don't pile
  // up listeners across notebook re-mounts.
  const onMinimapChange = () => {
    if (!wrap.isConnected) {
      document.removeEventListener("notebook-minimap-changed", onMinimapChange);
      return;
    }
    applyRightInset();
  };
  document.addEventListener("notebook-minimap-changed", onMinimapChange);

  refreshRail();
  refreshRotation();
  applyRightInset();
  // Re-run once mounted: at construction the row isn't in the DOM yet, so
  // it can't see a minimap that was already mounted (e.g. minimap-on-by-
  // default). A deferred pass picks it up and stacks correctly.
  requestAnimationFrame(applyRightInset);

  return wrap;
}
