/**
 * Shared helpers for the files panel and its sibling sub-modules
 * (files-panel-local-sync.js, etc.). Keeping these in their own file
 * avoids circular imports between files-panel.js and modules that
 * render rows on its behalf.
 */

import { isProjectSupplementary } from "../state/tree-helpers.js";
import { customIconSvg } from "../ui/custom-icons.js";
import { row, select } from "../ui/controls.js";
import { openNameDialog } from "../ui/dialog.js";

/**
 * Build outline-number labels (keyed by node id) for every row inside a
 * project that has `showNumbers` enabled. Nested containers get dotted
 * sub-numbers (1, 1.1, 1.2, 2, …). `isSkippable(node)` filters specials /
 * tab markers; `isInbox(id)` excludes the Inbox pseudo-project.
 *
 * The numbers are the main document's running order, so only what
 * belongs to it is counted: notes, notebooks, stacks and the PDFs folder
 * (`isProjectSupplementary`) go unnumbered and take no number from the
 * documents after them.
 */
export function computeNumberLabels(tree, isSkippable, isInbox) {
  const labels = new Map();
  const numberChildren = (node, prefix) => {
    let i = 0;
    for (const c of node.children || []) {
      if (isSkippable(c) || isProjectSupplementary(c)) continue;
      i += 1;
      const label = prefix ? `${prefix}.${i}` : String(i);
      labels.set(c.id, label);
      if (c.children && c.children.length) numberChildren(c, label);
    }
  };
  const walk = (nodes) => {
    for (const n of nodes || []) {
      if (n.type === "project" && n.showNumbers && !isInbox(n.id)) numberChildren(n, "");
      else if (n.children) walk(n.children);
    }
  };
  walk(tree);
  return labels;
}

// SVG icons for the tree-item types
/** The house outline that marks a Local Folder — the mount in the tree
 *  and the Add menu's Add Local Folder. (A local desk in the desk
 *  switcher wears a map pin instead.) Strokes only; the host sets
 *  colour and width. */
export const LOCAL_HOUSE_PATHS = `<path d="M1.75 8 8 2.25 14.25 8" /><path d="M3.75 6.5V13.75h8.5V6.5" />`;

