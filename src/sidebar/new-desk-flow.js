/**
 * "New desk" — the one dialog every way of making a desk opens: the
 * command palette, the desk switcher's "Add desk" row, the footer Add
 * popup, and the palette's Import Desk, which opens it with Import on.
 *
 * Under the name and the icon it asks:
 *
 *   - **Where the desk's files are stored.** *App* is Ennous's own data
 *     folder. *Folder* is one the user picks (in iCloud Drive, Dropbox, on
 *     a USB stick, anywhere), and it *becomes* the desk: Ennous writes its
 *     sidecars into it and takes in whatever files are there. Such a desk
 *     has its folder's name, so picking one fills the name in and locks
 *     it. A folder another device already keeps a desk in is joined, not
 *     started again (README-SYNC § desk identity); the dialog looks in the
 *     folder as soon as it is picked and says which of these it will be.
 *   - **Import.** Start with copies of the files in a folder or a desk
 *     backup (desk-transfer.js). What they are copied from is only read.
 *     With a folder to store the desk in as well, that one has to be
 *     empty.
 *   - **Backups** (desk-backup-field.js).
 *
 * The dialog stays up while the desk is made, so something Rust refuses
 * can be put right there. Once there is a desk nothing goes back: what
 * fails after that is said in a notice when the dialog has closed.
 *
 * Outside Tauri there are no folders to pick, so it is a name and an icon.
 */

import { typeIcons } from "./files-panel-shared.js";
import { button, row, segmented, switchBox, syncSegmented } from "../ui/controls.js";
import { errorText, openNameDialog, showNotice } from "../ui/dialog.js";
import { customIconSvg, isCustomIcon } from "../ui/custom-icons.js";
import { openIconPicker } from "../ui/icon-picker-modal.js";
import { setDeskIcon } from "../state/state-desks.js";
import { createBackupField, folderPicker, showFolder } from "./desk-backup-field.js";
import { importDesks, peekImport, pickImportFolder, pickImportZip, reportImport } from "./desk-transfer.js";
import { setDeskBackupTarget } from "../sync/desk-backups.js";
import { folderName, moveDeskToFolder, openFolderAsDesk, peekDeskFolder, pickFolder } from "../sync/desk-roots.js";
import { offerArchiveTidy } from "../sync/desk-adopt-settle.js";

const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

const UNTITLED = "Untitled desk";
const WHERE = "Where should desk files be stored?";

/** Open the dialog. Resolves to the new desk's id (the first, when a
 *  backup had several), or null if it was cancelled. The desk is the
 *  active one by then. */
export function startNewDeskFlow(state, { importing = false } = {}) {
  return new Promise((resolve) => {
    let made = null;
    openNewDeskDialog(state, {
      importing: importing && IS_TAURI,
      onCreate: async (choices) => { made = await makeDesk(state, choices); },
      onClose: () => {
        resolve(made?.ids[0] || null);
        if (made) void settle(state, made);
      },
    });
  });
}

// ===== Making it =====

/** Make the desk `choices` describe. Throws only while there is no desk;
 *  later trouble is in the `notices` it resolves with, for `settle`. */
async function makeDesk(state, { name, icon, folder, source, backup }) {
  const made = { ids: [], notices: [], imported: null, untidy: false };
  const attempt = async (title, detail, work) => {
    try { await work(); }
    catch (e) { made.notices.push([title, detail(errorText(e))]); }
  };

  if (folder && !source) {
    const before = { ...state.deskRoots };
    const { deskId, adopted } = await openFolderAsDesk(state, folder);
    made.ids = [deskId];
    // Open here all along: its backups are set.
    if (before[deskId]) return made;
    made.untidy = !adopted;
  } else if (source) {
    made.imported = await importDesks(state, source);
    made.ids = made.imported.desks.map((d) => d.deskId);
    made.untidy = !!made.imported.desks[0].plain;
  } else {
    made.ids = [await state.createDesk(name)];
  }

  const [id] = made.ids;
  if (source && made.ids.length === 1) {
    if (folder) {
      await attempt("The desk was imported, but not into that folder",
        (why) => `${why}\n\nIt is stored in the app. "Make Desk Local…" in the command palette moves it to a folder.`,
        () => moveDeskToFolder(state, id, folder));
    } else await state.renameDesk(id, name);
  }
  if (icon) await setDeskIcon(state, id, icon);
  if (backup) {
    for (const each of made.ids) {
      await attempt("The desk was made, but without backups",
        (why) => `They couldn't use that folder: ${why}\n\nChoose another with "Desk Backup Folder…" in the command palette.`,
        () => setDeskBackupTarget(each, backup));
    }
  }
  await state.setActiveDesk(id);
  return made;
}

