/**
 * When local desks are looked at: opening their folders before the tree is
 * read, then reconciling (desk-roots.js#reconcileDesk) at boot and on
 * every sign that a folder changed. On a desktop that is Rust's filesystem
 * watcher. iOS has none, so there it is a metadata query per folder,
 * coming back to the foreground, and a timer over the desk on screen.
 */

import { isIOSTauri } from "../command-palette-helpers.js";
import { logActivity } from "../activity-log.js";
import {
  adoptFolderName, materialiseDeskSidecars, reconcileDesk, refreshDeskRoots, reloadTree, setIosFolderWatch,
} from "./desk-roots.js";
import { checkICloud, isICloudPath } from "./icloud.js";

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

async function invoke(cmd, args) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
}

async function plugin(cmd, args) {
  return invoke(`plugin:icloud-folder|${cmd}`, args);
}

/** Same folder? Darwin exposes one place as both `/private/var/…` and
 *  `/var/…`, and a trailing slash is noise. */
function samePath(a, b) {
  const norm = (p) => String(p || "").replace(/^\/private(?=\/)/, "").replace(/\/+$/, "");
  return !!a && !!b && norm(a) === norm(b);
}

/** iOS boot: resolve every bookmarked root, which re-acquires
 *  security-scoped access (so plain Rust std::fs works on the folder for
 *  the rest of the run) and can surface a different container path than
 *  the one stored — repoint roots.json when it does. */
async function resolveBookmarkedRoots() {
  let entries = {};
  try {
    entries = await invoke("desk_list_root_entries") || {};
  } catch (e) {
    console.warn("desk_list_root_entries failed:", e);
    return;
  }
  for (const [deskId, entry] of Object.entries(entries)) {
    if (!entry?.bookmark) continue;
    try {
      const res = await plugin("resolve_bookmark", { bookmark: entry.bookmark });
      if (res?.stale) console.warn("desk root bookmark is stale:", deskId);
      if (res?.path && res.path !== entry.path) {
        await invoke("desk_update_root_path", { deskId, path: res.path });
      }
    } catch (e) {
      console.warn(`couldn't re-open local desk folder for ${deskId}:`, e);
    }
  }
}

/** Re-grant this process access to every local desk folder, and cache the
 *  roots map. **Must run before anything reads the file tree.**
 *
 *  On iOS a folder outside the app container is only reachable through a
 *  security-scoped bookmark; until `resolve_bookmark` has run, plain
 *  `std::fs` calls against that folder fail. `load_forest` skips a desk
 *  whose `.ennous/tree.json` it can't read, so a boot that got ahead of
 *  this saw a forest with every local desk missing — and the boot repair
 *  downstream took that at face value: it pruned the desk registry,
 *  folded loose nodes into whichever desk was left, and saved the short
 *  forest back. Idempotent and cheap on desktop (no bookmarks to
 *  resolve), so callers don't have to branch on platform. */
export async function acquireLocalDeskAccess(state) {
  if (!IS_TAURI) return;
  if (isIOSTauri()) await resolveBookmarkedRoots();
  await refreshDeskRoots(state);
  await openICloudDesks(state);
}

const icloudRoots = (state) => Object.entries(state.deskRoots || {}).filter(([, path]) => isICloudPath(path));

/** How long a launch holds the tree back for iCloud. Its container has to
 *  be opened in every launch before a desk in it can be read, and opening
 *  it can take a while (icloud.rs). */
const ICLOUD_WAIT_MS = 10_000;

/** Open the iCloud container, when a desk is kept in it, and find the desks
 *  other devices renamed. Given up on, the launch goes on without those
 *  desks, and they are brought in when iCloud does answer. */
async function openICloudDesks(state) {
  if (!icloudRoots(state).length) return;
  let late = false;
  const opened = checkICloud().then(() => followMovedICloudDesks(state)).then(async () => {
    // Rust armed the watchers at launch, perhaps before this folder opened.
    await invoke("desk_rearm_watchers");
    if (!late) return;
    await reloadTree(state);
    const { syncDesksRegistryWithTree } = await import("../state/state-desks.js");
    await syncDesksRegistryWithTree(state);
    state.emit("desks-changed");
  }).catch((e) => logActivity("desks", "error", "Couldn't open the desks in iCloud", { error: String(e) }));
  await Promise.race([opened, new Promise((r) => setTimeout(() => { late = true; r(); }, ICLOUD_WAIT_MS))]);
  if (late) logActivity("desks", "warn", "iCloud hasn't answered: the launch went on without its desks");
}

