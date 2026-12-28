/**
 * Local desk roots — the JS face of Phases 3–4 of LOCAL-DESKS-PLANNING.md.
 *
 * A desk can operate from a folder the user picked instead of app data;
 * the Rust side redirects all storage through `roots.json`, arms a
 * filesystem watcher on each root, and reconciles the tree disk-wins
 * when the folder changes underneath us. This module wraps the commands,
 * keeps `state.deskRoots` (deskId → path) cached for UI badges, and
 * reconciles a desk with its folder. When that runs (boot, the watcher,
 * the foreground) is desk-roots-lifecycle.js's.
 *
 * iOS differs in exactly two ways, both handled here: folders are picked
 * through the icloud-folder plugin (which mints a security-scoped
 * bookmark that boot must re-resolve before Rust can touch the folder),
 * and there is no filesystem watcher — every local desk is reconciled
 * when the app comes to the foreground instead.
 */

import { isIOSTauri } from "../command-palette-helpers.js";
import { logActivity } from "../activity-log.js";
import { errorText, showNotice } from "../ui/dialog.js";
import { isICloudPath } from "./icloud.js";

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

async function invoke(cmd, args) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
}

async function plugin(cmd, args) {
  return invoke(`plugin:icloud-folder|${cmd}`, args);
}

/** The platform folder picker: `{ path, bookmark|null }`, null when cancelled. */
export async function pickFolder(title) {
  if (isIOSTauri()) {
    try {
      const picked = await plugin("pick_folder");
      return picked ? { path: picked.path, bookmark: picked.bookmark } : null;
    } catch (e) {
      if (String(e).includes("cancelled")) return null;
      throw e;
    }
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({ directory: true, multiple: false, title });
  return picked ? { path: picked, bookmark: null } : null;
}

/** The sidecars that say *which desk* a folder is. Order matters only in
 *  that `.ennousdesk` is the one the identity is read from first. */
const DESK_SIDECARS = [
  ".ennousdesk", ".ennous/tree.json", ".ennous/index.json",
  // A desk last written under the name Hush; Rust renames these to the
  // Ennous names once they're on the device (legacy.rs).
  ".hushdesk", ".hush/tree.json", ".hush/index.json",
];

/** iOS: get a folder's desk sidecars onto the device before anything
 *  asks what desk it is.
 *
 *  This is the difference between the two platforms that made the same
 *  gesture safe on a Mac and destructive on an iPad. macOS materialises
 *  a dataless file on `open()`; iOS does not — an evicted file is a
 *  `.<name>.icloud` placeholder and plain `std::fs` (which is the entire
 *  desk store) never triggers a download. So an undelivered `.ennousdesk`
 *  read as "not a desk folder", and the answer to that used to be "then
 *  it's a blank folder — mint a new desk here": two devices, two ids,
 *  one folder, and the identity flip-flopping between them on every
 *  save. Rust now refuses to guess (`desk_identity::inspect_folder`),
 *  and this makes sure it usually doesn't have to. The plugin's
 *  coordinated read runs `startDownloadingUbiquitousItem` and waits for
 *  the bytes. */
export async function materialiseDeskSidecars(root) {
  if (!root) return;
  const base = String(root).replace(/\/+$/, "");
  await materialiseFiles(DESK_SIDECARS.map((rel) => `${base}/${rel}`));
}

/** iOS: have iCloud deliver each of these files, one after another. */
export async function materialiseFiles(paths) {
  if (!isIOSTauri()) return;
  for (const path of paths) {
    try { await plugin("read_file", { path }); }
    catch (_) { /* absent, offline, or genuinely not a desk — the caller decides */ }
  }
}

/** What is in a folder picked to store a desk in, only read: `{ kind }`,
 *  "empty", "files" (`files` of them the desk's), "desk", or "pending", a
 *  desk iCloud hasn't delivered (desk_identity.rs#peek_folder). */
export async function peekDeskFolder(path) {
  await materialiseDeskSidecars(path);
  return invoke("desk_peek_folder", { path });
}

/** Arm or drop the iOS NSMetadataQuery watch on a folder. A no-op off
 *  iOS (desktop roots are watched by Rust's `notify` watcher instead),
 *  and best-effort either way — a watch that won't arm costs a refresh,
 *  never data. Exported for `desk-relocate.js`, which has to hand the
 *  watch from one folder to another. */
export async function setIosFolderWatch(path, on) {
  if (!isIOSTauri() || !path) return;
  try { await plugin(on ? "start_watch" : "stop_watch", { path }); }
  catch (_) { /* best effort */ }
}

/** Last path segment of a picked folder — a local desk's name. Handles
 *  both separators and tolerates a trailing slash. */
export function folderName(path) {
  const parts = String(path || "").replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || "Desk";
}

/** Point a desk's name at its folder. Local desks are named by the
 *  folder they live in, so this is the only writer of a local desk's
 *  name — hence `force`, which steps past renameDesk's local guard. */
export async function adoptFolderName(state, deskId, path) {
  try {
    await state.renameDesk(deskId, folderName(path), { force: true });
  } catch (e) {
    console.warn("naming desk after its folder failed:", e);
  }
}

/** Refresh `state.deskRoots` from Rust and notify listeners.
 *
 *  A change in the *key set* means the identity repair re-keyed a folder
 *  (or a desk came or went), and desk watchers are keyed by desk id — so
 *  re-arm them, or the folder ends up watched under an id nothing
 *  resolves while the live desk is watched by nobody. */
export async function refreshDeskRoots(state) {
  if (!IS_TAURI) { state.deskRoots = {}; return {}; }
  const before = Object.keys(state.deskRoots || {}).sort().join("|");
  try {
    state.deskRoots = await invoke("desk_list_roots") || {};
  } catch (e) {
    console.warn("desk_list_roots failed:", e);
    state.deskRoots = state.deskRoots || {};
  }
  if (Object.keys(state.deskRoots).sort().join("|") !== before) {
    try { await invoke("desk_rearm_watchers"); }
    catch (e) { console.warn("desk_rearm_watchers failed:", e); }
  }
  state.emit("desk-roots-changed");
  return state.deskRoots;
}

export function isLocalDesk(state, deskId) {
  return !!(deskId && state.deskRoots && state.deskRoots[deskId]);
}

/** Reload the tree from disk after Rust mutated it (reconcile/adopt).
 *  The load is also where a desk's registration is repaired against the
 *  id its folder carries, so re-read the roots afterwards — that's what
 *  notices a re-key and re-arms the watchers. */
export async function reloadTree(state) {
  try {
    state.fileTree = await invoke("get_file_tree");
    state.emit("files-changed");
  } catch (e) { console.warn("tree reload failed:", e); }
  await refreshDeskRoots(state);
}

/** Pick a folder and move the desk there. */
export async function makeDeskLocal(state, deskId) {
  if (!IS_TAURI) return false;
  const picked = await pickFolder("Choose a folder for this desk");
  if (!picked) return false;
  try {
    await moveDeskToFolder(state, deskId, picked);
    return true;
  } catch (e) {
    void showNotice("Couldn't make the desk local", errorText(e));
    return false;
  }
}

/** Move an internal desk into a picked folder, which has to be empty.
 *  Throws Rust's refusal. */
export async function moveDeskToFolder(state, deskId, { path, bookmark }) {
  await invoke("desk_make_local", { deskId, targetPath: path, bookmark });
  await refreshDeskRoots(state);
  // The desk now lives in the user's folder, so the folder names it.
  await adoptFolderName(state, deskId, path);
  await setIosFolderWatch(path, true);
}

/** Move a local desk's folder back into app data. Throws Rust's refusal. */
export async function makeDeskInternal(state, deskId) {
  const root = state.deskRoots?.[deskId];
  await setIosFolderWatch(root, false);
  try {
    await invoke("desk_make_internal", { deskId });
  } catch (e) {
    await setIosFolderWatch(root, true);
    throw e;
  }
  await refreshDeskRoots(state);
}

/** Open a picked folder (`pickFolder`'s `{ path, bookmark }`) **as** a
 *  desk — the folder itself becomes the desk root. A folder that is
 *  already an Ennous desk is adopted whole (identity, ordering, version
 *  history) — including the case that matters most: the folder your
 *  *other* device already keeps a desk in, which joins that desk rather
 *  than starting a rival one beside it. A folder with no trace of a desk
 *  is initialised in place, and whatever docs, notebooks and images are
 *  already sitting in it are absorbed as the desk's contents. Nothing is
 *  moved or nested. Resolves to `{ deskId, adopted }`; throws Rust's
 *  refusal.
 *
 *  One not `adopted` may have brought an Archive to tidy, which is the
 *  caller's to offer (`desk-adopt-settle.js#offerArchiveTidy`). */
export async function openFolderAsDesk(state, picked) {
  // Ask iCloud for the folder's identity sidecars first — see
  // materialiseDeskSidecars. Rust refuses to initialise over a desk it
  // can't read, so without this an undelivered folder is a dead end
  // rather than a wrong answer; with it, it usually just works.
  await materialiseDeskSidecars(picked.path);
  let outcome = null;
  try {
    outcome = await invoke("desk_open_folder_as_desk", { path: picked.path, bookmark: picked.bookmark });
  } catch (e) {
    logActivity("desks", "error", "Couldn't open a folder as a desk", { path: picked.path, error: String(e) });
    throw e;
  }
  // Older builds of the command answered with a bare id string.
  const deskId = typeof outcome === "string" ? outcome : outcome?.deskId || null;
  logActivity("desks", "info",
    outcome?.adopted
      ? `Joined the desk already in "${folderName(picked.path)}"`
      : `Made "${folderName(picked.path)}" a desk in place`,
    { deskId, files: outcome?.absorbed ?? null, path: picked.path });
  await refreshDeskRoots(state);
  await reloadTree(state);
  // Mirror the desk into the settings registry so the switcher, pickers,
  // and per-desk meta all see it. A local desk is named by its folder,
  // so the adopted name comes from the picked path rather than whatever
  // the producing install happened to call it.
  const name = folderName(picked.path);
  const desk = (state.fileTree || []).find((n) => n.type === "desk" && n.id === deskId);
  if (desk && !(state.settings.desks || []).some((d) => d.id === deskId)) {
    const desks = [...(state.settings.desks || []), { id: deskId, name, createdAt: desk.createdAt }];
    const meta = { ...(state.settings.desksMeta || {}), [deskId]: { globalStyleId: null } };
    await state.updateSettings({ desks, desksMeta: meta });
  }
  await adoptFolderName(state, deskId, picked.path);
  await ensureSpecials(state, deskId);
  // The adopted .ennousdesk carries the desk's portable meta (style
  // choice, last file, stickies) — fold it in over the null seed. A
  // folder we just initialised has none, so this is a no-op there.
  try {
    const { pullDeskMeta } = await import("./desk-meta.js");
    await pullDeskMeta(state, deskId);
  } catch (_) {}
  await setIosFolderWatch(picked.path, true);
  state.emit("desks-changed");
  const adopted = !!outcome?.adopted;
  if (deskId && !adopted) (await import("./desk-adopt-settle.js")).collapseAdoptedFolders(state, deskId);
  if (deskId) await state.setActiveDesk(deskId);
  // One JS-side reconcile so the adoption surfaces what the Rust-side
  // post-adopt scan saw: files the provider hasn't delivered yet get
  // their downloads kicked (iOS) and a sync-log line, instead of the
  // desk quietly opening short. Removals are grace-gated in Rust, so
  // this can only add.
  if (deskId) await reconcileDesk(state, deskId);
  // Say what happened out loud. "I picked my other machine's folder and
  // the desk came up empty" is the report this whole path exists to
  // prevent, so the answer to "did it take my files?" shouldn't be
  // "count the rows in the sidebar".
  try {
    const deskNode = (state.fileTree || []).find((n) => n.type === "desk" && n.id === deskId);
    const count = deskNode ? countFiles(deskNode.children) : 0;
    const { showImportToast } = await import("../editor/import-toast.js");
    showImportToast(
      outcome?.adopted
        ? `Joined the desk already in "${name}" — ${count} file${count === 1 ? "" : "s"}`
        : `"${name}" is now a desk — ${count} existing file${count === 1 ? "" : "s"} absorbed`,
      "info",
    );
  } catch (_) {}
  return { deskId, adopted };
}

/** File-backed rows under a desk, for the "what did I just get?" toast. */
function countFiles(nodes) {
  let n = 0;
  for (const node of nodes || []) {
    if (node?.fileId) n++;
    if (node?.children) n += countFiles(node.children);
  }
  return n;
}

/** Safety net for the desk's Inbox / Images / Archive / Trash. Rust
 *  seeds them when it initialises a folder, and a desk folder from
 *  another install carries its own, so this normally finds nothing to
 *  do — it only fires for a folder whose tree.json predates a special. */
async function ensureSpecials(state, deskId) {
  const desk = (state.fileTree || []).find((n) => n.type === "desk" && n.id === deskId);
  if (!desk) return;
  const { ensureDeskSpecials } = await import("../state/state-desks.js");
  if (ensureDeskSpecials(desk).length === 0) return;
  await state.saveFileTree();
  state.emit("files-changed");
}

/** Explicitly disconnect a local desk's folder — the archive-desk path.
 *  `save_forest` never unregisters a root on its own (a desk missing
 *  from one saved tree is indistinguishable from a stale tree), so
 *  removing a desk has to say so out loud before the tree save. The
 *  folder on disk is untouched: archiving a local desk copies it into the
 *  archive and leaves the user's own folder exactly where it is. */
export async function unregisterDeskRoot(state, deskId) {
  if (!IS_TAURI) return;
  const path = state.deskRoots?.[deskId];
  if (!path) return;
  await setIosFolderWatch(path, false);
  try {
    await invoke("desk_unregister_root", { deskId });
  } catch (e) {
    console.warn("desk_unregister_root failed:", e);
  }
  await refreshDeskRoots(state);
}

/** Reveal a local desk's folder in the OS file manager. */
export async function revealDeskRoot(state, deskId) {
  const path = state.deskRoots?.[deskId];
  if (!path) return;
  try {
    const opener = await import("@tauri-apps/plugin-opener");
    await opener.revealItemInDir(path);
  } catch (e) { console.error("reveal desk folder failed:", e); }
}

/** How many placeholder downloads one reconcile pass will ask iCloud
 *  for. The next reconcile (watcher / foreground / boot) picks up where
 *  this one left off, so a huge desk drains in slices instead of
 *  queueing hundreds of coordinated reads at once. */
const MAX_DOWNLOAD_KICKS = 25;

/** iOS: ask iCloud to materialise files the reconciler saw only as
 *  `.icloud` placeholders. Plain `std::fs` (the desk I/O path) never
 *  triggers a download, so without this an evicted file would stay
 *  invisible forever. The plugin's coordinated `read_file` runs
 *  `startDownloadingUbiquitousItem` and blocks until the bytes land —
 *  run detached and sequential so reconciles aren't held up and the
 *  daemon isn't hammered. Desktop is a no-op: post-12.3 macOS shows
 *  dataless files under their real names and materialises them on read.
 *
 *  A file only becomes a *tree row* on the next reconcile, so this
 *  re-runs one itself once anything actually landed. The
 *  NSMetadataQuery watch would normally do that — but it is iCloud-only
 *  (a Dropbox or Syncthing folder emits nothing) and it can be
 *  unavailable, in which case the freshly-downloaded file would sit
 *  there unseen until the next time the app came to the foreground.
 *  Gated on a read having *succeeded*, so a file that can't download
 *  can't spin this in a loop. */
function kickPendingDownloads(state, deskId, report) {
  if (!isIOSTauri()) return;
  const paths = (report?.pendingDownloads || []).slice(0, MAX_DOWNLOAD_KICKS);
  if (paths.length === 0) return;
  void (async () => {
    let landed = 0;
    for (const path of paths) {
      try { await plugin("read_file", { path }); landed++; }
      catch (_) { /* offline / gone — next pass retries */ }
    }
    if (landed > 0) await reconcileDesk(state, deskId).catch(() => {});
  })();
}

// Last "N files awaiting download / in removal grace" count logged per
// desk, so the sync log records changes rather than every scan.
const _lastPendingLogged = new Map();

async function notePendingFiles(state, deskId, report) {
  const pending = report?.pending || 0;
  if (pending === (_lastPendingLogged.get(deskId) || 0)) return;
  _lastPendingLogged.set(deskId, pending);
  if (pending === 0) return;
  try {
    const desk = (state.fileTree || []).find((n) => n.type === "desk" && n.id === deskId);
    const { appendSyncLog } = await import("./sync-feedback.js");
    appendSyncLog(`${pending} file${pending === 1 ? "" : "s"} in "${desk?.name || deskId}" not downloaded yet — kept in place`);
  } catch (_) {}
}

/** Files the reconcile is holding back (`ScanReport.held`, Rust
 *  `desk_hold`) wait for the sidecars that name them. Nothing else may
 *  come along to reconcile again — the folder can go quiet — so once the
 *  hold is up, look again: the file is then named or minted. */
const HELD_RECHECK_MS = 125_000;
const _heldRecheck = new Map();

function scheduleHeldRecheck(state, deskId, report) {
  if (!(report?.held > 0) || _heldRecheck.has(deskId)) return;
  logActivity("desks", "info", "Held new file(s) until their sidecars arrive", { deskId, held: report.held });
  _heldRecheck.set(deskId, setTimeout(() => {
    _heldRecheck.delete(deskId);
    reconcileDesk(state, deskId).catch(() => {});
  }, HELD_RECHECK_MS));
}

/** Run the disk-wins reconcile for one desk and refresh the UI when it
 *  changed anything, then re-read every surface holding one of its files
 *  open — a content-only change is invisible to the reconcile, so the
 *  surfaces have to ask (see desk-reload.js). */
export async function reconcileDesk(state, deskId) {
  if (!IS_TAURI) return;
  let report = null;
  try {
    report = await invoke("desk_reconcile", { deskId });
  } catch (e) {
    console.warn("desk_reconcile failed:", e);
    // An iCloud desk's folder isn't where it was: another device may have
    // renamed the desk.
    if (isICloudPath(state.deskRoots?.[deskId])) {
      const { followMovedICloudDesks } = await import("./desk-roots-lifecycle.js");
      if (await followMovedICloudDesks(state)) return;
    }
    // "no tree for desk" / "index.json hasn't downloaded yet" on iOS
    // means the folder's own sidecars aren't on the device — nothing
    // else ever asks iCloud for them, so the desk would stay stuck.
    // Detached: the next watcher event or foreground pass picks it up.
    void materialiseDeskSidecars(state.deskRoots?.[deskId]);
    return;
  }
  kickPendingDownloads(state, deskId, report);
  await notePendingFiles(state, deskId, report);
  scheduleHeldRecheck(state, deskId, report);
  // `matched` and `rekeyed` are in here too: they don't add or remove a
  // row, but re-pairing one with the fileId the far device is writing
  // under is exactly the event worth having on the record when sync goes
  // wrong. `treeChanged` is the far device having *restructured* the
  // desk — moved something to Trash, renamed a folder, reordered — which
  // the reconciler otherwise has nothing to say about, because the files
  // on disk and the tree on disk agree with each other perfectly. It's
  // our copy that's stale, and until this it stayed that way.
  // `reload` is Rust's own verdict (`ScanReport::needs_tree_reload`). The
  // list below it used to be the whole test and lacked `restored` and
  // `relocated`, so a window kept — and re-saved — a tree the reconcile
  // had just repaired.
  if (report && (report.reload || report.added > 0 || report.removed > 0 || report.renamed > 0
      || report.matched > 0 || report.rekeyed > 0 || report.deferred > 0
      || report.deduped > 0 || report.treeChanged)) {
    const desk = (state.fileTree || []).find((n) => n.type === "desk" && n.id === deskId);
    logActivity("desks", report.removed > 0 ? "warn" : "info",
      `Desk folder reconciled: "${desk?.name || deskId}"`, report);
    await reloadTree(state);
    try {
      const { appendSyncLog } = await import("./sync-feedback.js");
      const bits = [];
      if (report.added) bits.push(`${report.added} added`);
      if (report.removed) bits.push(`${report.removed} removed`);
      if (report.renamed) bits.push(`${report.renamed} renamed`);
      if (report.matched) bits.push(`${report.matched} re-paired`);
      if (report.rekeyed) bits.push(`${report.rekeyed} re-keyed`);
      if (report.deferred) bits.push(`${report.deferred} id(s) yielded`);
      if (report.restored) bits.push(`${report.restored} row(s) restored`);
      if (report.relocated) bits.push(`${report.relocated} row(s) moved to follow their file`);
      if (report.deduped) bits.push(`${report.deduped} duplicate(s) folded into the file they shared`);
      if (report.treeChanged) bits.push("structure changed on the other device");
      appendSyncLog(`Desk folder reconciled: ${bits.join(", ")}`);
    } catch (_) {}
  }
  if (report && report.conflicts > 0) {
    // A sync provider forked the file; Rust kept the newer side and
    // snapshotted both. Tell the user where the other side went.
    try {
      const { appendSyncLog } = await import("./sync-feedback.js");
      appendSyncLog(`Resolved ${report.conflicts} conflicted cop${report.conflicts === 1 ? "y" : "ies"} — both versions saved to Versions`);
    } catch (_) {}
    try {
      const { showImportToast } = await import("../editor/import-toast.js");
      showImportToast(
        report.conflicts === 1
          ? "A conflicted copy was resolved — both versions are in the Versions panel"
          : `${report.conflicts} conflicted copies were resolved — all versions are in the Versions panel`,
        "info",
      );
    } catch (_) {}
  }
  // An external change may include the desk's portable meta (style,
  // last file, stickies riding in .ennousdesk) — pull it, disk wins.
  try {
    const { pullDeskMeta } = await import("./desk-meta.js");
    await pullDeskMeta(state, deskId);
  } catch (_) {}
  const { reloadOpenSurfaces } = await import("./desk-reload.js");
  await reloadOpenSurfaces(state, deskId);
}
