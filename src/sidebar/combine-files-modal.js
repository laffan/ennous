/**
 * "Combine Files", from the multi-select view when every selected item is
 * a Doc: name the new document (it becomes its H1 title), put the source
 * files in order before they become its tabs, and optionally move the
 * originals to Trash.
 */

import { escAttr, row, switchBox } from "../ui/controls.js";
import { openNameDialog } from "../ui/dialog.js";
import { DRAG_HANDLE_SVG } from "./files-panel-shared.js";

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

  function renderList() {
    list.innerHTML = order.map((d, i) => `
      <li><span class="dialog-files-grip" data-idx="${i}" aria-label="Drag to reorder">${DRAG_HANDLE_SVG}</span>${escAttr(d.name || "Untitled")}</li>`).join("");
    wireReorder();
  }

  // Pointer-based drag reorder (works on touch too) — mirrors the stack
  // list view. A thin marker line shows the drop position; on release the
  // dragged entry is spliced to the target slot and the list re-renders.
  function wireReorder() {
    list.querySelectorAll(".dialog-files-grip").forEach((handle) => {
      handle.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        const dragIdx = parseInt(handle.dataset.idx, 10);
        const rows = Array.from(list.querySelectorAll("li"));
        const dragRow = rows[dragIdx];
        if (!dragRow) return;
        dragRow.classList.add("is-dragging");

        const computeTarget = (clientY) => {
          for (let j = 0; j < rows.length; j++) {
            const rect = rows[j].getBoundingClientRect();
            if (clientY < rect.top + rect.height / 2) return j;
          }
          return rows.length;
        };

        const onMove = (ev) => {
          const targetIdx = computeTarget(ev.clientY);
          list.querySelectorAll(".dialog-files-drop").forEach((d) => d.remove());
          if (targetIdx !== dragIdx && targetIdx !== dragIdx + 1) {
            const marker = document.createElement("li");
            marker.className = "dialog-files-drop";
            list.insertBefore(marker, rows[targetIdx] || null);
          }
        };

        const onUp = (ev) => {
          document.removeEventListener("pointermove", onMove);
          document.removeEventListener("pointerup", onUp);
          dragRow.classList.remove("is-dragging");
          list.querySelectorAll(".dialog-files-drop").forEach((d) => d.remove());
          const targetIdx = computeTarget(ev.clientY);
          if (targetIdx !== dragIdx && targetIdx !== dragIdx + 1) {
            const arr = order;
            const [moved] = arr.splice(dragIdx, 1);
            const insertAt = targetIdx > dragIdx ? targetIdx - 1 : targetIdx;
            arr.splice(insertAt, 0, moved);
            renderList();
          }
        };

        document.addEventListener("pointermove", onMove);
        document.addEventListener("pointerup", onUp);
      });
    });
  }

  renderList();
}
