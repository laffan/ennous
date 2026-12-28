/**
 * Sync settings tab — sub-tabs: Desks (where each one is kept), Recovery
 * (local-desk snapshots) and the sync Log. On an iPad or iPhone with the
 * Debug tab showing there is also Folder access, a harness for the
 * folder-bookmark plugin (settings-tabs-icloud.js). (The Google Sync sub-tab went with the
 * Google Docs integration.) Dropbox sync was removed
 * (see LOCAL-DESKS-PLANNING.md) — folder-based desks over the user's
 * own file provider replace it. Local Folder mounts live in the
 * sidebar's Add (+) menu, not here.
 *
 * Active sub-tab is module-local — the binding side calls
 * `setSyncSubTab(id)` followed by the parent `render()` to switch.
 */

import { button, segmented } from "../ui/controls.js";
import { actions, escHtml, group } from "./settings-markup.js";
import { SYNC_LOG_ERROR_PREFIX } from "../sync/sync-feedback.js";
import { debugTabVisible } from "./settings-tabs-credits.js";
import { renderDesksSubTab } from "./settings-tabs-desks.js";
import { renderICloudSubTab } from "./settings-tabs-icloud.js";
import { renderRecoverySubTab } from "./settings-tabs-recovery.js";
import { isIOS } from "./settings-ui.js";

/** Render a single sync log row. Entries tagged with the error prefix
 *  (see {@link SYNC_LOG_ERROR_PREFIX}) paint red and strip the prefix
 *  from the visible body so the row reads as a normal timestamped
 *  message — just in danger colour. */
function renderSyncLogEntry(entry) {
  const raw = String(entry);
  const errIdx = raw.indexOf(SYNC_LOG_ERROR_PREFIX);
  if (errIdx >= 0) {
    const before = raw.slice(0, errIdx);
    const after = raw.slice(errIdx + SYNC_LOG_ERROR_PREFIX.length);
    return `<div class="settings-log-entry settings-danger">${escHtml(before + after)}</div>`;
  }
  return `<div class="settings-log-entry">${escHtml(raw)}</div>`;
}

const SUB_TABS = [
  ["desks", "Desks", () => renderDesksSubTab()],
  ["recovery", "Recovery", () => renderRecoverySubTab()],
  ["access", "Folder access", () => renderICloudSubTab(), (settings) => isIOS() && debugTabVisible(settings)],
  ["log", "Log", (settings) => renderLogSubTab(settings)],
];

let _activeSubTab = "desks";

export function getSyncSubTab() { return _activeSubTab; }
export function setSyncSubTab(id) {
  if (SUB_TABS.some(([tab]) => tab === id)) _activeSubTab = id;
}

export function renderSyncTab(settings) {
  const tabs = SUB_TABS.filter(([, , , when]) => !when || when(settings));
  const [id, , body] = tabs.find(([tab]) => tab === _activeSubTab) || tabs[0];
  return group("", segmented({ label: "Sync", value: id, attrs: { id: "sync-subtabs" },
    options: tabs.map(([tab, name]) => [tab, name]) })) + body(settings);
}

// ===== Log =====

/** Persistent sync-adjacent activity log (`settings.syncLog`) — Local
 *  Folder / desk reconcile activity and background-task errors (e.g.
 *  Zotero PDF downloads) land here via sync-feedback.js. */
function renderLogSubTab(settings) {
  const syncLog = settings.syncLog || [];
  return group("Log", [
    `<div class="settings-log" id="sync-log-box">${syncLog.length > 0
      ? syncLog.slice(-20).reverse().map(renderSyncLogEntry).join("")
      : `<p class="ui-help">No sync activity yet.</p>`}</div>`,
    actions(button("Clear log", { id: "sync-clear-log", attrs: { disabled: !syncLog.length } })),
  ]);
}
