/**
 * Zotero integration — local reference store, fuzzy search, and the
 * Insert Reference modal. The Web API client lives in `zotero/api.js`;
 * this module owns the caches on top of it and the UI that reads them.
 * Triggered by Cmd+Shift+L or the sidebar book icon.
 */

import { fetchAllAnnotations, fetchCollections, fetchReferences, testZoteroConnection, throwIfCancelled } from "./zotero/api.js";
import { saveLibraryHighlights } from "./zotero-annotations.js";
import { escAttr, numberField, row, select, switchBox } from "./ui/controls.js";
import { ICON_OPEN, iconButton } from "./ui/icons.js";
import { openZoteroUrl, zoteroAppName } from "./zotero/zotero-helper-links.js";

// Re-exported so the settings window and the sidebar's background
// updater keep importing the Zotero surface from one place.
export { testZoteroConnection };

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

let cachedReferences = null;
let cachedCollections = null;

// ===== Download =====

/** Refresh the reference cache's sources from the library. References
 *  are returned for the caller to persist (`zotero/zotero-download.js`);
 *  the collection tree is saved here, since nothing outside this module
 *  has a reason to hold it. A collections failure is non-fatal — the
 *  library browser falls back to a flat list — but a cancel is not:
 *  `opts.signal` aborts the whole download before anything is saved. */
export async function downloadZoteroReferences(userId, apiKey, onProgress, opts = {}) {
  const { signal } = opts;
  const references = await fetchReferences(userId, apiKey, onProgress, signal);
  try {
    onProgress("Fetching collections...", 0.95);
    const collections = await fetchCollections(userId, apiKey, signal);
    throwIfCancelled(signal);
    await saveCollections(collections);
  } catch (e) {
    if (e?.name === "AbortError") throw e;
    console.warn("Zotero collections fetch failed:", e);
  }
  throwIfCancelled(signal);
  onProgress("Done!", 1);
  return references;
}

/** Every highlight in the library, into a file of its own (the
 *  highlight browser reads it first — see zotero-annotations.js). Saved
 *  only once the whole library has arrived; returns `{ count, bytes }`. */
export async function downloadZoteroHighlights(userId, apiKey, onProgress, opts = {}) {
  const { signal } = opts;
  onProgress("Fetching highlights...", 0);
  const { byAttachment, count } = await fetchAllAnnotations(userId, apiKey, (done, total) => {
    onProgress(`Fetching highlights (${done} of ${total})...`, total ? (done / total) * 0.95 : 0);
  }, signal);
  throwIfCancelled(signal);
  const bytes = await saveLibraryHighlights(byAttachment);
  onProgress("Done!", 1);
  return { count, bytes };
}

// ===== Storage =====

async function tauriInvoke(cmd, args) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
}

export async function loadReferences() {
  if (cachedReferences) return cachedReferences;
  if (IS_TAURI) {
    const data = await tauriInvoke("load_zotero_references");
    cachedReferences = JSON.parse(data);
  } else {
    const stored = localStorage.getItem("ennous_zotero_refs");
    cachedReferences = stored ? JSON.parse(stored) : [];
  }
  return cachedReferences;
}

/** The library's folder tree, `[{ key, name, parentKey }]`. Empty when
 *  references were downloaded by a build that didn't fetch collections
 *  (or by a library that has none) — callers treat that as "no tree,
 *  show a flat list". */
export async function loadCollections() {
  if (cachedCollections) return cachedCollections;
  try {
    if (IS_TAURI) {
      cachedCollections = JSON.parse(await tauriInvoke("load_zotero_collections"));
    } else {
      const stored = localStorage.getItem("ennous_zotero_collections");
      cachedCollections = stored ? JSON.parse(stored) : [];
    }
  } catch (e) {
    console.warn("Failed to load Zotero collections:", e);
    cachedCollections = [];
  }
  return cachedCollections;
}

async function saveCollections(collections) {
  const data = JSON.stringify(collections || []);
  if (IS_TAURI) await tauriInvoke("save_zotero_collections", { data });
  else localStorage.setItem("ennous_zotero_collections", data);
  cachedCollections = collections || [];
}

export function clearCache() {
  cachedReferences = null;
  cachedCollections = null;
}

// ===== Fuzzy Search =====

/** Best score `q` earns against one reference: a substring hit in any
 *  field beats a subsequence (fuzzy) one, and a hit that covers more of
 *  its field beats one that covers less. 0 is no match. */
