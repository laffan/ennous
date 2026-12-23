/**
 * A popover: a small floating panel tied to the button that opened it.
 * There is one way out of all of them — press anywhere else, or Escape —
 * so none carries a close button. A press outside still does what it was
 * going to do; the popover only gets out of its way.
 *
 * `openPopover(anchor, content)` returns its handle, or null when the
 * press closed this anchor's own popover (so a button can simply call it).
 */
import { onScreenChange } from "./keep-on-screen.js";

const GAP = 6;
const EDGE = 8;
let current = null;

/** The popover's place: under `anchor` when there is room, else above,
 *  lined up with its `align` edge and kept inside the window. */
export function popoverSpot(anchor, size, view, align = "end") {
  const left = align === "start" ? anchor.left : align === "center"
    ? anchor.left + anchor.width / 2 - size.width / 2 : anchor.right - size.width;
  const below = view.height - anchor.bottom - GAP - EDGE;
  const above = anchor.top - GAP - EDGE;
  const under = below >= size.height || below >= above;
  const height = Math.min(size.height, under ? below : above);
  return {
    left: Math.round(Math.max(EDGE, Math.min(left, view.width - size.width - EDGE))),
    top: Math.round(under ? anchor.bottom + GAP : anchor.top - GAP - height),
    maxHeight: Math.max(0, Math.round(under ? below : above)),
  };
}

export function closePopover() {
  current?.close();
}

export function openPopover(anchor, content, { align = "end", label, className = "", onClose, within } = {}) {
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

  const place = () => {
    if (!anchor.isConnected) { close(); return; }
    el.style.maxHeight = "";
    const spot = popoverSpot(anchor.getBoundingClientRect(), { width: el.offsetWidth, height: el.scrollHeight },
      { width: window.innerWidth, height: window.innerHeight }, align);
    el.style.left = `${spot.left}px`;
    el.style.top = `${spot.top}px`;
    el.style.maxHeight = `${spot.maxHeight}px`;
  };
  // `within(target)` lets a caller claim a press elsewhere as its own — a
  // colour picker opened from in here, say, which lives on the body.
  const isInside = (t) => el.contains(t) || anchor.contains(t) || !!within?.(t);
  const onPress = (e) => { if (!isInside(e.target)) close(); };
  const onKey = (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
    anchor.focus?.();
  };
  const stopWatching = onScreenChange(place);

  function close() {
    if (current !== handle) return;
    current = null;
    document.removeEventListener("pointerdown", onPress, true);
    window.removeEventListener("keydown", onKey, true);
    stopWatching();
    el.remove();
    anchor.setAttribute("aria-expanded", "false");
    onClose?.();
  }

  const handle = { el, anchor, close, place };
  current = handle;
  document.addEventListener("pointerdown", onPress, true);
  window.addEventListener("keydown", onKey, true);
  anchor.setAttribute("aria-expanded", "true");
  place();
  return handle;
}
