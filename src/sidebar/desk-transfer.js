/**
 * Export Desk — the active desk as one zip — and the import half of the
 * New desk dialog (new-desk-flow.js): new desks from copies of what a zip
 * or a folder holds (Rust: desk_transfer.rs, which says what those can
 * be).
 *
 * This side picks the files and carries what the app's settings hold
 * about a desk rather than its folder: the custom styles it uses,
 * stickies on its files and projects, and its projects' book styles.
 * (Desk stickies and to-dos are in `.ennousdesk` already.) An import
 * reads desks from Hush as well; those come back converted.
 */
import { isIOS } from "../settings/settings-ui.js";
import { logActivity } from "../activity-log.js";
import { dismissImportToast, showImportToast } from "../editor/import-toast.js";
import { flushOpenSurfaces } from "../sync/desk-backups.js";
import { folderName, materialiseFiles, pickFolder } from "../sync/desk-roots.js";
import { askConfirm, errorText, showNotice } from "../ui/dialog.js";

const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

async function invoke(cmd, args) {
  const { invoke: call } = await import("@tauri-apps/api/core");
  return call(cmd, args);
}

const deskNode = (state, id) => (state.fileTree || []).find((n) => n.type === "desk" && n.id === id);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function walk(node, visit) {
  visit(node);
  for (const child of node.children || []) walk(child, visit);
}

/** A sticky's or a book style's subject, for asking whether it is one of
 *  the desk's: every row's id and fileId. */
function idsIn(desk) {
  const ids = new Set();
  walk(desk, (n) => { ids.add(n.id); if (n.fileId) ids.add(n.fileId); });
  return ids;
}

const attached = (sticky, ids) => !!sticky && (sticky.kind === "file" || sticky.kind === "project")
  && ids.has(String(sticky.target || "").replace(/^(doc|nb|pdf|st):/, ""));

// ===== Export =====

/** What `settings` holds about the desk that its folder doesn't. */
export function deskAppData(state, desk) {
  const s = state.settings || {};
  const ids = idsIn(desk);
  const used = new Set([s.desksMeta?.[desk.id]?.globalStyleId]);
  walk(desk, (n) => used.add(n.lockedStyleId));
  return {
    styles: (s.styles || []).filter((style) => used.has(style.id)),
    stickies: (s.stickyNotes || []).filter((n) => attached(n, ids)),
    bookStyles: Object.fromEntries(Object.entries(s.bookStyles || {}).filter(([id]) => ids.has(id))),
  };
}

export async function exportDesk(state) {
  if (!IS_TAURI) { void showNotice("Exporting a desk is only available in the app"); return; }
  const deskId = state.getActiveDesk?.()?.id;
  const desk = deskNode(state, deskId);
  if (!desk) return;
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const fileName = `${(desk.name || "Desk").replace(/[/\\:*?"<>|]/g, "-")} ${stamp}.zip`;
  let toast = null;
  try {
    let path = null;
    if (!isIOS()) {
      const { save } = await import("@tauri-apps/plugin-dialog");
      path = await save({ defaultPath: fileName, filters: [{ name: "Zip", extensions: ["zip"] }] });
      if (!path) return;
    }
    toast = showImportToast(`Exporting “${desk.name}”…`, "info", { sticky: true });
    // Save first, so the zip has what is on screen.
    await flushOpenSurfaces(state);
    const args = { deskId, app: deskAppData(state, desk) };
    if (!path) {
      const bytes = new Uint8Array(await invoke("desk_export_bytes", args));
      dismissImportToast(toast);
      await share(new File([bytes], fileName, { type: "application/zip" }));
      return;
    }
    const info = await invoke("desk_export", { ...args, path });
    dismissImportToast(toast);
    showImportToast(`Exported “${info.name}” — ${plural(info.files, "file")}`, "success");
    if (info.missingPdfs) {
      void showNotice(`${plural(info.missingPdfs, "PDF")} left out of the export`,
        "They haven't been downloaded to this device. They are still listed in the exported desk, and download from Zotero wherever it is imported, if they came from there.");
    }
  } catch (e) {
    if (toast) dismissImportToast(toast);
    if (e?.name === "AbortError") return;
    logActivity("desks", "error", "Exporting a desk failed", { deskId, error: String(e) });
    void showNotice(`Couldn't export “${desk.name}”`, errorText(e));
  }
}

