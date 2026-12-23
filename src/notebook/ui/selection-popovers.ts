/**
 * What the selection toolbar's buttons open (selection-toolbar.ts): text
 * size, alignment, and how a drag area arranges what is in it. The colours
 * are in selection-colors-menu.ts.
 */
import type { DrawingState } from "../state";
import { h } from "./dom-helpers";
import { toolButton } from "./tool-button";
// @ts-ignore — sibling JS module
import { button, installSliderFill, row, segmented, slider } from "../../ui/controls.js";

export interface SelectionPopover {
  el: HTMLElement;
  className?: string;
  /** Bring it up to date; called on every change while it is open. */
  sync?: () => void;
}

export function alignPopover(state: DrawingState): SelectionPopover {
  const items: [string, string, () => void][] = [
    ["align-left", "Align left", () => state.alignSelected("left")],
    ["align-right", "Align right", () => state.alignSelected("right")],
    ["align-top", "Align top", () => state.alignSelected("top")],
    ["align-bottom", "Align bottom", () => state.alignSelected("bottom")],
    ["align-vertical-spacing", "Distribute vertically", () => state.distributeSelected("vertical")],
    ["align-horizontal-spacing", "Distribute horizontally", () => state.distributeSelected("horizontal")],
  ];
  return { el: h("div", { cls: "nb-align", children: items.map(([iconName, label, run]) => toolButton({ iconName, label }, run)) }), className: "nb-fit" };
}

export function sizePopover(state: DrawingState): SelectionPopover {
  const text = state.shapes.find((s) => state.selectedIds.has(s.id) && s.type === "text") as { fontSize: number } | undefined;
  const size = text?.fontSize ?? state.fontSize;
  const el = h("div", { html: row({ label: "Text size", control: slider({ id: "nb-text-size", min: 6, max: 30, step: 1, value: size, text: `${size}px` }), for: "nb-text-size", className: "is-form" }) });
  installSliderFill(el);
  const input = el.querySelector("input") as HTMLInputElement;
  input.addEventListener("input", () => {
    input.nextElementSibling!.textContent = `${input.value}px`;
    state.shapes = state.shapes.map((s) => (state.selectedIds.has(s.id) && s.type === "text" ? { ...s, fontSize: +input.value } : s));
    state.notify("shapes");
  });
  // Letting go is what goes in the history, so a drag is one undo.
  input.addEventListener("change", () => state.changeSelectedFontSize(+input.value));
  return { el };
}

/** Columns last chosen for each drag area, for the next time it is opened;
 *  otherwise as square as it can be. */
const lastColumns = new Map<string, number>();

/** How many things a grid would place: each group counts as one. */
function countUnits(state: DrawingState, areaId: string): number {
  return new Set(state.shapes.filter((s) => s.parentId === areaId).map((s) => s.groupId || s.id)).size;
}

export function arrangePopover(state: DrawingState, areaId: string): SelectionPopover {
  const count = countUnits(state, areaId);
  const columns = Math.max(1, Math.min(count, lastColumns.get(areaId) ?? Math.ceil(Math.sqrt(count))));
  const el = h("div", { html: `<h4 class="ui-label">Arrange</h4>
    ${count < 2 ? '<p class="ui-help">A grid needs two things or more in the box.</p>'
    : row({ label: "Columns", control: slider({ id: "nb-columns", min: 1, max: count, step: 1, value: columns }), for: "nb-columns", className: "is-form" })
      + button("Arrange in a grid", { attrs: { "data-grid": "" } })}
    <h4 class="ui-label">Drag to reorder</h4>
    ${segmented({ options: [["", "Off"], ["swap", "Swap"], ["ripple", "Insert"]], value: "", label: "Drag to reorder" })}
    <p class="ui-help" data-help></p>` });
  installSliderFill(el);
  const input = el.querySelector("input");
  const arrange = () => {
    lastColumns.set(areaId, +input!.value);
    state.arrangeDragAreaAsGrid(areaId, +input!.value);
  };
  input?.addEventListener("input", () => { input.nextElementSibling!.textContent = input.value; });
  input?.addEventListener("change", arrange);
  el.addEventListener("click", (e) => {
    const b = (e.target as Element).closest("button");
    if (!b) return;
    if ("grid" in b.dataset) { arrange(); return; }
    const mode = b.dataset.value as "" | "swap" | "ripple";
    if (mode === reordering()) return;
    if (mode) state.toggleReorderMode(areaId, mode);
    else state.exitReorderMode();
  });
  const reordering = () => (state.reorderDragAreaId === areaId ? state.reorderMode : "");
  const sync = () => {
    const mode = reordering();
    for (const b of el.querySelectorAll<HTMLElement>("[data-value]")) b.setAttribute("aria-pressed", String(b.dataset.value === mode));
    el.querySelector("[data-help]")!.textContent = mode === "swap" ? "Drop one thing on another and they change places."
      : mode ? "Drop one thing on another to put it there; the rest move along." : "Dragging moves things freely.";
  };
  sync();
  return { el, sync };
}
