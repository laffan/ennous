/**
 * Archive a desk, and the archived-desks browser.
 *
 * Archiving replaces deleting. The desk's whole folder is zipped into an
 * internal archive first; only once that has come back successfully is
 * the desk taken out of the app. The order matters — a failed zip must
 * never be able to cost someone a desk — and it's why this is a flow
 * rather than a single call.
 *
 * A **local** desk's own folder is the user's, so archiving copies it and
 * unregisters the root; the folder itself is left exactly where it is.
 * The confirmation says so.
 *
 * **New desk** builds a *new* desk rather than
 * resurrecting the old one — fresh desk id, fresh fileIds (see
 * desk_archive.rs) — so an archive can be restored as many times as you
 * like, including alongside the desk it came from.
 */

import { escHtml } from "./files-panel-shared.js";
import { button, row } from "../ui/controls.js";
import { errorText, openDialog, showConfirmModal, showDeleteConfirmModal, showNotice } from "../ui/dialog.js";
import { openArchiveProgress } from "./desk-archive-progress.js";
import { logActivity } from "../activity-log.js";
import { isIOS } from "../settings/settings-ui.js";

const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

async function invoke(cmd, args) {
  const { invoke: call } = await import("@tauri-apps/api/core");
  return call(cmd, args);
}

/** Ask, then archive. Returns true when the desk was archived. */
export function confirmArchiveDesk(state, deskId, onDone) {
  const desk = (state.fileTree || []).find((n) => n.type === "desk" && n.id === deskId)
    || (state.settings?.desks || []).find((d) => d.id === deskId);
  const name = desk?.name || "this desk";
  const isLocal = !!state.deskRoots?.[deskId];
  const remaining = (state.fileTree || []).filter((n) => n.type === "desk").length;
  if (remaining <= 1) {
    void showNotice("This is your only desk", "Make another one before archiving it.");
    return;
  }
  showConfirmModal({
    title: `Archive “${name}”?`,
    message: isLocal
      ? `Everything in it is saved into a single archive file inside Ennous, and the desk closes. The folder on disk stays exactly where it is — nothing there is moved or deleted.\n\nYou can build a new desk from the archive at any time.`
      : `Everything in it is saved into a single archive file inside Ennous, and the desk closes.\n\nYou can build a new desk from the archive at any time.`,
    confirmLabel: "Archive",
    onConfirm: async () => {
      const progress = openArchiveProgress(name);
      try {
        await archiveDesk(state, deskId, progress.set);
        progress.close();
        if (typeof onDone === "function") onDone();
      } catch (e) {
        progress.close();
        void showNotice(`Couldn't archive “${name}”`, errorText(e));
      }
    },
  });
}

/** Zipping is the bar's first 90 %; what follows it is short. */
const ZIP_SHARE = 90;

/** Run the zip, relaying how far through the desk's files it is. */
async function zipDesk(deskId, deskName, onStep) {
  const { listen } = await import("@tauri-apps/api/event");
  const runId = `${deskId}-${Date.now()}`;
  const unlisten = await listen("desk-archive-progress", ({ payload: p }) => {
    if (p?.runId !== runId) return;
    if (p.files >= p.totalFiles) { onStep("Writing the archive…", ZIP_SHARE); return; }
    const done = p.totalBytes ? p.bytes / p.totalBytes : p.files / p.totalFiles;
    onStep("Copying files…", done * ZIP_SHARE,
      `${p.files.toLocaleString()} of ${p.totalFiles.toLocaleString()} files · ${fmtBytes(p.bytes)} of ${fmtBytes(p.totalBytes)}`);
  });
  try {
    return await invoke("desk_archive", { deskId, deskName, runId });
  } finally {
    unlisten();
  }
}

/** Zip the desk, verify, then take it out of the app. `onStep(label, pct,
 *  detail)` hears each step as it starts. */
export async function archiveDesk(state, deskId, onStep = () => {}) {
  const desk = (state.fileTree || []).find((n) => n.type === "desk" && n.id === deskId);
  if (!desk) throw new Error("that desk is no longer open");
  if (!IS_TAURI) throw new Error("archiving is only available in the app");

  onStep("Saving open files…", 0);
  // 0. Flush whatever is in the editor before the zip reads the folder,
  //    so the archive carries the last keystroke rather than the last
  //    autosave tick — and so no write is still in flight when the folder
  //    goes away.
  try {
    if (state.dirty) await state.saveCurrentFile();
    // Notebooks save on their own 2 s tick via an event, which can't be
    // awaited — call the saver directly so the flush actually completes
    // before the zip reads the folder.
    if (state.currentNotebookFileId) {
      const { saveNotebook } = await import("../notebook/notebook-bridge.js");
      await saveNotebook();
    }
  } catch (e) {
    logActivity("desks", "warn", "Flush before archiving failed", { deskId, error: String(e) });
  }

  // 1. Zip first. Nothing is removed until this returns.
  const isLocal = !!state.deskRoots?.[deskId]; // read before step 2 unregisters it
  const started = performance.now();
  const info = await zipDesk(deskId, desk.name || "Untitled desk", onStep);
  logActivity("desks", "info", `Archived desk "${desk.name}"`, { ...info, ms: Math.round(performance.now() - started) });

  // 2. Now unhook the desk: the same tree/registry removal deletion used
  //    to do, minus the retire (the archive already holds the folder).
  onStep("Closing the desk…", 94);
  await state.deleteDesk(deskId, { archived: true });

  // 3. Drop the live folder, which the archive now duplicates. A no-op
  //    for a local desk — that folder belongs to the user.
  if (!isLocal) onStep("Removing the desk's old folder…", 97);
  try { await invoke("desk_discard_archived", { deskId }); }
  catch (e) { logActivity("desks", "warn", "Archived desk folder could not be removed", { deskId, error: String(e) }); }
  return info;
}

