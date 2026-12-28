/**
 * Changing where a desk is kept: in Ennous on this device, in iCloud, or
 * in a folder. Settings → Sync → Desks, the desk menus and the command
 * palette all come here.
 *
 * An iCloud desk is a local desk in Ennous's own iCloud folder
 * (icloud.js), so each of these is one of the local-desk moves given a
 * folder there. Rust picks the folder: the desk's name, or the next one
 * free.
 *
 * **Settings asks, the main window does it.** On a desktop Settings is a
 * window of its own, and only the main one has the desks open, with what
 * is unsaved in them. So the panel asks the user (desk-storage-ask.js),
 * then sends a `desk-storage-request` and waits: `desk-storage-started`
 * says somebody has it, `desk-storage-done` how it went. On iOS both ends
 * are the one window.
 */
import { logActivity } from "../activity-log.js";
import { errorText, showNotice } from "../ui/dialog.js";
import { askToMoveToICloud } from "./desk-storage-ask.js";
import { settle, relocateDeskFolder } from "./desk-relocate.js";
import { moveDeskToFolder, openFolderAsDesk, refreshDeskRoots, unregisterDeskRoot } from "./desk-roots.js";
import { deskPlace } from "./icloud.js";

const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

async function invoke(cmd, args) {
  const { invoke: call } = await import("@tauri-apps/api/core");
  return call(cmd, args);
}

const deskNode = (state, deskId) => (state.fileTree || []).find((n) => n.type === "desk" && n.id === deskId);

/** Move a desk's files into `folder`, `{ path, bookmark }`, from wherever
 *  they are. Throws Rust's refusal, the desk being where it was. */
async function keepInFolder(state, deskId, folder) {
  if (state.deskRoots?.[deskId]) return relocateDeskFolder(state, deskId, folder);
  await settle(state, "desk-storage");
  return moveDeskToFolder(state, deskId, folder);
}

export async function keepInICloud(state, deskId) {
  const path = await invoke("icloud_desk_folder", { name: deskNode(state, deskId)?.name || "Desk" });
  await keepInFolder(state, deskId, { path, bookmark: null });
  logActivity("desks", "info", "Moved a desk to iCloud", { deskId, path });
}

/** Take an iCloud desk off this device. Its files stay in iCloud. */
async function closeHere(state, deskId) {
  if (!deskNode(state, deskId)) { // its folder is gone: only the record is left
    await unregisterDeskRoot(state, deskId);
    return;
  }
  if ((state.fileTree || []).filter((n) => n.type === "desk").length < 2) {
    throw new Error("This is the only desk open here. Open or make another one first.");
  }
  // Without a folder of its own this would put the desk itself away.
  if (!state.deskRoots?.[deskId]) throw new Error("This desk is only on this device. Archive it instead.");
  await settle(state, "desk-close-here");
  await state.deleteDesk(deskId);
}

/** One request from Settings. `to` is where the desk goes: "icloud",
 *  "folder" (`folder` the one picked), "app" (`how` "copy" or "move"),
 *  "closed" (this device only) or "open" (`folder` one of the desks
 *  waiting in iCloud). */
async function run(state, { deskId, to, folder, how }) {
  if (to === "open") { await openFolderAsDesk(state, folder); return; }
  if (to === "icloud") await keepInICloud(state, deskId);
  else if (to === "folder") await keepInFolder(state, deskId, folder);
  else if (to === "closed") await closeHere(state, deskId);
  else if (to === "app") {
    const m = await import("./desk-internalize.js");
    await (how === "move" ? m.moveIntoEnnous : m.copyIntoEnnous)(state, deskId);
  } else throw new Error(`Unknown place for a desk: ${to}`);
  state.emit("desks-changed");
  state.emit("files-changed");
}

/** Answer Settings. Only the main window does, one request at a time. */
export async function installDeskStorageRequests(state) {
  if (!IS_TAURI || state.isSecondaryWindow) return;
  const { emit, listen } = await import("@tauri-apps/api/event");
  let last = Promise.resolve();
  await listen("desk-storage-request", ({ payload }) => {
    const { id, ...request } = payload || {};
    if (!id) return;
    void emit("desk-storage-started", { id });
    last = last.then(async () => {
      let error = null;
      try { await run(state, request); }
      catch (e) {
        error = errorText(e) || "That didn't work.";
        logActivity("desks", "error", "Couldn't change where a desk is kept", { ...request, error });
        await refreshDeskRoots(state);
      }
      await emit("desk-storage-done", { id, error });
    }).catch((e) => console.error("desk-storage:", e));
  });
}

/** "Move Desk to iCloud…" in the main window: ask, then do it. */
export async function moveDeskToICloud(state, deskId) {
  const name = deskNode(state, deskId)?.name || "this desk";
  const from = deskPlace(state, deskId);
  if (from === "icloud" || !(await askToMoveToICloud(name, from))) return;
  try { await keepInICloud(state, deskId); }
  catch (e) { void showNotice("Couldn't move the desk to iCloud", errorText(e)); }
}