/** Point iCloud desks whose folder was renamed on another device at where
 *  it is now (found by the id it carries), and take the new name. True when
 *  there were any. */
export async function followMovedICloudDesks(state) {
  let moved = [];
  try { moved = (await invoke("icloud_follow_moved_desks")) || []; }
  catch (e) { console.warn("icloud_follow_moved_desks failed:", e); }
  if (!moved.length) return false;
  if (!state.fileTree?.length) { await refreshDeskRoots(state); return true; } // booting: the rest comes with it
  for (const { from, path } of moved) {
    await setIosFolderWatch(from, false);
    await setIosFolderWatch(path, true);
  }
  await reloadTree(state);
  await nameICloudDesks(state);
  for (const { deskId } of moved) await reconcileDesk(state, deskId);
  return true;
}

/** A desk has its folder's name, and an iCloud desk's folder can have been
 *  renamed from another device. */
async function nameICloudDesks(state) {
  for (const [deskId, path] of icloudRoots(state)) await adoptFolderName(state, deskId, path);
}

/** Coming back to the app: iCloud may have been turned on or off
 *  meanwhile, and a desk in it renamed. */
function installICloudLooks(state) {
  let last = Date.now();
  window.addEventListener("focus", () => {
    if (Date.now() - last < 5000) return;
    last = Date.now();
    void checkICloud().then((is) => (is === "ready" && icloudRoots(state).length ? followMovedICloudDesks(state) : null));
  });
}

/** Reconcile every local desk — the iOS baseline in place of the
 *  desktop filesystem watcher, run at boot and on each return to
 *  foreground. */
async function reconcileAllLocalDesks(state) {
  for (const deskId of Object.keys(state.deskRoots || {})) {
    // A registration with no desk in the tree is a folder that is gone
    // (deleted, or moved outside Ennous) — reconciling it can only fail
    // with "no tree for desk". iOS still tries: there a failed reconcile
    // is what asks iCloud for the desk's undelivered sidecars.
    if (!isIOSTauri() && !(state.fileTree || []).some((n) => n.type === "desk" && n.id === deskId)) {
      noteStaleRoot(deskId, state.deskRoots[deskId]);
      continue;
    }
    await reconcileDesk(state, deskId).catch((e) => console.warn("desk reconcile failed:", e));
  }
}

const _staleRootsNoted = new Set();

/** Once per launch, say which registered folder isn't a desk any more —
 *  the "desk watcher failed … Not a directory" lines in a dev console. */
function noteStaleRoot(deskId, path) {
  if (_staleRootsNoted.has(deskId)) return;
  _staleRootsNoted.add(deskId);
  logActivity("desks", "warn", "A registered local desk folder isn't there — skipped", { deskId, path });
}

/** iOS live updates: an NSMetadataQuery per local desk root makes
 *  iCloud-synced changes land while the app is frontmost, instead of
 *  waiting for the next foreground reconcile. Non-iCloud provider
 *  folders emit nothing — the foreground reconcile stays the fallback
 *  for those. Errors are quietly ignored for the same reason. */
async function armIOSLiveUpdates(state) {
  const timers = new Map();
  try {
    const { addPluginListener } = await import("@tauri-apps/api/core");
    await addPluginListener("icloud-folder", "watch-changed", (payload) => {
      const path = payload?.path;
      if (!path) return;
      // Match on a normalised path, and reconcile *everything* when the
      // path matches nothing. The event carries the string the watch was
      // armed with, which is not necessarily the string roots.json holds
      // now: iOS hands back `/private/var/…` and `/var/…` for the same
      // place (one is a symlink to the other), and a bookmark re-resolved
      // at boot can repoint a root under a watch armed before it. A
      // strict `===` silently dropped the event, and dropping it is worse
      // than reconciling one desk too many.
      const deskId = Object.keys(state.deskRoots || {})
        .find((id) => samePath(state.deskRoots[id], path));
      if (!deskId) {
        reconcileAllLocalDesks(state).catch(() => {});
        return;
      }
      clearTimeout(timers.get(deskId));
      timers.set(deskId, setTimeout(() => {
        timers.delete(deskId);
        reconcileDesk(state, deskId).catch(() => {});
      }, 400));
    });
  } catch (e) {
    // Without the listener there are no live updates at all on iPad —
    // only the foreground reconcile — so this is worth more than a
    // console line. (It went unnoticed for a while as exactly that: the
    // plugin's `registerListener` command wasn't in its permission set,
    // so every launch logged "not allowed" and quietly fell back.)
    console.warn("desk live-update listener failed:", e);
    logActivity("desks", "error", "iCloud live updates unavailable — falling back to foreground reconcile", { error: String(e) });
    try {
      const { appendSyncLog } = await import("./sync-feedback.js");
      appendSyncLog("[!] Live iCloud updates unavailable — desks refresh when the app returns to the foreground");
    } catch (_) {}
    return;
  }
  for (const path of Object.values(state.deskRoots || {})) {
    try {
      await plugin("start_watch", { path });
    } catch (_) { /* non-iCloud folder or older plugin — fallback covers it */ }
  }
}

