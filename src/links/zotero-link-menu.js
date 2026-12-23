/**
 * Zotero link menu — the tooltip menu behind Cmd+click on a
 * `[Title](zotero://…)` link in a doc or notebook text shape.
 *
 * Now that PDFs open inside Ennous, a Zotero deep link has two sensible
 * destinations, so the click no longer jumps straight to the Zotero
 * app. Instead a small menu opens at the click point:
 *
 *   - "Open in Zotero"  — the old behaviour (OS opener). With Settings →
 *     Zotero → Open Zotero links in set to Zotero Helper, it reads "Open
 *     in Zotero Helper" and opens the link there instead
 *     (zotero/zotero-helper-links.js).
 *   - "Open in Ennous"    — when the link's item resolves to a PDF that's
 *     already in the desk's collection (the PDF registry), opens it in
 *     the main viewer, honouring the link's `?page=` anchor.
 *   - "Import PDF" — while the PDF isn't in Ennous yet, a label over three
 *     icons, the three ways it can arrive:
 *       · download (a globe) — when the reference has a PDF attachment: registers
 *         a placeholder, downloads in the background (same pipeline as
 *         Zotero: Save PDF), and opens the PDF the moment the binary
 *         lands; a spinner while it runs, a retry once it has failed;
 *       · clipboard / file — the offline ways in (pdf/pdf-manual-import
 *         .js): the PDF on the clipboard or one picked from disk, linked
 *         to the reference from the library cache on this device, or put
 *         behind a placeholder whose download is pending or failed.
 *         Offered beside every download state, since a download that
 *         can't reach Zotero only says so once it has failed.
 *
 * Notebook text shapes route here through `window.__ennousOpenZoteroLink`
 * (registered by initZoteroLinkMenu) so the canvas module stays free of
 * app imports — the same pattern as wikilinks and PDF bookmarks.
 */

import { findNode, findNodeByFileId, nearestAncestorProjectId } from "../state/tree-helpers.js";
import { addPdfAliasToProject } from "../state/state-pdf-aliases.js";
// Static, not lazy: the file picker has to open inside the click that
// asked for it, and an `await import()` in between can outlast WebKit's
// user activation.
import { importFileIntoPdf, importPdfFileForReference, referencePdfMeta } from "../pdf/pdf-manual-import.js";
import { applyTooltip } from "../tooltips.js";
import { ICON_OPEN } from "../ui/icons.js";
import { openPopover, rectAnchor } from "../ui/popover.js";
import { openZoteroUrl, zoteroAppName } from "../zotero/zotero-helper-links.js";

let _state = null;
let _menu = null; // the popover

/** Whether a cached Zotero attachment looks like a PDF. Prefers the
 *  fetch-time `isPdf` flag but falls back to content type / filename /
 *  title so existing caches (built before PDF detection was broadened)
 *  still surface "Download to Ennous" without a re-fetch — "Full Text PDF"
 *  and `*.pdf` titles being the common shapes. */
function attachmentIsPdf(a) {
  if (!a) return false;
  if (a.isPdf) return true;
  if ((a.contentType || "").toLowerCase().includes("pdf")) return true;
  const name = `${a.filename || ""} ${a.title || ""}`.toLowerCase();
  return /\.pdf(\b|$)/.test(name) || /\bpdf\b/.test(name);
}

/** The project (id) that owns the doc / notebook the link was clicked in,
 *  or null when it's a standalone file. A project open in the editor is
 *  the direct context; otherwise walk up from the active doc / notebook
 *  to its nearest ancestor project. */
function projectContextId() {
  if (!_state) return null;
  if (_state.currentProjectId) return _state.currentProjectId;
  const fileId = _state.currentNotebookFileId || _state.currentFileId;
  if (!fileId) return null;
  const node = findNodeByFileId(_state.fileTree, fileId);
  return node ? nearestAncestorProjectId(_state.fileTree, node.id) : null;
}

/** Alias a just-downloaded desk PDF into `projectId`'s PDFs folder, so a
 *  PDF pulled in from a link inside a project lands in that project too
 *  (deduped by fileId; a no-op when it's already there). */
