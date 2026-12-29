/**
 * Items sent from Ennous Jot. Rust keeps the mailbox (handoff.rs); this
 * says when to look in it, tells it which desks Jot can't reach by
 * itself, and takes in what was filed.
 */

import { logActivity } from "../activity-log.js";
import { showImportToast } from "../editor/import-toast.js";
import { reconcileDesk } from "./desk-roots.js";
import { isICloudPath } from "./icloud.js";

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

/** iCloud says nothing when a file arrives outside a desk, so while Ennous
 *  is on screen it looks. Each look is a listing of one small folder. */
const LOOK_EVERY_MS = 20_000;

/** One look: file what is there, show it in its desk, and say so. */
export async function lookInMailbox(state) {
  const all = (state.fileTree || []).filter((n) => n.type === "desk");
  if (!all.length) return;
  const named = (desks) => desks.map(({ id, name }) => ({ id, name }));
  const { invoke } = await import("@tauri-apps/api/core");
  const arrived = await invoke("handoff_look", {
    desks: named(all),
    offered: named(all.filter((d) => !isICloudPath(state.deskRoots?.[d.id]))),
    active: state.getActiveDesk?.()?.id ?? null,
  });
  if (!arrived?.length) return;
  const deskIds = [...new Set(arrived.map((a) => a.deskId))];
  for (const id of deskIds) await reconcileDesk(state, id);
  const deskName = (id) => all.find((d) => d.id === id)?.name || "a desk";
  logActivity("desks", "info", "Items arrived from Jot", { arrived });
  showImportToast(arrived.length === 1
    ? `“${arrived[0].title}” arrived from Jot, in ${deskName(arrived[0].deskId)}`
    : `${arrived.length} items arrived from Jot, in ${deskIds.map(deskName).join(", ")}`);
}

/** Look now, whenever Ennous comes back or the desks change, and every so
 *  often while it is on screen. After the desk folders are open. */
export function installHandoff(state) {
  if (!IS_TAURI) return;
  let looking = null, again = false;
  const look = () => {
    if (document.visibilityState !== "visible") return;
    if (looking) { again = true; return; }
    looking = lookInMailbox(state)
      .catch((e) => console.warn("looking for items from Jot failed:", e))
      .finally(() => { looking = null; if (again) { again = false; look(); } });
  };
  window.addEventListener("focus", look);
  document.addEventListener("visibilitychange", look);
  state.on("desks-changed", look);
  setInterval(look, LOOK_EVERY_MS);
  look();
}
