/**
 * The dialog behind "Split Headings to Files" and "Convert Headings to
 * Tabs": pick one of the heading levels that occur in a document, and see
 * what comes of it before going ahead.
 */

import { escAttr, row, select, switchBox } from "../ui/controls.js";
import { openDialog, showNotice } from "../ui/dialog.js";
import { findNode, findNodeByFileId } from "../state/tree-helpers.js";
import { getDocContent, listHeadingLevels } from "../state/state-split-combine.js";

/** The document to work on: an explicit tree node (sidebar row menu), or
 *  the open one (command palette). Null when it isn't a document. */
function resolveNode(state, nodeId) {
  const node = nodeId ? findNode(state.fileTree, nodeId)
    : state.currentFileId ? findNodeByFileId(state.fileTree, state.currentFileId) : null;
  return node?.type === "document" && node.fileId ? node : null;
}

/**
 * `switches` are `{ key, label, help }`, off to begin with. `preview(content,
 * level, on, node)` lists the names that would be made; `run(node, level,
 * on)` does it. `on` holds the switches by key.
 */
export async function openHeadingLevelDialog(state, nodeId, { title, none, what, confirmLabel, working, switches, preview, run }) {
  const node = resolveNode(state, nodeId);
  if (!node) return;
  const content = await getDocContent(state, node.fileId);
  const levels = listHeadingLevels(content);
  if (!levels.length) { void showNotice(title, none); return; }

  const on = Object.fromEntries(switches.map((s) => [s.key, false]));
  const dialog = openDialog({
    title,
    width: 400,
    body: `
      ${row({ label: "Headings", for: "heading-level", className: "is-form", control: select("heading-level", levels.map((l) => [l, `Level ${l} (${"#".repeat(l)})`]), levels[0]) })}
      ${switches.map((s) => row({ label: s.label, for: `heading-${s.key}`, control: switchBox(`heading-${s.key}`, false, { "data-key": s.key }), help: s.help })).join("")}
      <div class="ui-section"><h3 class="ui-label"></h3><ul class="dialog-files"></ul></div>`,
    buttons: [{ id: "ok", label: confirmLabel, kind: "primary", run: (say) => { say(working); return run(node, +level.value, on); } }],
  });
  const level = dialog.el.querySelector("select");
  const paint = () => {
    const names = preview(content, +level.value, on, node);
    dialog.el.querySelector(".ui-label").textContent = `${names.length} ${what}${names.length === 1 ? "" : "s"}`;
    dialog.el.querySelector(".dialog-files").innerHTML = names.map((n) => `<li>${escAttr(n)}</li>`).join("");
    dialog.button("ok").disabled = !names.length;
  };
  dialog.el.addEventListener("change", (e) => {
    if (e.target.dataset.key) on[e.target.dataset.key] = e.target.checked;
    paint();
  });
  paint();
}
