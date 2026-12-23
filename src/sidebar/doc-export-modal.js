/**
 * Doc export modal.
 *
 * Opens when the user presses Export with a document (or project) open.
 * Lets them choose Markdown (.md, same direct-write path the sidebar
 * used pre-modal) or PDF (rendered through Typst on the Rust side, see
 * `commands::pdf_export` and `typst_export/`).
 *
 * Layout: two columns. The left column carries the controls; the right
 * column shows a live preview of the document about to be exported. For
 * PDF the preview *is* the real render — the Typst pipeline runs as the
 * user tweaks options (debounced), and the resulting bytes are cached so
 * pressing Export reuses the already-rendered PDF instead of rendering a
 * second time. Markdown shows the joined buffer as text.
 *
 * PDF surface:
 *   - Document style is sourced from the backend's registered styles
 *     so adding a style only requires touching one Rust file.
 *   - Citations in the prose are always formatted (author-date) as long
 *     as Zotero is set up and the references resolve. The toggle below
 *     them — "Include bibliography" — only controls whether a sorted
 *     bibliography section is appended (and, when on, switches inline
 *     cites to the chosen CSL grammar).
 */

import { row, segmented, select, slider, switchBox } from "../ui/controls.js";
import { openDialog } from "../ui/dialog.js";
import { exportCurrentFile } from "./sidebar-export.js";
import { loadReferences } from "../zotero.js";
import { isIOS } from "../settings/settings-ui.js";
import { applyCitations } from "./export-citations.js";
import { filterMarkdown, dropProjectSeparators } from "./export-filters.js";
import { markdownToRtf } from "./markdown-to-rtf.js";
import {
  paintPdfPreview,
  fetchStyles,
  fetchCitationStyles,
  renderPdfBytes,
  deliver,
  deliverText,
  isAbort,
  deriveDocName,
  sanitize,
  stripLeadingTitleLine,
  escHtml,
  escAttr,
} from "./doc-export-render.js";

const IS_TAURI = typeof window !== "undefined" && window.__TAURI_INTERNALS__;

const CITE_RE = /\[@([A-Za-z0-9_:.+-]+)\](?:\([^)\n]*\))?/;

