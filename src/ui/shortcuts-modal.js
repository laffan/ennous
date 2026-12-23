/**
 * Show Shortcuts modal — a graphic overlay of every keyboard shortcut
 * relevant to the file the user is currently looking at.
 *
 * Opened from the command palette ("Show Shortcuts"). The list is
 * sectioned in a fixed order:
 *
 *   1. Filetype-specific (Notebook tools, PDF view keys, doc modes…)
 *   2. Editor shortcuts   (Editing + Formatting — the CodeMirror surface)
 *   3. Panes & Panels     (sidebar / outline / shelf toggles)
 *   4. App-wide           (everything global — fullscreen, find, desks…)
 *
 * Shortcut keys + labels come from `shortcutCategories` (the single
 * source of truth shared with Settings > Shortcuts) so this stays in
 * sync with what the settings panel exposes. A handful of hard-coded
 * shortcuts (Cmd+P, Cmd+,, PDF zoom) that have no settings field are
 * listed inline as non-editable rows.
 *
 * A row that can be changed is a button: it opens Settings at Shortcuts
 * with that shortcut in the search field.
 */
import { escAttr } from "./controls.js";
import { openDialog } from "./dialog.js";
import {
  shortcutCategories,
  renderShortcutKeys,
  PANE_SHORTCUT_KEYS as PANE_KEYS,
  DOC_MODE_SHORTCUT_KEYS as DOC_MODE_KEYS,
} from "../settings/settings-tabs-shortcuts.js";

/** Subsection groupings for the Editor section. Between them they cover
 *  every key in the "Editing" settings category; "Formatting" is its own
 *  subsection pulled straight from that category. */
const SELECTION_KEYS = [
  "shortcutSelectSentence",
  "shortcutSelectParagraph",
  "shortcutSelectParagraphUp",
  "shortcutSelectParagraphDown",
  "shortcutReduceSentence",
  "shortcutSelectNext",
  "shortcutSelectPrevious",
  "shortcutNextSentence",
  "shortcutPrevSentence",
];
const NAVIGATION_KEYS = [
  "shortcutJumpNextSentence",
  "shortcutJumpPrevSentence",
  "shortcutJumpNextParagraph",
  "shortcutJumpPrevParagraph",
];
// Manipulation leftovers from "Editing" that are neither formatting,
// selection, nor navigation (move / delete / join / break). Anything in
// the "Editing" category that isn't listed in one of the four groups is
// dropped from this modal entirely, so a new key belongs in exactly one
// of them.
const EDITING_KEYS = [
  "shortcutMoveSentenceForward",
  "shortcutMoveSentenceBack",
  "shortcutDeleteSentence",
  "shortcutDeleteToSentenceStart",
  "shortcutDeleteToSentenceEnd",
  "shortcutJoinLines",
  "shortcutJoinLinesUp",
  "shortcutInsertBreakAfter",
  "shortcutInsertBreakBefore",
];

/** Well-known shortcuts with no settings field — not
 *  buttons. Values use the stored "Mod+…" form so `renderShortcutKeys`
 *  paints them identically to the editable rows. */
const APP_EXTRAS = [
  { label: "Command palette", value: "Mod+P" },
  { label: "Open settings", value: "Mod+," },
  { label: "Open document, notebook, or project", value: "Mod+O" },
  { label: "Open as pane", value: "Mod+Shift+O" },
];

const PDF_EXTRAS = [
  { label: "Find in the PDF", value: "Mod+F" },
  { label: "Next / previous match (in Find)", value: "Enter" },
  { label: "Next page (as well as the key above)", value: "ArrowDown" },
  { label: "Previous page (as well as the key above)", value: "ArrowUp" },
  { label: "Zoom in", value: "Mod+=" },
  { label: "Zoom out", value: "Mod+-" },
  { label: "Reset zoom (fit)", value: "Mod+0" },
  { label: "Reading crop (hold over the pages, drag an edge)", value: "Mod" },
];

function catShortcuts(name) {
  return shortcutCategories.find((c) => c.name === name)?.shortcuts || [];
}

/** Map a settings category into editable row items, optionally filtered to
 *  (or excluding) a set of keys while preserving the category's order. */
function catItems(name, { only, except } = {}) {
  let defs = catShortcuts(name);
  if (only) defs = defs.filter((d) => only.includes(d.key));
  if (except) defs = defs.filter((d) => !except.includes(d.key));
  return defs.map((d) => ({ key: d.key, label: d.label, editable: true }));
}