function refScore(ref, q, allowFuzzy) {
  const fields = [ref.title, ref.shortTitle, ref.authors, ref.year, ref.key, ref.citekey];
  let bestScore = 0;
  for (const field of fields) {
    if (!field) continue;
    const text = String(field).toLowerCase();
    const idx = text.indexOf(q);
    if (idx !== -1) {
      bestScore = Math.max(bestScore, 100 + (q.length / text.length) * 50);
      continue;
    }
    if (!allowFuzzy) continue;
    let qi = 0, consecutive = 0, score = 0;
    for (let i = 0; i < text.length && qi < q.length; i++) {
      if (text[i] === q[qi]) {
        qi++;
        consecutive++;
        score += consecutive * 2;
      } else {
        consecutive = 0;
      }
    }
    if (qi === q.length) bestScore = Math.max(bestScore, score);
  }
  return bestScore;
}

/**
 * Search the library. The whole query is tried first, as one string,
 * against every field. A query of several words — "Hoskins 2011",
 * "hoskins, 2011", "Hoskins (2011)" — is also tried word by word: a
 * reference matches when *every* word lands in some field, which is what
 * lets an author and a year find `@hoskins2011a` though no single field
 * holds "hoskins 2011". Word matches are substring hits, plus fuzzy ones
 * for words of four letters or more; a one-letter fuzzy "match" is
 * everything.
 */
export function fuzzySearch(refs, query) {
  if (!query.trim()) return refs.slice(0, 50);
  const q = query.trim().toLowerCase();
  const words = q.split(/[\s,;()]+/).filter(Boolean);
  const scored = [];
  for (const ref of refs) {
    let bestScore = refScore(ref, q, true);
    if (words.length > 1) {
      let sum = 0;
      for (const w of words) {
        const s = refScore(ref, w, w.length >= 4);
        if (!s) { sum = 0; break; }
        sum += s;
      }
      if (sum) bestScore = Math.max(bestScore, sum / words.length);
    }
    if (bestScore > 0) scored.push({ ref, score: bestScore });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 50).map(s => s.ref);
}

// ===== Modal =====

export async function openZoteroModal(view, state) {
  // If the user is editing a notebook text shape, the modal would blur
  // the inline textarea and commit the shape before a citation could be
  // inserted. Capture a handle to that editor (and suspend its
  // commit-on-blur) so the insert flow can route back into it.
  let notebookTextHandle = null;
  try {
    const { getActiveNotebookTextEditor } = await import("./notebook/ui/text-editor.ts");
    notebookTextHandle = getActiveNotebookTextEditor();
    if (notebookTextHandle) notebookTextHandle.suspendCommitOnBlur();
  } catch (_) { /* notebook module not loaded — doc-only context */ }

  // Always from disk: the settings window may have downloaded new ones.
  cachedReferences = null;
  const { openReferenceDialog, openReferenceOptions } = await import("./zotero/reference-dialog.js");
  await openReferenceDialog({
    title: "Insert reference",
    onPick: (ref, list) => openInsertOptions(openReferenceOptions, list, ref, (link, snapshot, say) =>
      insertReference({ view, ref, link, snapshot, state, notebookTextHandle, say })),
    onClose: () => {
      if (notebookTextHandle) {
        notebookTextHandle.resumeCommitOnBlur();
        notebookTextHandle.focus();
      } else if (view?.dom.getClientRects().length && document.activeElement === document.body) view.focus();
    },
  });
}

const FORMAT_KEY = "ennous_zotero_insert_format";

/** What to link to, how it reads, and for a PDF which page, with a
 *  picture of it. `insert(link, snapshot, say)` does it. */
function openInsertOptions(openReferenceOptions, list, ref, insert) {
  const targets = [["item", "Item in the library"], ...(ref.attachments || []).map((a) => [a.key, escAttr(a.title)])];
  const { el } = openReferenceOptions(list, ref, {
    title: "Insert reference", confirmLabel: "Insert",
    rows: row({ label: "Link to", for: "zotero-target", className: "is-form", control: select("zotero-target", targets, "item") + iconButton(ICON_OPEN, `Open in ${zoteroAppName()}`) })
      + row({ label: "Text", for: "zotero-format", className: "is-form", control: select("zotero-format", [["title", "Title"], ["title-author", "Title (Author)"], ["citekey", "@citekey"]], localStorage.getItem(FORMAT_KEY) || "title") })
      + row({ label: "Page", for: "zotero-page", className: "is-form", control: numberField({ id: "zotero-page", value: 1 }), attrs: { "data-pdf": true } })
      + row({ label: "Picture of the page", for: "zotero-snapshot", control: switchBox("zotero-snapshot", false), attrs: { "data-pdf": true } }),
    run: (say) => insert(buildLink(ref, choice()), el.querySelector("#zotero-snapshot").checked, say),
  });
  const choice = () => ({
    attachment: (ref.attachments || []).find((a) => a.key === el.querySelector("#zotero-target").value),
    format: el.querySelector("#zotero-format").value,
    page: parseInt(el.querySelector("#zotero-page").value, 10),
  });
  const sync = () => { for (const r of el.querySelectorAll("[data-pdf]")) r.hidden = !choice().attachment?.isPdf; };
  el.querySelector("#zotero-target").addEventListener("change", sync);
  el.querySelector("#zotero-format").addEventListener("change", (e) => localStorage.setItem(FORMAT_KEY, e.target.value));
  // By hand: a webview swallows a click on a custom-scheme link. Zotero, or
  // Zotero Helper when Settings says so (zotero/zotero-helper-links.js).
  el.querySelector(".ui-icon-button").addEventListener("click", () => void openZoteroUrl(buildLink(ref, choice()).url));
  sync();
}

