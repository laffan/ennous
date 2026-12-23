/**
 * Find panel — occupies the left sidebar, replacing the file list.
 *
 * Cmd+Shift+F mounts this panel via `state.emit("show-find-panel", …)`.
 * Current doc's matches list first, then the rest of the active desk under
 * filename + path headers. A twirl arrow reveals the replace input, whose
 * one button rewrites every match in every document listed below it —
 * after asking, since only the open document can be undone.
 *
 * Replace here is deliberately whole-desk only. A per-document replace
 * used to sit beside it (a second button, plus a "Global" checkbox that
 * scoped this one) and was the weaker half: it acted on one match at a
 * time and always against the main editor, so with a doc pane focused it
 * wrote to the wrong surface. Single-document replace now lives in the
 * ⌘F bar (`editor/quick-find.js`), which is already bound to the surface
 * the user is reading.
 *
 * Pure search / snippet logic lives in `find-panel-search.js`; tree
 * walking, content loading, and per-kind search adapters live in
 * `find-panel-sources.js`. This module owns the UI, event wiring, and
 * the replace dispatch.
 */

import { setFindHighlights, clearFindHighlights } from "../editor/find-decorations.js";
import { programmaticChange } from "../editor/base-extensions.js";
import { getCanvasInstance } from "../notebook/notebook-bridge.js";
import { buildRegex, escHtml, findMatchesIn } from "./find-panel-search.js";
import { typeIcons } from "./files-panel-shared.js";
import { showConfirmModal } from "../ui/dialog.js";
import { ICON_CHEVRON_DOWN, ICON_CHEVRON_UP, ICON_CLOSE, iconButton } from "../ui/icons.js";
import {
  collectSearchableFiles, loadContent, writeDocContent,
  searchDocFile, searchNotebookFile,
} from "./find-panel-sources.js";

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Module-level handles so the Cmd+G / Cmd+Shift+G shortcuts can drive
// the panel while it's open. Reset on close.
let panelHandles = null;

export function isFindPanelOpen() {
  return !!panelHandles;
}

export function findPanelGoNext() {
  if (panelHandles?.goNext) { panelHandles.goNext(); return true; }
  return false;
}

export function findPanelGoPrev() {
  if (panelHandles?.goPrev) { panelHandles.goPrev(); return true; }
  return false;
}

export function closeFindPanel() {
  if (panelHandles?.close) panelHandles.close();
}

/**
 * Mount the find panel into the given container (the sidebar body).
 * Returns a `{ destroy }` handle the caller (sidebar) can use to tear down.
 */