/** What is left to say and ask once the dialog has gone. */
async function settle(state, { ids, notices, imported, untidy }) {
  if (imported) await reportImport(state, imported);
  for (const [title, message] of notices) await showNotice(title, message);
  if (untidy) await offerArchiveTidy(state, ids[0]);
}

// ===== The dialog =====

const files = (n) => (n === 1 ? "The file already in it becomes" : `The ${n} files already in it become`);

/** What storing the desk in `folder` will do, and whether it can be done:
 *  `[text, ok]`. `desks` is how many are being imported into it. */
function folderNote(folder, importing, desks) {
  if (desks > 1) return ["This backup has more than one desk in it, so it can only be stored in the app.", false];
  if (!folder) return ["To share a desk with another device, choose the folder that device already syncs.", false];
  if (folder.kind === "empty") return ["The desk takes the folder's name.", true];
  if (importing) return ["There is something in this folder. Choose an empty one to import into, or turn off Import to use what is there.", false];
  if (folder.kind === "pending") return ["This folder is a desk that hasn't finished downloading. Choose it again in a moment.", false];
  if (folder.kind === "desk") return ["This folder is a desk already. It opens here, with its files and history.", true];
  return [`The desk takes the folder's name.${folder.files ? ` ${files(folder.files)} part of the desk.` : ""}`, true];
}

/** `name`, or the first of "name (2)", "name (3)"… no desk has: what the
 *  import will call it (desk_transfer/import.rs). */
function freeName(state, name) {
  const taken = new Set((state.settings?.desks || []).map((d) => String(d.name).toLowerCase()));
  let free = name;
  for (let i = 2; taken.has(free.toLowerCase()); i++) free = `${name} (${i})`;
  return free;
}