// ===== Insert flow =====

/** The citation link for the choices made (`openInsertOptions`). */
function buildLink(ref, { attachment, format, page }) {
  const isPdf = !!attachment?.isPdf;
  const pageNum = page > 0 ? page : 1;
  const url = isPdf
    ? `zotero://open-pdf/library/items/${attachment.key}${page > 0 ? `?page=${page}` : ""}`
    : `zotero://select/library/items/${(attachment || ref).key}`;
  // The author goes outside the link, so the decoration is unambiguous and
  // no parens nest in its text; `@citekey` is Pandoc's, still clickable.
  const text = format === "citekey" ? `[@${ref.citekey || ref.key}](${url})`
    : `[${ref.title}](${url})${format === "title-author" && ref.firstAuthor ? ` (${ref.firstAuthor})` : ""}`;
  return { text, url, isPdf, attKey: attachment?.key || null, page: pageNum };
}

async function insertReference({ view, ref, link, snapshot: wantSnapshot, state, notebookTextHandle, say }) {
  let snapshot = null;
  if (wantSnapshot && link.isPdf) {
    say("Fetching the page…");
    snapshot = await renderSnapshot(state, ref, link.attKey, link.page);
  }

  const ctx = await resolveInsertContext(view, notebookTextHandle, state);
  if (ctx.kind === "notebook-edit") {
    // Notebook: image lives only as the embedded dataUrl on the shape.
    // It rides along inside the notebook's JSON envelope and only ends
    // up in the global Images folder if the user Cmd-drags it into a
    // doc later.
    insertIntoNotebookEdit(notebookTextHandle, link.text, snapshot);
  } else if (ctx.kind === "notebook-canvas") {
    insertIntoNotebookCanvas(ctx.canvas, link.text, snapshot);
  } else if (ctx.kind === "doc") {
    // Doc: persist to the global Images store so the markdown ref
    // resolves like any other stored image.
    let docSnapshot = snapshot;
    if (snapshot) {
      const saved = await state.createImageFromDataUrl(snapshot.dataUrl, snapshot.filename);
      if (saved) docSnapshot = { ...snapshot, filename: saved.filename, alt: saved.alt };
    }
    insertIntoDoc(view, link.text, docSnapshot);
  }
}

/** Decide which surface this insert is targeting.
 *
 * Priority: an active inline text-shape edit always wins. After that,
 * an open notebook (`state.currentNotebookFileId`) takes precedence
 * over the CodeMirror editor — the doc editor stays mounted while a
 * notebook is open, so a non-null `view` doesn't mean we're looking
 * at a doc. */
async function resolveInsertContext(view, notebookTextHandle, state) {
  if (notebookTextHandle) return { kind: "notebook-edit" };
  if (state && state.currentNotebookFileId) {
    try {
      const { getCanvasInstance } = await import("./notebook/notebook-bridge.js");
      const canvas = getCanvasInstance();
      if (canvas) return { kind: "notebook-canvas", canvas };
    } catch (_) { /* notebook bridge unavailable */ }
  }
  if (view) return { kind: "doc" };
  return { kind: "none" };
}

