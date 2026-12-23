/**
 * Lightweight heading Overview for doc columns inside a stack.
 * Mirrors the notebook shelf / PDF annotation shelf pattern —
 * a right-side panel within the column content area, toggled
 * via Cmd+Shift+\.
 */
import { EditorView } from "@codemirror/view";
import { ICON_CLOSE, iconButton } from "../ui/icons.js";

const HEADING_RE = /^(#{1,6})\s+(.+)$/;

function createStackDocOverview(contentEl, editorView) {
  const panel = document.createElement("div");
  panel.className = "stack-doc-overview overview-container ui";
  panel.innerHTML = `<div class="overview-head"><h2 class="ui-label">Overview</h2>${iconButton(ICON_CLOSE, "Close Overview")}</div>
    <div class="overview-content"></div>`;
  panel.querySelector("button").addEventListener("click", () => {
    panel._cleanup?.();
    panel.remove();
  });
  const list = panel.querySelector(".overview-content");

  let lastSig = null;
  function render() {
    if (!editorView?.state) return;
    const doc = editorView.state.doc;
    // Collect headings first and fingerprint them. The Overview polls every
    // 3 s; in the common case nothing changed, so skip the DOM teardown +
    // rebuild (and the per-row listener re-attach) unless the heading set
    // actually moved.
    const headings = [];
    for (let i = 1; i <= doc.lines; i++) {
      const line = doc.line(i);
      const m = line.text.match(HEADING_RE);
      if (!m) continue;
      headings.push({ level: m[1].length, text: m[2].trim(), offset: line.from });
    }
    const sig = headings.map((h) => `${h.level}:${h.offset}:${h.text}`).join("\n");
    if (sig === lastSig) return;
    lastSig = sig;

    list.innerHTML = "";
    for (const h of headings) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "overview-row overview-heading";
      row.dataset.level = String(h.level);
      row.style.paddingLeft = `${8 + (h.level - 1) * 12}px`;
      row.textContent = h.text;
      const offset = h.offset;
      row.addEventListener("click", () => {
        const safe = Math.max(0, Math.min(offset, editorView.state.doc.length));
        editorView.dispatch({
          selection: { anchor: safe },
          effects: EditorView.scrollIntoView(safe, { y: "start", yMargin: 80 }),
        });
        editorView.focus();
      });
      list.appendChild(row);
    }
    if (!headings.length) list.innerHTML = `<p class="ui-help stack-doc-overview-empty">No headings</p>`;
  }

  render();
  const interval = setInterval(render, 3000);
  panel._cleanup = () => clearInterval(interval);

  contentEl.appendChild(panel);
  return panel;
}

export function toggleStackDocOverview(contentEl, editorView) {
  const existing = contentEl.querySelector(".stack-doc-overview");
  if (existing) {
    if (existing._cleanup) existing._cleanup();
    existing.remove();
  } else {
    createStackDocOverview(contentEl, editorView);
  }
}