/** Non-editable rows from a {label, value} list. */
function staticItems(list) {
  return list.map((x) => ({ label: x.label, value: x.value, editable: false }));
}

/** Detect the filetype of the active main-view surface. Notebook / stack /
 *  PDF win over a plain doc; a project reads as a document for shortcut
 *  purposes (its columns are doc editors). */
function activeFiletype(state) {
  if (state.currentNotebookFileId) return "notebook";
  if (state.currentStackFileId) return "stack";
  if (state.currentPdfFileId) return "pdf";
  if (state.currentProjectId) return "project";
  return "document";
}

const FILETYPE_LABELS = {
  notebook: "Notebook",
  stack: "Stack",
  pdf: "PDF",
  project: "Project",
  document: "Document",
};

/** The Editor section, split into Formatting / Selection / Navigation /
 *  Editing subsections. `title` varies per surface (doc / text shapes /
 *  columns). */
function editorSection(title) {
  const subsections = [
    { title: "Formatting", items: catItems("Formatting") },
    { title: "Selection", items: catItems("Editing", { only: SELECTION_KEYS }) },
    { title: "Navigation", items: catItems("Editing", { only: NAVIGATION_KEYS }) },
    { title: "Editing", items: catItems("Editing", { only: EDITING_KEYS }) },
  ].filter((s) => s.items.length);
  return { title, subsections };
}

/** Build the ordered section list for the given filetype. Empty sections
 *  are dropped so a surface with no editor (PDF) doesn't show a blank
 *  "Editor" heading. */
function buildSections(state) {
  const filetype = activeFiletype(state);
  const panes = catItems("General", { only: PANE_KEYS });
  const appWide = [
    ...catItems("General", { except: [...PANE_KEYS, ...DOC_MODE_KEYS] }),
    ...staticItems(APP_EXTRAS),
  ];

  const sections = [];
  if (filetype === "notebook") {
    sections.push({ title: "Notebook", items: catItems("Notebooks") });
    sections.push(editorSection("Editor (text shapes)"));
  } else if (filetype === "pdf") {
    sections.push({ title: "PDF", items: [...catItems("PDF"), ...staticItems(PDF_EXTRAS)] });
  } else if (filetype === "stack") {
    // Columns are full doc/notebook editors — surface the editor set.
    sections.push(editorSection("Editor (columns)"));
  } else {
    // document / project
    sections.push({ title: "Document", items: catItems("General", { only: DOC_MODE_KEYS }) });
    sections.push(editorSection("Editor"));
  }
  sections.push({ title: "Panes and panels", items: panes });
  sections.push({ title: "App-wide", items: appWide });

  return {
    filetypeLabel: FILETYPE_LABELS[filetype] || "Document",
    sections: sections.filter((s) => s.subsections?.length || s.items?.length),
  };
}

function renderRow(state, item) {
  const keys = renderShortcutKeys(item.editable ? state.settings[item.key] : item.value);
  const inner = `<span>${escAttr(item.label)}</span><span class="shortcut-sheet-keys">${keys}</span>`;
  return item.editable
    ? `<button type="button" title="Change this shortcut" data-label="${escAttr(item.label)}">${inner}</button>`
    : `<div>${inner}</div>`;
}

const renderGrid = (state, items) =>
  `<div class="shortcut-sheet-grid">${items.map((it) => renderRow(state, it)).join("")}</div>`;

const renderSection = (state, { title, items, subsections }) => `<section class="ui-section"><h4 class="ui-label">${escAttr(title)}</h4>${
  subsections?.map((s) => `<h5 class="ui-help">${escAttr(s.title)}</h5>${renderGrid(state, s.items)}`).join("") ?? renderGrid(state, items)}</section>`;

export function openShortcutsModal(state) {
  const { filetypeLabel, sections } = buildSections(state);
  const d = openDialog({
    title: `Keyboard shortcuts — ${filetypeLabel}`, width: 760, className: "shortcut-sheet", cancelLabel: "Done",
    body: sections.map((s) => renderSection(state, s)).join(""),
  });
  d.el.addEventListener("click", async (e) => {
    const label = e.target.closest("[data-label]")?.dataset.label;
    if (!label) return;
    d.close();
    const { openSettingsWindow } = await import("../settings/settings-ui.js");
    openSettingsWindow(state, { tab: "shortcuts", shortcutSearch: label });
  });
}
