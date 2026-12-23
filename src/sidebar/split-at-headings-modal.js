/**
 * "Split Headings to Files": break a document at a chosen heading level
 * into a new Project of child docs. Turning level-1 headings into tabs
 * rewrites `# H1` lines to Ennous tab markers in the files made.
 */

import { openHeadingLevelDialog } from "./heading-level-dialog.js";
import { splitSections } from "../state/state-split-combine.js";

export function openSplitAtHeadingsModal(state, nodeId = null) {
  return openHeadingLevelDialog(state, nodeId, {
    title: "Split headings to files",
    none: "This document has no headings to split on.",
    what: "file",
    confirmLabel: "Split",
    working: "Splitting…",
    switches: [
      { key: "convertH1sToTabs", label: "Turn level 1 headings into tabs" },
      { key: "deleteOriginal", label: "Delete the original", help: "It goes to the Trash." },
    ],
    preview: (content, level, on, node) => splitSections(content, level, { fallbackName: node.name || "Untitled" }).map((s) => s.name),
    run: async (node, level, on) => { await state.splitDocAtHeadings(node.id, { level, ...on }); },
  });
}
