/**
 * "New Desk" — the single entry point every desk-creation affordance
 * routes through (command palette, the desk switcher's "Add desk" row,
 * and the footer Add popup's "New Desk").
 *
 * Creating a desk forks before anything else can be asked, because the
 * two kinds are named differently:
 *
 *   - **Internal** — lives in Ennous's app data. Prompt for a name, and
 *     optionally an icon.
 *   - **Local** — the folder the user picks (an iCloud Drive or Dropbox
 *     folder, a USB stick, anywhere) *becomes* the desk: Ennous writes its
 *     sidecar into it and absorbs whatever files are already there. A
 *     local desk takes the *folder's* name, so there's nothing to prompt
 *     for — the picker is the whole flow, and the desk can't be renamed
 *     afterwards (rename the folder instead).
 *
 * The local branch is named for what people actually come here to do —
 * **Use Local Folder as Desk…** — because the two jobs it does are one
 * gesture: make a plain folder into a desk, *and* pick up the folder
 * another device already keeps a desk in. Labelling it "Local folder…"
 * left the second job with no visible door, and people went looking for
 * one (see README-SYNC § desk identity).
 *
 * Both kinds are offered backups — hourly zips of the desk into a folder
 * of the user's choosing (desk-backup-field.js, desk_backup.rs). The
 * internal prompt carries the backups switch under the name; a
 * local desk has no name to ask for, so the same field follows the
 * folder pick on its own.
 *
 * Outside Tauri there is no folder picker, so the fork is skipped and
 * the internal prompt opens directly.
 */

import { typeIcons } from "./files-panel-shared.js";
import { button, row } from "../ui/controls.js";
import { errorText, openNameDialog, showChoiceModal, showNotice } from "../ui/dialog.js";
import { customIconSvg, isCustomIcon } from "../ui/custom-icons.js";
import { openIconPicker } from "../ui/icon-picker-modal.js";
import { setDeskIcon } from "../state/state-desks.js";
import { createBackupField, openDeskBackupPrompt } from "./desk-backup-field.js";
import { setDeskBackupTarget } from "../sync/desk-backups.js";

const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

/** The internal branch's dialog: the desk's name; its icon, so a new desk
 *  can wear one from the start instead of waiting for "Change Desk Icon"
 *  (the shared picker opens over this one, and its reset goes back to the
 *  stock glyph); and backups. Calls
 *  `onConfirm(name, icon|null, backupTarget|null)`. */
function showNewDeskPrompt({ onConfirm, onCancel }) {
  const backup = createBackupField();
  let icon = null;
  const { el } = openNameDialog({
    title: "New desk", placeholder: "Untitled desk", initialValue: "Untitled desk", width: 440, onCancel,
    rows: row({ label: "Icon", className: "is-form", control: `<span class="new-desk-icon"></span>${button("Choose…")}` }),
    onConfirm: (name) => onConfirm(name, isCustomIcon(icon) ? icon : null, backup?.value() || null),
  });
  if (backup) el.querySelector(".ui-dialog-body").append(backup.el);
  const input = el.querySelector("input");
  const shown = el.querySelector(".new-desk-icon");
  const paintIcon = () => {
    shown.innerHTML = isCustomIcon(icon) ? customIconSvg(icon, "new-desk-icon-glyph") : typeIcons.desk;
  };
  paintIcon();
  shown.nextElementSibling.addEventListener("click", () => {
    openIconPicker({
      title: "Desk icon",
      subject: input.value.trim() || "Untitled desk",
      current: icon,
      defaultIcon: typeIcons.desk,
      onPick: (name) => {
        icon = name;
        paintIcon();
        input.focus();
      },
    });
  });
}

/** Run the create-a-desk flow. Resolves to the new desk's id, or null if
 *  the user backed out at either step. `onCreated` (optional) fires with
 *  the id and its kind ("internal" / "local") before the promise
 *  settles. The new desk becomes the active one; nothing else follows —
 *  the name and icon were chosen in the prompt, so the desk switcher no
 *  longer drops the fresh row into rename. */
export function startNewDeskFlow(state, { onCreated } = {}) {
  return new Promise((resolve) => {
    const internal = () => {
      showNewDeskPrompt({
        onConfirm: async (name, icon, backupTarget) => {
          const id = await state.createDesk(name);
          if (id) {
            if (icon) await setDeskIcon(state, id, icon);
            if (backupTarget) await turnOnBackups(id, backupTarget);
            await state.setActiveDesk(id);
            onCreated?.(id, "internal");
          }
          resolve(id || null);
        },
        onCancel: () => resolve(null),
      });
    };

    if (!IS_TAURI) { internal(); return; }

    showChoiceModal({
      title: "New desk",
      message: "Where should this desk live?",
      options: [
        {
          id: "internal",
          label: "Internal",
          detail: "Stored inside Ennous. The usual choice — you name it, and can rename it later.",
        },
        {
          id: "local",
          label: "Use Local Folder as Desk…",
          detail: "The folder you pick becomes the desk — it takes that folder's name, and any files "
            + "already inside come with it. Pick a folder your other device already keeps a desk in "
            + "(iCloud Drive, Dropbox, Syncthing) and you join that desk, files and history intact.",
        },
      ],
      onPick: async (choice) => {
        if (choice === "internal") { internal(); return; }
        const { createLocalDesk } = await import("../sync/desk-roots.js");
        const id = await createLocalDesk(state);
        if (id) {
          const name = (state.fileTree || []).find((n) => n.type === "desk" && n.id === id)?.name || "this desk";
          await openDeskBackupPrompt(id, {
            title: `Backups for “${name}”`,
            confirmLabel: "Done",
            cancelLabel: "Skip",
          });
          onCreated?.(id, "local");
        }
        resolve(id || null);
      },
      onCancel: () => resolve(null),
    });
  });
}

/** Point a just-made desk's backups at the folder the prompt chose. The
 *  desk exists either way; a folder Rust refuses is said, not fatal. */
async function turnOnBackups(deskId, target) {
  try {
    await setDeskBackupTarget(deskId, target);
  } catch (e) {
    void showNotice("The desk was made, but without backups", `They couldn't use that folder: ${errorText(e)}\n\nChoose another with "Desk Backup Folder…" in the command palette.`);
  }
}
