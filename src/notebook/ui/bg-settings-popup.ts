/**
 * The canvas background: its pattern, how far apart and how strong, and
 * whether what you drop lands on a grid. A popover from the corner row
 * (bg-settings-fixed-button.ts).
 */
import type { BackgroundPattern, DrawingState } from "../state";
// @ts-ignore — sibling JS module
import { installSliderFill, row, select, slider, switchBox } from "../../ui/controls.js";
// @ts-ignore — sibling JS module
import { openPopover } from "../../ui/popover.js";

const PATTERNS = [["dot-grid", "Dots"], ["grid", "Grid"], ["lined", "Lined"], ["isometric", "Isometric"], ["blank", "Blank"]];

/** Notify the bridge so the per-notebook bg fields ride the next save.
 *  Event fires on document so the bridge can listen at one root
 *  regardless of which container the emitter mounted into. Shared with
 *  the fixed bottom-right chrome (bg-settings-fixed-button.ts), which
 *  owns the canvas-rotation toggle — always sends the FULL field set so
 *  a partial emitter can't clobber the bridge's cached copy of the
 *  others. */
export function emitNotebookBgChange(state: DrawingState): void {
  document.dispatchEvent(new CustomEvent("notebook-bg-changed", {
    detail: {
      state,
      pattern: state.backgroundPattern,
      spacing: state.gridSpacing,
      opacity: state.gridOpacity,
      rotationEnabled: state.canvasRotationEnabled,
      snapToGrid: state.snapToGrid,
      snapGridSize: state.snapGridSize,
    },
  }));
}

export function openBgSettings(state: DrawingState, anchor: HTMLElement): void {
  const el = document.createElement("div");
  installSliderFill(el);
  const px = (v: number) => `${v}px`;
  const percent = (v: number) => `${v}%`;
  const field = (id: string, label: string, control: string) => row({ label, control, for: id, className: "is-form" });
  const amount = (id: string, label: string, [min, max, value]: number[], text: (v: number) => string) =>
    field(id, label, slider({ id, min, max, step: 5, value, text: text(value) }));

  function render(): void {
    el.innerHTML = `<h4 class="ui-label">Background</h4>
      ${field("nb-bg-pattern", "Pattern", select("nb-bg-pattern", PATTERNS, state.backgroundPattern))}
      ${state.backgroundPattern === "blank" ? "" : amount("nb-bg-spacing", "Spacing", [10, 60, state.gridSpacing], px)
        + amount("nb-bg-opacity", "Opacity", [0, 100, Math.round(state.gridOpacity * 100)], percent)}
      ${row({ label: "Snap to grid", control: switchBox("nb-bg-snap", state.snapToGrid), for: "nb-bg-snap" })}
      ${state.snapToGrid ? amount("nb-bg-snap-size", "Grid size", [5, 100, state.snapGridSize], px) : ""}`;
    if (state.extraBgSettingsSection) el.append(state.extraBgSettingsSection());
    popover?.place();
  }

  const repaint = () => { state.notify("theme"); emitNotebookBgChange(state); };
  const outputs: Record<string, (v: number) => string> = {
    "nb-bg-spacing": px, "nb-bg-opacity": percent, "nb-bg-snap-size": px,
  };
  el.addEventListener("input", (e) => {
    const input = e.target as HTMLInputElement;
    const text = outputs[input.id];
    if (!text) return;
    input.nextElementSibling!.textContent = text(+input.value);
    if (input.id === "nb-bg-spacing") { state.gridSpacing = +input.value; repaint(); }
    if (input.id === "nb-bg-opacity") { state.gridOpacity = +input.value / 100; repaint(); }
  });
  el.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    if (input.id === "nb-bg-pattern") { state.backgroundPattern = input.value as BackgroundPattern; repaint(); render(); }
    if (input.id === "nb-bg-snap") { state.setSnapToGrid(input.checked); emitNotebookBgChange(state); render(); }
    // Once let go: the snap grid is drawn only while something moves.
    if (input.id === "nb-bg-snap-size") { state.setSnapGridSize(+input.value); emitNotebookBgChange(state); }
  });

  let popover: { place(): void } | null = null;
  render();
  popover = openPopover(anchor, el, { label: "Background", className: "nb-popover" });
}
