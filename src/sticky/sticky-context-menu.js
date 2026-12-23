/**
 * Sticky-note context switcher — the Document / Desk / App popup behind
 * the header's scope glyph, plus the re-scope it performs.
 *
 * Split out of sticky-notes.js for the 700-line cap, and wired the same
 * way `sticky-interact.js` is: everything that belongs to the note
 * registry (activation, z-order, the container, visibility, persistence)
 * arrives through a `hooks` object so this module never imports back
 * into its owner.
 *
 *   {
 *     appState(), currentFileContext(), activate(note), labelFor(note),
 *     refreshVisibility(), persist(), stickiesChanged(),
 *   }
 */
import { openMenu } from "../ui/menu.js";
import { CTX_ICON, CTX_MENU, ctxIconFor } from "./sticky-shared.js";

/** Does scope `key` describe the note's current attachment? Project and
 *  file notes both read as "Document" (they share the pink body). */
function contextKeyMatches(kind, key) {
  if (key === "file") return kind === "file" || kind === "project";
  return kind === key;
}

/** Can the note be switched to scope `key` right now? Document needs a
 *  file on screen to attach to; Desk needs an active desk; App is always
 *  available. */
function contextAvailable(key, hooks) {
  if (key === "file") return !!hooks.currentFileContext();
  if (key === "desk") return !!(hooks.appState()?.getActiveDesk?.()?.id);
  return true;
}

/** The scopes there are to choose from right now, the note's own marked. */
export function toggleContextMenu(note, anchorBtn, hooks) {
  hooks.activate(note);
  openMenu(anchorBtn, CTX_MENU
    .map((opt) => ({ ...opt, current: contextKeyMatches(note.kind, opt.key) }))
    .filter((opt) => opt.current || contextAvailable(opt.key, hooks))
    .map(({ key, label, current }) => ({
      label, current, icon: CTX_ICON[key], onPick: () => { if (!current) changeContext(note, key, hooks); },
    })), { align: "start", label: "Belongs to", className: "ui-menu sticky-scope-menu" });
}

/** Re-attach the note to a new scope, repaint its colour + glyph, and
 *  re-evaluate whether it's visible on the current surface. */
function changeContext(note, key, hooks) {
  let target = null;
  if (key === "file") {
    target = hooks.currentFileContext();
    if (!target) return;
  } else if (key === "desk") {
    target = hooks.appState()?.getActiveDesk?.()?.id || null;
    if (!target) return;
  }
  note.el.classList.remove("sticky-file", "sticky-project", "sticky-desk", "sticky-global");
  delete note.wx;
  delete note.wy;
  note.kind = key;
  note.target = target;
  note.el.classList.add("sticky-" + key);
  if (note._ctxBtn) {
    note._ctxBtn.innerHTML = ctxIconFor(key);
    note._ctxBtn.title = hooks.labelFor(note);
  }
  hooks.refreshVisibility();
  hooks.persist();
  hooks.stickiesChanged();
}