export const typeIcons = {
  document: `<svg viewBox="0 0 16 16" class="tree-type-icon"><line x1="4" y1="4" x2="12" y2="4" /><line x1="4" y1="8" x2="12" y2="8" /><line x1="4" y1="12" x2="9" y2="12" /></svg>`,
  documentLocked: `<svg viewBox="0 0 16 16" class="tree-type-icon locked-style-icon"><line x1="4" y1="4" x2="12" y2="4" /><line x1="4" y1="8" x2="12" y2="8" /><line x1="4" y1="12" x2="9" y2="12" /><circle cx="13" cy="13" r="1.5" /></svg>`,
  documentFlagged: `<svg viewBox="0 0 16 16" class="tree-type-icon flagged-icon"><line x1="4" y1="4" x2="12" y2="4" /><line x1="4" y1="8" x2="12" y2="8" /><line x1="4" y1="12" x2="9" y2="12" /></svg>`,
  // Folder: a tabbed folder outline, same stroke as the other glyphs;
  // flagged fills it, as a flagged project fills its triangle.
  folder: `<svg viewBox="0 0 16 16" class="tree-type-icon"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.5 1.5h4.7A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" /></svg>`,
  folderFlagged: `<svg viewBox="0 0 16 16" class="tree-type-icon flagged-icon"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.5 1.5h4.7A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" /></svg>`,
  project: `<svg viewBox="0 0 16 16" class="tree-type-icon"><polygon points="8,1 15,15 1,15" /></svg>`,
  projectFlagged: `<svg viewBox="0 0 16 16" class="tree-type-icon flagged-icon"><polygon points="8,1 15,15 1,15" /></svg>`,
  notebook: `<svg viewBox="0 0 16 16" class="tree-type-icon notebook-icon"><circle cx="4" cy="4" r="1" /><circle cx="8" cy="4" r="1" /><circle cx="12" cy="4" r="1" /><circle cx="4" cy="8" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="12" cy="8" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="8" cy="12" r="1" /><circle cx="12" cy="12" r="1" /></svg>`,
  notebookFlagged: `<svg viewBox="0 0 16 16" class="tree-type-icon notebook-icon flagged-icon"><circle cx="4" cy="4" r="1" /><circle cx="8" cy="4" r="1" /><circle cx="12" cy="4" r="1" /><circle cx="4" cy="8" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="12" cy="8" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="8" cy="12" r="1" /><circle cx="12" cy="12" r="1" /></svg>`,
  // Proofread notebook: the notebook dot-grid with its middle row of
  // dots replaced by a solid rule — the page the proof is cut across.
  proofNotebook: `<svg viewBox="0 0 16 16" class="tree-type-icon notebook-icon"><circle cx="4" cy="4" r="1" /><circle cx="8" cy="4" r="1" /><circle cx="12" cy="4" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="8" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><line x1="2.5" y1="8" x2="13.5" y2="8" /></svg>`,
  // Gutter notebook: the notebook dot-grid with its left and right dot columns
  // replaced by vertical rules, echoing the lines that bracket the docked canvas.
  gutter: `<svg viewBox="0 0 16 16" class="tree-type-icon notebook-icon gutter-icon"><line x1="4" y1="3" x2="4" y2="13" /><circle cx="8" cy="4" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="8" cy="12" r="1" /><line x1="12" y1="3" x2="12" y2="13" /></svg>`,
  syncedFolder: `<svg viewBox="0 0 16 16" class="tree-type-icon"><circle cx="8" cy="8" r="6" /><line x1="2" y1="8" x2="14" y2="8" /></svg>`,
  syncedFolderBroken: `<svg viewBox="0 0 16 16" class="tree-type-icon sync-broken-icon"><circle cx="8" cy="8" r="6" /><polyline points="2,8 5,8 6,6 7,10 8,6 9,10 10,8 14,8" /></svg>`,
  inbox: `<svg viewBox="0 0 16 16" class="tree-type-icon"><polyline points="2 9 5 9 6.5 11 9.5 11 11 9 14 9" /><path d="M3 2h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z" /></svg>`,
  // Images folder: a centered square with the same rounded corners as the
  // `document` head and a single diagonal slash through it.
  images: `<svg viewBox="0 0 16 16" class="tree-type-icon"><rect x="3" y="3" width="10" height="10" rx="1.5" /><line x1="4.5" y1="11.5" x2="11.5" y2="4.5" /></svg>`,
  trash: `<svg viewBox="0 0 16 16" class="tree-type-icon"><polyline points="2 4 4 4 14 4" /><path d="M5 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" /><path d="M12 4v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4" /></svg>`,
  // Archive folder: a lidded storage box with a pull slot — an archive
  // box, distinct from the trash can, for inactive docs and projects.
  archive: `<svg viewBox="0 0 16 16" class="tree-type-icon"><rect x="2" y="3" width="12" height="3.5" rx="0.5" /><path d="M3 6.5V13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6.5" /><line x1="6.5" y1="9" x2="9.5" y2="9" /></svg>`,
  flaggedFolder: `<svg viewBox="0 0 16 16" class="tree-type-icon"><path d="M3 10s1-1 3-1 4 2 6 2 3-1 3-1V2s-1 1-3 1-4-2-6-2-3 1-3 1z" /><line x1="3" y1="14" x2="3" y2="10" /></svg>`,
  // Local icon (Local Folder mounts): the outline of a house — a
  // pitched roof over its walls. `LOCAL_HOUSE_PATHS` is the bare shape.
  localSync: `<svg viewBox="0 0 16 16" class="tree-type-icon">${LOCAL_HOUSE_PATHS}</svg>`,
  pdf: `<svg viewBox="0 0 16 16" class="tree-type-icon"><rect x="3" y="1" width="10" height="14" rx="1" fill="none"/><line x1="5" y1="8" x2="11" y2="8" /></svg>`,
  pdfFlagged: `<svg viewBox="0 0 16 16" class="tree-type-icon flagged-icon"><rect x="3" y="1" width="10" height="14" rx="1" fill="none"/><line x1="5" y1="8" x2="11" y2="8" /></svg>`,
  stack: `<svg viewBox="0 0 16 16" class="tree-type-icon"><line x1="4" y1="2" x2="4" y2="14"/><line x1="8" y1="2" x2="8" y2="14"/><line x1="12" y1="2" x2="12" y2="14"/></svg>`,
  stackFlagged: `<svg viewBox="0 0 16 16" class="tree-type-icon flagged-icon"><line x1="4" y1="2" x2="4" y2="14"/><line x1="8" y1="2" x2="8" y2="14"/><line x1="12" y1="2" x2="12" y2="14"/></svg>`,
  // Desk: the same writing-desk glyph used in the command palette
  // (sidebar_icons/desk.svg), scaled down for the tree row. Used only in
  // the "show all desks" view where desks render as top-level rows.
  desk: `<svg viewBox="0 0 24 24" class="tree-type-icon desk-icon"><path d="M4 7L4 17"/><path d="M1 7L23 7"/><path d="M14 14H20"/><path d="M20 7L20 17"/><path d="M14 7L14 17"/></svg>`,
};

