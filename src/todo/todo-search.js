/**
 * The To-do list's file picker: the File field of an open to-do, or of
 * the composer. A popover with a search field over a list — None, New
 * document, then files. Empty, it lists the files on the to-do's desk;
 * typed in, it finds files on every desk, the desk in front's first.
 * ↑ / ↓ and Enter, or a click, pick; Escape or a press outside closes it.
 */
import { escHtml, leafIcon } from "../sidebar/files-panel-shared.js";
import { allDeskLeaves } from "../state/cross-desk.js";
import { openPopover } from "../ui/popover.js";

const MAX_ROWS = 40;

/** Files a to-do can link to: anything that opens by its fileId. A PDF
 *  opens through its own path and a project is addressed by its node id,
 *  so neither would open from the link. */
const linkable = (f) => f.fileId && f.type !== "pdf" && f.type !== "project";

/** Every word of the query must be in the file's name or its desk's. */
function fileResults(state, query, deskId) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const near = deskId || state.settings?.activeDeskId;
  return allDeskLeaves(state).filter((f) => {
    if (!linkable(f)) return false;
    if (!words.length) return f.deskId === near;
    const text = `${f.name} ${f.deskName}`.toLowerCase();
    return words.every((w) => text.includes(w));
  }).slice(0, MAX_ROWS).map((f) => ({ kind: "file", ...f }));
}

/**
 * @param {object} state
 * @param {HTMLElement} anchor  The File field.
 * @param {object} o
 * @param {string|null} o.deskId   Whose files an empty search lists.
 * @param {string|null} o.fileId   The file linked now.
 * @param {boolean} [o.canCreate]  Offer "New document".
 * @param {(pick: object) => void} o.onPick  `{ kind: "none" }`,
 *   `{ kind: "new" }`, or `{ kind: "file", …leaf }`.
 * @param {() => void} [o.onClose]  Once it is gone, picked or not.
 * @returns {{ close(): void } | null}  Null when the press closed it.
 */
export function openFilePicker(state, anchor, { deskId, fileId, canCreate = false, onPick, onClose }) {
  const box = document.createElement("div");
  box.innerHTML = `<input class="ui-field" type="search" placeholder="Find a file" spellcheck="false" autocomplete="off" aria-label="Find a file" />
    <div class="ui-list" role="listbox" aria-label="Files"></div>`;
  const input = box.querySelector("input");
  const list = box.querySelector(".ui-list");
  const popover = openPopover(anchor, box, { align: "start", label: "File", className: "todo-file-picker", onClose });
  if (!popover) return null;

  let rows = [];
  let at = 0;
  const draw = () => {
    const query = input.value.trim();
    const files = fileResults(state, query, deskId);
    rows = query ? files : [{ kind: "none", name: "None" }, ...(canCreate ? [{ kind: "new", name: "New document" }] : []), ...files];
    list.innerHTML = rows.map((r) =>
      `<button type="button" role="option" tabindex="-1">${r.kind === "file" ? leafIcon(r) : ""}<span class="todo-file-name">${escHtml(r.name)}</span>${
        query ? `<span class="ui-help">${escHtml(r.deskName || "")}</span>` : ""}</button>`).join("") || `<p class="ui-help">No files found</p>`;
    mark(query ? 0 : Math.max(0, rows.findIndex((r) => (r.fileId || null) === (fileId || null) && r.kind !== "new")));
    popover.place();
  };
  const mark = (i) => {
    at = Math.max(0, Math.min(rows.length - 1, i));
    [...list.children].forEach((b, k) => b.setAttribute("aria-current", String(k === at)));
    list.children[at]?.scrollIntoView({ block: "nearest" });
  };
  const choose = (i) => {
    const r = rows[i];
    if (!r) return;
    popover.close();
    onPick(r);
  };

  input.addEventListener("input", draw);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); mark(at + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); mark(at - 1); }
    else if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); choose(at); }
  });
  list.addEventListener("click", (e) => {
    const b = e.target instanceof Element ? e.target.closest("button") : null;
    if (b) choose([...list.children].indexOf(b));
  });
  draw();
  input.focus();
  return popover;
}
