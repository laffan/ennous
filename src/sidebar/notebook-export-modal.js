/**
 * Export notebook: the format, what of it, and for a picture at what scale
 * and with or without its background. With something selected, that is
 * what it offers first. The choices go to `exportNotebook()`.
 *
 * It is told what to export and what to call it, and knows nothing of the
 * file tree or desks (notebook-export.js does): Ennous Jot has this same
 * modal, and neither of those.
 */

import { isIOS } from "../settings/settings-ui.js";
import { numberField, row, segmented, switchBox, syncSegmented } from "../ui/controls.js";
import { openDialog } from "../ui/dialog.js";

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

const AREAS = [["selection", "Selection"], ["visible", "What's on screen"], ["all", "Everything"]];

/**
 * @param {{ canvas: import("../notebook/notes-canvas").NotesCanvas, name?: string, saveToDesk?: (bytes: Uint8Array, name: string) => Promise<void> }} what
 *   `saveToDesk` is offered for a PDF, where there is a desk.
 */
export async function openNotebookExportModal({ canvas, name, saveToDesk }) {
  const { exportNotebook, extensionForFormat, hasExportSelection } = await import("../notebook/notebook-export.ts");
  const selected = hasExportSelection(canvas);
  const areas = selected ? AREAS : AREAS.slice(1);
  const as = sanitizeFilename(name || "notebook-export");

  const choices = { scope: areas[0][0], margin: 40, format: "png", scale: 1, includeBackground: true };
  const pick = (key, label, options) => row({
    label, className: "is-form", attrs: { "data-row": key },
    control: segmented({ options, value: choices[key], label, attrs: { "data-group": key } }),
  });

  const dialog = openDialog({
    title: "Export notebook",
    className: "notebook-export",
    width: 420,
    body: `
      ${pick("format", "Format", [["png", "PNG"], ["jpg", "JPG"], ["pdf", "PDF"], ["ennousnote", "Notebook"]])}
      ${pick("scope", "Area", areas)}
      ${row({ label: "Margin", for: "export-margin", className: "is-form", attrs: { "data-row": "margin" }, control: numberField({ id: "export-margin", value: choices.margin, unit: "px", digits: 3, attrs: { "data-step": 10 } }) })}
      ${pick("scale", "Scale", [["1", "1×"], ["2", "2×"], ["3", "3×"]])}
      ${row({ label: "Background", for: "export-bg", attrs: { "data-row": "bg" }, control: switchBox("export-bg", true) })}`,
    buttons: [
      ...(saveToDesk ? [{ id: "desk", label: "Save to desk", run: toDesk }] : []),
      { id: "ok", label: "Export", kind: "primary", run: runExport },
    ],
  });
  const { el } = dialog;

  const isPicture = () => choices.format !== "ennousnote";
  /** A notebook file has no screen to be cut to: it is the selection, or
   *  all of it. */
  const scope = () => (!isPicture() && choices.scope === "visible" ? "all" : choices.scope);
  const sync = () => {
    const picture = isPicture();
    for (const key of ["scale", "bg"]) el.querySelector(`[data-row="${key}"]`).hidden = !picture;
    el.querySelector('[data-row="scope"]').hidden = !picture && !selected;
    el.querySelector('[data-group="scope"] [data-value="visible"]').hidden = !picture;
    for (const group of el.querySelectorAll("[data-group]")) {
      const { group: key } = group.dataset;
      syncSegmented(group, key === "scope" ? scope() : choices[key]);
    }
    el.querySelector('[data-row="margin"]').hidden = !picture || choices.scope === "visible";
    if (saveToDesk) dialog.button("desk").hidden = choices.format !== "pdf";
  };
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-group] button");
    if (!b) return;
    const key = b.parentElement.dataset.group;
    choices[key] = key === "scale" ? +b.dataset.value : b.dataset.value;
    sync();
  });
  el.querySelector("#export-margin").addEventListener("input", (e) => { choices.margin = Math.min(500, parseInt(e.target.value, 10) || 0); });
  el.querySelector("#export-bg").addEventListener("change", (e) => { choices.includeBackground = e.target.checked; });
  sync();

  async function render(say) {
    say("Rendering…");
    return exportNotebook(canvas, { ...choices, scope: scope() });
  }

  async function toDesk(say) {
    const bytes = await render(say);
    say("Saving…");
    await saveToDesk(bytes, as);
  }

  /** False when the save was called off, which keeps the dialog. */
  async function runExport(say) {
    const bytes = await render(say);
    say("Exporting…");
    const fileName = `${as}.${extensionForFormat(choices.format)}`;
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
        throw new Error("This device can't share that file.");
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
