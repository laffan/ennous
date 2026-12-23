/**
 * The brush editor: a popover under the brush it edits, opened by
 * clicking the brush already in use (brush-slots.ts). A stroke in the
 * brush as it is, its tip, colour, size, smoothing and spacing, and how it
 * draws. With strokes selected, each change restyles them as well.
 *
 * Pressing outside closes it. If that press goes on to draw, the stroke
 * is drawn; if it was only a click, nothing is left behind (`dropDot`).
 */
import type { DrawingState } from "../state";
import type { DrawingLayer } from "./drawing-layer";
import { PEN_COLORS } from "../types";
import { dotsHtml } from "../ui/color-dots";
import { createBrushChange } from "./brush-change";
// @ts-ignore — sibling JS module
import { installSliderFill, row, segmented, slider, switchBox, syncSlider } from "../../ui/controls.js";
// @ts-ignore — sibling JS module
import { openPopover } from "../../ui/popover.js";

const TIPS = [["brush-1", "Dry ink"], ["brush-2", "Rough"], ["brush-3", "Bristle"], ["brush-4", "Spray"], ["brush-5", "Soft"], ["brush-highlighter", "Solid"]];
const field = (label: string, control: string, id?: string): string => row({ label, control, for: id, className: "is-form" });

export interface BrushEditorHandle { close(): void; sync(): void }

export function openBrushEditor(
  state: DrawingState,
  layer: DrawingLayer,
  { anchor, bar, onClose }: { anchor: HTMLElement; bar: HTMLElement; onClose: () => void },
): BrushEditorHandle | null {
  const change = createBrushChange(state, layer);
  const el = document.createElement("div");
  const now = change.slot();
  const percent = (v: number) => Math.round(v * 100);
  el.innerHTML = `<h4 class="ui-label">Brush ${state.activeBrushSlot + 1}</h4>
    <canvas class="nb-brush-preview"></canvas>
    <div class="nb-brush-tips" role="group" aria-label="Tip">${TIPS.map(([id, name]) =>
      `<button type="button" data-tip="${id}" title="${name}" aria-label="${name}"><canvas></canvas></button>`).join("")}</div>
    <div class="ui-dots" role="group" aria-label="Colour"></div>
    ${field("Size", slider({ id: "nb-brush-size", min: 1, max: 48, step: 1, value: now.size }), "nb-brush-size")}
    ${field("Smoothing", slider({ id: "nb-brush-smoothing", min: 0, max: 100, step: 1, value: percent(now.streamline) }), "nb-brush-smoothing")}
    ${field("Spacing", slider({ id: "nb-brush-spacing", min: 5, max: 50, step: 1, value: percent(now.spacing) }), "nb-brush-spacing")}
    ${field("Mode", segmented({ options: [["normal", "Pen"], ["highlighter", "Highlighter"]], value: now.mode, label: "Mode", attrs: { "data-set": "mode" } }))}
    ${field("Line", segmented({ options: [["false", "Freehand"], ["true", "Straight"]], value: !!now.straightLine, label: "Line", attrs: { "data-set": "line" } }))}
    ${row({ label: "Blend with page", control: switchBox("nb-brush-blend", state.resolveSlotBlend(now)), for: "nb-brush-blend" })}`;
  const $ = <T extends HTMLElement>(sel: string) => el.querySelector(sel) as T;
  const size = $<HTMLInputElement>("#nb-brush-size");
  const smoothing = $<HTMLInputElement>("#nb-brush-smoothing");
  const spacing = $<HTMLInputElement>("#nb-brush-spacing");
  const blend = $<HTMLInputElement>("#nb-brush-blend");
  installSliderFill(el);

  el.addEventListener("click", (e) => {
    const b = (e.target as Element).closest("button");
    if (!b) return;
    const set = (b.closest("[data-set]") as HTMLElement | null)?.dataset.set;
    if (b.dataset.tip) change.set({ brushId: b.dataset.tip });
    else if (b.dataset.color) change.set({ color: b.dataset.color });
    else if (set === "mode") change.set({ mode: b.dataset.value as "normal" | "highlighter" });
    // How a stroke is captured: the ones already drawn keep their shape.
    else if (set === "line") change.set({ straightLine: b.dataset.value === "true" }, false);
  });
  size.addEventListener("input", () => change.size(+size.value));
  size.addEventListener("change", change.sizeDone);
  // These two belong to the pen rather than to a stroke, so they restyle
  // nothing.
  smoothing.addEventListener("input", () => change.set({ streamline: +smoothing.value / 100 }, false));
  spacing.addEventListener("input", () => change.set({ spacing: +spacing.value / 100 }, false));
  // A brush whose switch was never touched takes the notebook's answer
  // (`resolveSlotBlend`); touching it settles it for that brush.
  blend.addEventListener("change", () => change.set({ blend: blend.checked }));

  function sync(): void {
    const s = change.slot();
    for (const [input, value] of [[size, s.size], [smoothing, percent(s.streamline)], [spacing, percent(s.spacing)]] as const) {
      input.value = String(value);
      syncSlider(input);
      input.nextElementSibling!.textContent = String(value);
    }
    $(".ui-dots").innerHTML = dotsHtml(PEN_COLORS, s.color, state.theme);
    const press = (sel: string, on: (b: HTMLElement) => boolean) =>
      el.querySelectorAll<HTMLElement>(sel).forEach((b) => b.setAttribute("aria-pressed", String(on(b))));
    press("[data-tip]", (b) => b.dataset.tip === s.brushId);
    press('[data-set="mode"] button', (b) => b.dataset.value === s.mode);
    press('[data-set="line"] button', (b) => b.dataset.value === String(!!s.straightLine));
    (blend.closest(".ui-row") as HTMLElement).hidden = s.mode !== "highlighter";
    blend.checked = state.resolveSlotBlend(s);
    layer.renderDemoStroke($<HTMLCanvasElement>(".nb-brush-preview"), s, { wave: !s.straightLine, inset: 6 });
    for (const c of el.querySelectorAll<HTMLCanvasElement>("[data-tip] canvas")) {
      layer.renderDemoStroke(c, { ...s, brushId: (c.parentElement as HTMLElement).dataset.tip!, color: "auto", mode: "normal", size: 7, spacing: 0.14 }, { wave: true, inset: 6 });
    }
  }

  const popover = openPopover(anchor, el, {
    align: "center",
    label: "Brush",
    className: "nb-popover nb-brush-editor",
    beside: state.drawingToolbarVertical ? bar : undefined,
    onClose: (press?: PointerEvent) => { if (press) dropDot(press, layer); onClose(); },
  });
  if (!popover) return null;
  sync();
  popover.place();
  return { close: popover.close, sync };
}

/** A press on the canvas starts a stroke even when it was only meant to
 *  close the popover. Let go without having moved, it is dropped before
 *  the engine commits it. */
function dropDot(press: PointerEvent, layer: DrawingLayer): void {
  const done = (e: PointerEvent) => {
    if (e.pointerId !== press.pointerId) return;
    window.removeEventListener("pointerup", done, true);
    window.removeEventListener("pointercancel", done, true);
    if (Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < 5) layer.cancelStroke();
  };
  window.addEventListener("pointerup", done, true);
  window.addEventListener("pointercancel", done, true);
}