/** How often iOS re-checks the desk it's showing. Short enough that a
 *  change made on the other machine turns up while you're still looking
 *  for it; long enough to be invisible next to the reads it gates. */
const ACTIVE_DESK_POLL_MS = 20_000;

/** iOS safety net: re-check the *active* desk on a timer.
 *
 *  iOS has no filesystem events, so the reconcile has always depended on
 *  two signals — the NSMetadataQuery watch and `visibilitychange`. Both
 *  have a hole, and the hole is the same scenario: two machines side by
 *  side. The watch only covers iCloud (a Dropbox or Syncthing folder
 *  emits nothing) and only fires when the metadata daemon feels like it;
 *  `visibilitychange` needs the app to be *backgrounded*, which is
 *  exactly what doesn't happen when you look over at the other device
 *  and then look back. Between them, "I had to restart the app to see
 *  the Mac's file".
 *
 *  Only the desk on screen, and only while the window is visible — the
 *  other desks keep the foreground pass. The reload hooks it triggers
 *  are `stat`-gated (`sync/file-freshness.js`), so a tick that finds
 *  nothing costs a directory walk and a handful of stats. */
function startActiveDeskPoll(state) {
  setInterval(() => {
    if (document.visibilityState !== "visible") return;
    const deskId = state.getActiveDesk?.()?.id;
    if (!deskId || !state.deskRoots?.[deskId]) return;
    reconcileDesk(state, deskId).catch(() => {});
  }, ACTIVE_DESK_POLL_MS);
}

/** Boot wiring: load the roots cache and subscribe to change signals —
 *  the per-root filesystem watcher on desktop (bursts coalesce behind a
 *  short debounce per desk), foreground reconcile on iOS. */
export async function installDeskRootsLifecycle(state) {
  if (!IS_TAURI) return;
  void checkICloud();
  installICloudLooks(state);
  void import("./desk-storage.js").then((m) => m.installDeskStorageRequests(state));
  const { pullAllDeskMeta } = await import("./desk-meta.js");
  if (isIOSTauri()) {
    // main.js already ran this before `state.init()` so the boot tree
    // load could see the local desks; repeating it is a cheap no-op and
    // keeps this entry point self-sufficient.
    await acquireLocalDeskAccess(state);
    // Nudge every local desk's identity sidecars onto the device.
    // Detached on purpose: a coordinated read blocks until iCloud
    // delivers, and boot must not wait on the network. The watcher and
    // the foreground pass below are what act on the result.
    for (const path of Object.values(state.deskRoots || {})) void materialiseDeskSidecars(path);
    await pullAllDeskMeta(state);
    await nameICloudDesks(state);
    await reconcileAllLocalDesks(state);
    await armIOSLiveUpdates(state);
    let last = 0;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < 2000) return; // fold rapid app-switch bounces
      last = now;
      reconcileAllLocalDesks(state).catch(() => {});
    });
    startActiveDeskPoll(state);
    return;
  }
  await refreshDeskRoots(state);
  await nameICloudDesks(state);
  await pullAllDeskMeta(state);
  // Boot reconcile: the watcher below only covers the running session,
  // so files that landed (or vanished) while Ennous was closed would
  // otherwise stay invisible until some unrelated folder event fired.
  // Safe now that removals sit out a grace window — a folder the
  // provider hasn't fully delivered can't shed files on first sight.
  await reconcileAllLocalDesks(state);
  const { listen } = await import("@tauri-apps/api/event");
  const timers = new Map();
  await listen("desk-changed", (event) => {
    const deskId = event.payload?.id;
    if (!deskId) return;
    clearTimeout(timers.get(deskId));
    timers.set(deskId, setTimeout(() => {
      timers.delete(deskId);
      reconcileDesk(state, deskId).catch((e) => console.warn("desk reconcile failed:", e));
    }, 400));
  });
}