async function aliasPdfIntoProject(fileId, projectId) {
  if (!fileId || !projectId || !_state) return;
  const project = findNode(_state.fileTree, projectId);
  const pdfNode = findNodeByFileId(_state.fileTree, fileId);
  if (!project || !pdfNode) return;
  if (addPdfAliasToProject(project, pdfNode)) await _state.saveFileTree();
}

export function isZoteroLinkUrl(url) {
  return typeof url === "string" && url.startsWith("zotero://");
}

/** Parse a Zotero deep link into its item key + optional page anchor.
 *  Handles the two shapes Ennous inserts: `zotero://select/library/items/KEY`
 *  and `zotero://open-pdf/library/items/KEY?page=N`. */
export function parseZoteroUrl(url) {
  const m = /^zotero:\/\/(open-pdf|select)\/library\/items\/([A-Za-z0-9]+)(?:\?page=(\d+))?/.exec(
    (url || "").trim(),
  );
  if (!m) return null;
  return { kind: m[1], key: m[2], page: m[3] ? parseInt(m[3], 10) : 0 };
}

export function initZoteroLinkMenu(state) {
  _state = state;
  window.__ennousOpenZoteroLink = (url, anchor) => { openZoteroLinkMenu(url, anchor); };
}

// ── Popup plumbing ──────────────────────────────────────────────────

/** `anchor` is either `{ x, y }` viewport coords (raw-text clicks) or
 *  an element / rect-carrying object (rendered link widgets). */
function menuAnchor(anchor) {
  if (anchor instanceof Element) return anchor;
  const r = anchor?.getBoundingClientRect?.() || anchor || {};
  return rectAnchor(new DOMRect(r.x ?? r.left ?? 20, r.y ?? r.top ?? 20, r.width || 0, r.height || 4));
}

// ── Actions ─────────────────────────────────────────────────────────

/** Zotero, or Zotero Helper when Settings → Zotero says so. */
function openInZotero(url) {
  return openZoteroUrl(url);
}

/** Open an Ennous PDF at an optional page — mirrors openPdfAtBookmark:
 *  in-place jump when the PDF is already the main surface, otherwise
 *  the jump registers with the bridge and runs inside the mount. */
async function openPdfInEnnous(fileId, page) {
  if (!_state) return;
  const { getPdfInstance, requestPdfJump } = await import("../pdf/pdf-bridge.js");
  if (_state.currentPdfFileId === fileId && getPdfInstance()) {
    if (page > 0) getPdfInstance().goToPage(page);
    return;
  }
  if (page > 0) requestPdfJump(fileId, page);
  await _state.openPdf(fileId);
}

/** Look up the Ennous PDF registry entry for a Zotero item/attachment key
 *  (either side of the link may have been inserted). */
function findRegistryEntry(registry, key, ref) {
  for (const [fileId, meta] of Object.entries(registry)) {
    if (meta.zoteroAttKey === key || meta.zoteroItemKey === key) return { fileId, meta };
    if (ref && meta.zoteroItemKey && meta.zoteroItemKey === ref.key) return { fileId, meta };
  }
  return null;
}

function sanitizeFilename(s) {
  return (s || "PDF")
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60) || "PDF";
}

// ── Menu ────────────────────────────────────────────────────────────

function makeRow(label, icon, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.innerHTML = `<span class="ui-list-name">${label}</span>${icon}`;
  btn.addEventListener("click", () => { _menu?.close(); onClick(); });
  return btn;
}

// Import strip glyphs — download (a globe: it comes over the network
// from Zotero), clipboard, file on disk.
const IMPORT_ICONS = {
  download: `<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.25"/><ellipse cx="8" cy="8" rx="2.6" ry="6.25"/><path d="M1.75 8h12.5"/><path d="M2.75 4.9h10.5M2.75 11.1h10.5"/></svg>`,
  clipboard: `<svg viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="11.5" rx="1.5"/><path d="M6 3V2h4v1"/><path d="M5.5 7h5M5.5 9.5h5M5.5 12h3"/></svg>`,
  file: `<svg viewBox="0 0 16 16"><path d="M9.5 1.5H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5z"/><path d="M9.5 1.5V5H13"/><path d="M8 7v5"/><path d="M6 10l2 2 2-2"/></svg>`,
};

