/* src/notebook/drawing/layers-panel.ts
 *
 * The layers button and its popover. Backed by notebook state (not the
 * engine directly) so future non-drawing shape types on layers get the
 * same UI for free.
 *
 * A row a layer: click its name to draw on it, double-click to rename it;
 * then up, down, hide, lock and delete.
 */

import type { DrawingState } from "../state";
import { h } from "../ui/dom-helpers";
import { icon } from "../ui/icons";
import { toolButton } from "../ui/tool-button";
// @ts-ignore — sibling JS module
import { button, escAttr } from "../../ui/controls.js";
// @ts-ignore — sibling JS module
import { iconButton } from "../../ui/icons.js";
// @ts-ignore — sibling JS module
import { openPopover } from "../../ui/popover.js";

export function createLayersPanel(state: DrawingState): { root: HTMLElement } {
  const root = toolButton({ iconName: "layers-stack", label: "Layers" }, open);
  let popover: { close(): void; place(): void } | null = null;
  const panel = h("div");
  let stopRenaming: ((save: boolean) => void) | null = null;

  function open(): void {
    render();
    popover = openPopover(root, panel, {
      align: "center",
      label: "Layers",
      className: "nb-popover nb-layers",
      beside: state.drawingToolbarVertical ? root.closest(".notebook-toolbar") : undefined,
      onEscape: () => { if (!stopRenaming) return false; stopRenaming(false); return true; },
      onClose: () => { popover = null; stopRenaming = null; },
    });
  }

  function render(): void {
    const act = (name: string, glyph: string, label: string, { disabled = false, danger = false } = {}): string =>
      iconButton(icon(glyph, 16).innerHTML, label, { className: danger ? "danger" : "", attrs: `data-act="${name}"${disabled ? " disabled" : ""}` });
    const last = state.layers.length - 1;
    panel.innerHTML = `<h4 class="ui-label">Layers</h4>
      ${state.layers.map((l, i) => `<div class="nb-layer${l.hidden ? " is-hidden" : ""}" data-layer="${escAttr(l.id)}" aria-current="${l.id === state.activeLayerId}">
        <button type="button" class="nb-layer-name" title="Double-click to rename">${escAttr(l.name)}</button>
        ${act("up", "chevron-up", "Move up", { disabled: i === 0 })}${act("down", "chevron-down", "Move down", { disabled: i === last })}
        ${act("hide", l.hidden ? "eye-off" : "eye", l.hidden ? "Show layer" : "Hide layer")}${act("lock", l.locked ? "lock-closed" : "lock-open", l.locked ? "Unlock" : "Lock")}
        ${act("delete", "trash", "Delete layer", { disabled: last === 0, danger: true })}
      </div>`).join("")}
      ${button("Add layer", { attrs: { "data-act": "add" } })}`;
    popover?.place();
  }

  panel.addEventListener("click", (e) => {
    const target = e.target as Element;
    const id = target.closest<HTMLElement>("[data-layer]")?.dataset.layer || "";
    const layer = state.layers.find((l) => l.id === id);
    const action = target.closest<HTMLElement>("[data-act]")?.dataset.act;
    if (action === "add") state.addLayer();
    else if (!layer) return;
    else if (action === "up") state.moveLayerUp(id);
    else if (action === "down") state.moveLayerDown(id);
    else if (action === "hide") state.setLayerHidden(id, !layer.hidden);
    else if (action === "lock") state.setLayerLocked(id, !layer.locked);
    else if (action === "delete") state.deleteLayer(id);
    else if (target.closest(".nb-layer-name") && id !== state.activeLayerId) state.setActiveLayer(id);
  });

  panel.addEventListener("dblclick", (e) => {
    const name = (e.target as Element).closest(".nb-layer-name");
    const layer = state.layers.find((l) => l.id === name?.closest<HTMLElement>("[data-layer]")?.dataset.layer);
    if (!name || !layer) return;
    const input = h("input", { cls: "ui-field", attrs: { type: "text", "aria-label": "Layer name" } });
    input.value = layer.name;
    const finish = stopRenaming = (save: boolean) => {
      if (stopRenaming !== finish) return;
      stopRenaming = null;
      const next = input.value.trim();
      if (save && next && next !== layer.name) state.renameLayer(layer.id, next);
      render();
    };
    input.addEventListener("blur", () => finish(true));
    input.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") finish(true);
    });
    name.replaceWith(input);
    input.focus();
    input.select();
  });

  state.addEventListener("change", ((e: CustomEvent) => {
    const keys: string[] = e.detail?.keys || [];
    if (!popover) return;
    if (state.drawingToolbarMinimized) popover.close();
    else if (!stopRenaming && (keys.includes("layers") || keys.includes("activeLayerId"))) render();
  }) as EventListener);

  return { root };
}
