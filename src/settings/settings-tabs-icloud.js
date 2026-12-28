/**
 * Sync > Folder access sub-tab — debug panel for the iOS folder bridge
 * (`tauri-plugin-icloud-folder`). Shown on iOS with the Debug tab only;
 * nothing to do with iCloud desks (sync/icloud.js).
 *
 * This is the (restyled) home of what began as the standalone
 * icloud-demo harness. It exercises the `tauri-plugin-icloud-folder`
 * commands directly — pick a folder, persist + resolve its
 * security-scoped bookmark, and read/write/list inside it — so the
 * bookmark mechanism that powers "Add > Local Folder on iOS" can be
 * debugged in isolation from the real Local Sync sidebar flow.
 *
 * It is intentionally independent of `sync/local-sync.js`: a failure
 * here points squarely at the plugin/bookmark layer, not at Ennous's
 * mount bookkeeping. Stores its own bookmark in localStorage so it can
 * test the cross-launch resolve without touching real mounts.
 */

import { button } from "../ui/controls.js";
import { actions, escHtml, group, note } from "./settings-markup.js";

const TEST_FILE = "ennous-icloud-debug.md";
const LS_BOOKMARK = "ennous.icloudDebug.bookmark";
const LS_NAME = "ennous.icloudDebug.name";

// Session state — survives panel re-renders (tab switches) but not a
// full settings-window reload.
const dbg = {
  path: null,
  name: null,
  bookmark: (typeof localStorage !== "undefined" && localStorage.getItem(LS_BOOKMARK)) || null,
  log: [],
};

async function plugin(cmd, args) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(`plugin:icloud-folder|${cmd}`, args);
}

function logLine(msg, kind = "info") {
  const ts = new Date().toLocaleTimeString();
  dbg.log.push({ ts, msg, kind });
  if (dbg.log.length > 200) dbg.log.shift();
  paintLog();
}

function paintLog() {
  const el = document.getElementById("icloud-dbg-log");
  if (!el) return;
  el.innerHTML = dbg.log
    .slice()
    .reverse()
    .map((l) => `<div class="settings-log-entry${l.kind === "err" ? " settings-danger" : ""}">${escHtml(`${l.ts}  ${l.msg}`)}</div>`)
    .join("");
}

function paintStatus() {
  const el = document.getElementById("icloud-dbg-status");
  if (!el) return;
  if (dbg.path) el.textContent = `Active: ${dbg.name || dbg.path}`;
  else if (dbg.bookmark) el.textContent = "Saved bookmark present. Tap Reconnect.";
  else el.textContent = "No folder picked yet.";
}

function filePath() {
  if (!dbg.path) return null;
  return `${dbg.path.replace(/\/+$/, "")}/${TEST_FILE}`;
}

export function renderICloudSubTab() {
  const fact = (label, value, id) => `<div class="settings-fact"><span>${label}</span><span${id ? ` id="${id}"` : ""}>${value}</span></div>`;
  return group("Folder bridge (debug)", [
    note(`Exercises the iOS folder-bookmark plugin directly, independent of the Local Folder sidebar flow. iOS only: every action reports "iOS-only" on desktop. The hard test: Pick, type and Save, force-quit the app, relaunch, Reconnect, then Read.`),
    `<div class="settings-facts">${fact("Status", "…", "icloud-dbg-status")}${fact("Saved bookmark", dbg.bookmark ? "yes" : "no")}</div>`,
    actions(button("Pick folder…", { id: "icloud-dbg-pick" }), button("Reconnect", { id: "icloud-dbg-resolve" }),
      button("Forget bookmark", { id: "icloud-dbg-forget", kind: "quiet" })),
  ])
  + group("Folder contents", [
    `<div class="settings-log" id="icloud-dbg-listing"><p class="ui-help">Nothing listed yet.</p></div>`,
    actions(button("List contents", { id: "icloud-dbg-list" })),
  ])
  + group(`Read and write test (${escHtml(TEST_FILE)})`, [
    `<textarea id="icloud-dbg-draft" class="ui-field" rows="4" aria-label="Test file text" placeholder="Type, Save, force-quit, relaunch, Reconnect, Read…"></textarea>`,
    actions(button("Save", { id: "icloud-dbg-save" }), button("Read", { id: "icloud-dbg-read" }),
      button("Stop access", { id: "icloud-dbg-stop", kind: "quiet" })),
  ])
  + group("Log", `<div class="settings-log" id="icloud-dbg-log"></div>`);
}

