/**
 * A popover: a small floating panel tied to the button that opened it.
 * There is one way out of all of them — press anywhere else, or Escape —
 * so none carries a close button. A press outside still does what it was
 * going to do; the popover only gets out of its way.
 *
 * `openPopover(anchor, content)` returns its handle, or null when the
 * press closed this anchor's own popover (so a button can simply call it).
 * `onEscape` returning true keeps it open (a name being edited in it).
 * `onClose(press)` gets the pointerdown outside that closed it, if one did.
 */
import { onScreenChange } from "./keep-on-screen.js";

const GAP = 6;
const EDGE = 8;
let current = null;

/** Beside `panel`, level with the anchor's top, on whichever side of it
 *  has more room; null when neither has enough. For options about what the
 *  panel shows, which would otherwise be behind them. */
export function besideSpot(anchor, panel, size, view) {
  const before = panel.left - GAP - EDGE;
  const after = view.width - panel.right - GAP - EDGE;
  if (Math.max(before, after) < size.width) return null;
  const height = Math.min(size.height, view.height - 2 * EDGE);
  return {
    left: Math.round(before >= after ? panel.left - GAP - size.width : panel.right + GAP),
    top: Math.round(Math.max(EDGE, Math.min(anchor.top, view.height - EDGE - height))),
    maxHeight: Math.round(view.height - 2 * EDGE),
  };
}

/** The popover's place: under `anchor` when there is room, else above
 *  (`above`: the other way about, for what mustn't cover what is below),
 *  lined up with its `align` edge and kept inside the window. */
export function popoverSpot(anchor, size, view, align = "end", preferAbove = false) {
  const left = align === "start" ? anchor.left : align === "center"
    ? anchor.left + anchor.width / 2 - size.width / 2 : anchor.right - size.width;
  const below = view.height - anchor.bottom - GAP - EDGE;
  const above = anchor.top - GAP - EDGE;
  const under = preferAbove ? above < size.height && below > above : below >= size.height || below >= above;
  const height = Math.min(size.height, under ? below : above);
  return {
    left: Math.round(Math.max(EDGE, Math.min(left, view.width - size.width - EDGE))),
    top: Math.round(under ? anchor.bottom + GAP : anchor.top - GAP - height),
    maxHeight: Math.max(0, Math.round(under ? below : above)),
  };
}

/** `from`, as tall as the bar the anchor is in, so that a popover hangs
 *  from the bar and not over its edge. */
function clearOfBar(anchor, from) {
  const bar = anchor.closest?.(".ui-bar")?.getBoundingClientRect();
  return bar ? { left: from.left, right: from.right, width: from.width, top: bar.top, bottom: bar.bottom } : from;
}

/** How high the thing `anchor` is in is stacked. */
function stackedAt(anchor) {
  if (!(anchor instanceof Element)) return 0;
  let top = anchor;
  while (top.parentElement && top.parentElement !== document.body) top = top.parentElement;
  return Number(getComputedStyle(top).zIndex) || 0;
}

/** An anchor that is a place rather than an element: `at` is a DOMRect. */
export const rectAnchor = (at) => ({
  getBoundingClientRect: () => at, isConnected: true, contains: () => false, setAttribute() {},
});

export function closePopover() {
  current?.close();
}

export function openPopover(anchor, content, { align = "end", label, className = "", onClose, onEscape, within, beside, above } = {}) {
  const again = current?.anchor === anchor;
  current?.close();
  if (again) return null;

  const el = document.createElement("div");
  el.className = `ui ui-float ui-popover${className ? ` ${className}` : ""}`;
  el.setAttribute("role", "dialog");
  if (label) el.setAttribute("aria-label", label);
  if (typeof content === "string") el.innerHTML = content;
  else el.append(content);
  document.body.appendChild(el);
  // From inside a modal, or the Courier's sheet, it opens over that.
  const under = stackedAt(anchor);
  if (under >= Number(getComputedStyle(el).zIndex)) el.style.zIndex = Math.max(9999, under + 1);

  const place = () => {
    if (!anchor.isConnected) { close(); return; }
    el.style.maxHeight = "";
    const from = anchor.getBoundingClientRect();
    const size = { width: el.offsetWidth, height: el.scrollHeight };
    const view = { width: window.innerWidth, height: window.innerHeight };
    const spot = (beside && besideSpot(from, beside.getBoundingClientRect(), size, view)) || popoverSpot(clearOfBar(anchor, from), size, view, align, above);
    el.style.left = `${spot.left}px`;
    el.style.top = `${spot.top}px`;
    el.style.maxHeight = `${spot.maxHeight}px`;
  };
  // `within(target)` lets a caller claim a press elsewhere as its own — a
  // colour picker opened from in here, say, which lives on the body.
  const isInside = (t) => el.contains(t) || anchor.contains(t) || !!within?.(t);
  const onPress = (e) => { if (!isInside(e.target)) close(e); };
  const onKey = (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    if (onEscape?.()) return;
    // Back to the button, unless the caret never left what is being written.
    const inside = el.contains(document.activeElement) || document.activeElement === document.body;
    close();
    if (inside) anchor.focus?.();
  };
  const stopWatching = onScreenChange(place);

  function close(press) {
    if (current !== handle) return;
    current = null;
    document.removeEventListener("pointerdown", onPress, true);
    window.removeEventListener("keydown", onKey, true);
    stopWatching();
    el.remove();
    anchor.setAttribute("aria-expanded", "false");
    onClose?.(press);
  }

  const handle = { el, anchor, close, place };
  current = handle;
  document.addEventListener("pointerdown", onPress, true);
  window.addEventListener("keydown", onKey, true);
  anchor.setAttribute("aria-expanded", "true");
  place();
  return handle;
}
