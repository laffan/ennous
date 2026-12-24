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
import { button, escAttr as esc, installNumberFields, installSliderFill, row } from "./controls.js";
import { chevronSvg } from "./chevron.js";
import { DESTROYS, installDialogKeys } from "./dialog-keys.js";

const open = [];

/** Is one up? For keys and gestures belonging to what is behind it. */
export const isDialogOpen = () => open.length > 0;

/**
 * `body` is HTML or an element; `head` HTML beside the title, `foot` HTML
 * at the left of the buttons. `buttons`
 * are the foot's, left to right after Cancel: `{ id, label, kind: "primary"
 * | "danger" | …, start, disabled, run }`, `start` putting one at the left.
 * `cancelLabel` null leaves Cancel out.
 *
 * `run(say)` returning false keeps the dialog open. When it returns a
 * promise the dialog stays, its buttons off, until that settles: `say(text)`
 * puts what is happening on the button, and an error is shown in the
 * dialog, which stays open to try again.
 *
 * It takes the place of any dialog already open, cancelling it, unless
 * `over`: a question about the one beneath. `light` dims the page only
 * just, for settings that preview on it. `tall` keeps it one height, its
 * body a `.ui-panes` whose columns scroll. `hold` is for something under
 * way: only `close()` ends it. `onClose` runs however it goes.
 */
export function openDialog({
  title, head = "", body = "", foot = "", buttons = [], cancelLabel = "Cancel", className = "", width, tall = false, over = false, light = false, hold = false, zIndex, onCancel, onClose,
}) {
  installDialogKeys();
  if (!over) for (const d of [...open]) d.cancel();
  const before = document.activeElement;

  const backdrop = document.createElement("div");
  backdrop.className = `ui ui-modal${light ? " is-light" : ""}`;
  if (zIndex) backdrop.style.zIndex = zIndex;
  const el = document.createElement("div");
  el.className = `ui-dialog${tall ? " is-tall" : ""}${className ? ` ${className}` : ""}`;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", title);
  if (width) el.style.setProperty("--ui-dialog-width", `${width}px`);
  const footButton = (b) => button(esc(b.label), { kind: `${b.kind || ""}${b.start ? " is-start" : ""}`, attrs: { "data-run": b.id, disabled: !!b.disabled } });
  el.innerHTML = `<div class="ui-dialog-head"><h2 class="ui-title">${esc(title)}</h2>${head}</div><div class="ui-dialog-body"></div>
    <p class="ui-dialog-error" role="alert" hidden></p>
    <div class="ui-dialog-foot">${foot ? `<div class="is-start">${foot}</div>` : ""}${buttons.filter((b) => b.start).map(footButton).join("")}${
      cancelLabel == null ? "" : button(esc(cancelLabel), { attrs: { "data-cancel": true } })}${buttons.filter((b) => !b.start).map(footButton).join("")}</div>`;
  const holder = el.querySelector(".ui-dialog-body");
  if (typeof body === "string") holder.innerHTML = body;
  else holder.append(body);
  if (!holder.childNodes.length) holder.remove();
  if (hold) el.querySelector(".ui-dialog-foot").remove();
  backdrop.append(el);
  installSliderFill(el);
  installNumberFields(el);
  document.body.append(backdrop);

  function close() {
    const at = open.indexOf(dialog);
    if (at < 0) return false;
    open.splice(at, 1);
    // Typing goes on where it was.
    const had = held || el.contains(document.activeElement);
    backdrop.remove();
    if (had && before?.isConnected && before !== document.body) before.focus({ preventScroll: true });
    onClose?.();
    return true;
  }
  let busy = false;
  let held = false; // focus was in here when the work began
  const cancel = () => { if (!hold && !busy && close()) onCancel?.(); };
  const buttonFor = (id) => el.querySelector(`[data-run="${id}"]`);
  const error = el.querySelector(".ui-dialog-error");

  async function work(b, promise, label) {
    const feet = [...el.querySelectorAll(".ui-dialog-foot button")];
    const were = feet.map((x) => x.disabled);
    const at = document.activeElement;
    held = el.contains(at);
    busy = true;
    // What is being done was settled by the press: nothing in the body can
    // change it, or turn a button back on, until this is over.
    holder.inert = true;
    error.hidden = true;
    for (const x of feet) x.disabled = true;
    let stay = false;
    try { stay = (await promise) === false; }
    catch (e) {
      console.error(`${title}:`, e);
      if (!open.includes(dialog)) { void showNotice(title, errorText(e)); return; }
      error.textContent = errorText(e) || "That didn't work.";
      error.hidden = false;
      stay = true;
    }
    busy = false;
    if (!stay) { close(); return; }
    holder.inert = false;
    feet.forEach((x, i) => { x.disabled = were[i]; });
    b.innerHTML = label;
    if (held) at.focus({ preventScroll: true });
    held = false;
  }

  el.addEventListener("click", (e) => {
    const b = e.target.closest(".ui-dialog-foot button");
    if (!b) return;
    if ("cancel" in b.dataset) { cancel(); return; }
    const label = b.innerHTML;
    const result = buttons.find((x) => x.id === b.dataset.run).run?.((label) => { b.textContent = label; });
    if (typeof result?.then === "function") void work(b, result, label);
    else if (result !== false) close();
  });
  // The app's shortcuts, and what fades while typing, never hear these.
  el.addEventListener("keydown", (e) => e.stopPropagation());
  // Both ends of the press: neither the click that opened it nor a
  // selection dragged out of a field puts it away.
  let pressed = false;
  backdrop.addEventListener("pointerdown", (e) => { pressed = e.target === backdrop; });
  backdrop.addEventListener("click", (e) => { if (pressed && e.target === backdrop) cancel(); });

  const dialog = { el, backdrop, close, cancel, button: buttonFor };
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

/** A decision between a few paths, each option the action itself
 *  (style-guide/README.md, "Decision dialogs"). Clicking one takes it;
 *  nothing is picked first and the only button is Cancel.
 *
 *  `options` is `[{ id, label, facts, line, confirm }]`: `label` the
 *  action in a few words, then either `facts`, up to three
 *  `{ name, value, danger }` with the same names in every option, or one
 *  short `line`. A `danger` fact is one that can't be undone. `confirm:
 *  { title, message }` asks once more, over this dialog, on a red button
 *  named for the action; Cancel there comes back to the options.
 *  `help` is one line of advice under them, `cancelLabel` what Cancel
 *  does when it does more than close ("Decide later"). `onPick` gets the
 *  chosen id. Arrow keys move between options, Return takes one. */
export function showChoiceModal({ title, message = "", options = [], help = "", cancelLabel = "Cancel", onPick, onCancel }) {
  const body = (o) => (o.facts?.length
    ? `<dl class="ui-choice-facts">${o.facts.map((f) => `<dt>${esc(f.name)}</dt><dd${f.danger ? ' class="is-danger"' : ""}>${esc(f.value)}</dd>`).join("")}</dl>`
    : o.line ? `<span class="ui-help">${esc(o.line)}</span>` : "");
  const d = openDialog({
    title, onCancel, cancelLabel,
    body: `${text(message)}<div class="ui-choices">${options.map((o) => `
      <button type="button" class="ui-choice" data-choice="${esc(o.id)}"><span class="ui-choice-label">${esc(o.label)}</span>${body(o)}${chevronSvg("right")}</button>`).join("")}</div>${
      help ? `<p class="ui-help ui-choices-help">${esc(help)}</p>` : ""}`,
  });
  const buttons = () => [...d.el.querySelectorAll(".ui-choice")];
  const take = (id) => {
    // Gone before handing off: the branch picked usually opens its own.
    d.close();
    onPick?.(id);
  };
  d.el.addEventListener("click", (e) => {
    const choice = e.target.closest(".ui-choice");
    if (!choice) return;
    const o = options.find((x) => String(x.id) === choice.dataset.choice);
    if (!o?.confirm) { take(choice.dataset.choice); return; }
    showConfirmModal({
      title: o.confirm.title, message: o.confirm.message, confirmLabel: o.label, danger: true,
      onConfirm: () => take(choice.dataset.choice),
      onCancel: () => choice.focus(),
    });
  });
  d.el.querySelector(".ui-choices")?.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const all = buttons();
    const at = all.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].focus();
  });
  buttons()[0]?.focus();
}