/** One button of the import strip. `spec` is `{ title, run?, busy? }`:
 *  no `run` leaves it disabled (the title says why), `busy` swaps the
 *  glyph for a spinner. */
function makeImportIcon(kind, spec) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ui-icon-button";
  // Through the app's tooltip helper, not a bare `title`: iPadOS draws no
  // `title` tooltip, and the helper paints one on press-and-hold there.
  applyTooltip(btn, spec.title);
  btn.setAttribute("aria-label", spec.title);
  btn.innerHTML = spec.busy ? `<span class="citation-card-spinner"></span>` : IMPORT_ICONS[kind];
  if (spec.run) btn.addEventListener("click", spec.run);
  else btn.disabled = true;
  return btn;
}

/** "Import PDF" and, under it, the three ways a PDF can arrive: from
 *  Zotero, off the clipboard, from a file on disk. */
function makeImportBlock({ download, clipboard, file }) {
  const block = document.createElement("div");
  block.className = "zotero-link-menu-import";
  block.innerHTML = `<span>Import PDF</span>`;
  block.append(makeImportIcon("download", download), makeImportIcon("clipboard", clipboard), makeImportIcon("file", file));
  return block;
}

/** A clipboard / file import action. `run(source)` resolves to the
 *  fileId the PDF went behind, or null (cancelled, or it failed and said
 *  so); it must reach the picker without awaiting anything first. */
function importAction(page, projectId, source, run) {
  return async () => {
    _menu?.close();
    const fileId = await run(source);
    if (!fileId) return;
    await aliasPdfIntoProject(fileId, projectId);
    void openPdfInEnnous(fileId, page);
  };
}

/**
 * Open the tooltip menu for a `zotero://` link. Always offers "Open in
 * Zotero" (or "Open in Zotero Helper"); the Ennous row fills in
 * asynchronously once the link resolves against the PDF registry /
 * reference cache.
 */
