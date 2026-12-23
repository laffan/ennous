/**
 * "Zotero: Save PDF": bring a reference's PDF into the tree as a file.
 * Picking a reference downloads and opens it; ticking several files them
 * all at once and downloads behind (sync/pdf-sync.js).
 */

import { escAttr, row, select } from "../ui/controls.js";
import { clearCache } from "../zotero.js";
import { openReferenceDialog, openReferenceOptions } from "../zotero/reference-dialog.js";

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

const pdfsOf = (ref) => (ref.attachments || []).filter((a) => a.isPdf);

const fileName = (ref) => (ref.shortTitle || ref.title || "PDF")
  .replace(/[\\/:*?"<>|]/g, "")
  .replace(/\s+/g, "-")
  .replace(/-+/g, "-")
  .slice(0, 60) || "PDF";

/** What the PDF remembers of the reference it came from. */
const source = (ref, attKey) => ({
  zoteroAttKey: attKey,
  zoteroItemKey: ref.key,
  zoteroTitle: ref.title || "Untitled",
  zoteroAuthors: ref.authors || "",
  zoteroFirstAuthor: ref.firstAuthor || "",
  zoteroYear: ref.year || "",
  zoteroCitekey: ref.citekey || "",
});

export async function openZoteroSavePdfModal(state) {
  clearCache();
  await openReferenceDialog({
    title: "Save a PDF from Zotero",
    tickable: (ref) => pdfsOf(ref).length > 0,
    button: {
      label: (n) => (n > 1 ? `Save ${n} PDFs` : "Save PDF"),
      run: async (refs) => {
        const ids = [];
        for (const ref of refs) {
          const made = await state.registerPdfPlaceholder(fileName(ref), source(ref, pdfsOf(ref)[0].key));
          if (made) ids.push(made.fileId);
        }
        const { startBatchDownload } = await import("../sync/pdf-sync.js");
        startBatchDownload(ids, state);
      },
    },
    onPick: (ref, list) => {
      const pdfs = pdfsOf(ref);
      const { el } = openReferenceOptions(list, ref, {
        title: "Save PDF", confirmLabel: "Save",
        rows: pdfs.length > 1 ? row({ label: "File", for: "zotero-file", className: "is-form", control: select("zotero-file", pdfs.map((a) => [a.key, escAttr(a.title)]), pdfs[0].key) }) : "",
        run: async (say) => {
          const key = el.querySelector("#zotero-file")?.value || pdfs[0].key;
          say("Downloading…");
          const bytes = await download(state, key);
          say("Saving…");
          await state.importPdf(fileName(ref), bytes, null, { openImmediately: true, ...source(ref, key) });
        },
      });
    },
  });
}

async function download(state, itemKey) {
  const userId = state.settings?.zoteroUserId;
  const apiKey = state.settings?.zoteroApiKey;
  if (!userId || !apiKey) throw new Error("Add your Zotero key in Settings → Zotero first.");
  if (IS_TAURI) {
    const { invoke } = await import("@tauri-apps/api/core");
    const bytes = await invoke("download_zotero_pdf", { itemKey, userId, apiKey });
    return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  }
  const resp = await fetch(`https://api.zotero.org/users/${userId}/items/${itemKey}/file?key=${apiKey}`, { redirect: "follow" });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return new Uint8Array(await resp.arrayBuffer());
}
