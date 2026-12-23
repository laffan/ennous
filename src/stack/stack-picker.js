/**
 * The files to add to a stack: click one (or Return on the marked row) to
 * add it, or tick several and add them together.
 */

import { findNode } from "../state/tree-helpers.js";
import { typeIcons } from "../sidebar/files-panel-shared.js";
import { escAttr } from "../ui/controls.js";
import { openDialog } from "../ui/dialog.js";

const ELIGIBLE_TYPES = new Set(["document", "notebook", "pdf", "project"]);

export function openStackFilePicker(state, onPick) {
  // Collect eligible files from the active desk
  const leaves = [];
  const deskId = state.settings?.activeDeskId;
  const deskNode = deskId ? findNode(state.fileTree, deskId) : null;
  const root = deskNode ? deskNode.children : state.fileTree;

  function walk(nodes, breadcrumb) {
    for (const node of nodes) {
      if (node.id?.startsWith("__trash__") || node.id?.startsWith("__images__")) continue;
      // Project PDF aliases mirror a desk PDF that's already listed.
      if (node.pdfAlias) continue;
      const eligibleId = node.type === "project" ? node.id : node.fileId;
      if (ELIGIBLE_TYPES.has(node.type) && eligibleId) {
        leaves.push({
          fileId: eligibleId,
          type: node.type,
          name: node.name,
          breadcrumb,
        });
      }
      if (node.children?.length) {
        const skipInbox = node.id?.startsWith("__inbox__");
        walk(node.children, skipInbox ? breadcrumb : (breadcrumb ? breadcrumb + " / " + node.name : node.name));
      }
    }
  }
  walk(root, "");

  const ticked = new Set();
  let shown = leaves;
  let at = 0;

  const d = openDialog({
    title: "Add to the stack", width: 480, tall: true, className: "stack-picker",
    body: `<input class="ui-field" type="search" placeholder="Search files" autocomplete="off" spellcheck="false" data-own-keys="Enter" /><div class="ui-list"></div>`,
    buttons: [{ id: "add", label: "Add", kind: "primary", disabled: true, run: () => add(leaves.filter((l) => ticked.has(l.fileId))) }],
  });
  const input = d.el.querySelector("input");
  const list = d.el.querySelector(".ui-list");

  function add(items) {
    d.close();
    for (const item of items) onPick(item.fileId, item.type, item.name);
  }

  function draw() {
    const q = input.value.toLowerCase().trim();
    shown = q ? leaves.filter((l) => l.name.toLowerCase().includes(q) || l.breadcrumb.toLowerCase().includes(q)) : leaves;
    list.innerHTML = shown.map((l, i) => `
      <button type="button" data-i="${i}" tabindex="-1"><span class="ui-tick" role="checkbox" aria-label="Add with others" aria-checked="${ticked.has(l.fileId)}"></span>${
        typeIcons[l.type] || typeIcons.document}<span class="ui-list-name">${escAttr(l.name)}</span>${
        l.breadcrumb ? `<span class="ui-help">${escAttr(l.breadcrumb)}</span>` : ""}</button>`).join("") || `<p class="ui-help">No files found.</p>`;
    mark(0);
  }

  function mark(i) {
    at = Math.max(0, Math.min(shown.length - 1, i));
    list.querySelector("[aria-current]")?.removeAttribute("aria-current");
    const row = list.children[at];
    if (row?.dataset.i) { row.setAttribute("aria-current", "true"); row.scrollIntoView({ block: "nearest" }); }
  }

  list.addEventListener("click", (e) => {
    const item = shown[e.target.closest("button")?.dataset.i];
    if (!item) return;
    const tick = e.target.closest(".ui-tick");
    if (!tick) { add([item]); return; }
    if (!ticked.delete(item.fileId)) ticked.add(item.fileId);
    tick.setAttribute("aria-checked", String(ticked.has(item.fileId)));
    const b = d.button("add");
    b.disabled = !ticked.size;
    b.textContent = ticked.size ? `Add ${ticked.size}` : "Add";
    input.focus();
  });
  input.addEventListener("input", draw);
  input.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) mark(at + step);
    else if (e.key === "Enter" && !e.isComposing) {
      if (ticked.size) d.button("add").click();
      else if (shown[at]) add([shown[at]]);
    } else return;
    e.preventDefault();
  });

  draw();
  input.focus();
}
