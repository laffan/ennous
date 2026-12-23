/**
 * Sync > Recovery sub-tab — the rolling local-desk snapshot browser.
 *
 * While a **local** desk (one operating from a user-picked folder —
 * iCloud Drive, Dropbox, any synced directory) is being edited, a
 * background scheduler in Rust (desk_recovery.rs) zips the whole desk
 * folder every 30 minutes — content, `.ennousdesk` identity, `.ennous/`
 * index, tree and per-file version history — keeping the newest 16
 * snapshots per desk. This tab lists them, newest first.
 *
 * **Recover** builds a brand-new *internal* desk from a snapshot — fresh
 * desk id and fileIds via the archive re-identify pass, named
 * `<Desk> Recovery - <1232pm Jan 12, 2023>` — and never writes to the
 * user's own folder, so it's safe to run beside the live desk. The main
 * window finishes the job (tree + registry refresh, switch to the new
 * desk) on the `desk-recovery-restored` event, since this panel may be
 * running in the separate settings window. **Delete** removes the
 * snapshot file after confirmation.
 */

import { button, row } from "../ui/controls.js";
import { ICON_CLOSE, escHtml, group, note } from "./settings-markup.js";
import { askConfirm } from "../ui/dialog.js";

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

async function invoke(cmd, args) {
  const { invoke: call } = await import("@tauri-apps/api/core");
  return call(cmd, args);
}

export function renderRecoverySubTab() {
  return group("Desk recovery", [
    note("While you edit a local desk, Ennous saves a snapshot of all of it every 30 minutes and keeps the newest 16: documents, notebooks, images and version history. Recovering builds a <strong>new</strong> desk from the snapshot, so the original and its folder are never touched."),
    `<div id="recovery-list"><p class="ui-help">Loading…</p></div>
     <p id="recovery-status" class="ui-help settings-status" role="status"></p>`,
  ]);
}

/** Bind the sub-tab when it's on screen — a no-op on other tabs. */
export function bindRecoverySubTab() {
  if (!document.getElementById("recovery-list")) return;
  void paintList();
}

/** The datetime format the recovered desk's name carries:
 *  "1232pm Jan 12, 2023". */
function recoveryStamp(secs) {
  const d = new Date(secs * 1000);
  const h12 = d.getHours() % 12 || 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ap = d.getHours() < 12 ? "am" : "pm";
  const mon = d.toLocaleString("en-US", { month: "short" });
  return `${h12}${mm}${ap} ${mon} ${d.getDate()}, ${d.getFullYear()}`;
}

/** List-column time: the same readable form the archive browser uses. */
function fmtDate(secs) {
  if (!secs) return "";
  return new Date(secs * 1000).toLocaleString(undefined, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function fmtBytes(n) {
  if (!n) return "0 KB";
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function setStatus(msg, kind = "") {
  const el = document.getElementById("recovery-status");
  if (!el) return;
  el.textContent = msg;
  el.className = `ui-help settings-status${kind === "error" ? " settings-danger" : ""}`;
}

async function paintList() {
  const host = document.getElementById("recovery-list");
  if (!host) return;
  if (!IS_TAURI) {
    host.innerHTML = `<p class="ui-help">Recovery snapshots are only available in the app.</p>`;
    return;
  }
  let snapshots = [];
  try {
    snapshots = (await invoke("desk_recovery_list")) || [];
  } catch (e) {
    host.innerHTML = `<p class="ui-help">Couldn't read the snapshots: ${escHtml(String(e))}</p>`;
    return;
  }
  if (snapshots.length === 0) {
    host.innerHTML = `<p class="ui-help">No snapshots yet. Editing a Local desk creates one automatically within a minute, then every 30 minutes while the editing continues.</p>`;
    return;
  }
  host.innerHTML = snapshots.map((s, i) => row({
    label: escHtml(fmtDate(s.archivedAt)),
    help: `${escHtml(s.name)} · ${s.files} file${s.files === 1 ? "" : "s"} · ${escHtml(fmtBytes(s.bytes))}`,
    attrs: { "data-snapshot": i },
    control: button("Recover", { attrs: { "data-recovery-action": "restore", title: "Create a new desk from this snapshot" } })
      + `<button type="button" class="ui-icon-button danger" data-recovery-action="delete" title="Delete this snapshot" aria-label="Delete this snapshot">${ICON_CLOSE}</button>`,
  })).join("");

  host.querySelectorAll("[data-recovery-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const entry = snapshots[+btn.closest("[data-snapshot]")?.dataset.snapshot];
      if (!entry) return;
      if (btn.dataset.recoveryAction === "restore") void restoreSnapshot(entry, btn);
      else void deleteSnapshot(entry);
    });
  });
}

async function restoreSnapshot(entry, btn) {
  btn.disabled = true;
  const newName = `${entry.name} Recovery - ${recoveryStamp(entry.archivedAt)}`;
  setStatus(`Creating "${newName}"…`);
  try {
    const deskId = await invoke("desk_recovery_restore", {
      deskId: entry.deskId,
      file: entry.file,
      newName,
    });
    // The desk landed on disk; the main window owns the live tree, so it
    // finishes the job — registry mirror, sidebar refresh, desk switch.
    const { emit } = await import("@tauri-apps/api/event");
    await emit("desk-recovery-restored", { deskId, name: newName });
    setStatus(`Created "${newName}".`, "success");
  } catch (e) {
    setStatus(`Couldn't recover from that snapshot: ${e?.message || e}`, "error");
  }
  btn.disabled = false;
}

async function deleteSnapshot(entry) {
  const ok = await askConfirm({
    title: "Delete this snapshot?",
    message: `“${entry.name}”, ${fmtDate(entry.archivedAt)}. This can't be undone.`,
    confirmLabel: "Delete",
  });
  if (!ok) return;
  try {
    await invoke("desk_recovery_delete", { deskId: entry.deskId, file: entry.file });
    setStatus("Snapshot deleted.");
    await paintList();
  } catch (e) {
    setStatus(`Couldn't delete that snapshot: ${e?.message || e}`, "error");
  }
}
