/**
 * Dialogs: a title, what it is about, and buttons at the foot, over a
 * dimmed page. `openDialog` is the shell; `showConfirmModal`,
 * `showChoiceModal`, `showPromptModal` and `showNotice` are the questions
 * asked everywhere. Use these rather than window.confirm / alert: the
 * system's don't reliably block in the Tauri webview, and look like
 * something else's.
 *
 * Escape, Cancel and a press on the dimmed page all cancel. Return takes
 * the main button — unless it destroys something, which then has a letter
 * (dialog-keys.js, which also shows the keys while ⌘ is held).
 */
import { button, escAttr as esc, installSliderFill, row } from "./controls.js";
import { DESTROYS, installDialogKeys } from "./dialog-keys.js";

const open = [];

/** Is one up? For keys and gestures belonging to what is behind it. */
export const isDialogOpen = () => open.length > 0;

/**
 * `body` is HTML or an element; `buttons` are the foot's, left to right
 * after Cancel: `{ id, label, kind: "primary" | "danger" | …, start, disabled,
 * run }`, `start` putting one at the left. `run()` returning false keeps the
 * dialog open; so does a promise of false. `cancelLabel` null leaves
 * Cancel out.
 *
 * It takes the place of any dialog already open, cancelling it, unless
 * `over`: a question about the one beneath. `light` dims the page only
 * just, for settings that preview on it. `onClose` runs however it goes.
 * The dialog's `hold(true)` keeps it up, buttons off, while something runs.
 */
export function openDialog({
  title, body = "", buttons = [], cancelLabel = "Cancel", className = "", width, over = false, light = false, zIndex, onCancel, onClose,
}) {
  installDialogKeys();
  if (!over) for (const d of [...open]) d.cancel();

  const backdrop = document.createElement("div");
  backdrop.className = `ui ui-modal${light ? " is-light" : ""}`;
  if (zIndex) backdrop.style.zIndex = zIndex;
  const el = document.createElement("div");
  el.className = `ui-dialog${className ? ` ${className}` : ""}`;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", title);
  if (width) el.style.setProperty("--ui-dialog-width", `${width}px`);
  const foot = (b) => button(esc(b.label), { kind: `${b.kind || ""}${b.start ? " is-start" : ""}`, attrs: { "data-run": b.id, disabled: !!b.disabled } });
  el.innerHTML = `<h2 class="ui-title">${esc(title)}</h2><div class="ui-dialog-body"></div>
    <div class="ui-dialog-foot">${buttons.filter((b) => b.start).map(foot).join("")}${
      cancelLabel == null ? "" : button(esc(cancelLabel), { attrs: { "data-cancel": true } })}${buttons.filter((b) => !b.start).map(foot).join("")}</div>`;
  const holder = el.querySelector(".ui-dialog-body");
  if (typeof body === "string") holder.innerHTML = body;
  else holder.append(body);
  if (!holder.childNodes.length) holder.remove();
  backdrop.append(el);
  installSliderFill(el);
  document.body.append(backdrop);

  function close() {
    const at = open.indexOf(dialog);
    if (at < 0) return false;
    open.splice(at, 1);
    backdrop.remove();
    onClose?.();
    return true;
  }
  let held = false;
  const hold = (on) => {
    held = on;
    for (const b of el.querySelectorAll(".ui-dialog-foot button")) b.disabled = on;
  };
  const cancel = () => { if (!held && close()) onCancel?.(); };
  const buttonFor = (id) => el.querySelector(`[data-run="${id}"]`);

  el.addEventListener("click", async (e) => {
    const b = e.target.closest(".ui-dialog-foot button");
    if (!b) return;
    if ("cancel" in b.dataset) { cancel(); return; }
    const { run } = buttons.find((x) => x.id === b.dataset.run);
    const result = run?.(b);
    if (result === false) return;
    // Closed before a slow one finishes unless it says it may fail.
    if (typeof result?.then === "function" && (await result) === false) return;
    close();
  });
  // Both ends of the press: neither the click that opened it nor a
  // selection dragged out of a field puts it away.
  let pressed = false;
  backdrop.addEventListener("pointerdown", (e) => { pressed = e.target === backdrop; });
  backdrop.addEventListener("click", (e) => { if (pressed && e.target === backdrop) cancel(); });

  const dialog = { el, backdrop, close, cancel, hold, button: buttonFor };
  open.push(dialog);
  return dialog;
}