// ===== The archived-desks browser =====

let open = null; // the browser's dialog

export async function openArchivedDesksModal(state) {
  if (!IS_TAURI) return;
  open = openDialog({
    title: "Archived desks", width: 520, cancelLabel: "Done",
    body: `<div class="desk-archives"><p class="ui-help">Loading…</p></div>`,
    onClose: () => { open = null; },
  });
  await paintList(state);
}

function fmtBytes(n) {
  if (!n) return "0 KB";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtDate(secs) {
  if (!secs) return "";
  return new Date(secs * 1000).toLocaleString(undefined, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

async function paintList(state) {
  const host = open?.el.querySelector(".desk-archives");
  if (!host) return;
  const say = (text) => { host.innerHTML = `<p class="ui-help">${escHtml(text)}</p>`; };
  let archives = [];
  try { archives = await invoke("desk_archives_list") || []; }
  catch (e) { say(`Couldn't read the archives: ${errorText(e)}`); return; }
  if (!archives.length) { say("None yet. Archiving a desk from its menu puts it here."); return; }
  host.innerHTML = archives.map((a, i) => row({
    label: escHtml(a.name),
    help: `${escHtml(fmtDate(a.archivedAt))} · ${a.files} file${a.files === 1 ? "" : "s"} · ${escHtml(fmtBytes(a.bytes))}`,
    control: [["restore", "New desk", "Make a new desk from this archive"], ["share", "Share"], ["delete", "Delete", "", " danger"]]
      .map(([act, label, title, kind = ""]) => button(label, { kind: `quiet${kind}`, attrs: { "data-act": act, "data-i": i, title: title || null } })).join(""),
  })).join("");
  host.onclick = (e) => {
    const btn = e.target.closest("[data-act]");
    const entry = archives[btn?.dataset.i];
    if (!entry) return;
    if (btn.dataset.act === "restore") void restoreArchive(state, entry, btn);
    else if (btn.dataset.act === "share") void shareArchive(entry, btn);
    else deleteArchive(state, entry);
  };
}

async function restoreArchive(state, entry, btn) {
  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = "Creating…";
  try {
    const deskId = await invoke("desk_archive_restore", { file: entry.file });
    // The desk landed on disk; pull it into this window's tree and
    // registry, then switch to it so the result is visible immediately.
    state.fileTree = await invoke("get_file_tree");
    state.files = await invoke("list_files");
    const { syncDesksRegistryWithTree } = await import("../state/state-desks.js");
    await syncDesksRegistryWithTree(state);
    state.emit("desks-changed");
    state.emit("files-changed");
    logActivity("desks", "info", `Created a desk from archive "${entry.name}"`, { deskId });
    open?.close();
    await state.setActiveDesk(deskId);
  } catch (e) {
    btn.disabled = false;
    btn.textContent = original;
    void showNotice("Couldn't create a desk from that archive", errorText(e));
  }
}

/** Hand the archive to the OS: the share sheet on iPad, a save dialog on
 *  desktop. */
async function shareArchive(entry, btn) {
  try {
    if (isIOS()) {
      const bytes = new Uint8Array(await invoke("desk_archive_bytes", { file: entry.file }));
      const file = new File([bytes], entry.file, { type: "application/zip" });
      if (!(navigator.canShare && navigator.canShare({ files: [file] }))) {
        void showNotice("This device can't share files from Ennous");
        return;
      }
      await navigator.share({ files: [file] });
      return;
    }
    const { save } = await import("@tauri-apps/plugin-dialog");
    const target = await save({
      defaultPath: entry.file,
      filters: [{ name: "Ennous Desk Archive", extensions: ["ennousarchive"] }],
    });
    if (!target) return;
    const bytes = new Uint8Array(await invoke("desk_archive_bytes", { file: entry.file }));
    const { writeFile } = await import("@tauri-apps/plugin-fs");
    await writeFile(target, bytes);
    btn.textContent = "Saved";
    setTimeout(() => { btn.textContent = "Share"; }, 1600);
  } catch (e) {
    if (e && (e.name === "AbortError" || /aborted|cancel/i.test(e.message || ""))) return;
    logActivity("desks", "error", "Sharing a desk archive failed", { file: entry.file, error: String(e) });
    void showNotice("Couldn't share that archive", errorText(e));
  }
}

function deleteArchive(state, entry) {
  showDeleteConfirmModal(
    `Delete the archive of “${entry.name}”?`,
    "It is the only copy inside Ennous. This can't be undone.",
    async () => {
      try {
        await invoke("desk_archive_delete", { file: entry.file });
        await paintList(state);
      } catch (e) {
        void showNotice("Couldn't delete that archive", errorText(e));
      }
    },
  );
}
