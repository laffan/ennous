/**
 * A stack's items as a list: put them in order by dragging, or take them
 * out. Opened by the button beside the floating add button.
 */

import { typeIcons } from "../sidebar/files-panel-shared.js";
import { findNodeByFileId } from "../state/tree-helpers.js";
import { escAttr } from "../ui/controls.js";
import { openDialog } from "../ui/dialog.js";
import { ICON_CLOSE, iconButton } from "../ui/icons.js";
import { installReorder, reorderGrip } from "../ui/reorder-list.js";

export function openStackList(stack, state) {
  const { el } = openDialog({ title: "Items in this stack", width: 400, cancelLabel: "Done", body: `<ul class="dialog-files stack-list"></ul>` });
  const list = el.querySelector("ul");
  const items = stack._items;

  function draw() {
    list.innerHTML = items.map((item) => `
      <li${item.open ? "" : ' class="is-closed"'}>${reorderGrip}${typeIcons[item.fileType] || typeIcons.document}
        <span class="ui-list-name">${escAttr(resolveName(item, state))}</span>
        ${item.open ? "" : `<span class="ui-help">Closed</span>`}
        ${iconButton(ICON_CLOSE, "Remove from the stack", { attrs: `data-remove="${escAttr(item.id)}"` })}</li>`).join("")
      || `<li class="ui-help">Nothing in it yet.</li>`;
    items.forEach((item, i) => { if (item.spineColor) list.children[i].querySelector(".tree-type-icon")?.style.setProperty("color", item.spineColor); });
  }

  list.addEventListener("click", (e) => {
    const id = e.target.closest("[data-remove]")?.dataset.remove;
    const item = id && items.find((x) => String(x.id) === id);
    if (!item) return;
    stack.removeItem(item.id);
    draw();
  });
  installReorder(list, (from, to) => {
    const columns = [...stack._columnsEl.querySelectorAll(".stack-column")];
    const moved = columns.splice(from, 1)[0];
    items.splice(to, 0, ...items.splice(from, 1));
    if (moved) stack._columnsEl.insertBefore(moved, columns[to] || stack._trailResize);
    draw();
  });
  draw();
}

function resolveName(item, state) {
  if (item.name) return item.name;
  const node = findNodeByFileId(state.fileTree, item.fileId);
  return node?.name || "Untitled";
}
