/**
 * "Convert Headings to Tabs": rewrite a document in place so its headings
 * at a chosen level become Ennous `---Tab name---` markers — with the
 * heading line kept inside each tab, if asked.
 */

import { openHeadingLevelDialog } from "./heading-level-dialog.js";
import { headingsToTabs } from "../state/state-split-combine.js";

export function openConvertHeadingsToTabsModal(state, nodeId = null) {
  return openHeadingLevelDialog(state, nodeId, {
    title: "Convert headings to tabs",
    none: "This document has no headings to convert.",
    what: "tab",
    confirmLabel: "Convert",
    working: "Converting…",
    switches: [{ key: "keepHeadings", label: "Keep the heading at the top of each tab" }],
    preview: (content, level, on) => headingsToTabs(content, level, on).tabs,
    run: async (node, level, on) => { await state.convertHeadingsToTabs(node.id, { level, ...on }); },
  });
}