/** Icon for one file leaf — a document, notebook, stack, PDF or
 *  project — resolving the decorations that change its glyph: a gutter
 *  or proofread notebook, a flag, a locked style. Container and
 *  special-folder rows are the sidebar's own business and stay in
 *  `files-panel-rows.js#getIcon`, which delegates here for the rest.
 *
 *  Shared so a row in the command palette's file pickers reads as the
 *  same file the sidebar shows. The pickers used to index `typeIcons`
 *  by bare type, which drew every notebook — proofread or not — as the
 *  stock dot grid.
 */
export function leafIcon(item) {
  // A project wearing a custom icon (sidebar/change-icon.js) — never a
  // desk special, which is project-typed but keeps its own glyph.
  if (item.type === "project" && item.icon && !String(item.id || "").startsWith("__")) {
    const custom = customIconSvg(item.icon, "tree-custom-icon" + (item.flagged ? " flagged-icon" : ""));
    if (custom) return custom;
  }
  // A project's gutter notebook reads as an attachment of the doc it
  // sits directly beneath — its icon is the notebook dot-grid bracketed
  // by a vertical rule on each side.
  if (item.type === "notebook" && item.gutter) return typeIcons.gutter;
  // A proofread notebook is a PDF cut into a canvas — worth telling
  // apart from an ordinary notebook at a glance, since a desk can end
  // up holding one per paper.
  if (item.type === "notebook" && item.proofread) return typeIcons.proofNotebook;
  if (item.flagged) {
    return typeIcons[item.type + "Flagged"] || typeIcons[item.type] || typeIcons.document;
  }
  if (item.type === "pdf") return typeIcons.pdf;
  if (item.lockedStyleId && item.type === "document") return typeIcons.documentLocked;
  return typeIcons[item.type] || typeIcons.document;
}

/** A Doc with no title yet: still the name a new Doc starts with (the
 *  "Untitled" of `state-naming.js#deriveName`), or a sibling's
 *  de-duplicated copy of it ("Untitled (2)", `tree-helpers.js#uniqueChildName`).
 *  The files panel draws its row at half strength. */
export const isUntitledName = (name) => /^Untitled(?: \(\d+\))?$/.test(name || "");

// Six-dot drag-handle glyph, shared by the desk-switcher popover rows and
// the all-desks file-panel rows so desks can be grabbed for reordering.
/** Open in New Window — a window with an arrow leaving its corner. The
 *  sidebar row menu's icon row and the desk picker's row button. */
export const NEW_WINDOW_SVG = `<svg viewBox="0 0 16 16"><path d="M9.5 2.5H13.5V6.5 M13.5 2.5L8 8 M7 3.5H3.5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V9"/></svg>`;

export const DRAG_HANDLE_SVG = `<svg viewBox="0 0 16 16" class="drag-handle-icon" width="12" height="12" aria-hidden="true"><circle cx="6" cy="4" r="1.2"/><circle cx="10" cy="4" r="1.2"/><circle cx="6" cy="8" r="1.2"/><circle cx="10" cy="8" r="1.2"/><circle cx="6" cy="12" r="1.2"/><circle cx="10" cy="12" r="1.2"/></svg>`;

