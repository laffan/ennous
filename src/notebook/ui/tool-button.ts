import { h } from "./dom-helpers";
import { icon } from "./icons";

/** A button of the notebook's toolbar or corner row. Mark it in use with
 *  `aria-pressed`. */
export function toolButton(def: { iconName: string; label: string; shortcut?: string }, onClick: (e: MouseEvent) => void): HTMLButtonElement {
  return h("button", {
    cls: "ui-icon-button",
    title: def.shortcut ? `${def.label} (${def.shortcut})` : def.label,
    attrs: { type: "button", "aria-label": def.label },
    children: [icon(def.iconName, 20)],
    onClick,
  });
}