/** The iPad's share sheet. It opens only shortly after a tap, and a big
 *  desk takes longer than that to zip: then it asks for another. */
async function share(file) {
  if (!navigator.canShare?.({ files: [file] })) {
    void showNotice("This device can't share files from Ennous");
    return;
  }
  try { await navigator.share({ files: [file] }); }
  catch (e) {
    if (e?.name !== "NotAllowedError") throw e;
    if (await askConfirm({ title: "The desk is ready", message: file.name, confirmLabel: "Share…" })) {
      await navigator.share({ files: [file] });
    }
  }
}

// ===== Import =====

/** Pick a folder to import. Like `pickImportZip`: `{ name, args }`, the
 *  args being what `desk_import` takes, or null. */
export async function pickImportFolder() {
  const picked = await pickFolder("Choose a folder to copy into the new desk");
  return picked && { name: folderName(picked.path), args: { path: picked.path } };
}

/** Pick a desk backup, or any other zip a desk is in. Its args are a path,
 *  or on the iPad the bytes. */
export async function pickImportZip() {
  if (!isIOS()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({
      multiple: false, title: "Choose a desk backup to import",
      filters: [{ name: "Desk backup", extensions: ["zip", "ennousarchive", "husharchive"] }],
    });
    return path ? { name: folderName(path), args: { path } } : null;
  }
  // No `accept`: Files greys out what it has no type for, and an old
  // `.husharchive` is one.
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.hidden = true;
    input.addEventListener("change", () => {
      input.remove();
      const file = input.files?.[0];
      if (!file) resolve(null);
      else file.arrayBuffer().then((b) => resolve({ name: file.name, args: new Uint8Array(b) }), reject);
    });
    input.addEventListener("cancel", () => { input.remove(); resolve(null); });
    document.body.append(input);
    input.click();
  });
}

/** The names of the desks importing `source` would make. Throws when there
 *  is nothing in it to import. */
export async function peekImport({ args }) {
  let peek = await invoke("desk_import_peek", args);
  if (peek.pending.length) {
    await materialiseFiles(peek.pending);
    peek = await invoke("desk_import_peek", args);
  }
  if (peek.pending.length) {
    const one = peek.pending.length === 1;
    throw new Error(`${plural(peek.pending.length, "file")} in that folder ${one ? "hasn't" : "haven't"} been downloaded from iCloud yet. Download ${one ? "it" : "them"}, then choose the folder again.`);
  }
  return peek.desks;
}

/** Copy what `source` holds into new desks in the app. They are in this
 *  window's tree and registry when it resolves, and which one to open is
 *  the caller's. Resolves to `{ desks, downloads }` for `reportImport`:
 *  Rust's account of each (`ImportedDesk`), and how many PDFs are being
 *  downloaded. */
export async function importDesks(state, source) {
  try {
    await flushOpenSurfaces(state);
    const desks = await invoke("desk_import", source.args);
    return { desks, downloads: await takeIn(state, desks) };
  } catch (e) {
    logActivity("desks", "error", "Importing a desk failed", { error: String(e) });
    throw e;
  }
}

/** The desks are on disk: bring them into this window's tree, registry
 *  and settings. Returns how many PDFs are being downloaded. */
async function takeIn(state, desks) {
  state.fileTree = await invoke("get_file_tree");
  state.files = await invoke("list_files");
  const { syncDesksRegistryWithTree } = await import("../state/state-desks.js");
  await syncDesksRegistryWithTree(state);
  const { pullDeskMeta } = await import("../sync/desk-meta.js");
  const { restorePdfEntries } = await import("../sync/pdf-sync.js");
  let downloads = 0;
  for (const { deskId, app, pdfs, plain } of desks) {
    // Style, last file, stickies and to-dos, before anything here writes
    // this window's empty idea of them back to the desk.
    await pullDeskMeta(state, deskId);
    const desk = deskNode(state, deskId);
    if (desk) await addAppData(state, desk, app || {});
    downloads += await restorePdfEntries(pdfs, state);
    if (plain) (await import("../sync/desk-adopt-settle.js")).collapseAdoptedFolders(state, deskId);
  }
  // Every window's notes come from settings; this is their cue to look.
  state.emit("remote-settings-merged");
  state.emit("desks-changed");
  state.emit("files-changed");
  return downloads;
}

