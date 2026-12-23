/**
 * What you can do with what is selected: a small bar just above it, its
 * buttons depending on what the selection holds.
 *
 * `tools()` says which buttons there are; `update()` runs on every change,
 * the camera's included, so it only moves the bar and brings the buttons
 * up to date, and builds them again when they aren't the same ones. That
 * is also what lets a popover (selection-popovers.ts) stay open on its
 * button while the selection changes under it.
 */
import type { DrawingState } from "../state";
import type { DragAreaShape, ImageShape, Shape } from "../types";
import type { DrawingLayer } from "../drawing/drawing-layer-types";
import { canvasToScreen, computePocketLayout, getShapeBounds } from "../utils";
import { rasterizeSelectionToImage, recognizeSelection, canRecognizeSelection } from "../selection-raster";
import { isHandwritingRecognitionAvailable } from "../../recognition/handwriting";
import { flashRecognitionNotice, describeRecognitionError } from "../../recognition/recognition-ui";
import { h } from "./dom-helpers";
import { icon } from "./icons";
import { toolButton } from "./tool-button";
import { alignPopover, arrangePopover, sizePopover, type SelectionPopover } from "./selection-popovers";
import { colorsPopover } from "./selection-colors-menu";
// PERF-HUD (temporary): tracer singleton — see ../perf-hud.ts.
import { perf } from "../perf-hud";
import { dragAreaMarkdown } from "../drag-area-markdown";
import { writeClipboardText } from "../canvas-paste";
import { setSelectedGridFree } from "../grid-snap";
// @ts-ignore — sibling JS module
import { applyTooltip } from "../../tooltips.js";
// @ts-ignore — sibling JS module
import { openPopover } from "../../ui/popover.js";

/** Accessors the toolbar needs from the owning NotesCanvas for the
 *  raster-backed actions (Rasterize group, Recognize handwriting).
 *  Optional so standalone mounts without a drawing layer still work. */
export interface SelectionRasterAccess {
  getImageCache(): Map<string, HTMLImageElement>;
  getDrawingLayer(): DrawingLayer | null;
}

interface Tool {
  id: string;
  icon: string;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  run?: () => void;
  /** Opens this instead. */
  popover?: () => SelectionPopover;
}

