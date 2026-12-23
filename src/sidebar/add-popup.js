/**
 * The footer's Add (+) menu: a new document, notebook, stack, folder,
 * project or desk, or a folder on this computer to sync.
 */
import { typeIcons, showCreateWithParentModal, collectParentFolders } from "./files-panel-shared.js";
import { showPromptModal } from "../ui/dialog.js";
import { openMenu } from "../ui/menu.js";

const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

export function mountAddPopup(state, anchorEl) {
  const named = (what, create) => () => showPromptModal({
    title: `New ${what.toLowerCase()}`, label: "Name", placeholder: `New ${what}`, initialValue: `New ${what}`, confirmLabel: "Create",
    onConfirm: async (name) => { await create(name); },
  });
  // Folders and projects are asked where they go as well.
  const placed = (what, create) => () => showCreateWithParentModal({
    title: `New ${what.toLowerCase()}`, placeholder: `New ${what}`, initialValue: `New ${what}`,
    parentFolders: collectParentFolders(state),
    onConfirm: async (name, parentId) => { await create(name, parentId); },
  });
  openMenu(anchorEl, [
    { label: "New document", icon: typeIcons.document, onPick: () => state.newFile() },
    { label: "New notebook", icon: typeIcons.notebook, onPick: named("Notebook", (name) => state.createNotebook(name)) },
    { label: "New stack", icon: typeIcons.stack, onPick: named("Stack", (name) => state.createStack(name)) },
    { label: "New folder", icon: typeIcons.folder, onPick: placed("Folder", (name, parentId) => state.createFolder(name, parentId)) },
    { label: "New project", icon: typeIcons.project, onPick: placed("Project", (name, parentId) => state.createProject(name, parentId)) },
    ...(IS_TAURI ? [{ label: "Add local folder", icon: typeIcons.localSync, onPick: () => addLocalFolder(state) }] : []),
    // The desk switcher, which has its own, is hidden in the all-desks view.
    ...(state.settings?.deskDisplayMode === "all" ? [{ label: "New desk", icon: typeIcons.desk, onPick: async () => (await import("./new-desk-flow.js")).startNewDeskFlow(state) }] : []),
  ], { label: "Add", align: "start", above: true });
}

async function addLocalFolder(state) {
  const { addLocalSyncFolder } = await import("../sync/local-sync.js");
  // The active desk's. Rust writes settings.json inside local_sync_add, so
  // the returned folder is mirrored into memory rather than saved from
  // here: a second write would only race its own.
  const folder = await addLocalSyncFolder(state.settings?.activeDeskId || null);
  if (!folder) return;
  state.settings.localSyncFolders = (state.settings.localSyncFolders || []).concat(folder);
  state.emit("local-sync-changed");
}
