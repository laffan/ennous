/**
 * Changing the active brush. Every control that does — the editor, the
 * strip under the bar — goes through here, because with strokes selected
 * a change restyles them too, as one undo step: a whole slider drag is
 * one, however many values it passed through.
 */
import type { DrawingState } from "../state";
import type { DrawingSlot } from "../types";
import type { DrawingLayer, SelectionStylePatch } from "./drawing-layer-types";

export interface BrushChange {
  slot(): DrawingSlot;
  /** One change. `restyle` false for what a finished stroke can't take on
   *  (how it was captured rather than how it looks). */
  set(patch: SelectionStylePatch & Partial<DrawingSlot>, restyle?: boolean): void;
  /** The size, while a slider moves; `sizeDone` when it is let go. */
  size(value: number): void;
  sizeDone(): void;
}

export function createBrushChange(state: DrawingState, layer: DrawingLayer): BrushChange {
  let before: ReturnType<DrawingLayer["snapshotSelectedStyle"]> | null = null;
  const slot = () => state.brushSlots[state.activeBrushSlot];
  return {
    slot,
    set(patch, restyle = true) {
      if (Object.entries(patch).every(([k, v]) => slot()[k as keyof DrawingSlot] === v)) return;
      if (restyle && layer.hasSelection()) {
        const was = layer.snapshotSelectedStyle();
        layer.applyStyleToSelection(patch);
        layer.commitStyleHistory(was);
      }
      state.updateBrushSlot(state.activeBrushSlot, patch);
    },
    size(value) {
      if (layer.hasSelection()) {
        before ||= layer.snapshotSelectedStyle();
        layer.applyStyleToSelection({ size: value });
      }
      state.updateBrushSlot(state.activeBrushSlot, { size: value });
    },
    sizeDone() {
      if (before) layer.commitStyleHistory(before);
      before = null;
    },
  };
}
