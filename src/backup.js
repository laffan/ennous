/**
 * Backup App Data — surfaced from the command palette as
 * "Backup App Data". Opens a dialog with a progress bar, asks the user
 * for a destination, and zips the entire data directory into a single
 * archive (versions / snapshot history excluded by the Rust side).
 *
 * iOS uses the system share sheet rather than a save dialog; on macOS
 * / Linux the standard save dialog applies.
 */

import { errorText, openDialog } from "./ui/dialog.js";

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

function fmt(n) {
  if (!n || n < 1024) return `${n || 0} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  for (const u of units) {
    if (v < 1024) return `${v.toFixed(1)} ${u}`;
    v /= 1024;
  }
  return `${v.toFixed(1)} PB`;
}

function timestampSlug() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

export async function openBackupAppDataModal(_state) {
  const dialog = openDialog({
    title: "Back up app data",
    width: 420,
    body: `<p class="ui-dialog-text">Bundles your documents, notebooks, images, settings, and Zotero and sync caches into one zip file. Version history (snapshots) is left out.</p>
      <div class="backup-state" hidden>
        <div class="ui-progress"><i></i></div>
        <p class="ui-help" aria-live="polite">Preparing…</p>
      </div>`,
    buttons: [{ id: "go", label: "Choose location…", kind: "primary", run: () => { void run(); return false; } }],
  });
  const stateEl = dialog.el.querySelector(".backup-state");
  const bar = stateEl.querySelector(".ui-progress");
  const status = stateEl.querySelector(".ui-help");
  const go = dialog.button("go");
  const say = (text, { progress = false } = {}) => {
    stateEl.hidden = false;
    bar.hidden = !progress;
    status.textContent = text;
  };

  async function run() {
    if (!IS_TAURI) { say("Backups require the desktop or iOS app."); return; }
    let unlisten = null;
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const dest = await save({
        defaultPath: `ennous-backup-${timestampSlug()}.zip`,
        filters: [{ name: "Zip archive", extensions: ["zip"] }],
      });
      if (!dest) return; // user cancelled

      dialog.hold(true); // don't yank a running zip
      bar.style.setProperty("--p", "0%");
      say("Preparing…", { progress: true });
      const { listen } = await import("@tauri-apps/api/event");
      unlisten = await listen("backup-progress", (e) => {
        const p = e.payload || {};
        bar.style.setProperty("--p", `${p.total > 0 ? Math.min(100, Math.round((p.processed / p.total) * 100)) : 0}%`);
        status.textContent = p.currentFile
          ? `Packing ${p.currentFile} (${p.processed}/${p.total})`
          : `Packed ${p.processed}/${p.total}`;
      });

      const { invoke } = await import("@tauri-apps/api/core");
      const result = await invoke("backup_app_data", { destination: dest });
      say(`Saved ${result.fileCount ?? result.file_count ?? 0} files (${fmt(result.bytes || 0)}) to ${result.path}`);
      go.hidden = true;
      dialog.el.querySelector("[data-cancel]").textContent = "Close";
    } catch (e) {
      console.error("backup failed:", e);
      say(`Backup failed: ${errorText(e)}`);
    } finally {
      dialog.hold(false);
      try { unlisten?.(); } catch (_) {}
    }
  }
}
