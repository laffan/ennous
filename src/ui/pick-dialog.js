/**
 * Pick one from a list: a desk to send to, a folder to import into. The
 * choice is the act, so there is no main button.
 *
 * `items` are `{ label, icon, mark, depth }`: `icon` and `mark` (after the
 * name) are SVG, `depth` nests it. `onPick(item)` runs once the dialog has
 * gone; what goes wrong in it is told under `failed`.
 */
import { escAttr } from "./controls.js";
import { errorText, openDialog, showNotice } from "./dialog.js";

export function openPickDialog({ title, note = "", items, onPick, failed = "That didn't work", width = 360 }) {
  const d = openDialog({
    title, width,
    body: `${note ? `<p class="ui-dialog-text">${escAttr(note)}</p>` : ""}<div class="ui-list pick-list">${items.map((it, i) =>
      `<button type="button" data-i="${i}" style="--depth:${it.depth || 0}">${it.icon || ""}<span class="ui-list-name">${escAttr(it.label)}</span>${it.mark || ""}</button>`).join("")}</div>`,
  });
  const list = d.el.querySelector(".pick-list");
  installListKeys(list);
  list.addEventListener("click", async (e) => {
    const item = items[e.target.closest("button")?.dataset.i];
    if (!item) return;
    d.close();
    try { await onPick(item); }
    catch (err) {
      console.error(`${title}:`, err);
      void showNotice(failed, errorText(err));
    }
  });
  list.querySelector("button")?.focus({ focusVisible: false });
  return d;
}

/** The arrow keys walk a `.ui-list`'s buttons. */
export function installListKeys(list) {
  list.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const rows = [...list.querySelectorAll("button")].filter((b) => b.offsetParent);
    const at = rows.indexOf(document.activeElement) + step;
    rows[Math.max(0, Math.min(rows.length - 1, at))]?.focus();
  });
}