export function bindICloudSubTab() {
  const $ = (id) => document.getElementById(id);
  paintStatus();
  paintLog();

  const ensureActive = () => {
    if (!dbg.path) { logLine("no active folder — pick or reconnect first", "err"); return false; }
    return true;
  };

  $("icloud-dbg-pick")?.addEventListener("click", async () => {
    try {
      logLine("pick_folder…");
      const res = await plugin("pick_folder");
      dbg.path = res.path; dbg.name = res.name; dbg.bookmark = res.bookmark;
      localStorage.setItem(LS_BOOKMARK, res.bookmark);
      localStorage.setItem(LS_NAME, res.name || "");
      logLine(`picked "${res.name}" (accessOk=${res.accessOk})`);
      paintStatus();
    } catch (e) { logLine(`pick failed: ${e}`, "err"); }
  });

  $("icloud-dbg-resolve")?.addEventListener("click", async () => {
    if (!dbg.bookmark) { logLine("no saved bookmark", "err"); return; }
    try {
      logLine("resolve_bookmark…");
      const res = await plugin("resolve_bookmark", { bookmark: dbg.bookmark });
      dbg.path = res.path; dbg.name = res.name || localStorage.getItem(LS_NAME) || res.path;
      logLine(`resolved "${dbg.name}" (stale=${res.stale}, accessOk=${res.accessOk})`, res.stale ? "err" : "info");
      paintStatus();
    } catch (e) { logLine(`resolve failed: ${e}`, "err"); }
  });

  $("icloud-dbg-forget")?.addEventListener("click", () => {
    localStorage.removeItem(LS_BOOKMARK); localStorage.removeItem(LS_NAME);
    dbg.bookmark = null; dbg.path = null; dbg.name = null;
    logLine("forgot saved bookmark");
    paintStatus();
  });

  $("icloud-dbg-list")?.addEventListener("click", async () => {
    if (!ensureActive()) return;
    try {
      const res = await plugin("list_dir", { path: dbg.path });
      const rows = (res.entries || []).map((e) => `<div class="settings-log-entry">${e.isDir ? "📁" : "📄"} ${escHtml(e.name)}</div>`);
      $("icloud-dbg-listing").innerHTML = rows.length ? rows.join("") : `<p class="ui-help">Empty</p>`;
      logLine(`listed ${res.entries?.length || 0} entries`);
    } catch (e) { logLine(`list failed: ${e}`, "err"); }
  });

  $("icloud-dbg-save")?.addEventListener("click", async () => {
    if (!ensureActive()) return;
    try {
      await plugin("write_file", { path: filePath(), contents: $("icloud-dbg-draft").value });
      logLine("wrote " + TEST_FILE);
    } catch (e) { logLine(`write failed: ${e}`, "err"); }
  });

  $("icloud-dbg-read")?.addEventListener("click", async () => {
    if (!ensureActive()) return;
    try {
      const res = await plugin("read_file", { path: filePath() });
      $("icloud-dbg-draft").value = res?.contents ?? "";
      logLine(`read ${(res?.contents || "").length} chars`);
    } catch (e) { logLine(`read failed: ${e}`, "err"); }
  });

  $("icloud-dbg-stop")?.addEventListener("click", async () => {
    if (!dbg.path) return;
    try { await plugin("stop_access", { path: dbg.path }); logLine("stopped access"); }
    catch (e) { logLine(`stop failed: ${e}`, "err"); }
  });
}