/** A dialog with a name to type, and whatever `rows` come under it. The
 *  main button waits for a name; Return in the field takes it.
 *  `onConfirm(name, el)` runs once it has gone — or, given a `working`
 *  label, while it stays up until that is done. `ready()` is what else
 *  the button waits for; call the dialog's `sync()` when that changes. */
export function openNameDialog({ title, label = "Name", note = "", placeholder = "", initialValue = "", confirmLabel = "Create", working = "", rows = "", ready = () => true, onConfirm, ...rest }) {
  const d = openDialog({
    ...rest, title,
    body: `${text(note)}${row({ label: esc(label), control: `<input class="ui-field" id="ui-dialog-name" type="text" autocomplete="off" spellcheck="false" value="${esc(initialValue)}" placeholder="${esc(placeholder)}" />`, for: "ui-dialog-name", className: "is-form" })}${rows}`,
    buttons: [{ id: "ok", label: confirmLabel, kind: "primary", run: (say) => {
      const name = input.value.trim();
      if (working) { say(working); return onConfirm(name, d.el); }
      d.close();
      onConfirm(name, d.el);
    } }],
  });
  const input = d.el.querySelector("#ui-dialog-name");
  const sync = () => { d.button("ok").disabled = !input.value.trim() || !ready(); };
  input.addEventListener("input", sync);
  sync();
  // Inside the gesture that opened it, so iOS raises the keyboard; the
  // suggested name is ready to be typed over.
  input.focus();
  input.select();
  return { ...d, sync };
}

/** Ask for a name: `onConfirm(name)`, trimmed and never empty. */
export function showPromptModal({ label, onConfirm, ...options }) {
  openNameDialog({ ...options, label: label || "Name", onConfirm: (name) => onConfirm(name) });
}