function insertIntoDoc(view, text, snapshot) {
  if (!view) return;
  const cursor = view.state.selection.main.head;
  let payload = text;
  if (snapshot) {
    // Filenames auto-suffixed on collision contain spaces (e.g.
    // "Lethe-p1 2.png"). The doc image decorator requires URLs with
    // spaces or parens to be wrapped in double quotes — keep parity
    // with the convention documented in IMAGE_MD_RE.
    const url = /[\s()"]/.test(snapshot.filename)
      ? `"${snapshot.filename}"`
      : snapshot.filename;
    payload += `\n\n![${snapshot.alt}](${url})\n`;
  }
  view.dispatch({ changes: { from: cursor, insert: payload } });
}

function insertIntoNotebookEdit(handle, text, snapshot) {
  handle.insertAtSelection(text);
  if (!snapshot) return;
  // Place the image to the right of the text shape currently being
  // edited. We use the editing position + the textarea's current
  // measured width so the image sits flush with the text shape.
  const state = handle.state;
  const editing = state.editingText;
  if (!editing) return;
  const taWidth = handle.textarea.offsetWidth || 0;
  const zoom = state.camera?.zoom || 1;
  const widthInCanvas = taWidth / zoom;
  const gap = 24;
  const pos = {
    x: editing.position.x + widthInCanvas + gap,
    y: editing.position.y,
  };
  state.addImageShape(snapshot.dataUrl, snapshot.filename, snapshot.width, snapshot.height, {
    x: pos.x + (snapshot.displayWidth || snapshot.width) / 2,
    y: pos.y + (snapshot.displayHeight || snapshot.height) / 2,
  });
  scaleLastImageShape(state, snapshot);
}

function insertIntoNotebookCanvas(canvas, text, snapshot) {
  const state = canvas.state;
  if (!snapshot) {
    state.addTextShapeAtCenter(text);
    return;
  }
  // Drop a text shape and an image side-by-side, both centered as a
  // group in the viewport.
  const center = screenCenterToCanvas(state);
  const gap = 24;
  // Text shape — left of center.
  state.addTextShapeAtPosition(text, {
    x: center.x - (snapshot.displayWidth || snapshot.width) / 2 - gap - 200,
    y: center.y,
  });
  // Image shape — right of center.
  state.addImageShape(snapshot.dataUrl, snapshot.filename, snapshot.width, snapshot.height, {
    x: center.x + gap + (snapshot.displayWidth || snapshot.width) / 2,
    y: center.y,
  });
  scaleLastImageShape(state, snapshot);
}

function screenCenterToCanvas(state) {
  const cam = state.camera || { x: 0, y: 0, zoom: 1 };
  const w = window.innerWidth || 800;
  const h = window.innerHeight || 600;
  return {
    x: (w / 2 - cam.x) / cam.zoom,
    y: (h / 2 - cam.y) / cam.zoom,
  };
}

/** addImageShape sizes the shape to fit a 400px max bounding box at
 *  source resolution — for snapshots we want a specific display height
 *  (300px by default). Walk back the most recent image and rescale. */
function scaleLastImageShape(state, snapshot) {
  if (!snapshot.displayHeight) return;
  const shapes = state.shapes;
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    if (s.type !== "image" || s.dataUrl !== snapshot.dataUrl) continue;
    const aspect = s.width / Math.max(s.height, 1);
    const newH = snapshot.displayHeight;
    const newW = newH * aspect;
    const cx = s.position.x + s.width / 2;
    const cy = s.position.y + s.height / 2;
    state.shapes = shapes.map((sh, j) => j === i
      ? { ...sh, width: newW, height: newH, position: { x: cx - newW / 2, y: cy - newH / 2 } }
      : sh);
    state.notify("shapes");
    return;
  }
}

async function renderSnapshot(state, ref, attKey, page) {
  const userId = state.settings?.zoteroUserId;
  const apiKey = state.settings?.zoteroApiKey;
  if (!userId || !apiKey) throw new Error("Zotero credentials missing");
  const renderHeight = state.settings?.zoteroSnapshotRenderHeight || 1500;
  const displayHeight = state.settings?.zoteroSnapshotDisplayHeight || 300;
  // Stored 1–100; toDataURL takes 0–1.
  const rawQuality = state.settings?.zoteroSnapshotQuality ?? 90;
  const quality = Math.min(100, Math.max(1, rawQuality)) / 100;
  const { renderPdfPage } = await import("./zotero-snapshot.js");
  const rendered = await renderPdfPage(attKey, userId, apiKey, page, renderHeight, quality);

  const baseName = sanitizeFilename(ref.shortTitle || ref.title || "snapshot");
  const filename = `${baseName}-p${page}.webp`;
  const aspect = rendered.width / Math.max(rendered.height, 1);
  return {
    filename,
    alt: baseName,
    dataUrl: rendered.dataUrl,
    width: rendered.width,
    height: rendered.height,
    displayHeight,
    displayWidth: displayHeight * aspect,
  };
}

function sanitizeFilename(s) {
  return (s || "snapshot")
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60) || "snapshot";
}
