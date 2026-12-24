/**
 * Exporting a style as JSON, and picking a file of styles to import (what
 * is in it is read by style-editor-modal.js).
 */
import { isIOS } from "../settings/settings-ui.js";
import { errorText, showNotice } from "../ui/dialog.js";

const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

/** Save a style to a JSON file: the share sheet on the iPad, the save
 *  dialog on the desktop. (A link with `download` does nothing in either:
 *  the webview cancels downloads.) The id is left out, so an import always
 *  makes a new style. */
export async function exportStyle(draft) {
  const { id, _migrated, ...style } = draft;
  const json = JSON.stringify({ format: "ennous-style", version: 1, style }, null, 2);
  const fileName = `${(draft.name || "style").replace(/[^\w.-]+/g, "-") || "style"}.ennous-style.json`;
  const type = "application/json";
  try {
    if (!IS_TAURI) {
      const url = URL.createObjectURL(new Blob([json], { type }));
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (isIOS()) {
      // Nothing is awaited before this: the sheet opens only from a tap.
      const files = [new File([json], fileName, { type })];
      if (!navigator.canShare?.({ files })) throw new Error("This device can't share files from Ennous.");
      await navigator.share({ files });
      return;
    }
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ defaultPath: fileName, filters: [{ name: "Ennous style", extensions: ["json"] }] });
    if (!path) return;
    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    await writeTextFile(path, json);
  } catch (e) {
    if (e?.name === "AbortError") return; // the sheet was closed
    void showNotice("Couldn't export the style", errorText(e));
  }
}

/** The text of a file the user picks, or null if they don't. */
export async function pickStyleFile() {
  if (IS_TAURI && isIOS()) {
    // The system's own picker, full screen, rather than the webview's. No
    // filters: the plugin reads "json" as a MIME type before trying it as
    // an extension, which can leave every file greyed out.
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({ multiple: false });
    if (!path) return null;
    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    return readTextFile(path);
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.hidden = true;
    input.addEventListener("change", () => {
      input.remove();
      const file = input.files?.[0];
      if (file) file.text().then(resolve, reject);
      else resolve(null);
    });
    input.addEventListener("cancel", () => { input.remove(); resolve(null); });
    document.body.append(input);
    input.click();
  });
}