export function createFindPanel(container, state, onClose, opts = {}) {
  container.innerHTML = "";

  const root = document.createElement("div");
  root.className = "find-panel ui";
  root.setAttribute("role", "search");
  const desk = (state.settings?.desks || []).find((d) => d.id === state.settings?.activeDeskId);
  root.innerHTML = `
    <div class="find-panel-top">
      <div class="find-panel-head"><h2 class="ui-label">Find${desk?.name ? ` in ${escHtml(desk.name)}` : ""}</h2>${iconButton(ICON_CLOSE, "Close find", { attrs: "data-close" })}</div>
      <input type="text" class="ui-field find-panel-input" placeholder="Find" aria-label="Find across the desk" autocomplete="off" spellcheck="false">
      <div class="find-panel-options">
        <button class="ui-button quiet find-panel-twirl" type="button" aria-expanded="false">${ICON_CHEVRON_DOWN}Replace</button>
        <span class="ui-segmented" role="group" aria-label="Match">
          <button data-mode="case" type="button" title="Match case" aria-label="Match case" aria-pressed="false">Aa</button>
          <button data-mode="word" type="button" title="Whole word" aria-label="Whole word" aria-pressed="false">Ww</button>
          <button data-mode="regex" type="button" title="Regular expression" aria-label="Regular expression" aria-pressed="false">.*</button>
        </span>
      </div>
      <div class="find-panel-replace-wrap" hidden>
        <input type="text" class="ui-field find-panel-replace-input" placeholder="Replace with" aria-label="Replace with" autocomplete="off" spellcheck="false">
        <button class="ui-button find-panel-replace-all-btn" type="button" disabled>Replace</button>
      </div>
      <div class="find-panel-status">
        <span class="ui-help" role="status"></span>
        ${iconButton(ICON_CHEVRON_UP, "Previous match", { attrs: 'data-step="-1"' })}${iconButton(ICON_CHEVRON_DOWN, "Next match", { attrs: 'data-step="1"' })}
      </div>
    </div>
    <div class="find-panel-results"></div>
  `;
  container.appendChild(root);

  const closeBtn = root.querySelector("[data-close]");
  const twirlBtn = root.querySelector(".find-panel-twirl");
  const findInput = root.querySelector(".find-panel-input");
  const replaceRow = root.querySelector(".find-panel-replace-wrap");
  const replaceInput = root.querySelector(".find-panel-replace-input");
  const replaceAllBtn = root.querySelector(".find-panel-replace-all-btn");
  const statusEl = root.querySelector(".find-panel-status .ui-help");
  const stepBtns = root.querySelectorAll("[data-step]");
  const resultsEl = root.querySelector(".find-panel-results");
  const toggleBtns = root.querySelectorAll("[data-mode]");

  let caseSensitive = false;
  let wholeWord = false;
  let useRegex = false;
  let replaceOpen = false;
  // `fileResults` is the ordered list of files with matches. The current
  // doc (if it has any) is always index 0 and gets a "Current document"
  // header; the rest get their filename. Each entry:
  //   { fileId, name, isCurrent, content, matches: [{from,to,line,snippet}] }
  let fileResults = [];
  // Flat index of [{fileIdx, matchIdx}] for keyboard navigation across the
  // entire result set (current doc first, then others).
  let flatMatches = [];
  let currentFlat = -1;
  let searchToken = 0;

  function searchOpts() {
    return { caseSensitive, wholeWord, useRegex };
  }

  async function runSearch() {
    const query = findInput.value;
    const token = ++searchToken;
    const preservedFold = new Map(fileResults.map(f => [f.fileId, !!f.collapsed]));
    fileResults = [];
    flatMatches = [];
    currentFlat = -1;

    if (!query) {
      statusEl.textContent = "";
      resultsEl.innerHTML = "";
      updateStatus();
      pushHighlightsToEditor();
      return;
    }

    const allFiles = collectSearchableFiles(state);
    const opts = searchOpts();
    const curDocId = state.currentFileId || null;
    const curNotebookId = state.currentNotebookFileId || null;
    const curId = curDocId || curNotebookId;

    // 1) Current doc / notebook first.
    const currentInfo = allFiles.find(f => f.fileId === curId);
    if (currentInfo) {
      const content = await loadContent(state, currentInfo.fileId);
      if (token !== searchToken) return;
      const fr = currentInfo.kind === "notebook"
        ? searchNotebookFile(currentInfo, query, content, true, opts)
        : searchDocFile(currentInfo, query, content, true, opts);
      if (fr) fileResults.push(fr);
    }

    // 2) Every other file in the active desk, in tree order.
    for (const info of allFiles) {
      if (info.fileId === curId) continue;
      if (token !== searchToken) return;
      const content = await loadContent(state, info.fileId);
      if (token !== searchToken) return;
      const fr = info.kind === "notebook"
        ? searchNotebookFile(info, query, content, false, opts)
        : searchDocFile(info, query, content, false, opts);
      if (fr) fileResults.push(fr);
    }

    // Restore per-file collapsed state where applicable.
    for (const fr of fileResults) {
      if (preservedFold.has(fr.fileId)) fr.collapsed = preservedFold.get(fr.fileId);
    }

    // Every match in order; stepping into a folded file unfolds it.
    for (let i = 0; i < fileResults.length; i++) {
      const f = fileResults[i];
      for (let j = 0; j < f.matches.length; j++) {
        flatMatches.push({ fileIdx: i, matchIdx: j });
      }
    }
    currentFlat = flatMatches.length > 0 ? 0 : -1;

    renderResults();
    updateStatus();
    pushHighlightsToEditor();
    scrollCurrentMatchInEditor();
  }

  /** What a replace would touch: documents only, never notebooks. */
  function replaceScope() {
    const docs = fileResults.filter((f) => f.kind !== "notebook");
    return { docs, matches: docs.reduce((n, f) => n + f.matches.length, 0) };
  }

  function updateStatus() {
    const total = flatMatches.length;
    const { docs, matches } = replaceScope();
    let text = "";
    if (total) text = `${currentFlat + 1} of ${total}, in ${count(fileResults.length, "file")}`;
    else if (findInput.value) text = isValidQuery() ? "No matches" : "Not a valid expression yet";
    statusEl.textContent = text;
    stepBtns.forEach((b) => { b.disabled = !total; });
    replaceAllBtn.disabled = !matches;
    replaceAllBtn.textContent = matches ? `Replace ${matches} in ${count(docs.length, "document")}` : "Replace";
  }

  function isValidQuery() {
    try { buildRegex(findInput.value, searchOpts()); return true; } catch (_) { return false; }
  }

  function renderResults() {
    const top = resultsEl.scrollTop;
    resultsEl.innerHTML = fileResults.map((fr, fi) => {
      const path = (fr.pathParts || []).join(" › ");
      const rows = fr.collapsed ? "" : fr.matches.map((m, mi) => {
        const s = m.snippet;
        return `<button type="button" class="find-match" data-file-idx="${fi}" data-match-idx="${mi}">${escHtml(s.leading + s.prefix)}<mark>${escHtml(s.matchText)}</mark>${escHtml(s.suffix + s.trailing)}</button>`;
      }).join("");
      return `<section class="find-section">
        <button type="button" class="find-section-header" data-file-idx="${fi}" aria-expanded="${!fr.collapsed}" title="${escHtml(fr.name)}">${ICON_CHEVRON_DOWN}${typeIcons[fr.kind] || typeIcons.document}<b>${escHtml(fr.name)}</b><span class="ui-help">${escHtml(path)}</span><span class="find-section-count">${fr.matches.length}</span></button>
        ${rows}</section>`;
    }).join("");
    resultsEl.scrollTop = top;
    highlightActiveResult();
  }

  resultsEl.addEventListener("click", ({ target }) => {
    const header = target.closest(".find-section-header");
    if (header) {
      const fr = fileResults[header.dataset.fileIdx];
      fr.collapsed = !fr.collapsed;
      renderResults();
      return;
    }
    const row = target.closest(".find-match");
    if (!row) return;
    const at = flatMatches.findIndex((x) => x.fileIdx === Number(row.dataset.fileIdx) && x.matchIdx === Number(row.dataset.matchIdx));
    if (at >= 0) jumpToFlat(at, true);
  });

  function highlightActiveResult() {
    resultsEl.querySelectorAll(".find-match[aria-current]").forEach(el => el.removeAttribute("aria-current"));
    if (currentFlat < 0) return;
    const { fileIdx, matchIdx } = flatMatches[currentFlat];
    const el = resultsEl.querySelector(`.find-match[data-file-idx="${fileIdx}"][data-match-idx="${matchIdx}"]`);
    if (el) {
      el.setAttribute("aria-current", "true");
      el.scrollIntoView({ block: "nearest" });
    }
  }

  /** Push highlights to the active editor — only meaningful when a
   *  document is open. Notebooks render via the canvas and don't use
   *  the editor's decoration pipeline. */
  function pushHighlightsToEditor() {
    const view = state.editor?.view;
    if (!view) return;
    const curId = state.currentFileId || null;
    const fr = curId ? fileResults.find(f => f.fileId === curId && f.kind === "document") : null;
    if (!fr) { clearFindHighlights(view); return; }
    let currentInFile = -1;
    if (currentFlat >= 0) {
      const cur = flatMatches[currentFlat];
      const idx = fileResults.findIndex(f => f.fileId === curId && f.kind === "document");
      if (cur.fileIdx === idx) currentInFile = cur.matchIdx;
    }
    setFindHighlights(view, fr.matches.map(m => ({ from: m.from, to: m.to })), currentInFile);
  }

  function scrollCurrentMatchInEditor() {
    if (currentFlat < 0) return;
    const { fileIdx, matchIdx } = flatMatches[currentFlat];
    const fr = fileResults[fileIdx];
    if (!fr || !currentTargetIsOpen(fr)) return;
    focusMatchInTarget(fr, fr.matches[matchIdx]);
  }

  // Set true while we're driving `state.openFile` ourselves so the
  // `file-opened` listener doesn't kick off a redundant whole-desk
  // re-search (which would also reset `currentFlat` to 0).
  let suppressNextFileOpened = false;

  function currentTargetIsOpen(target) {
    if (target.kind === "notebook") return target.fileId === state.currentNotebookFileId;
    return target.fileId === state.currentFileId;
  }

  async function openTarget(target) {
    if (target.kind === "notebook") {
      if (typeof state.openNotebook === "function") {
        await state.openNotebook(target.fileId);
      }
    } else {
      await state.openFile(target.fileId);
    }
  }

  function focusMatchInTarget(target, match) {
    if (target.kind === "notebook") {
      const ci = getCanvasInstance?.();
      if (ci && typeof ci.state?.focusShape === "function" && match.shapeId) {
        try { ci.state.focusShape(match.shapeId); } catch (_) {}
      }
      return;
    }
    const view = state.editor?.view;
    if (!view) return;
    view.dispatch({
      selection: { anchor: match.from, head: match.to },
      scrollIntoView: true,
      annotations: programmaticChange.of(true),
    });
  }

  async function waitForTargetReady(target, timeoutMs = 600) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (target.kind === "notebook") {
        const ci = getCanvasInstance?.();
        if (ci && ci.state && Array.isArray(ci.getShapes?.()) &&
            ci.getShapes().some(s => s.id === target.matches[0]?.shapeId)) {
          return;
        }
      } else {
        if (state.currentFileId === target.fileId && state.editor) return;
      }
      await new Promise(r => setTimeout(r, 30));
    }
  }

  async function jumpToFlat(flat, openIfNeeded) {
    if (flat < 0 || flat >= flatMatches.length) return;
    currentFlat = flat;
    const { fileIdx, matchIdx } = flatMatches[flat];
    const target = fileResults[fileIdx];
    const match = target.matches[matchIdx];
    if (target.collapsed) { target.collapsed = false; renderResults(); }
    if (openIfNeeded && !currentTargetIsOpen(target)) {
      suppressNextFileOpened = true;
      await openTarget(target);
      // Notebook mount + canvas hydration race the click — poll until the
      // target shape is reachable before trying to focus it.
      await waitForTargetReady(target);
      pushHighlightsToEditor();
      focusMatchInTarget(target, match);
      updateStatus();
      highlightActiveResult();
      suppressNextFileOpened = false;
    } else {
      pushHighlightsToEditor();
      focusMatchInTarget(target, match);
      updateStatus();
      highlightActiveResult();
    }
  }

  function goNext() {
    if (flatMatches.length === 0) return;
    jumpToFlat((currentFlat + 1) % flatMatches.length, true);
  }

  function goPrev() {
    if (flatMatches.length === 0) return;
    jumpToFlat((currentFlat - 1 + flatMatches.length) % flatMatches.length, true);
  }

  function applyToggleState() {
    toggleBtns.forEach(btn => {
      const m = btn.dataset.mode;
      const on = (m === "case" && caseSensitive) || (m === "word" && wholeWord) || (m === "regex" && useRegex);
      btn.setAttribute("aria-pressed", String(on));
    });
  }

  // Neither of these repaints the results any more: the only thing the
  // disclosure used to change about them was dimming the files a
  // current-document-only replace wouldn't touch, and there is no such
  // scope left to signal.
  function openReplace() {
    replaceOpen = true;
    replaceRow.hidden = false;
    twirlBtn.setAttribute("aria-expanded", "true");
    replaceInput.focus();
  }

  function closeReplace() {
    replaceOpen = false;
    replaceRow.hidden = true;
    twirlBtn.setAttribute("aria-expanded", "false");
  }

  // Desk-wide replace is all-or-nothing by design. Narrowing it to the
  // current document used to live here as a second button (and a
  // "Global" checkbox that scoped this one), but a single-document
  // replace belongs where the user is reading that document — it's now
  // the ⌘F bar's own replace row (`editor/quick-find.js`), which acts on
  // the focused surface. This button does exactly what it says.
  function askReplaceAll() {
    const { docs, matches } = replaceScope();
    if (!replaceOpen || !matches) return;
    const query = findInput.value;
    const replacement = replaceInput.value;
    const inNotebooks = flatMatches.length - matches;
    showConfirmModal({
      title: `Replace ${count(matches, "match", "matches")} in ${count(docs.length, "document")}?`,
      message: `“${query}” becomes ${replacement ? `“${replacement}”` : "nothing, so the matches are deleted"}. Only the open document can be undone with ⌘Z.${
        inNotebooks ? ` ${count(inNotebooks, "match", "matches")} in notebooks will not change.` : ""}`,
      confirmLabel: "Replace",
      onConfirm: () => doReplaceAll(replacement),
    });
  }

  async function doReplaceAll(replacement) {
    // Notebook replace would require editing shape text + re-serialising
    // the canvas — left out to keep replace logic local to docs.
    const scope = replaceScope().docs;
    const opts = searchOpts();
    const query = findInput.value;
    for (const fr of scope) {
      if (fr.isCurrent) {
        const view = state.editor?.view;
        if (!view) continue;
        const changes = findMatchesIn(view.state.doc.toString(), query, opts).map(m => ({ from: m.from, to: m.to, insert: replacement }));
        view.dispatch({ changes });
      } else {
        // Read again: the file may have changed since the search, and this
        // writes the whole of it.
        let buf = await loadContent(state, fr.fileId);
        const sorted = findMatchesIn(buf, query, opts);
        if (!sorted.length) continue;
        for (let i = sorted.length - 1; i >= 0; i--) {
          buf = buf.slice(0, sorted[i].from) + replacement + buf.slice(sorted[i].to);
        }
        await writeDocContent(state, fr.fileId, buf);
      }
    }
    await runSearch();
  }

  // --- Wiring --------------------------------------------------------
  closeBtn.addEventListener("click", () => doClose());
  twirlBtn.addEventListener("click", () => { replaceOpen ? closeReplace() : openReplace(); });

  let searchTimer = null;
  findInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 120);
  });
  findInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); doClose(); return; }
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) goPrev(); else goNext();
    }
  });
  replaceInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); doClose(); return; }
    if (e.key === "Enter") { e.preventDefault(); askReplaceAll(); }
  });

  toggleBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const m = btn.dataset.mode;
      if (m === "case") caseSensitive = !caseSensitive;
      else if (m === "word") wholeWord = !wholeWord;
      else if (m === "regex") useRegex = !useRegex;
      applyToggleState();
      runSearch();
    });
  });

  replaceAllBtn.addEventListener("click", () => askReplaceAll());
  stepBtns.forEach((b) => b.addEventListener("click", () => (b.dataset.step === "1" ? goNext() : goPrev())));

  function onFileOpened() {
    if (suppressNextFileOpened) return;
    // Re-anchor the "current document" block on the newly opened doc.
    if (findInput.value) runSearch();
  }
  state.on("file-opened", onFileOpened);

  function doClose() {
    state.off("file-opened", onFileOpened);
    const view = state.editor?.view;
    if (view) clearFindHighlights(view);
    panelHandles = null;
    if (typeof onClose === "function") onClose();
  }

  // Seed initial state.
  applyToggleState();
  const initial = opts.initialQuery || "";
  if (initial) findInput.value = initial;
  findInput.focus();
  if (initial) {
    findInput.select();
    runSearch();
  }

  panelHandles = {
    goNext, goPrev,
    close: doClose,
    focus: () => findInput.focus(),
    setQuery: (q) => { findInput.value = q; runSearch(); },
  };

  return { destroy: doClose };
}
