/**
 * "Combine Files", from the multi-select view when every selected item is
 * a Doc: name the new document (it becomes its H1 title), put the source
 * files in order before they become its tabs, and optionally move the
 * originals to Trash.
 */

import { escAttr, row, switchBox } from "../ui/controls.js";
import { openNameDialog } from "../ui/dialog.js";
import { installReorder, reorderGrip } from "../ui/reorder-list.js";

/**
 * @param state  AppState
 * @param docs   ordered array of `{ fileId, name }` for the selected docs
 */
export function openCombineFilesModal(state, docs) {
  const order = (docs || []).filter((d) => d && d.fileId);
  if (order.length < 2) return;

  const { el } = openNameDialog({
    title: "Combine files",
    initialValue: "Combined Document",
    confirmLabel: "Combine",
    working: "Combining…",
    width: 400,
    rows: `
      ${row({ label: "Delete the originals", for: "combine-delete", control: switchBox("combine-delete", false), help: "They go to the Trash." })}
      <div class="ui-section"><h3 class="ui-label">Tabs, in order</h3><ul class="dialog-files"></ul></div>`,
    onConfirm: async (name, dialog) => {
      state.clearSelectedDocs();
      await state.combineDocsIntoDoc(order.map((d) => d.fileId), {
        name,
        deleteOriginals: dialog.querySelector("#combine-delete").checked,
      });
    },
  });
  const list = el.querySelector(".dialog-files");

  const draw = () => { list.innerHTML = order.map((d) => `<li>${reorderGrip}${escAttr(d.name || "Untitled")}</li>`).join(""); };
  installReorder(list, (from, to) => { order.splice(to, 0, ...order.splice(from, 1)); draw(); });
  draw();
}
