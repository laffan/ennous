/**
 * Keys for dialogs (ui/dialog.js).
 *
 * Hold ⌘ while one is open and every option shows its key:
 *
 *   - **↩** for the main button, when what it does can be undone.
 *   - **⌘ + a letter** for everything else, the first letter of its label
 *     (the next free one when two options share it). A main button that
 *     destroys something, like Delete, is never on ↩: it takes its letter,
 *     so a stray Return can't empty a Trash.
 *   - **esc** for Cancel.
 *
 * The keys work whether or not ⌘ is being held to show them. Listening
 * on the window in the capture phase puts this ahead of the editor, which
 * still has focus under a dialog that took none: what is typed then goes
 * nowhere rather than into the document behind.
 *
 * A field with `data-own-keys="Enter Escape"` keeps those for itself (a
 * name being edited in a list, a search that takes its first match), as
 * does a popover or colour picker opened from the dialog.
 */

/** The labels of what can't be undone. */
export const DESTROYS = /\b(delete|remove|discard|empty|erase|overwrite|permanently|replace|clear)\b/i;

const ABOVE = ".ui-popover, .ennous-colorpick";
let installed = false;

const topDialog = () => [...document.querySelectorAll(".ui-modal > .ui-dialog")].pop() || null;

const labelOf = (btn) => (btn.querySelector(".ui-choice-label")?.textContent || btn.textContent || "").trim();

/** Work out each option's key: `[{ btn, key, kind }]`, kind being
 *  "enter", "letter" or "escape". */
function assign(dialog) {
  const out = [];
  const taken = new Set();
  for (const btn of dialog.querySelectorAll(".ui-choice, .ui-dialog-foot button")) {
    if (btn.disabled || btn.closest("[hidden]")) continue;
    if ("cancel" in btn.dataset) { out.push({ btn, key: "Escape", kind: "escape" }); continue; }
    const label = labelOf(btn);
    if (btn.classList.contains("primary") && !DESTROYS.test(label)) { out.push({ btn, key: "Enter", kind: "enter" }); continue; }
    const letter = [...label.toLowerCase()].find((c) => /[a-z0-9]/.test(c) && !taken.has(c));
    if (!letter) continue;
    taken.add(letter);
    out.push({ btn, key: letter, kind: "letter" });
  }
  return out;
}

function hintText(entry) {
  if (entry.kind === "enter") return "↩";
  if (entry.kind === "escape") return "esc";
  return `⌘${entry.key.toUpperCase()}`;
}

function showHints(dialog) {
  for (const entry of assign(dialog)) {
    let hint = entry.btn.querySelector(".ui-key-hint");
    if (!hint) {
      hint = document.createElement("kbd");
      hint.className = "ui-key-hint";
      (entry.btn.querySelector(".ui-choice-label") || entry.btn).appendChild(hint);
    }
    hint.textContent = hintText(entry);
  }
}

const hideHints = () => document.querySelectorAll(".ui-key-hint").forEach((k) => k.remove());

function onKeyDown(e) {
  const dialog = topDialog();
  if (!dialog || e.isComposing || document.querySelector(ABOVE)) return;
  if (e.key === "Meta") { showHints(dialog); return; }
  const at = document.activeElement;
  const inside = !!at && dialog.contains(at);
  const command = e.metaKey || e.ctrlKey;
  let key = null;
  if (inside && at.dataset.ownKeys?.split(" ").includes(e.key)) return;
  if (e.key === "Escape") key = "Escape";
  // Return on a button is that button's, and a line break in a long field.
  else if (e.key === "Enter" && !command && !e.shiftKey && !e.altKey && !(inside && /^(BUTTON|TEXTAREA|SELECT)$/.test(at.tagName))) key = "Enter";
  else if (e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1) key = e.key.toLowerCase();

  const hit = key && assign(dialog).find((x) => x.key === key);
  // Tab from behind comes in; anything else typed there goes nowhere.
  if (!hit && key !== "Enter" && key !== "Escape" && (inside || command)) return;
  e.preventDefault();
  e.stopPropagation();
  if (hit) { hideHints(); hit.btn.click(); }
  else if (e.key === "Tab") dialog.querySelector("input, button:not(:disabled), select, textarea")?.focus();
  // Nothing to cancel with (a notice): Escape has read it.
  else if (key === "Escape") dialog.querySelector(".ui-dialog-foot .primary")?.click();
}

/** Called by the first dialog. */
export function installDialogKeys() {
  if (installed) return;
  installed = true;
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", (e) => { if (e.key === "Meta") hideHints(); }, true);
  window.addEventListener("blur", hideHints);
}