function openNewDeskDialog(state, { importing, onCreate, onClose }) {
  const backup = createBackupField();
  const it = {
    icon: null,
    typed: null, // a name, once one has been typed
    place: "app",
    folder: null, // { path, bookmark, kind, files }
    importing,
    source: null, // { name, args, desks }
    note: "", // why there is no source, or that one is being read
  };
  const inFolder = () => it.place === "folder";
  const imported = () => (it.importing && it.source?.desks) || [];
  const ready = () => (!inFolder() || folderNote(it.folder, it.importing, imported().length)[1]) && (!it.importing || !!it.source);

  const d = openNameDialog({
    title: "New desk", placeholder: UNTITLED, initialValue: UNTITLED, width: 440, className: "new-desk", working: "Creating…",
    ready, onClose,
    rows: row({ label: "Icon", className: "is-form", control: `<span class="new-desk-icon"></span>${button("Choose…")}` })
      + (IS_TAURI ? `<div class="ui-section new-desk-place"><p class="ui-label">${WHERE}</p>${
        segmented({ label: WHERE, value: it.place, options: [
          ["app", "App", "Ennous manages your desk files. (Default, no syncing)"],
          ["folder", "Folder", "You select a folder to store the desk in."],
        ] })}${
        row({ label: "Folder", className: "is-form is-sub", control: folderPicker(), help: " " })}</div>${
        row({ label: "Import", for: "new-desk-import", control: switchBox("new-desk-import", importing), help: "Start with copies of the files in a folder or a desk backup." })}${
        row({ label: "From", className: "is-form is-sub new-desk-from", control: button("Folder…") + button("Desk backup…"), help: " " })}` : ""),
    onConfirm: (name) => onCreate({
      name,
      icon: isCustomIcon(it.icon) && !iconButton.disabled ? it.icon : null,
      folder: inFolder() ? it.folder : null,
      source: it.importing ? it.source : null,
      backup: backup?.value() || null,
    }),
  });
  const find = (s) => d.el.querySelector(s);
  const input = find("#ui-dialog-name");
  const shownIcon = find(".new-desk-icon");
  const iconButton = shownIcon.nextElementSibling;
  if (backup) find(".ui-dialog-body").append(backup.el);

  const paint = () => {
    shownIcon.innerHTML = isCustomIcon(it.icon) ? customIconSvg(it.icon, "new-desk-icon-glyph") : typeIcons.desk;
    if (!IS_TAURI) return;
    const desks = imported();
    const joins = inFolder() && !it.importing && it.folder?.kind === "desk";
    // A desk opened from its folder, and each of several, has its own.
    iconButton.disabled = joins || desks.length > 1;

    const theirs = desks.length > 1 ? desks.join(", ") : inFolder() && it.folder ? folderName(it.folder.path) : null;
    const name = theirs ?? it.typed ?? (desks.length ? freeName(state, desks[0]) : UNTITLED);
    if (input.value !== name) input.value = name;
    input.disabled = theirs !== null;

    syncSegmented(find(".ui-segmented"), it.place);
    folderRow.hidden = !inFolder();
    showFolder(folderRow.querySelector(".desk-folder-path"), it.folder?.path);
    folderRow.querySelector(".ui-help").textContent = folderNote(it.folder, it.importing, desks.length)[0];
    fromRow.hidden = !it.importing;
    fromRow.querySelector(".ui-help").textContent = it.note || it.source?.name || "A desk backup can also be a desk you exported or archived, or a zip from Hush.";
    d.button("ok").textContent = joins ? "Open" : "Create";
    d.sync();
  };

  const folderRow = find(".new-desk-place .is-sub");
  const fromRow = find(".new-desk-from");
  input.addEventListener("input", () => { it.typed = input.value; });
  iconButton.addEventListener("click", () => openIconPicker({
    title: "Desk icon",
    subject: input.value.trim() || UNTITLED,
    current: it.icon,
    defaultIcon: typeIcons.desk,
    onPick: (name) => { it.icon = name; paint(); input.focus(); },
  }));
  paint();
  if (!IS_TAURI) return;

  find(".ui-segmented").addEventListener("click", (e) => {
    const picked = e.target.closest("[data-value]")?.dataset.value;
    if (picked) { it.place = picked; paint(); }
  });
  folderRow.querySelector("button").addEventListener("click", async () => {
    try {
      const picked = await pickFolder("Choose a folder to store the desk in");
      if (picked) it.folder = { ...picked, ...(await peekDeskFolder(picked.path)) };
    } catch (e) {
      void showNotice("Couldn't open that folder", errorText(e));
    }
    paint();
  });
  find("#new-desk-import").addEventListener("change", (e) => { it.importing = e.target.checked; paint(); });
  const [fromFolder, fromZip] = fromRow.querySelectorAll("button");
  for (const [b, pick] of [[fromFolder, pickImportFolder], [fromZip, pickImportZip]]) {
    b.addEventListener("click", async () => {
      try {
        const picked = await pick();
        if (!picked) return;
        it.source = null;
        it.note = `Reading “${picked.name}”…`;
        fromFolder.disabled = fromZip.disabled = true;
        paint();
        it.source = { ...picked, desks: await peekImport(picked) };
        it.note = "";
      } catch (e) {
        it.source = null;
        it.note = errorText(e);
      } finally {
        fromFolder.disabled = fromZip.disabled = false;
        paint();
      }
    });
  }
  if (importing) fromFolder.focus();
}
