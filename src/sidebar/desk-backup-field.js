/**
 * The "Use Backups" field, and the small prompt built around it.
 *
 * The field sits under the desk name in the New desk prompt
 * (new-desk-flow.js): a switch, on by default, that reveals the backup
 * folder and a Browse button. The folder starts as the last one chosen,
 * else Documents/Ennous Backups (desk_backup.rs#default_backup_folder).
 *
 * The prompt is the same field on its own, for the places a desk needs
 * its backups set without a name to ask for: a local desk just made
 * (its folder is its name), the palette's Desk Backup Folder…, and
 * Backup Desk Now / Recover Desk Version on a desk that has none yet.
 */

import { button, row, switchBox } from "../ui/controls.js";
import { errorText, openDialog, showNotice } from "../ui/dialog.js";
import {
  backupsAvailable, chooseBackupFolder, defaultBackupFolder, getBackupTarget, setDeskBackupTarget,
} from "../sync/desk-backups.js";

/** Build the field. `value()` is `{ path, bookmark|null }` when on with a
 *  folder, else null. Returns null outside the app (no folders to write
 *  to). */
export function createBackupField({ checked = true, target = null } = {}) {
  if (!backupsAvailable()) return null;
  const el = document.createElement("div");
  el.className = "backup-field";
  el.innerHTML = row({ label: "Backups", for: "backup-on", control: switchBox("backup-on", checked), help: "Hourly zips of the whole desk, PDFs left out." })
    + row({ label: "Folder", className: "is-form is-sub", control: `<span class="backup-field-path"></span>${button("Browse…")}` });
  const check = el.querySelector("#backup-on");
  const folderRow = el.querySelector(".is-sub");
  const pathEl = el.querySelector(".backup-field-path");
  let chosen = target ? { path: target.path, bookmark: target.bookmark || null } : null;

  const paint = () => {
    folderRow.hidden = !check.checked;
    pathEl.textContent = chosen?.path ? shortPath(chosen.path) : "None chosen";
    pathEl.title = chosen?.path || "";
  };
  if (!chosen) {
    void defaultBackupFolder().then((path) => {
      if (!chosen && path) { chosen = { path, bookmark: null }; paint(); }
    });
  }
  check.addEventListener("change", paint);
  folderRow.querySelector("button").addEventListener("click", async () => {
    try {
      const picked = await chooseBackupFolder();
      if (picked) { chosen = picked; paint(); }
    } catch (e) {
      void showNotice("Couldn't open the folder picker", errorText(e));
    }
  });
  paint();
  return {
    el,
    value: () => (check.checked && chosen?.path ? chosen : null),
    focusCheck: () => check.focus(),
  };
}

/** "~/Documents/Ennous Backups" for a path under the home folder, and
 *  only its last two folders when it is long — the end of a path is the
 *  part that says which folder it is. */
function shortPath(path) {
  const m = String(path).match(/^\/(?:Users|home)\/[^/]+(\/.*)?$/);
  const p = m ? `~${m[1] || ""}` : String(path);
  if (p.length <= 44) return p;
  return `…/${p.split("/").filter(Boolean).slice(-2).join("/")}`;
}

/** Ask for a desk's backup setting and save it. Resolves to the target
 *  saved (null when backups were turned off), or undefined if the
 *  prompt was dismissed. */
export async function openDeskBackupPrompt(deskId, {
  title = "Desk backups", message = "", confirmLabel = "Save", cancelLabel = "Cancel", checked,
} = {}) {
  if (!backupsAvailable()) return undefined;
  const current = await getBackupTarget(deskId);
  const field = createBackupField({ checked: checked ?? true, target: current });
  return new Promise((resolve) => {
    const body = document.createDocumentFragment();
    if (message) body.append(Object.assign(document.createElement("p"), { className: "ui-dialog-text", textContent: message }));
    body.append(field.el);
    openDialog({
      title, body, cancelLabel, width: 440,
      onCancel: () => resolve(undefined),
      buttons: [{ id: "ok", label: confirmLabel, kind: "primary", run: async () => {
        const target = field.value();
        try {
          await setDeskBackupTarget(deskId, target);
          resolve(target);
          return true;
        } catch (e) {
          void showNotice("Couldn't use that folder for backups", errorText(e));
          return false;
        }
      } }],
    });
    field.focusCheck();
  });
}
