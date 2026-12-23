/**
 * Sync settings tab — sub-tabs: Recovery (local-desk snapshots), iCloud
 * (debug), and the sync Log. (The Google Sync sub-tab went with the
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
import { renderICloudSubTab } from "./settings-tabs-icloud.js";
import { renderRecoverySubTab } from "./settings-tabs-recovery.js";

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

let _activeSubTab = "recovery"; // "recovery" | "icloud" | "log"

export function getSyncSubTab() { return _activeSubTab; }
export function setSyncSubTab(id) {
  if (id === "icloud" || id === "recovery" || id === "log") _activeSubTab = id;
}

export function renderSyncTab(settings) {
  let body = "";
  if (_activeSubTab === "icloud") body = renderICloudSubTab();
  else if (_activeSubTab === "log") body = renderLogSubTab(settings);
  else body = renderRecoverySubTab();
  return group("", segmented({ label: "Sync", value: _activeSubTab, attrs: { id: "sync-subtabs" },
    options: [["recovery", "Recovery"], ["icloud", "iCloud"], ["log", "Log"]] })) + body;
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
