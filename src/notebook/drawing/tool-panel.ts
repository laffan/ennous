/* src/notebook/drawing/tool-panel.ts
 *
 * What drawing adds to the notebook toolbar (ui/toolbar.ts): the brushes,
 * slice and erase, the lasso beside Select — both pick things up, over the
 * same region hit test — and the grip at the head of the bar.
 *
 * The grip drags the bar. Three zones light up while it does, at the top,
 * bottom and left of the canvas (tool-panel-snap.ts): let go in one and the
 * bar docks there; anywhere else and it stays where it is. A click on the
 * grip puts the bar away, leaving a pill at the edge it was nearest; a
 * click on the pill brings it back.
 */

import type { DrawingState } from "../state";
import type { DrawingLayer } from "./drawing-layer";
import type { DrawingSubTool } from "../types";
import { h } from "../ui/dom-helpers";
import { toolButton } from "../ui/tool-button";
import { icon } from "../ui/icons";
import { createBrushSlots } from "./brush-slots";
import { createSnapZones } from "./tool-panel-snap";
import { visibleInsets } from "../ui/visible-insets";
// @ts-ignore — sibling JS module
import { installSliderFill, row, slider } from "../../ui/controls.js";
// @ts-ignore — sibling JS module
import { openPopover } from "../../ui/popover.js";

interface SubToolDef {
  id: DrawingSubTool;
  iconName: string;
  label: string;
  shortcut: string;
}

const SUB_TOOLS: SubToolDef[] = [
  { id: "slice",  iconName: "slice",  label: "Slice",  shortcut: "X" },
  { id: "erase",  iconName: "erase",  label: "Erase",  shortcut: "E" },
];

export interface DrawingToolPanelHandle {
  /** What stays on screen while the bar is put away. */
  dragTab: HTMLElement;
  /** What belongs to the bar but lies outside it: the strip that hangs
   *  from it, and the snap zones. */
  flyout: HTMLElement;
  /** Recompute layout after the bar resizes / snap position changes. */
  relayout(): void;
}