export function createSelectionToolbar(state: DrawingState, access?: SelectionRasterAccess): HTMLElement {
  // Above canvas content (shapes, strokes, drag-areas) so the selection
  // chrome never reads as part of the artwork below it, still below the
  // files sidebar.
  const container = h("div", { cls: "nb-selection ui ui-float ui-bar", attrs: { role: "toolbar", "aria-label": "Selection" } });
  container.hidden = true;

  let current: Tool[] = [];
  let built = "";
  let open: { id: string; popover: { close(): void; place(): void }; sync?: () => void } | null = null;

  /** `recognizeSelection` is under way. */
  let recognizing = false;
  async function recognize(): Promise<void> {
    if (!access || recognizing) return;
    recognizing = true;
    update();
    try {
      await recognizeSelection({
        state, imageCache: access.getImageCache(), drawingLayer: access.getDrawingLayer(),
      });
    } catch (err) {
      console.error("[ennous] Handwriting recognition failed:", err);
      flashRecognitionNotice(describeRecognitionError(err));
    } finally {
      recognizing = false;
      update();
    }
  }

  // The drag area whose Copy just ran: its button shows a tick for a moment.
  let copiedAreaId: string | null = null;
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;
  function copyDragArea(areaId: string) {
    void writeClipboardText(dragAreaMarkdown(state.shapes, areaId, state.fontFamily));
    copiedAreaId = areaId;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { copiedAreaId = null; copiedTimer = null; update(); }, 1200);
    update();
  }

  function tools(selected: Shape[]): Tool[] {
    const list: Tool[] = [];
    const only = selected.length === 1 ? selected[0] : null;
    const hasText = selected.some((s) => s.type === "text");
    const hasImage = selected.some((s) => s.type === "image");
    // A card styles itself — its own colour, a type size of its own —
    // and is the Doc's component rather than ink, so a selection holding
    // one gets none of the canvas's colour, size or rasterize controls.
    const hasCard = selected.some((s) => s.type === "text" && !!s.card);
    const hasBgable = selected.some((s) => s.type === "text" || s.type === "drag-area");
    // Desktop file thumbnails are live previews of files, not content
    // images: no crop, recognition or rasterize.
    const isFileRef = (s: Shape) => s.type === "image" && !!(s as ImageShape).fileRef;
    const hasFileRef = selected.some(isFileRef);

    if (!only) {
      list.push({ id: "align", icon: "align", label: "Align and distribute", popover: () => alignPopover(state) });
      // Ungroup when the whole selection *is* one group already.
      const group = selected[0].groupId;
      if (group && selected.every((s) => s.groupId === group)) {
        list.push({ id: "ungroup", icon: "ungroup", label: "Ungroup", run: () => state.ungroupSelected() });
      } else {
        list.push({ id: "group", icon: "group", label: "Group", run: () => state.groupSelected() });
      }
    }
    // One button, two engines under the hood: strokes go to Google's
    // stroke-based ML Kit recognizer (iPad only), images (e.g. a
    // rasterized stroke group) to Apple's Vision raster path. Hidden when
    // neither can serve the selection (strokes alone on desktop).
    if (access && isHandwritingRecognitionAvailable() && canRecognizeSelection(state) && !hasFileRef) {
      list.push({ id: "recognize", icon: "recognize-text", label: "Recognize handwriting", disabled: recognizing, run: () => void recognize() });
    }
    if (only?.type === "image" && !hasFileRef) {
      const cropping = state.croppingImageId === only.id;
      list.push({ id: "crop", icon: "crop", label: cropping ? "Finish crop" : "Crop image", pressed: cropping,
        run: () => (cropping ? state.stopCropping() : state.startCropping(only.id)) });
    }
    if (hasBgable && !hasCard) list.push({ id: "colors", icon: "text-color", label: "Colours", popover: () => colorsPopover(state, hasText) });
    if (hasText && !hasCard) list.push({ id: "size", icon: "text-size", label: "Text size", popover: () => sizePopover(state) });

    // Re-layout the flowchart subtree under any selected text node that
    // has children: root anchored, descendants stacked so siblings don't
    // overlap.
    const parents = selected.filter((s) => s.type === "text" && state.flowchart.childrenOf(s.id).length > 0);
    if (parents.length) list.push({ id: "tidy", icon: "tidy", label: "Tidy subtree", run: () => parents.forEach((s) => state.tidySubtree(s.id)) });

    if (only?.type === "drag-area") {
      const area = only as DragAreaShape;
      const copied = copiedAreaId === area.id;
      list.push({ id: "pin", icon: "pin", label: area.pinned ? "Unpin" : "Pin (canvas scrolls beneath)", pressed: !!area.pinned, run: () => state.togglePinDragArea(area.id) });
      list.push({ id: "arrange", icon: "grid-mode", label: "Arrange contents", pressed: state.reorderDragAreaId === area.id, popover: () => arrangePopover(state, area.id) });
      // Everything written in the box, in reading order (drag-area-markdown.ts).
      list.push({ id: "copy", icon: copied ? "copied" : "copy", label: copied ? "Copied" : "Copy contents as markdown", run: () => copyDragArea(area.id) });
    }

    // Release the selection from the grid, or attach it again
    // (grid-snap.ts). Ink isn't snapped, so strokes alone get no button.
    const griddable = selected.filter((s) => s.type !== "draw");
    if (state.snapToGrid && griddable.length) {
      const attached = griddable.some((s) => !s.gridFree);
      list.push({ id: "grid", icon: "grid-snap", label: attached ? "Release from grid" : "Re-attach to grid", pressed: attached, run: () => setSelectedGridFree(state, attached) });
    }

    // Bake the whole selection into a single image. Pointless for a lone
    // image, and withheld on Desktops, where even drag-areas mostly wrap
    // live previews.
    if (access && only?.type !== "image" && !hasFileRef && !hasCard && !state.desktopMode) {
      list.push({ id: "rasterize", icon: "rasterize", label: "Rasterize as image",
        run: () => rasterizeSelectionToImage({ state, imageCache: access.getImageCache(), drawingLayer: access.getDrawingLayer() }) });
    }
    // Desktop file thumbnails mirror the filesystem, so they can't be
    // deleted from here (deleteSelected refuses them anyway); a card has a
    // delete in its own header. Mixed selections keep it for the rest.
    if (!selected.every(isFileRef) && !selected.every((s) => s.type === "text" && !!s.card)) {
      list.push({ id: "delete", icon: "trash", label: "Delete", run: () => state.deleteSelected() });
    }
    // An image's name, without its extension: a field, at the end.
    if (hasImage && only && !hasFileRef) list.push({ id: "name", icon: "", label: "Image name" });
    return list;
  }

  /** An image's name and extension, apart. */
  function nameOf(shape: Shape): [string, string] {
    const name = (shape as ImageShape).name || "";
    const dot = name.lastIndexOf(".");
    return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  }

  function nameField(id: string): HTMLInputElement {
    const image = () => state.shapes.find((s) => s.id === id)!;
    const input = h("input", { cls: "ui-field nb-image-name", attrs: { type: "text", "aria-label": "Image name", spellcheck: "false" } });
    input.addEventListener("focus", () => input.select());
    input.addEventListener("input", () => { input.size = Math.max(4, input.value.length); });
    input.addEventListener("change", () => {
      const next = input.value.trim();
      const [base, ext] = image() ? nameOf(image()) : ["", ""];
      if (image() && next && next !== base) state.renameImage(id, next + ext);
    });
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") input.value = nameOf(image())[0];
      if (e.key === "Enter" || e.key === "Escape") input.blur();
    });
    return input;
  }

  function press(id: string, btn: HTMLElement): void {
    const tool = current.find((t) => t.id === id);
    if (!tool?.popover) { tool?.run?.(); return; }
    const { el, className, sync } = tool.popover();
    const popover = openPopover(btn, el, { align: "center", above: true, label: tool.label, className: `nb-popover ${className || ""}`, onClose: () => { open = null; } });
    open = popover && { id, popover, sync };
  }

  function hide(): void {
    container.hidden = true;
    open?.popover.close();
  }

  function update(): void {
    // While the drawing engine is mid-transform (move / resize / rotate
    // from its own bbox grab), step out of the way — its chrome is
    // tracking the gesture and a toolbar at the pre-drag bounds is noise.
    if (state.selectedIds.size === 0 || state.strokeEngineDragging) { hide(); return; }
    const selected = state.shapes.filter((s) => state.selectedIds.has(s.id));
    current = selected.length && !selected.every((s) => s.pocketed) ? tools(selected) : [];
    if (!current.length) { hide(); return; }

    // The name's field is about one image, so it goes with its id.
    const key = current.map((t) => (t.id === "name" ? `name:${selected[0].id}` : t.id)).join();
    if (key !== built) {
      built = key;
      open?.popover.close();
      container.replaceChildren(...current.map((t) => {
        if (t.id === "name") return nameField(selected[0].id);
        const btn: HTMLElement = toolButton({ iconName: t.icon, label: t.label }, () => press(t.id, btn));
        btn.dataset.icon = t.icon;
        return btn;
      }));
    }
    current.forEach((t, i) => {
      const el = container.children[i] as HTMLButtonElement;
      if (t.id === "name") {
        const input = el as unknown as HTMLInputElement;
        if (document.activeElement === input) return;
        input.value = nameOf(selected[0])[0];
        input.size = Math.max(4, input.value.length);
        return;
      }
      if (el.dataset.icon !== t.icon) { el.dataset.icon = t.icon; el.replaceChildren(icon(t.icon, 18)); }
      if (el.getAttribute("aria-label") !== t.label) { el.setAttribute("aria-label", t.label); applyTooltip(el, t.label); }
      if (t.pressed !== undefined) el.setAttribute("aria-pressed", String(t.pressed));
      el.disabled = !!t.disabled;
    });
    container.hidden = false;
    position(selected);
    open?.sync?.();
    open?.popover.place();
  }

  function position(selected: Shape[]): void {
  const pocketLayout = computePocketLayout(state.shapes, state.canvasWidth, state.fontFamily, state.pocketRightInset);
  const pocketScreenMap = new Map<string, { minX: number; minY: number }>();
  for (const entry of pocketLayout.entries) {
    for (const s of entry.shapes) {
      pocketScreenMap.set(s.id, { minX: entry.screenBounds.minX, minY: entry.screenBounds.minY });
    }
  }
  const allSelectedPocketed = selected.every((s) => pocketLayout.pocketedIds.has(s.id));

  let screenMinX: number, screenMinY: number;
  if (allSelectedPocketed) {
    screenMinX = Infinity; screenMinY = Infinity;
    for (const s of selected) {
      const sb = pocketScreenMap.get(s.id);
      if (sb) { screenMinX = Math.min(screenMinX, sb.minX); screenMinY = Math.min(screenMinY, sb.minY); }
    }
  } else {
    let minX = Infinity, minY = Infinity;
    for (const s of selected) {
      if (pocketLayout.pocketedIds.has(s.id)) continue;
      const b = getShapeBounds(s);
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
    }
    const topLeft = canvasToScreen({ x: minX, y: minY }, state.camera);
    // Offset by selection highlight padding (6 canvas units) to align with the
    // dashed selection box drawn in the renderer
    const selPad = 6 * state.camera.zoom;
    screenMinX = topLeft.x - selPad;
    screenMinY = topLeft.y - selPad;
  }
    container.style.left = `${screenMinX - 7}px`;
    container.style.top = `${screenMinY - 44}px`;
  }

  // PERF-HUD (temporary): time it — it runs on EVERY change event, a pan's
  // camera notifies included.
  state.addEventListener("change", () => {
    perf.begin("ui:selToolbar");
    try { update(); } finally { perf.end("ui:selToolbar"); }
  });
  update();
  return container;
}