const text = (message) => (message ? `<p class="ui-dialog-text">${esc(message)}</p>` : "");

/** Ask before doing something. `danger` is worked out from the button's
 *  label (Delete, Replace…) unless given. */
export function showConfirmModal({ title, message, confirmLabel = "Confirm", danger = DESTROYS.test(confirmLabel), onConfirm, onCancel, zIndex }) {
  const d = openDialog({
    title, body: text(message), over: true, zIndex, onCancel,
    buttons: [{ id: "ok", label: confirmLabel, kind: danger ? "primary danger" : "primary", run: () => { d.close(); onConfirm?.(); } }],
  });
}

/** The same, awaited: true to go ahead. */
export const askConfirm = (options) => new Promise((resolve) => {
  showConfirmModal({ ...options, onConfirm: () => resolve(true), onCancel: () => resolve(false) });
});

export function showDeleteConfirmModal(title, message, onConfirm) {
  showConfirmModal({ title, message, confirmLabel: "Delete", onConfirm });
}

/** Something to be told, and nothing to decide. Resolves when it is read. */
export const showNotice = (title, message = "") => new Promise((resolve) => {
  openDialog({ title, body: text(message), over: true, cancelLabel: null, onCancel: resolve, buttons: [{ id: "ok", label: "OK", kind: "primary", run: () => resolve() }] });
});

/** What went wrong, for a notice's message. */
export const errorText = (e) => String(e?.message || e || "");

/** Pick one of a few, each a label over a line about it: `options` is
 *  `[{ id, label, detail }]`, and `onPick` gets the chosen id. */
export function showChoiceModal({ title, message = "", options = [], onPick, onCancel }) {
  const d = openDialog({
    title, onCancel,
    body: `${text(message)}<div class="ui-choices">${options.map((o) => `
      <button type="button" class="ui-choice" data-choice="${esc(o.id)}"><span class="ui-choice-label">${esc(o.label)}</span>${
        o.detail ? `<span class="ui-help">${esc(o.detail)}</span>` : ""}</button>`).join("")}</div>`,
  });
  d.el.addEventListener("click", (e) => {
    const choice = e.target.closest(".ui-choice");
    if (!choice) return;
    // Gone before handing off: the branch picked usually opens its own.
    d.close();
    onPick?.(choice.dataset.choice);
  });
  d.el.querySelector(".ui-choice")?.focus();
}

/** A dialog with a name to type, and whatever `rows` come under it. The
 *  main button waits for a name; Return in the field takes it. Resolves
 *  through `onConfirm(name, el)`. */
export function openNameDialog({ title, label = "Name", note = "", placeholder = "", initialValue = "", confirmLabel = "Create", rows = "", onConfirm, ...rest }) {
  const d = openDialog({
    ...rest, title,
    body: `${text(note)}${row({ label: esc(label), control: `<input class="ui-field" id="ui-dialog-name" type="text" autocomplete="off" spellcheck="false" value="${esc(initialValue)}" placeholder="${esc(placeholder)}" />`, for: "ui-dialog-name", className: "is-form" })}${rows}`,
    buttons: [{ id: "ok", label: confirmLabel, kind: "primary", run: () => {
      const name = input.value.trim();
      d.close();
      onConfirm(name, d.el);
    } }],
  });
  const input = d.el.querySelector("#ui-dialog-name");
  const sync = () => { d.button("ok").disabled = !input.value.trim(); };
  input.addEventListener("input", sync);
  sync();
  // Inside the gesture that opened it, so iOS raises the keyboard; the
  // suggested name is ready to be typed over.
  input.focus();
  input.select();
  return d;
}

/** Ask for a name: `onConfirm(name)`, trimmed and never empty. */
export function showPromptModal({ label, onConfirm, ...options }) {
  openNameDialog({ ...options, label: label || "Name", onConfirm: (name) => onConfirm(name) });
}