export function createDrawingToolPanel(
  state: DrawingState,
  drawingLayer: DrawingLayer,
  bottomToolbar: HTMLElement,
): DrawingToolPanelHandle {
  function activateDrawingSubTool(sub: DrawingSubTool): void {
    if (state.isPanning) { state.isPanning = false; state.notify("isPanning"); }
    if (state.tool !== "pen") {
      state.tool = "pen";
      state.notify("tool");
      state.notify("drawingMode");
    }
    state.setDrawingSubTool(sub);
  }

  const slots = createBrushSlots(state, drawingLayer, bottomToolbar);
  const subToolBtns = new Map(SUB_TOOLS.map((def) => [def.id, toolButton(def, () => activateDrawingSubTool(def.id))]));
  bottomToolbar.querySelector("[data-nb-end]")!.before(h("hr"), ...slots.buttons, ...subToolBtns.values());

  const lassoBtn = toolButton({ iconName: "lasso", label: "Lasso" }, () => {
    if (state.tool === "pen" && state.drawingSubTool === "select") openLassoOptions();
    else activateDrawingSubTool("select");
  });
  const selectBtn = bottomToolbar.querySelector('[data-nb-tool="select"]');
  if (selectBtn) selectBtn.after(lassoBtn);
  else bottomToolbar.prepend(lassoBtn);

  const grip = h("button", {
    cls: "nb-grip",
    title: "Drag to move, click to put away",
    attrs: { type: "button", "aria-label": "Move toolbar" },
    children: [icon("grip", 20)],
  });
  bottomToolbar.prepend(grip);

  const dragTab = h("button", {
    cls: "notebook-tool-pill ui",
    title: "Show the toolbar",
    attrs: { type: "button", "aria-label": "Show the toolbar" },
  });
  dragTab.hidden = true;

  // ----- Snap-zone overlays (tool-panel-snap.ts) --------------------

  const snapZones = createSnapZones(state, bottomToolbar);

  // ----- Drag-to-reposition wiring + clamp --------------------------

  function clampOffset(desiredX: number, desiredY: number): { x: number; y: number } {
    const parent = bottomToolbar.parentElement;
    if (!parent) return { x: desiredX, y: desiredY };
    const parentRect = parent.getBoundingClientRect();
    const tbRect = bottomToolbar.getBoundingClientRect();
    if (tbRect.width === 0) return { x: desiredX, y: desiredY };
    // A parent with no box has no bounds to clamp against, and the
    // `minX > maxX` collapse below then answers with a midpoint that
    // never settles: `applyLayout` writes it back through
    // `setDrawingToolbarOffset`, that notifies, the notify re-runs
    // `applyLayout`, and sub-pixel drift means the next answer differs
    // again. Measured at ~700 notifies a second per canvas, each one
    // running every `change` listener the notebook has — the image
    // budget, the proof rail's whole-document walk, the shelf. A
    // notebook whose container measures zero (mid-mount, hidden, a
    // detached stack column) is exactly where that happens, and on a
    // fifty-page proof it is enough on its own to take the tab down.
    if (parentRect.width === 0 || parentRect.height === 0) return { x: desiredX, y: desiredY };
    const cur = state.drawingToolbarOffset || { x: 0, y: 0 };
    const natLeft = (tbRect.left - parentRect.left) - cur.x;
    const natRight = (tbRect.right - parentRect.left) - cur.x;
    const natTop = (tbRect.top - parentRect.top) - cur.y;
    const natBottom = (tbRect.bottom - parentRect.top) - cur.y;
    const leftBound = state.leftInset || 0;
    let minX = leftBound - natLeft;
    let maxX = parentRect.width - natRight;
    if (minX > maxX) { const m = (minX + maxX) / 2; minX = maxX = m; }
    let minY = -natTop;
    let maxY = parentRect.height - natBottom;
    if (minY > maxY) { const m = (minY + maxY) / 2; minY = maxY = m; }
    return {
      x: Math.max(minX, Math.min(maxX, desiredX)),
      y: Math.max(minY, Math.min(maxY, desiredY)),
    };
  }

  // A press on the grip that lifts within ~5 px and ~250 ms is a click,
  // and puts the bar away; anything past either is a drag.
  const CLICK_THRESHOLD_PX = 5;
  const CLICK_THRESHOLD_MS = 250;
  let dragStartClient: { x: number; y: number } | null = null;
  let dragStartOffset: { x: number; y: number } = { x: 0, y: 0 };
  let dragPointerId: number | null = null;
  let pointerDownAt = 0;
  let dragMovedPastClickThreshold = false;
  const isMinimized = () => bottomToolbar.classList.contains("notebook-toolbar-minimized");
  function setMinimized(on: boolean) {
    // Keep the state flag in lockstep with the DOM, bypassing
    // `setDrawingToolbarMinimized`'s tool side-effects (which would flip
    // the user out of the pen). The notify still has to fire: the strip
    // that hangs from the bar is outside it, and reads the flag off this.
    state.drawingToolbarMinimized = on;
    applyMinimizedFromState();
    state.notify("drawingToolbarMinimized");
  }
  /** Bring the DOM up to `state.drawingToolbarMinimized` — at setup, for a
   *  flag set before the toolbar mounted (a gutter promotion), and on the
   *  matching notify. */
  function applyMinimizedFromState() {
    const min = !!state.drawingToolbarMinimized;
    if (min === isMinimized()) return;
    // Before the class goes on: hidden, the bar has no box to read.
    if (min) captureMinimizedAnchor();
    bottomToolbar.classList.toggle("notebook-toolbar-minimized", min);
    dragTab.hidden = !min;
    applyLayout();
  }
  dragTab.addEventListener("click", () => setMinimized(false));
  /** Lazily promote a snapped position to "custom" only once a real
   *  drag is underway. The previous implementation promoted on every
   *  pointerdown, which silently flipped a left-docked bar to
   *  custom-horizontal *before* the click handler could read it — so a
   *  click-to-minimize on the left bar ended up using the wrong axis. */
  function promoteToCustomForDrag() {
    const parent = bottomToolbar.parentElement;
    if (!parent || state.drawingToolbarPosition === "custom") return;
    const parentRect = parent.getBoundingClientRect();
    const tbRect = bottomToolbar.getBoundingClientRect();
    const sc = {
      x: tbRect.left + tbRect.width / 2 - parentRect.left,
      y: tbRect.top + tbRect.height / 2 - parentRect.top,
    };
    state.drawingToolbarPosition = "custom";
    state.notify("drawingToolbarPosition");
    state.notify("drawingToolbarVertical");
    queueMicrotask(() => {
      const pr = parent.getBoundingClientRect();
      const tr = bottomToolbar.getBoundingClientRect();
      const cur = state.drawingToolbarOffset || { x: 0, y: 0 };
      const natCx = (tr.left + tr.width / 2 - pr.left) - cur.x;
      const natCy = (tr.top + tr.height / 2 - pr.top) - cur.y;
      const desired = clampOffset(sc.x - natCx, sc.y - natCy);
      state.setDrawingToolbarOffset(desired.x, desired.y);
      dragStartOffset = { ...state.drawingToolbarOffset };
    });
  }

  function onDragPointerDown(e: PointerEvent) {
    if (e.button !== undefined && e.button !== 0) return;
    dragPointerId = e.pointerId;
    dragStartClient = { x: e.clientX, y: e.clientY };
    pointerDownAt = performance.now();
    dragMovedPastClickThreshold = false;
    dragStartOffset = { ...state.drawingToolbarOffset };
    try { grip.setPointerCapture(e.pointerId); } catch { /* noop */ }
    grip.classList.add("is-dragging");
    e.preventDefault();
  }
  function onDragPointerMove(e: PointerEvent) {
    if (dragStartClient === null || e.pointerId !== dragPointerId) return;
    const dx = e.clientX - dragStartClient.x;
    const dy = e.clientY - dragStartClient.y;
    if (!dragMovedPastClickThreshold &&
        (Math.abs(dx) > CLICK_THRESHOLD_PX || Math.abs(dy) > CLICK_THRESHOLD_PX)) {
      dragMovedPastClickThreshold = true;
      // Now that we know this is a drag (not a click), promote a snapped
      // position to custom so the drag delta paints live. Re-read
      // dragStartOffset since promote may schedule an update.
      promoteToCustomForDrag();
      dragStartOffset = { ...state.drawingToolbarOffset };
      snapZones.show(true);
    }
    if (!dragMovedPastClickThreshold) return;
    const clamped = clampOffset(dragStartOffset.x + dx, dragStartOffset.y + dy);
    state.setDrawingToolbarOffset(clamped.x, clamped.y);
    snapZones.highlight(snapZones.hitTest(e.clientX, e.clientY));
  }
  function onDragPointerUp(e: PointerEvent) {
    if (dragStartClient === null || e.pointerId !== dragPointerId) return;
    try { grip.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    if (!dragMovedPastClickThreshold && performance.now() - pointerDownAt < CLICK_THRESHOLD_MS) {
      setMinimized(true);
    } else {
      const zone = snapZones.hitTest(e.clientX, e.clientY);
      if (zone && dragMovedPastClickThreshold) state.setDrawingToolbarPosition(zone);
    }
    dragStartClient = null;
    dragPointerId = null;
    grip.classList.remove("is-dragging");
    snapZones.show(false);
  }
  grip.addEventListener("pointerdown", onDragPointerDown);
  grip.addEventListener("pointermove", onDragPointerMove);
  grip.addEventListener("pointerup", onDragPointerUp);
  grip.addEventListener("pointercancel", onDragPointerUp);
  // A key press reaches the grip as a click with no pointer behind it.
  grip.addEventListener("click", (e) => { if (e.detail === 0) setMinimized(true); });

  // ----- Lasso options ----------------------------------------------

  let lassoPopover: { close(): void } | null = null;
  function openLassoOptions(): void {
    const seconds = (ms: number) => `${+(ms / 1000).toFixed(2)}s`;
    const el = document.createElement("div");
    el.innerHTML = `<h4 class="ui-label">Lasso</h4>${row({
      label: "Hold for",
      control: slider({ id: "nb-lasso-hold", min: 500, max: 2000, step: 50, value: state.lassoHoldMs, text: seconds(state.lassoHoldMs) }),
      help: "How long to hold still while drawing before it becomes a lasso.",
      for: "nb-lasso-hold",
      className: "is-form",
    })}`;
    installSliderFill(el);
    el.querySelector("input")!.addEventListener("input", (e) => {
      const input = e.target as HTMLInputElement;
      state.setLassoHoldMs(+input.value);
      input.nextElementSibling!.textContent = seconds(+input.value);
    });
    lassoPopover = openPopover(lassoBtn, el, {
      align: "center", label: "Lasso", className: "nb-popover",
      beside: state.drawingToolbarVertical ? bottomToolbar : undefined,
      onClose: () => { lassoPopover = null; },
    });
  }

  // ----- Active-state classes + layout ------------------------------

  function updateActiveClasses(): void {
    const active = (sub: DrawingSubTool) => String(state.tool === "pen" && state.drawingSubTool === sub);
    lassoBtn.setAttribute("aria-pressed", active("select"));
    for (const [id, btn] of subToolBtns) btn.setAttribute("aria-pressed", active(id));
  }

  function applyActiveSlot(): void {
    const slot = state.brushSlots[state.activeBrushSlot];
    // `blend` is resolved here, not in the drawing layer: an untouched
    // slot inherits the notebook's answer, and only DrawingState knows
    // whether this canvas is a proof.
    if (slot) drawingLayer.applySlot({ ...slot, blend: state.resolveSlotBlend(slot) });
  }

  /** The bar put away is a pill, this far in from whichever edge the bar
   *  was nearest, so one docked at the bottom goes *to* the bottom. Which
   *  edge is read as it goes, while the bar still has a box. */
  const PILL_THICKNESS = 14;
  const MINIMIZED_EDGE_OFFSET = 15;
  /** Inside a pane — whose edges are interior chrome, not the screen's —
   *  and against the bottom edge (where the safe tokens already model
   *  the reserved iPadOS band) the pill parks much tighter. */
  const MINIMIZED_EDGE_OFFSET_TIGHT = 6;
  const MINIMIZED_HANDLE_LENGTH_HORIZONTAL = 220;
  const MINIMIZED_HANDLE_LENGTH_VERTICAL = 220;

  type MinimizedEdge = "top" | "bottom" | "left" | "right";
  let minimizedEdge: MinimizedEdge = "top";
  let minimizedAxisCenter = 0; // X (horizontal bar) or Y (vertical bar) in parent coords

  function captureMinimizedAnchor(): void {
    const parent = bottomToolbar.parentElement;
    if (!parent) return;
    const parentRect = parent.getBoundingClientRect();
    const tbRect = bottomToolbar.getBoundingClientRect();
    const vertical = state.drawingToolbarVertical;
    // A programmatic minimize (gutter promote, Desktop-pane mount) can
    // land before the bar has ever been laid out — its rect reads 0×0,
    // and the captured centre would park the pill in the corner. Fall
    // back to the parent's own centre, which is where a snapped bar
    // would have sat anyway.
    if (!tbRect.width && !tbRect.height) {
      minimizedEdge = vertical ? "left"
        : state.drawingToolbarPosition === "bottom" ? "bottom" : "top";
      minimizedAxisCenter = vertical ? parentRect.height / 2 : parentRect.width / 2;
      return;
    }
    if (vertical) {
      // Vertical bar: snap to left or right edge based on which side of
      // the parent its centre falls in.
      const cx = tbRect.left + tbRect.width / 2 - parentRect.left;
      minimizedEdge = cx < parentRect.width / 2 ? "left" : "right";
      minimizedAxisCenter = tbRect.top + tbRect.height / 2 - parentRect.top;
    } else {
      const cy = tbRect.top + tbRect.height / 2 - parentRect.top;
      minimizedEdge = cy < parentRect.height / 2 ? "top" : "bottom";
      minimizedAxisCenter = tbRect.left + tbRect.width / 2 - parentRect.left;
    }
  }

  function placeMinimizedDragTab(parent: HTMLElement): void {
    const parentRect = parent.getBoundingClientRect();
    const vertical = state.drawingToolbarVertical;
    dragTab.style.left = "auto";
    dragTab.style.right = "auto";
    dragTab.style.top = "auto";
    dragTab.style.bottom = "auto";
    dragTab.style.transform = "none";
    const paneEdgeOff = MINIMIZED_EDGE_OFFSET_TIGHT;
    if (vertical) {
      const handleH = Math.min(MINIMIZED_HANDLE_LENGTH_VERTICAL, parentRect.height);
      // Clamp within the parent so a pane resized after minimizing
      // can't strand the pill half outside its bounds.
      const maxTop = Math.max(0, parentRect.height - handleH);
      dragTab.style.top = `${Math.min(Math.max(0, minimizedAxisCenter - handleH / 2), maxTop)}px`;
      dragTab.style.width = `${PILL_THICKNESS}px`;
      dragTab.style.height = `${handleH}px`;
      const edgeOff = state.paneHosted ? paneEdgeOff : MINIMIZED_EDGE_OFFSET;
      // Park at the visible canvas edge — clear of the sidebar, docks
      // and shelf as they are on screen (visible-insets.ts) — instead
      // of springing to the window edge and hiding under them.
      const ins = visibleInsets(state, parent);
      if (minimizedEdge === "right") {
        dragTab.style.right = `${edgeOff + ins.right}px`;
      } else {
        dragTab.style.left = `${edgeOff + ins.left}px`;
      }
    } else {
      const handleW = Math.min(MINIMIZED_HANDLE_LENGTH_HORIZONTAL, parentRect.width);
      const maxLeft = Math.max(0, parentRect.width - handleW);
      // The pill centres where the bar would — on the visible canvas,
      // plus a dragged bar's offset (toolbar.ts) — measured now rather
      // than when it was minimized, so it shifts with the sidebar as the
      // full bar does instead of staying where it was left.
      const ins = visibleInsets(state, parent);
      const usableW = Math.max(0, parentRect.width - ins.left - ins.right);
      const dx = state.drawingToolbarPosition === "custom" ? (state.drawingToolbarOffset?.x || 0) : 0;
      const axisCenter = parentRect.width && usableW ? ins.left + usableW / 2 + dx : minimizedAxisCenter;
      dragTab.style.left = `${Math.min(Math.max(0, axisCenter - handleW / 2), maxLeft)}px`;
      dragTab.style.width = `${handleW}px`;
      dragTab.style.height = `${PILL_THICKNESS}px`;
      if (state.paneHosted) {
        // Pane edges are interior — park the pill tight against them.
        if (minimizedEdge === "bottom") dragTab.style.bottom = `${paneEdgeOff}px`;
        else dragTab.style.top = `${paneEdgeOff}px`;
      } else if (minimizedEdge === "bottom") {
        // The safe tokens already model the reserved iPadOS bands (and
        // resolve to 0 off iPad), so past them the pill only needs a
        // whisker of its own margin.
        dragTab.style.bottom = `calc(max(env(safe-area-inset-bottom, 0px), var(--ipad-safe-bottom, 0px)) + ${MINIMIZED_EDGE_OFFSET_TIGHT}px)`;
      } else {
        dragTab.style.top = `calc(max(env(safe-area-inset-top, 0px), var(--ipad-safe-top, 0px)) + ${MINIMIZED_EDGE_OFFSET}px)`;
      }
    }
  }

  function applyLayout(): void {
    const parent = bottomToolbar.parentElement;
    if (!parent) return;
    if (isMinimized()) {
      dragTab.classList.toggle("is-vertical", state.drawingToolbarVertical);
      placeMinimizedDragTab(parent);
      return;
    }
    requestAnimationFrame(() => {
      const cur = state.drawingToolbarOffset || { x: 0, y: 0 };
      const c = clampOffset(cur.x, cur.y);
      if (c.x !== cur.x || c.y !== cur.y) state.setDrawingToolbarOffset(c.x, c.y);
    });
  }

  state.addEventListener("change", ((e: CustomEvent) => {
    const keys: string[] = (e.detail && e.detail.keys) || [];
    if (keys.includes("theme") || keys.includes("drawingMode") ||
        keys.includes("tool") || keys.includes("drawingSubTool")) {
      applyActiveSlot();
      drawingLayer.setTool(state.drawingSubTool);
    }
    if (keys.includes("activeBrushSlot") || keys.includes("brushSlots")) {
      applyActiveSlot();
    }
    if (lassoPopover && !(state.tool === "pen" && state.drawingSubTool === "select" && !state.drawingToolbarMinimized)) lassoPopover.close();
    if (keys.includes("drawingToolbarMinimized")) applyMinimizedFromState();
    updateActiveClasses();
    applyLayout();
  }) as EventListener);

  updateActiveClasses();
  applyMinimizedFromState();
  applyLayout();
  applyActiveSlot();
  drawingLayer.setTool(state.drawingSubTool);

  const flyout = h("div", { children: [slots.miniPalette, ...snapZones.elements] });
  return { dragTab, flyout, relayout: applyLayout };
}