/** The other half of `deskAppData`. What is here already wins: a style
 *  with the same id is the same style. */
async function addAppData(state, desk, app) {
  const s = state.settings;
  const ids = idsIn(desk);
  const patch = {};

  const stickies = (Array.isArray(app.stickies) ? app.stickies : []).filter((n) => attached(n, ids));
  if (stickies.length) {
    patch.stickyNotes = [...(s.stickyNotes || []), ...stickies.map((n) => ({ ...n, id: crypto.randomUUID() }))];
  }
  const books = Object.entries(app.bookStyles || {}).filter(([id]) => ids.has(id));
  if (books.length) patch.bookStyles = { ...(s.bookStyles || {}), ...Object.fromEntries(books) };

  const mine = [...(s.styles || [])];
  const offered = new Map((Array.isArray(app.styles) ? app.styles : []).filter((x) => x?.id).map((x) => [x.id, x]));
  const swaps = new Map(); // a style here under another id → that id
  const resolve = (id) => {
    const style = offered.get(id);
    if (!style || mine.some((x) => x.id === id)) return id;
    if (!swaps.has(id)) {
      const same = mine.find((x) => sameStyle(x, style));
      if (!same) mine.push({ ...style, name: freeName(style.name || "Imported style", mine) });
      swaps.set(id, same?.id || id);
    }
    return swaps.get(id);
  };
  const meta = s.desksMeta?.[desk.id] || {};
  const deskStyle = resolve(meta.globalStyleId);
  if (deskStyle !== meta.globalStyleId) {
    patch.desksMeta = { ...s.desksMeta, [desk.id]: { ...meta, globalStyleId: deskStyle } };
  }
  let treeChanged = false;
  walk(desk, (n) => {
    const id = n.lockedStyleId && resolve(n.lockedStyleId);
    if (id && id !== n.lockedStyleId) { n.lockedStyleId = id; treeChanged = true; }
  });
  if (mine.length !== (s.styles || []).length) patch.styles = mine;

  if (Object.keys(patch).length) await state.updateSettings(patch);
  if (patch.desksMeta) await (await import("../sync/desk-meta.js")).pushDeskMeta(state, desk.id);
  if (treeChanged) await state.saveFileTree();
}

/** The presets have a different id on every device; apart from that and
 *  the name's suffix, two copies of one are identical. */
function sameStyle(a, b) {
  const bare = ({ id, name, _migrated, ...rest }) => JSON.stringify(Object.entries(rest).sort(([x], [y]) => (x < y ? -1 : 1)));
  const stem = (x) => String(x.name || "").replace(/ \(\d+\)$/, "");
  return stem(a) === stem(b) && bare(a) === bare(b);
}

function freeName(base, styles) {
  const taken = new Set(styles.map((x) => x.name));
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base} (${i})`;
  return name;
}

/** Say what came in, and what didn't. */
export async function reportImport(state, { desks, downloads }) {
  const [first] = desks;
  const what = desks.length === 1 ? `“${deskNode(state, first.deskId)?.name || first.name}”` : plural(desks.length, "desk");
  const more = downloads ? ` — downloading ${plural(downloads, "PDF")}` : "";
  showImportToast(`Imported ${what}${desks.some((d) => d.fromHush) ? " from Hush" : ""}${more}`, "success");

  const some = (names) => `${names.slice(0, 5).map((n) => `“${n}”`).join(", ")}${names.length > 5 ? "…" : ""}`;
  const missing = desks.flatMap((d) => d.missing || []);
  const skipped = desks.flatMap((d) => d.skipped || []);
  const pdfs = desks.flatMap((d) => d.pdfs || []).filter((p) => !p.cached && !p.entry?.zoteroAttKey);
  const lines = [];
  if (missing.length) lines.push(`${plural(missing.length, "file")} listed in the desk couldn't be found: ${some(missing)}`);
  if (skipped.length) lines.push(`${plural(skipped.length, "file")} Ennous can't open stayed in the folder: ${some(skipped)}`);
  if (pdfs.length) lines.push(`${plural(pdfs.length, "PDF")} came without the file itself. The entries are kept; open one to add it again.`);
  if (lines.length) await showNotice("Some files weren't imported", lines.join("\n\n"));
}
