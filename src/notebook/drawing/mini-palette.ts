/**
 * The brush in use, in a strip that hangs from the toolbar under its
 * button: its colour, straight or freehand, and its size. The one surface
 * with smaller sizes than the shared ones — it is always over the page.
 *
 * Three colours: the text's, the headings', and the last one chosen from
 * the rest. Clicking the chosen one again offers them all. While the size
 * moves, a stroke beside the strip shows it at its true width.
 *
 * It hangs on the bar's canvas-facing side: below a bar in the top half of
 * the window, above one in the bottom half, and upright beside a bar
 * docked at the side.
 */
import type { DrawingState } from "../state";
import type { DrawingLayer } from "./drawing-layer";
import { PEN_COLORS } from "../types";
import { h } from "../ui/dom-helpers";
import { icon } from "../ui/icons";
import { dotsHtml } from "../ui/color-dots";
import { createBrushChange } from "./brush-change";
// @ts-ignore — sibling JS module
import { bindThinSlider, syncThinSlider, thinSlider } from "../../ui/controls.js";
// @ts-ignore — sibling JS module
import { openPopover } from "../../ui/popover.js";

export function createMiniPalette({ state, layer, bar, buttons, isEditing }: {
  state: DrawingState;
  layer: DrawingLayer;
  bar: HTMLElement;
  buttons: HTMLElement[];
  /** The brush editor is open, and has all of this. */
  isEditing: () => boolean;
}): { root: HTMLElement; update: () => void } {
  const change = createBrushChange(state, layer);
  const root = h("div", { cls: "nb-mini ui ui-float", attrs: { role: "toolbar", "aria-label": "Brush" } });
  root.hidden = true;
  root.innerHTML = `<div class="nb-mini-colors"></div><hr>
    <button type="button" data-straight title="Straight line" aria-label="Straight line">${icon("straight", 11).innerHTML}</button><hr>
    ${thinSlider({ min: 1, max: 48, value: 1, label: "Size" })}`;
  const colors = root.firstElementChild as HTMLElement;
  const straight = root.querySelector("[data-straight]") as HTMLElement;
  const size = root.querySelector(".ui-thin") as HTMLElement;
  const preview = h("div", { cls: "nb-mini-preview ui ui-float", children: [document.createElement("canvas")] });
  preview.hidden = true;
  root.append(preview);

  let recent = "#e11d48";
  let palette: { close(): void } | null = null;
  let drawn = "";

  function openPalette(anchor: HTMLElement): void {
    const dots = document.createElement("div");
    dots.className = "ui-dots";
    dots.innerHTML = dotsHtml(PEN_COLORS, change.slot().color, state.theme);
    dots.addEventListener("click", (e) => {
      const b = (e.target as Element).closest<HTMLElement>("[data-color]");
      if (!b) return;
      palette?.close();
      change.set({ color: b.dataset.color });
    });
    palette = openPopover(anchor, dots, { align: "center", label: "Colour", className: "nb-popover nb-mini-palette",
      beside: state.drawingToolbarVertical ? root : undefined, onClose: () => { palette = null; } });
  }

  colors.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-color]");
    if (!b) return;
    if (b.dataset.color === change.slot().color) openPalette(b);
    else change.set({ color: b.dataset.color });
  });
  straight.addEventListener("click", () => change.set({ straightLine: !change.slot().straightLine }, false));
  bindThinSlider(size, {
    isVertical: () => state.drawingToolbarVertical,
    onInput: (v: number) => {
      preview.hidden = false;
      change.size(v);
      layer.renderDemoStroke(preview.firstElementChild as HTMLCanvasElement, change.slot(), { inset: 4 });
    },
    onEnd: () => { preview.hidden = true; change.sizeDone(); },
  });

  function update(): void {
    const at = buttons[state.activeBrushSlot].getBoundingClientRect();
    const live = state.tool === "pen" && state.drawingSubTool === "draw" && !state.drawingToolbarMinimized && !isEditing() && at.width > 0;
    root.hidden = !live;
    if (!live) { palette?.close(); preview.hidden = true; return; }

    const slot = change.slot();
    if (slot.color.startsWith("#")) recent = slot.color;
    // Rebuilt only when it would differ: the palette hangs from one of
    // these, and this runs on every change there is.
    const html = dotsHtml(["auto", "heading", recent], slot.color, state.theme);
    if (html !== drawn) {
      drawn = html;
      colors.innerHTML = html;
      const chosen = colors.querySelector('[aria-pressed="true"]') as HTMLElement;
      chosen.title += ". Click again for all colours";
    }
    straight.setAttribute("aria-pressed", String(!!slot.straightLine));
    syncThinSlider(size, slot.size);

    const host = (root.offsetParent || root.parentElement!).getBoundingClientRect();
    const box = bar.getBoundingClientRect();
    const vertical = state.drawingToolbarVertical;
    const before = vertical ? box.left + box.width / 2 > window.innerWidth / 2 : box.top + box.height / 2 > window.innerHeight / 2;
    root.dataset.side = vertical ? (before ? "left" : "right") : before ? "above" : "below";
    // Centred on the brush, but clear of the bar's own round corners.
    const along = (mid: number, from: number, to: number, length: number) => Math.round(Math.max(from + 10, Math.min(to - 10 - length, mid - length / 2)));
    const x = vertical ? (before ? box.left - root.offsetWidth : box.right) : along(at.left + at.width / 2, box.left, box.right, root.offsetWidth);
    const y = vertical ? along(at.top + at.height / 2, box.top, box.bottom, root.offsetHeight) : before ? box.top - root.offsetHeight : box.bottom;
    root.style.left = `${x - host.left}px`;
    root.style.top = `${y - host.top}px`;
  }

  return { root, update };
}
