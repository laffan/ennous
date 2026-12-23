/**
 * The limited viewer inside Recover Desk Version (desk-backup-browser.js):
 * one backup's files as a tree, and a read-only preview of a document's
 * text. Nothing is unpacked — the tree comes from the backup's own
 * `.ennous/tree.json` and each preview reads one file out of the zip
 * (desk_backup_restore.rs). Notebooks, stacks and PDFs are listed but
 * not drawn; recovering the desk is how to open those.
 */

import { escHtml, typeIcons } from "./files-panel-shared.js";
import { button } from "../ui/controls.js";
import { errorText } from "../ui/dialog.js";
import { ICON_CHEVRON_DOWN } from "../ui/icons.js";

/** Special containers by the kind their id starts with. */
const SPECIAL_ICONS = {
  __inbox__: "inbox", __images__: "images", __pdfs__: "pdf", __archive__: "archive", __trash__: "trash",
};
/** Shown folded at first: rarely what a recovery is after. */
const FOLDED_SPECIALS = new Set(["__images__", "__pdfs__", "__archive__", "__trash__"]);

function specialKind(node) {
  const m = /^(__[a-z]+__):/.exec(node.id || "");
  return m ? m[1] : null;
}

function iconFor(node) {
  const kind = specialKind(node);
  if (kind && SPECIAL_ICONS[kind]) return typeIcons[SPECIAL_ICONS[kind]] || typeIcons.folder;
  return typeIcons[node.type] || typeIcons.document;
}

const isContainer = (node) => Array.isArray(node.children) && node.children.length > 0
  && ["folder", "project", "desk"].includes(node.type);

function countDocs(node) {
  let n = 0;
  for (const c of node.children || []) n += (c.type === "document" ? 1 : 0) + countDocs(c);
  return n;
}

function wordCount(text) {
  const words = String(text).trim().match(/\S+/g);
  return words ? words.length : 0;
}

const hint = (text) => `<p class="ui-help">${escHtml(text)}</p>`;

/** Draw `contents` (`{ tree, index, pdfs }`) into the two panes.
 *  `readFile` resolves a fileId to its text in this backup. */
export function renderBackupViewer(treeEl, previewEl, { contents, readFile }) {
  treeEl.innerHTML = "";
  previewEl.innerHTML = hint("Choose a document to read it as it was in this backup.");
  const docCount = countDocs(contents.tree);
  if (!docCount && !(contents.tree.children || []).some((c) => c.children?.length)) {
    treeEl.innerHTML = hint("This backup holds an empty desk.");
    return;
  }
  let previewToken = 0;

  const preview = async (node, row) => {
    treeEl.querySelector("[aria-current]")?.removeAttribute("aria-current");
    row.setAttribute("aria-current", "true");
    const token = ++previewToken;
    const title = `<h3 class="ui-label">${escHtml(node.name)}</h3>`;
    if (node.type !== "document") {
      const what = { notebook: "Notebooks", stack: "Stacks", pdf: "PDFs" }[node.type] || "Files like this";
      previewEl.innerHTML = title + hint(`${what} can't be shown here. Recover the desk to open it.`);
      return;
    }
    if (!node.fileId || !contents.index?.[node.fileId]) {
      previewEl.innerHTML = title + hint("This document's text isn't in the backup.");
      return;
    }
    previewEl.innerHTML = hint("Reading…");
    let text;
    try { text = await readFile(node.fileId); }
    catch (e) {
      if (token === previewToken) previewEl.innerHTML = title + hint(`Couldn't read it: ${errorText(e)}`);
      return;
    }
    if (token !== previewToken) return;
    const words = wordCount(text);
    previewEl.innerHTML = `
      <div class="ui-dialog-head"><div>${title}${hint(`${words} word${words === 1 ? "" : "s"}`)}</div>${button("Copy text", { kind: "quiet" })}</div>
      <pre></pre>`;
    previewEl.querySelector("pre").textContent = text;
    const copyBtn = previewEl.querySelector("button");
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = "Copied";
        setTimeout(() => { copyBtn.textContent = "Copy text"; }, 1400);
      } catch { copyBtn.textContent = "Couldn't copy"; }
    });
  };

  const renderLevel = (nodes, parent, depth) => {
    for (const node of nodes) {
      const container = isContainer(node);
      // An empty special (no Archive in use, an empty Trash) is noise.
      if (specialKind(node) && !container) continue;
      const row = document.createElement("button");
      row.type = "button";
      row.style.paddingLeft = `${4 + depth * 14}px`;
      row.setAttribute("role", "treeitem");
      row.innerHTML = `${container ? ICON_CHEVRON_DOWN : "<i></i>"}${iconFor(node)}<span class="ui-list-name">${escHtml(node.name || "Untitled")}</span>`;
      parent.append(row);
      if (!container) {
        row.addEventListener("click", () => void preview(node, row));
        continue;
      }
      const kids = Object.assign(document.createElement("div"), { className: "ui-list" });
      parent.append(kids);
      renderLevel(node.children, kids, depth + 1);
      const setOpen = (open) => {
        kids.hidden = !open;
        row.setAttribute("aria-expanded", String(open));
      };
      setOpen(depth > 0 || !FOLDED_SPECIALS.has(specialKind(node)));
      row.addEventListener("click", () => setOpen(kids.hidden));
    }
  };
  renderLevel(contents.tree.children || [], treeEl, 0);
}
