/**
 * iCloud, as far as desks go: whether they can be kept there, and which
 * are. Everything the app shows about iCloud desks asks here first.
 *
 * Rust decides (`src-tauri/src/icloud.rs`). "unsupported" is every system
 * that isn't Apple's and every build that isn't signed for iCloud: then
 * nothing says a word about it. "off" is a build that has it on a device
 * that is signed out, or has iCloud Drive off; only Settings mentions
 * that. "ready" is the only state in which anything is offered.
 *
 * An iCloud desk is a local desk whose folder is in Ennous's own iCloud
 * container, so what is done to a local desk is done to it too
 * (desk-roots.js, desk-relocate.js); desk-storage.js moves desks in and
 * out.
 */
import { isIOS } from "../settings/settings-ui.js";

const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

/** Ennous's container, wherever the device keeps it: CONTAINER_DIR in
 *  icloud.rs (tests/icloud-build.test.mjs holds the two together). */
const CONTAINER = "/Mobile Documents/iCloud~io~natelaffan~ennouswriter/";

let known = "unsupported";

/** Ask again: "unsupported", "off" or "ready". */
export async function checkICloud() {
  if (!IS_TAURI) return known;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    known = (await invoke("icloud_status"))?.state || "unsupported";
  } catch (_) { known = "unsupported"; }
  return known;
}

/** Can a desk be put in iCloud? As of the last look. */
export const icloudReady = () => known === "ready";

export const isICloudPath = (path) => String(path || "").includes(CONTAINER);

/** Where a desk is kept: "app", "icloud" or "folder", from its root. */
export const placeOfRoot = (root) => (!root ? "app" : isICloudPath(root) ? "icloud" : "folder");

export const deskPlace = (state, deskId) => placeOfRoot(state.deskRoots?.[deskId]);

/** Renaming a desk with a folder renames the folder, which writes to the
 *  one around it. On iOS that isn't allowed for a folder the user picked;
 *  Ennous's own iCloud folder is. */
export const canRenameDesk = (state, deskId) => !(IS_TAURI && isIOS()) || deskPlace(state, deskId) !== "folder";