export async function openZoteroLinkMenu(url, anchor) {
  const parsed = parseZoteroUrl(url);
  const el = document.createElement("div");
  el.className = "ui-list";
  el.appendChild(makeRow(`Open in ${zoteroAppName()}`, ICON_OPEN, () => { void openInZotero(url); }));
  const menu = openPopover(menuAnchor(anchor), el, {
    align: "start", className: "ui-menu", label: "Zotero link", onClose: () => { if (_menu === menu) _menu = null; },
  });
  if (!menu) return;
  _menu = menu;
  if (!parsed || !_state) return;

  // ── Ennous row (async resolve) ──────────────────────────────────────
  let pdfSync = null;
  let ref = null;
  try {
    pdfSync = await import("../sync/pdf-sync.js");
    const { loadReferences } = await import("../zotero.js");
    const refs = (await loadReferences()) || [];
    ref = refs.find(
      (r) => r.key === parsed.key || (r.attachments || []).some((a) => a.key === parsed.key),
    ) || null;
  } catch { /* Zotero not configured — the menu stays Zotero-only */ }
  if (_menu !== menu || !pdfSync) return;

  const pdfAtt = ref?.attachments?.find(attachmentIsPdf) || null;
  // Capture the project context now, at open time — the download may
  // outlive the click, and the active file could change before it lands.
  const projectId = projectContextId();

  let shown = null;
  function show(row) {
    shown?.remove();
    el.appendChild(shown = row);
    menu.place();
  }

  function renderEnnousRow() {
    const entry = findRegistryEntry(pdfSync.getPdfRegistry(), parsed.key, ref);

    if (entry && pdfSync.isPdfDownloaded(entry.fileId)) {
      show(makeRow("Open in Ennous", "", () => {
        void openPdfInEnnous(entry.fileId, parsed.page);
      }));
      return;
    }

    if (entry) {
      // Placeholder registered — a download is (or was) in flight. Either
      // way the file can come from the clipboard or disk instead.
      const fill = (source) => importAction(parsed.page, projectId, source, async (src) =>
        ((await importFileIntoPdf(_state, entry.fileId, { source: src })) ? entry.fileId : null));
      const inFlight = pdfSync.getPdfDownloadProgress(entry.fileId) !== null;
      if (inFlight) watchDownload(pdfSync, entry.fileId, parsed.page, menu, renderEnnousRow, projectId);
      show(makeImportBlock({
        download: inFlight
          ? { title: "Downloading\u2026", busy: true }
          : { title: "Download failed \u2014 retry", run: () => {
              pdfSync.triggerBackgroundDownload(entry.fileId, _state);
              watchDownload(pdfSync, entry.fileId, parsed.page, menu, renderEnnousRow, projectId);
              renderEnnousRow();
            } },
        clipboard: { title: "Paste PDF from clipboard", run: fill("clipboard") },
        file: { title: "Import PDF file\u2026", run: fill("file") },
      }));
      return;
    }

    if (!_state.registerPdfPlaceholder) return;
    // Offline, a download can only fail: say so rather than start one.
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    let download;
    if (!ref || !pdfAtt) download = { title: "Zotero has no PDF for this item" };
    else if (offline) download = { title: "Download from Zotero \u2014 offline" };
    else download = { title: "Download from Zotero", run: async () => {
      try {
        const baseName = sanitizeFilename(ref.shortTitle || ref.title || "PDF");
        const result = await _state.registerPdfPlaceholder(baseName, {
          zoteroAttKey: pdfAtt.key,
          zoteroItemKey: ref.key,
          zoteroTitle: ref.title || "Untitled",
          zoteroAuthors: ref.authors || "",
          zoteroFirstAuthor: ref.firstAuthor || "",
          zoteroYear: ref.year || "",
          zoteroCitekey: ref.citekey || "",
        });
        if (result) {
          pdfSync.startBatchDownload([result.fileId], _state);
          // Alias into the project right away (shows pending there,
          // mirroring the desk entry) so it survives a superseded watch
          // or an app quit mid-download; watchDownload re-aliases on
          // completion (dedup-safe) for the already-in-flight paths.
          void aliasPdfIntoProject(result.fileId, projectId);
          watchDownload(pdfSync, result.fileId, parsed.page, menu, renderEnnousRow, projectId);
        }
      } catch (err) {
        console.error("Download to Ennous failed:", err);
      }
      renderEnnousRow();
    } };

    // A new linked entry from the clipboard or a file on disk, described
    // by the cached reference — or, when the cache has never seen the
    // item, by the key the link carries (an `open-pdf` link names the
    // attachment).
    const meta = ref ? referencePdfMeta(ref, pdfAtt)
      : parsed.kind === "open-pdf" ? { zoteroAttKey: parsed.key } : { zoteroItemKey: parsed.key };
    const create = (source) => importAction(parsed.page, projectId, source, async (src) =>
      (await importPdfFileForReference(_state, meta, { source: src }))?.fileId || null);
    show(makeImportBlock({
      download,
      clipboard: { title: "Paste PDF from clipboard", run: create("clipboard") },
      file: { title: "Import PDF file\u2026", run: create("file") },
    }));
  }

  renderEnnousRow();
}

// One download watch at a time — a second watched link supersedes the
// first (its download keeps running; only the auto-open is dropped).
let _watchUnsub = null;

/** Watch a background download kicked off (or observed) from the menu.
 *  When the binary lands the PDF opens at the link's page — that's the
 *  second half of "Download to Ennous" — whether or not the menu is
 *  still showing. When the link lived inside a project, the PDF is also
 *  aliased into that project on completion. A failed download stops the
 *  watch (the open menu repaints to the retry row). */
function watchDownload(pdfSync, fileId, page, menu, repaint, projectId) {
  if (!_state?.on) return;
  _watchUnsub?.();
  const handler = () => {
    if (pdfSync.isPdfDownloaded(fileId)) {
      _watchUnsub?.();
      void aliasPdfIntoProject(fileId, projectId);
      menu.close();
      void openPdfInEnnous(fileId, page);
      return;
    }
    const failed = pdfSync.getPdfDownloadProgress(fileId) === null;
    if (failed) _watchUnsub?.();
    if (_menu === menu) repaint();
  };
  _state.on("files-changed", handler);
  _watchUnsub = () => { _state.off?.("files-changed", handler); _watchUnsub = null; };
}
