/**
 * Export notebook: format, and — for anything but the notebook's own file
 * — what of it, at what scale, with or without its background. The
 * choices go to `exportNotebook()`.
 */

import { isIOS } from "../settings/settings-ui.js";
import { numberField, row, segmented, switchBox } from "../ui/controls.js";
import { openDialog } from "../ui/dialog.js";

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

export async function openNotebookExportModal(state) {
  const { getCanvasInstance } = await import("../notebook/notebook-bridge.js");
  const canvasInstance = getCanvasInstance();
  if (!canvasInstance) return;

  const choices = { scope: "visible", margin: 40, format: "png", scale: 1, includeBackground: true };
  const pick = (key, label, options) => row({
    label, className: "is-form", attrs: { "data-row": key },
    control: segmented({ options, value: choices[key], label, attrs: { "data-group": key } }),
  });

  const dialog = openDialog({
    title: "Export notebook",
    width: 420,
    body: `
      ${pick("format", "Format", [["png", "PNG"], ["jpg", "JPG"], ["pdf", "PDF"], ["ennousnote", "Notebook"]])}
      ${pick("scope", "Area", [["visible", "What's on screen"], ["all", "Everything"]])}
      ${row({ label: "Margin", for: "export-margin", className: "is-form", attrs: { "data-row": "margin" }, control: numberField({ id: "export-margin", value: choices.margin, unit: "px", digits: 3, attrs: { "data-step": 10 } }) })}
      ${pick("scale", "Scale", [["1", "1×"], ["2", "2×"], ["3", "3×"]])}
      ${row({ label: "Background", for: "export-bg", attrs: { "data-row": "bg" }, control: switchBox("export-bg", true) })}`,
    buttons: [
      { id: "desk", label: "Save to desk", run: saveToDesk },
      { id: "ok", label: "Export", kind: "primary", run: runExport },
    ],
  });
  const { el } = dialog;

  const sync = () => {
    const picture = choices.format !== "ennousnote";
    for (const key of ["scope", "scale", "bg"]) el.querySelector(`[data-row="${key}"]`).hidden = !picture;
    el.querySelector('[data-row="margin"]').hidden = !picture || choices.scope !== "all";
    dialog.button("desk").hidden = choices.format !== "pdf";
  };
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-group] button");
    if (!b) return;
    const key = b.parentElement.dataset.group;
    choices[key] = key === "scale" ? +b.dataset.value : b.dataset.value;
    for (const x of b.parentElement.children) x.setAttribute("aria-pressed", String(x === b));
    sync();
  });
  el.querySelector("#export-margin").addEventListener("input", (e) => { choices.margin = Math.min(500, parseInt(e.target.value, 10) || 0); });
  el.querySelector("#export-bg").addEventListener("change", (e) => { choices.includeBackground = e.target.checked; });
  sync();

  async function render(say) {
    say("Rendering…");
    const { exportNotebook } = await import("../notebook/notebook-export.ts");
    return exportNotebook(canvasInstance, choices);
  }

  /** Land the exported PDF in the desk's PDFs folder instead of on
   *  disk. For a notebook this closes a loop the app otherwise can't:
   *  mark up a proof, export it, and have the result back in the desk
   *  ready to read — or to proofread again — without a trip through the
   *  file system. */
  async function saveToDesk(say) {
    const bytes = await render(say);
    say("Saving…");
    const { savePdfBytesToDesk } = await import("../pdf/save-pdf-to-desk.js");
    await savePdfBytesToDesk(state, bytes, deriveNotebookName(state) || "notebook-export");
  }

  /** False when the save was called off, which keeps the dialog. */
  async function runExport(say) {
    const bytes = await render(say);
    say("Exporting…");
    const { extensionForFormat } = await import("../notebook/notebook-export.ts");
    const fileName = `${deriveNotebookName(state) || "notebook-export"}.${extensionForFormat(choices.format)}`;
    const type = mimeForFormat(choices.format);

    if (!IS_TAURI) {
      const url = URL.createObjectURL(new Blob([bytes], { type }));
      Object.assign(document.createElement("a"), { href: url, download: fileName }).click();
      URL.revokeObjectURL(url);
      return true;
    }
    if (isIOS()) {
      // Straight to the webview's navigator.share: the iOS share sheet
      // lets the user pick Files / AirDrop / Mail / etc. — no Rust
      // bridge, no Swift plugin, no security-scoped URLs.
      const file = new File([bytes], fileName, { type });
      if (!(navigator.canShare && navigator.canShare({ files: [file] }))) {
        throw new Error("This device can't share that file from Ennous.");
      }
      try {
        await navigator.share({ files: [file] });
      } catch (e) {
        // A dismissed share sheet throws AbortError — not a failure.
        if (!(e && (e.name === "AbortError" || /aborted|cancel/i.test(e.message || "")))) throw e;
      }
      return true;
    }
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ defaultPath: fileName, filters: filterForFormat(choices.format) });
    if (!path) return false;
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("write_binary_file", { path, bytes: Array.from(bytes) });
    return true;
  }
}

function deriveNotebookName(state) {
  const id = state.currentNotebookFileId;
  if (!id) return null;
  // The tree node carries the user-facing name; files[].name is a
  // mirror but the tree wins when both exist.
  const node = findTreeNodeByFileId(state.fileTree, id);
  if (node?.name) return sanitizeFilename(node.name);
  const f = (state.files || []).find((x) => x.id === id);
  return f?.name ? sanitizeFilename(f.name) : null;
}

function findTreeNodeByFileId(nodes, fileId) {
  if (!Array.isArray(nodes)) return null;
  for (const n of nodes) {
    if (n.fileId === fileId) return n;
    if (n.children) {
      const hit = findTreeNodeByFileId(n.children, fileId);
      if (hit) return hit;
    }
  }
  return null;
}

function sanitizeFilename(name) {
  return name.replace(/[\/\\:*?"<>|]/g, "-").slice(0, 120) || "notebook";
}

function filterForFormat(format) {
  switch (format) {
    case "png": return [{ name: "PNG", extensions: ["png"] }];
    case "jpg": return [{ name: "JPEG", extensions: ["jpg", "jpeg"] }];
    case "pdf": return [{ name: "PDF", extensions: ["pdf"] }];
    case "ennousnote": return [{ name: "Ennous Notebook", extensions: ["ennousnote"] }];
  }
  return [];
}

function mimeForFormat(format) {
  switch (format) {
    case "png": return "image/png";
    case "jpg": return "image/jpeg";
    case "pdf": return "application/pdf";
    case "ennousnote": return "application/json";
  }
  return "application/octet-stream";
}
