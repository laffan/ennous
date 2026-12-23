/**
 * Dragging a dialog's list of files into another order (.dialog-files):
 * by the grip at the head of each `<li>`, with a line where it will land.
 * `onMove(from, to)` gets the two places, `to` being where the row is once
 * it has left its own; redraw the list there.
 */
import { ICON_GRIP } from "./icons.js";

export const reorderGrip = `<span class="dialog-files-grip" aria-label="Drag to reorder">${ICON_GRIP}</span>`;

export function installReorder(list, onMove) {
  list.addEventListener("pointerdown", (e) => {
    const row = e.target.closest?.(".dialog-files-grip")?.closest("li");
    if (!row || e.button) return;
    e.preventDefault();
    const rows = [...list.querySelectorAll("li")];
    const from = rows.indexOf(row);
    const line = Object.assign(document.createElement("li"), { className: "dialog-files-drop" });
    let to = from;
    row.classList.add("is-dragging");

    const move = (ev) => {
      let slot = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
      if (slot < 0) slot = rows.length;
      to = slot > from ? slot - 1 : slot;
      if (to === from) line.remove();
      else list.insertBefore(line, rows[slot] || null);
    };
    const done = (ev) => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", done);
      document.removeEventListener("pointercancel", done);
      row.classList.remove("is-dragging");
      line.remove();
      if (ev.type === "pointerup" && to !== from) onMove(from, to);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", done);
    document.addEventListener("pointercancel", done);
  });
}
