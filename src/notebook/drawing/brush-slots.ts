/**
 * The brushes on the notebook toolbar: a button each, showing a short
 * stroke in the brush's own tip and colour. Clicking one picks it (and
 * starts drawing); clicking the one in use opens its editor
 * (brush-editor.ts). While a brush is in use and the editor is shut, the
 * strip under the bar edits it (mini-palette.ts).
 *
 * With strokes selected, clicking a brush restyles them to it.
 */
import type { DrawingState } from "../state";
import type { DrawingLayer } from "./drawing-layer";
import { h } from "../ui/dom-helpers";
import { createMiniPalette } from "./mini-palette";
import { openBrushEditor, type BrushEditorHandle } from "./brush-editor";

export interface BrushSlotsHandle {
  /** The brush buttons, for the bar. */
  buttons: HTMLElement[];
  /** The strip that hangs from the bar. It is outside it, so that the
   *  bar can clip and wrap; append it to the canvas container. */
  miniPalette: HTMLElement;
}

export function createBrushSlots(state: DrawingState, layer: DrawingLayer, bar: HTMLElement): BrushSlotsHandle {
  let editor: BrushEditorHandle | null = null;
  const drawing = () => state.tool === "pen" && state.drawingSubTool === "draw";

  function openEditor(anchor: HTMLElement): void {
    editor = openBrushEditor(state, layer, { anchor, bar, onClose: () => { editor = null; mini.update(); } });
    mini.update();
  }

  function pick(i: number): void {
    if (layer.hasSelection()) {
      const { brushId, color, size, mode } = state.brushSlots[i];
      const before = layer.snapshotSelectedStyle();
      layer.applyStyleToSelection({ brushId, color, size, mode });
      layer.commitStyleHistory(before);
    }
    if (drawing() && state.activeBrushSlot === i) {
      if (editor) editor.close(); else openEditor(buttons[i]);
      return;
    }
    if (state.isPanning) { state.isPanning = false; state.notify("isPanning"); }
    if (state.tool !== "pen") {
      state.tool = "pen";
      state.notify("tool");
      state.notify("drawingMode");
    }
    if (state.drawingSubTool !== "draw") state.setDrawingSubTool("draw");
    state.setActiveBrushSlot(i);
  }

  // Every change of a thumb's size redraws it — the bar going compact, a
  // bar mounted hidden being laid out for the first time, a pane resized —
  // and so does every brush image that lands after the first draw
  // (`onBrushAtlasLoaded`). A thumb drawn before either stayed blank until
  // something else happened to repaint it.
  const buttons = state.brushSlots.map((_, i) => {
    const btn = h("button", {
      cls: "ui-icon-button nb-brush",
      title: `Brush ${i + 1}`,
      attrs: { type: "button", "aria-label": `Brush ${i + 1}` },
      children: [document.createElement("canvas")],
      onClick: () => pick(i),
    });
    btn.dataset.brush = String(i);
    return btn;
  });
  const redraw = () => buttons.forEach((btn, i) => {
    const slot = state.brushSlots[i];
    const canvas = btn.firstElementChild as HTMLCanvasElement;
    btn.setAttribute("aria-pressed", String(drawing() && i === state.activeBrushSlot));
    // Not laid out yet: the observer draws it once it has a size.
    if (canvas.clientWidth) layer.renderDemoStroke(canvas, { ...slot, size: Math.min(9, 2.5 + slot.size * 0.35) }, { wave: !slot.straightLine, inset: 2 });
  });
  const observer = new ResizeObserver(redraw);
  for (const btn of buttons) observer.observe(btn.firstElementChild!);

  const mini = createMiniPalette({ state, layer, bar, buttons, isEditing: () => !!editor });

  state.addEventListener("change", ((e: CustomEvent) => {
    const keys: string[] = e.detail?.keys || [];
    if (["activeBrushSlot", "brushSlots", "theme", "drawingSubTool", "tool"].some((k) => keys.includes(k))) redraw();
    if (editor) {
      if (!drawing() || state.drawingToolbarMinimized || keys.includes("activeBrushSlot")) editor.close();
      else if (keys.includes("brushSlots") || keys.includes("theme")) editor.sync();
    }
    // The bar settles its own place a frame later (toolbar.ts).
    mini.update();
    requestAnimationFrame(mini.update);
  }) as EventListener);
  layer.onBrushAtlasLoaded(() => { redraw(); editor?.sync(); });
  redraw();
  requestAnimationFrame(mini.update);

  return { buttons, miniPalette: mini.root };
}
