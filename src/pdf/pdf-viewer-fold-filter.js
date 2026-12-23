/**
 * The folded view's filter popover: which (type, colour) pairs of
 * annotation make folds, a switch each with its colour and a count. The filter itself is
 * pdf-viewer-folds.js's.
 */

import { escAttr, row, switchBox } from "../ui/controls.js";
import { openPopover } from "../ui/popover.js";

const TYPE_LABELS = {
  highlight: "Highlights",
  underline: "Underlines",
  ink: "Handwriting",
  note: "Notes",
  image: "Areas",
  text: "Text boxes",
};
const TYPE_ORDER = ["highlight", "underline", "ink", "note", "image", "text"];

/**
 * @param {object} src
 * @param {function} src.combos  () => Map key → { type, color, count }
 * @param {function} src.active  () => Set of the keys folding now
 * @param {function} src.toggle  (key, on) => void — a pair was ticked or unticked
 */
export function createFoldFilterPopup(src) {
  let popup = null;

  function attach(filterBtn) {
    filterBtn.addEventListener("click", () => {
      popup = openPopover(filterBtn, content(), { align: "start", label: "Fold annotations", className: "pdf-fold-filter", onClose: () => { popup = null; } });
    });
  }

  function content() {
    const active = src.active();
    const rank = (t) => (TYPE_ORDER.indexOf(t) === -1 ? 99 : TYPE_ORDER.indexOf(t));
    const combos = [...src.combos().entries()].sort((a, b) =>
      rank(a[1].type) !== rank(b[1].type) ? rank(a[1].type) - rank(b[1].type) : a[1].color < b[1].color ? -1 : 1);
    const el = document.createElement("div");
    el.innerHTML = `<h3 class="ui-label">Fold annotations</h3>` + (combos.length
      ? combos.map(([key, c], i) => row({
        for: `pdf-fold-${i}`,
        label: `<i class="pdf-fold-filter-dot" style="background:${escAttr(c.color || "#ffff00")}"></i>${escAttr(TYPE_LABELS[c.type] || c.type)} <span class="ui-help">${c.count}</span>`,
        control: switchBox(`pdf-fold-${i}`, active.has(key), { "data-key": key }),
      })).join("")
      : `<p class="ui-help">No annotations yet</p>`);
    el.addEventListener("change", ({ target }) => src.toggle(target.dataset.key, target.checked));
    return el;
  }

  return { attach, close: () => popup?.close() };
}
