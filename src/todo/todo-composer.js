/**
 * The To-do list's composer — the new to-do at the top of the list. One
 * line, until you click it or type in it; then it is laid out as an open
 * to-do is, with notes (markdown, todo-notes.js), its desk and its file.
 *
 * The file picker (todo-search.js) finds files on any desk. Picking one
 * moves the to-do to the file's desk; picking another desk (or
 * Unassigned) lets go of a file on a different one — a to-do and its
 * file are always on the same desk.
 *
 * Nothing is needed but something to keep: Enter in the title (or ⌘↩ in
 * the notes, or Add) adds the to-do — to the file's desk, else the one
 * picked, else the desk in front — once it has a title, a note or a
 * file. It then folds back to one line and keeps the keyboard, ready for
 * the next. Left empty, it folds when the keyboard goes elsewhere.
 */
import { button } from "../ui/controls.js";
import { addTodo } from "./todo-store.js";
import { openFilePicker } from "./todo-search.js";
import { mountNotes } from "./todo-notes.js";
import { PLUS, deskChoices, deskSelectHtml, fieldHtml, fileButtonHtml } from "./todo-item-html.js";

/**
 * Mount the composer into `host`.
 *
 * @param {object} state
 * @param {HTMLElement} host
 * @param {object} [opts]
 * @param {(todo: object) => void} [opts.onCreated]  After a to-do is added.
 * @returns {{ el, focus(): void, destroy(): void }}
 */
export function mountComposer(state, host, { onCreated = null } = {}) {
  const el = document.createElement("section");
  el.className = "todo-composer";
  el.setAttribute("aria-label", "New to-do");
  el.innerHTML = `<div class="todo-head">
      <span class="todo-status" aria-hidden="true">${PLUS}</span>
      <textarea class="todo-composer-title" rows="1" placeholder="New to-do" spellcheck="false" aria-label="New to-do"></textarea>
    </div>
    <div class="todo-composer-body" hidden>
      <div class="todo-composer-notes ui-field"></div>
      <div class="todo-composer-fields"></div>
      <div class="todo-composer-foot">${button("Cancel", { kind: "quiet", attrs: { "data-composer": "cancel" } })}${button("Add", { kind: "primary", attrs: { "data-composer": "add" } })}</div>
    </div>`;
  host.appendChild(el);

  const title = el.querySelector(".todo-composer-title");
  const body = el.querySelector(".todo-composer-body");
  const fields = el.querySelector(".todo-composer-fields");

  let file = null;    // the attached file: a picker leaf { fileId, type, name, deskId, deskName }
  let picked = false; // a desk (or Unassigned) picked from the menu…
  let deskId = null;  // …and which: a desk's id, or null for Unassigned
  let picker = null;

  /** Where the to-do goes: the file's desk, else the one picked (null
   *  for Unassigned), else the desk in front. */
  const targetDesk = () => {
    if (file) return file.deskId;
    if (picked) return deskId;
    return state.settings?.activeDeskId || deskChoices(state)[0]?.deskId || null;
  };

  const notes = mountNotes(el.querySelector(".todo-composer-notes"), {
    placeholder: "Notes",
    onSubmit: () => submit(),
  });

  function fit() {
    title.style.height = "auto";
    title.style.height = `${title.scrollHeight}px`;
  }

  function paint() {
    fields.innerHTML = fieldHtml("Desk", deskSelectHtml(state, targetDesk(), "todo-composer-desk"), "todo-composer-desk")
      + fieldHtml("File", fileButtonHtml(file));
  }

  const setOpen = (on) => { body.hidden = !on; };
  const isEmpty = () => !title.value.trim() && !notes.value().trim() && !file;

  function reset() {
    title.value = "";
    notes.setValue("");
    file = null;
    picked = false;
    deskId = null;
    fit();
    paint();
    setOpen(false);
  }

  /** Add the to-do, if there is anything to keep. */
  function submit() {
    if (isEmpty()) return;
    const n = notes.value();
    const todo = addTodo(state, targetDesk(), {
      title: title.value.replace(/\s+/g, " ").trim(),
      notes: n.trim() ? n : "",
      fileId: file?.fileId || null,
      fileType: file?.type || null,
    });
    reset();
    title.focus();
    onCreated?.(todo);
  }

  el.addEventListener("click", (e) => {
    const t = /** @type {Element} */ (e.target);
    const act = t.closest("[data-composer]")?.dataset.composer;
    if (act === "add") submit();
    else if (act === "cancel") reset();
    else if (t.closest('[data-act="file"]')) pickFile(t.closest('[data-act="file"]'));
    else if (body.hidden) { setOpen(true); title.focus(); }
  });

  // ── Title ──
  title.addEventListener("input", () => {
    if (title.value.includes("\n")) {
      const at = title.selectionStart;
      title.value = title.value.replace(/\n+/g, " ");
      title.setSelectionRange(at, at);
    }
    fit();
    if (title.value) setOpen(true);
  });
  title.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.altKey && !e.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === "Tab" && !e.shiftKey) setOpen(true); // and on into the notes
  });
  el.addEventListener("focusout", () => {
    setTimeout(() => { if (!picker && !el.contains(document.activeElement) && isEmpty()) setOpen(false); }, 0);
  });

  // ── Desk and file ──
  fields.addEventListener("change", ({ target }) => {
    picked = true;
    deskId = target.value || null;
    if (file && file.deskId !== deskId) file = null;
    paint();
    title.focus();
  });
  function pickFile(anchor) {
    picker = openFilePicker(state, anchor, {
      deskId: targetDesk(),
      fileId: file?.fileId || null,
      onPick: (r) => {
        file = r.kind === "file" ? r : null;
        paint();
        title.focus();
      },
      onClose: () => { picker = null; },
    });
  }

  // A desk renamed or removed, or the desk in front changing, shows in
  // the menu.
  const EVENTS = ["desks-changed", "active-desk-changed", "files-changed"];
  for (const ev of EVENTS) state.on(ev, paint);

  paint();
  return {
    el,
    focus() { title.focus({ preventScroll: true }); },
    destroy() {
      picker?.close();
      for (const ev of EVENTS) state.off(ev, paint);
      notes.destroy();
      el.remove();
    },
  };
}