// The sidebar ratchet glyph (sidebar_icons/ratchet.svg) shrunk to badge
// size. Rides after a desk's name everywhere a desk is listed for
// picking — switcher popover, palette picker, send-to-desk modal — so
// "this desk is forward-only" is visible from wherever you switch.
export const DESK_RATCHET_GLYPH = `<svg viewBox="0 0 24 24" class="desk-ratchet-glyph" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><title>Ratchet mode</title><path d="M5.1,22.9l6.3-6.3c2.9,1.4,6.5.9,8.9-1.5,2.2-2.2,2.8-5.6,1.8-8.3h0c0-.2-.5-.4-.6-.1l-4.2,4.2c-.5.5-1.2.5-1.6,0l-1.9-1.9c-.5-.5-.5-1.2,0-1.6l4.2-4.2c.2-.2.1-.6-.1-.6-2.8-1.1-6.1-.6-8.3,1.8-2.3,2.3-2.9,6-1.5,8.9l-6.3,6.3"/></svg>`;

/** The ratchet glyph for `deskId`, or "" when that desk isn't in
 *  Ratchet mode. Reads the same `desksMeta` slot the mode is stored in. */
export function deskRatchetGlyph(state, deskId) {
  return state?.settings?.desksMeta?.[deskId]?.ratchet ? DESK_RATCHET_GLYPH : "";
}

/** A desk wearing an icon carries its Ratchet mark on the icon instead:
 *  the glyph inset in a small disc over the icon's lower-right corner
 *  (custom-icons.css). "" when the desk isn't ratcheted. */
export function deskRatchetBadge(state, deskId) {
  return state?.settings?.desksMeta?.[deskId]?.ratchet
    ? `<span class="desk-icon-ratchet-badge">${DESK_RATCHET_GLYPH}</span>`
    : "";
}

export function escHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

export function escAttrValue(str) {
  return String(str ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

/**
 * Wire mouseenter / mouseleave on a `.sl-item` so only the innermost
 * row under the cursor carries `.sl-hovered` (mirrors the logic in
 * sortable-list/rendering.js). Used by the Flagged section and Local
 * Sync rows, which render outside SortableList's own machinery.
 */
/** Collect candidate parent folders for the create-with-parent modal:
 *  every plain folder inside the active desk, depth-first, each tagged
 *  with its nesting depth so the picker can indent. Specials (Inbox /
 *  Images / PDFs / Archive / Trash), synced folders, and anything inside
 *  them are skipped — new files never land there. */
export function collectParentFolders(state) {
  const deskId = state.settings?.activeDeskId || null;
  const desks = (state.fileTree || []).filter((n) => n.type === "desk");
  const desk = desks.find((n) => n.id === deskId) || desks[0] || null;
  const roots = desk ? desk.children || [] : state.fileTree || [];
  const out = [];
  const walk = (nodes, depth) => {
    for (const n of nodes || []) {
      if (!n || state.isSpecialNodeId?.(n.id)) continue;
      if (n.type !== "folder" && n.type !== "project") continue;
      if (n.syncFolderId || n.pdfFolder) continue;
      if (n.type === "folder") {
        out.push({ id: n.id, name: n.name, depth });
        walk(n.children, depth + 1);
      }
      // Projects can't hold folders, so no descent into them.
    }
  };
  walk(roots, 0);
  return out;
}

/** A name and where it goes: the create flow for Projects and Folders.
 *  `onConfirm(name, parentIdOrNull)`; null means "root" (the caller
 *  resolves that to the active desk). */
export function showCreateWithParentModal({ parentFolders = [], onConfirm, ...options }) {
  openNameDialog({
    ...options,
    rows: row({
      label: "Location",
      control: select("ui-dialog-parent", [["", "Root"], ...parentFolders.map((f) => [f.id, `${"\u00a0\u00a0".repeat(f.depth + 1)}${escHtml(f.name)}`])], ""),
      for: "ui-dialog-parent",
      className: "is-form",
    }),
    onConfirm: (name, el) => onConfirm(name, el.querySelector("#ui-dialog-parent").value || null),
  });
}

export function attachLeafHoverHandlers(li) {
  li.addEventListener("mouseenter", () => {
    let ancestor = li.parentElement?.closest(".sl-item");
    while (ancestor) {
      ancestor.classList.remove("sl-hovered");
      ancestor = ancestor.parentElement?.closest(".sl-item");
    }
    li.classList.add("sl-hovered");
  });
  li.addEventListener("mouseleave", () => {
    li.classList.remove("sl-hovered");
    const parentItem = li.parentElement?.closest(".sl-item");
    if (parentItem) parentItem.classList.add("sl-hovered");
  });
}
