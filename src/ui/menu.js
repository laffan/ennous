/**
 * A menu: a list in a popover (popover.js) that closes on a choice.
 *
 * `items` are `{ label, icon, onPick, value, current, danger, group, style }` —
 * `label` is text, `icon` an SVG, `group` a heading put above the first item that carries
 * it, `style` inline CSS (a font offered in its own face). `onHover(item)`
 * follows the pointer and the arrow keys, with null once they leave, for
 * a menu that previews what it offers.
 */
import { escAttr } from "./controls.js";
import { openPopover } from "./popover.js";

export function openMenu(anchor, items, { label, onHover, onClose, ...options } = {}) {
  const list = document.createElement("div");
  list.className = "ui-list";
  list.setAttribute("role", "menu");
  list.innerHTML = items.map((it, i) =>
    `${it.group && it.group !== items[i - 1]?.group ? `<p class="ui-help">${escAttr(it.group)}</p>` : ""}<button type="button" role="menuitem" data-i="${i}"${
      it.danger ? ' class="danger"' : ""}${it.current ? ' aria-current="true"' : ""}${it.style ? ` style="${escAttr(it.style)}"` : ""}>${it.icon || ""}${escAttr(it.label)}</button>`).join("");
  const popover = openPopover(anchor, list, { className: "ui-menu", label, ...options, onClose: () => { onHover?.(null); onClose?.(); } });
  if (!popover) return null;

  const buttons = [...list.querySelectorAll("button")];
  const itemOf = (el) => items[el?.closest?.("button")?.dataset.i];
  list.addEventListener("click", (e) => {
    const it = itemOf(e.target);
    if (!it) return;
    popover.close();
    it.onPick?.(it);
  });
  list.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = buttons.indexOf(document.activeElement) + step;
    buttons[Math.max(0, Math.min(buttons.length - 1, at))].focus();
    onHover?.(itemOf(document.activeElement));
  });
  if (onHover) {
    list.addEventListener("pointerover", (e) => { if (itemOf(e.target)) onHover(itemOf(e.target)); });
    list.addEventListener("pointerleave", () => onHover(null));
  }
  const first = buttons.find((b) => b.hasAttribute("aria-current")) || buttons[0];
  first?.scrollIntoView({ block: "nearest" });
  first?.focus({ preventScroll: true, focusVisible: false });
  return popover;
}