export async function openDocExportModal(state) {
  if (!state.editor) return;

  // The current doc text — also doubles as the "is there anything to
  // export?" signal. An empty doc still exports fine, but it lets us
  // skip citation detection when there are no cites.
  //
  // `source` still has a project's document separators in it: a `---%`
  // comments out the rest of its own document, and the PDF and Markdown
  // passes that apply it need to see where that ends.
  const source = state.editor.getContent();
  let content = source;
  if (state.currentProjectId) {
    content = content.replace(/\n---ennous-separator---\n/g, "\n\n");
  }
  const name = deriveDocName(state, content);

  const hasZotero = !!(state.settings?.zoteroUserId && state.settings?.zoteroApiKey);
  const hasCitations = CITE_RE.test(content);
  // Citation toggles only matter when Zotero is set up *and* the doc
  // actually cites something — same precondition the PDF cite row uses.
  const showCiteControls = hasZotero && hasCitations;

  const styles = await fetchStyles();
  const citationStyles = await fetchCitationStyles();

  // Loaded lazily the first time a citation-aware format needs them, then
  // reused for previews and the final export.
  let referencesCache = null;
  async function getReferences() {
    if (referencesCache) return referencesCache;
    referencesCache = await loadReferences().catch(() => []);
    return referencesCache;
  }

  const choices = {
    filename: name,
    format: "pdf",
    style: styles[0]?.id || "formal",
    lineSpacing: 1.5,
    // Header-size slider (PDF). Scales every heading level by the same
    // factor so they keep their relationship while shifting relative to
    // the body text. 1.0 = the style's design sizes.
    headerScale: 1.0,
    // Extra room above every heading, in em. 0 = whatever spacing the
    // chosen document style designed for itself.
    headingSpace: 0,
    // Whether to append a bibliography section. Inline citations are
    // formatted regardless (see renderPdfBytes / the Rust side).
    includeBibliography: showCiteControls,
    citationStyle: citationStyles[0]?.id || "numbered",
    // Citation knobs for the text-shaped formats (Markdown / RTF /
    // Google Doc). Independent of the PDF's always-on inline formatting.
    renderCitations: showCiteControls,
    includeBibliographyText: showCiteControls,
    stripComments: true,
    stripFlags: true,
    includeTabs: true,
    numberHeadings: false,
    pageNumbers: true,
    // The opening heading is the document's name, which the export's
    // filename already carries, so it is left off unless asked for.
    showTitle: false,
    // In Markdown that heading is part of the text, and what Ennous names
    // the file by if it comes back in, so there it stays unless unticked.
    showTitleMd: true,
  };

  const form = (label, control, formats, id) => row({ label, control, for: id, className: "is-form", attrs: { "data-in": formats } });
  // `leaves` marks a choice that takes something out: its switch is on
  // when the thing stays in.
  const include = (label, key, formats, { leaves = false, help, cite = false } = {}) => (cite && !showCiteControls ? "" : row({
    label, help, for: `export-${key}`, attrs: { "data-in": formats },
    control: switchBox(`export-${key}`, leaves ? !choices[key] : choices[key], { "data-choice": key, "data-leaves": leaves }),
  }));
  const names = (list) => list.map((s) => [s.id, escHtml(s.name)]);

  const dialog = openDialog({
    title: `Export “${name}”`,
    className: "doc-export",
    width: 820,
    onClose: () => { clearTimeout(previewTimer); previewToken++; },
    body: `
      <div class="doc-export-options">
        ${/* the share sheet has no field for the name; a save dialog does */ isIOS() ? row({ label: "Name", for: "export-name", className: "is-form", control: `<input class="ui-field" id="export-name" type="text" value="${escAttr(name)}" />` }) : ""}
        ${row({ label: "Format", className: "is-form", control: segmented({ options: [["md", "Markdown"], ["pdf", "PDF"], ["rtf", "RTF"]], value: choices.format, label: "Format" }) })}
        ${form("Style", select("export-style", names(styles), choices.style), "pdf", "export-style")}
        ${form("Line spacing", select("export-spacing", [["1", "1"], ["1.5", "1.5"], ["2", "2"]], "1.5"), "pdf", "export-spacing")}
        ${form("Heading size", slider({ id: "export-heading", min: 60, max: 180, step: 5, value: 100, text: "100%" }), "pdf", "export-heading")}
        ${form("Space above", slider({ id: "export-space", min: 0, max: 12, step: 1, value: 0, text: "Auto", attrs: { "aria-label": "Space above headings" } }), "pdf", "export-space")}
        <div class="ui-section" data-in="${showCiteControls ? "pdf md rtf" : "pdf md"}">
          <h3 class="ui-label">Include</h3>
          ${include("Title", "showTitle", "pdf", { help: "The opening heading." })}
          ${include("Title", "showTitleMd", "md", { help: "The opening heading." })}
          ${include("Tabs", "includeTabs", "pdf md")}
          ${include("Comments", "stripComments", "pdf md", { leaves: true })}
          ${include("Flags", "stripFlags", "pdf md", { leaves: true })}
          ${include("Heading numbers", "numberHeadings", "pdf")}
          ${include("Page numbers", "pageNumbers", "pdf")}
          ${include("Formatted citations", "renderCitations", "md rtf", { cite: true })}
          ${include("Bibliography", "includeBibliographyText", "md rtf", { cite: true })}
          ${include("Bibliography", "includeBibliography", "pdf", { cite: true })}
          ${showCiteControls ? row({ label: "Style", for: "export-cites", className: "is-form is-sub", attrs: { "data-in": "pdf" }, control: select("export-cites", names(citationStyles), choices.citationStyle) }) : ""}
        </div>
      </div>
      <div class="doc-export-preview" aria-label="Preview"></div>`,
    buttons: [
      { id: "desk", label: "Save to desk", run: saveToDesk },
      { id: "ok", label: "Export", kind: "primary", run: runExport },
    ],
  });
  const { el } = dialog;
  const $ = (id) => el.querySelector(`#export-${id}`);
  const previewEl = el.querySelector(".doc-export-preview");
  // Cache of the most recently rendered PDF so Export can reuse the bytes
  // the preview already produced instead of rendering twice.
  let lastRender = { key: null, bytes: null };
  let previewToken = 0;
  let previewTimer = null;

  function applyVisibility() {
    for (const r of el.querySelectorAll("[data-in]")) r.hidden = !r.dataset.in.split(" ").includes(choices.format);
    if ($("cites") && !choices.includeBibliography) $("cites").closest(".ui-row").hidden = true;
    dialog.button("desk").hidden = choices.format !== "pdf";
  }
  // Anything that changes the *rendered* output re-runs the preview. The
  // name doesn't, so its field skips this. A drag fires continuously; the
  // preview waits (350 ms), so a quick one only renders once it settles.
  function markChanged() {
    applyVisibility();
    schedulePreview();
  }

  $("name")?.addEventListener("input", (e) => { choices.filename = e.target.value; });
  el.querySelector(".ui-segmented").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    choices.format = b.dataset.value;
    for (const x of b.parentElement.children) x.setAttribute("aria-pressed", String(x === b));
    markChanged();
  });
  $("style").addEventListener("change", () => {
    choices.style = $("style").value;
    // A style designed around a spacing (Draft: double) switches the
    // menu to it; the user can still change it afterwards.
    const hint = styles.find((st) => st.id === choices.style)?.lineSpacing;
    if (Number.isFinite(hint)) {
      choices.lineSpacing = hint;
      $("spacing").value = String(hint);
    }
    markChanged();
  });
  $("spacing").addEventListener("change", () => { choices.lineSpacing = parseFloat($("spacing").value) || 1.5; markChanged(); });
  $("heading").addEventListener("input", (e) => {
    choices.headerScale = +e.target.value / 100;
    e.target.nextElementSibling.textContent = `${e.target.value}%`;
    markChanged();
  });
  // Quarter-em steps up to 3em, so the slider's integer positions map
  // to round typographic values rather than arbitrary decimals.
  $("space").addEventListener("input", (e) => {
    const em = +e.target.value * 0.25;
    choices.headingSpace = em;
    // 0 isn't "no margin" — it leaves the style's own spacing alone.
    e.target.nextElementSibling.textContent = em === 0 ? "Auto" : `${em}em`;
    markChanged();
  });
  $("cites")?.addEventListener("change", (e) => { choices.citationStyle = e.target.value; markChanged(); });
  el.addEventListener("change", (e) => {
    const { choice, leaves } = e.target.dataset;
    if (!choice) return;
    choices[choice] = leaves === undefined ? e.target.checked : !e.target.checked;
    markChanged();
  });

  applyVisibility();
  // Kick off the first preview now that the layout has a measurable width.
  requestAnimationFrame(() => { void renderPreview(); });

  // Identity of the current render-relevant choice set. When it's
  // unchanged we can reuse the cached PDF bytes on Export.
  function renderKey() {
    return JSON.stringify({
      format: choices.format,
      style: choices.style,
      lineSpacing: choices.lineSpacing,
      headerScale: choices.headerScale,
      headingSpace: choices.headingSpace,
      includeBibliography: choices.includeBibliography,
      citationStyle: choices.citationStyle,
      stripComments: choices.stripComments,
      stripFlags: choices.stripFlags,
      includeTabs: choices.includeTabs,
      numberHeadings: choices.numberHeadings,
      pageNumbers: choices.pageNumbers,
      showTitle: choices.showTitle,
    });
  }

  function schedulePreview() {
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(() => { void renderPreview(); }, 350);
  }

  async function renderPreview() {
    const token = ++previewToken;
    // Every non-PDF format is text-shaped: show the markdown that will be
    // written / converted, with citation processing already applied so
    // the preview reflects the Zotero toggles.
    if (choices.format !== "pdf") {
      previewEl.classList.add("is-text");
      const text = await processedTextContent();
      if (token !== previewToken) return;
      const pre = document.createElement("pre");
      pre.className = "doc-export-text";
      pre.textContent = text || "(empty document)";
      previewEl.replaceChildren(pre);
      return;
    }
    previewEl.classList.remove("is-text");
    if (!IS_TAURI) {
      setPreviewMessage("PDF preview is available in the desktop / iOS app.");
      return;
    }
    setPreviewMessage("Rendering…");
    try {
      let bytes;
      const key = renderKey();
      if (lastRender.key === key && lastRender.bytes) {
        bytes = lastRender.bytes;
      } else {
        bytes = await renderPdfBytes(state, source, choices, name);
        lastRender = { key, bytes };
      }
      if (token !== previewToken) return; // a newer render superseded us
      await paintPdfPreview(previewEl, bytes);
    } catch (err) {
      console.error("PDF preview failed:", err);
      if (token === previewToken) setPreviewMessage("Preview failed to render.");
    }
  }

  function setPreviewMessage(text) {
    previewEl.replaceChildren(Object.assign(document.createElement("p"), { className: "ui-help", textContent: text }));
  }

  // The Markdown export's body: what the Content toggles leave.
  function filteredMarkdown() {
    const body = dropProjectSeparators(filterMarkdown(source, choices));
    return choices.showTitleMd ? body : stripLeadingTitleLine(body, name);
  }

  // The markdown that the text-shaped formats (Markdown / RTF / Google
  // Doc) start from — citation processing applied per the Zotero toggles.
  // Filtering comes first, so a work cited only in a comment that was
  // left out stays out of the bibliography too.
  async function processedTextContent() {
    const body = choices.format === "md" ? filteredMarkdown() : content;
    if (!showCiteControls) return body;
    const refs = await getReferences();
    return applyCitations(body, refs, {
      renderCitations: choices.renderCitations,
      includeBibliography: choices.includeBibliographyText,
    });
  }

  const baseName = (ext) => (sanitize(choices.filename) || name).replace(new RegExp(`\\.${ext}$`, "i"), "") || name;

  /** False when the save was called off, which keeps the dialog. */
  async function runExport(say) {
    if (choices.format === "md") {
      // Defer to the established markdown path so iOS share-sheet
      // handling and folder-with-images export stays in one place. The
      // processed body is handed over so the Include switches apply, and
      // the name with it: the body may no longer open with the title a
      // name would be derived from.
      const processed = await processedTextContent();
      const as = baseName("md");
      dialog.close();
      await exportCurrentFile(state, { content: processed, name: as });
      return true;
    }
    say("Exporting…");
    if (choices.format === "rtf") {
      try {
        const rtf = markdownToRtf(await processedTextContent());
        return await deliverText(`${baseName("rtf")}.rtf`, rtf, "rtf", "application/rtf");
      } catch (err) {
        if (!isAbort(err)) throw err;
        return true;
      }
    }
    return deliver(await pdfBytes(say), `${baseName("pdf")}.pdf`);
  }

  /** Render (or reuse) the PDF bytes for the current choices. Shared by
   *  Export and Save to Desk so switching between them never re-renders
   *  output the preview already produced. */
  async function pdfBytes(say) {
    const key = renderKey();
    if (lastRender.key === key && lastRender.bytes) return lastRender.bytes;
    say("Rendering…");
    const bytes = await renderPdfBytes(state, source, choices, name);
    lastRender = { key, bytes };
    return bytes;
  }

  /** Land the rendered PDF in the desk's PDFs folder instead of on disk
   *  — the export half of the read-and-mark-up loop, which otherwise
   *  needs a round trip through the file system and a re-import. */
  async function saveToDesk(say) {
    const bytes = await pdfBytes(say);
    say("Saving…");
    const { savePdfBytesToDesk } = await import("../pdf/save-pdf-to-desk.js");
    await savePdfBytesToDesk(state, bytes, sanitize(choices.filename) || name);
  }
}
