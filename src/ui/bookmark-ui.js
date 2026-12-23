/**
 * The bookmark UI shared by PDFs and notebooks — one look and one set of
 * controls for both:
 *
 *  - the ribbon icon and the eight-colour palette
 *  - the list popup (a row per bookmark: colour, name, edit, delete,
 *    ⌘-drag out as a link) with **Add bookmark** at its foot
 *  - the name + colour editor, and the colour-only palette a stamped
 *    notebook bookmark opens from its icon
 *  - the stamp: while one is armed, the pointer is the ribbon and the
 *    next click on the surface places a bookmark there
 *
 * What a bookmark *is* stays with each surface: a PDF's live on its
 * registry entry as page fractions (`pdf/pdf-bookmarks.js`), a
 * notebook's are world points on the canvas (`notebook/bookmarks.ts`).
 * This module only draws and reports; every change goes back through the
 * callbacks. Plain DOM with no app state, so the notebook bundle can use
 * it too (see bookmark-ui.d.ts).
 *
 * Each is a popover (popover.js), so one is open at a time.
 */
import { button, colorDots, escAttr } from "./controls.js";
import { ICON_CLOSE, ICON_EDIT, iconButton } from "./icons.js";
import { closePopover, openPopover, rectAnchor } from "./popover.js";

export const BOOKMARK_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5h12V21l-6-4.4L6 21z"/></svg>`;

// Mirrors the sidebar ROW_COLORS swatches so the palette reads familiar.
export const BOOKMARK_COLORS = [
  "#ef5350", "#ff9800", "#ffeb3b", "#4caf50",
  "#00bcd4", "#42a5f5", "#ab47bc", "#ec407a",
];
const NAMES = ["Red", "Orange", "Yellow", "Green", "Cyan", "Blue", "Purple", "Pink"];
const DOTS = BOOKMARK_COLORS.map((c, i) => [c, NAMES[i]]);

/** The ribbon, filled in `color` — the stamped marker and list rows. */
export function bookmarkGlyph(color, size = 16) {
  const c = escAttr(color || BOOKMARK_COLORS[0]);
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="M6 3.5h12V21l-6-4.4L6 21z" fill="${c}"/></svg>`;
}

/** The pointer while a stamp is armed: the ribbon, hot spot at its
 *  centre (where the bookmark's point lands). */
export const BOOKMARK_STAMP_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"><path d="M6 3.5h12V21l-6-4.4L6 21z" fill="#ef5350" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
)}") 11 11, crosshair`;

export function escHtml(str) {
  const div = document.createElement("div");
  div.textContent = str || "";
  return div.innerHTML;
}

let current = null; // the popover this module opened last

export function closeBookmarkPopup() {
  current?.close();
  current = null;
}

/** An anchor at a screen point, for a popup that opens at the pointer. */
export const pointAnchor = (x, y) => rectAnchor(new DOMRect(x, y, 0, 0));

/** `anchor` may be anything with a rect. */
function open(anchor, className, label) {
  const el = document.createElement("div");
  current = openPopover(anchor instanceof Element ? anchor : rectAnchor(anchor.getBoundingClientRect()), el, { align: "start", className, label });
  return current && el;
}

const press = (group, chosen) => {
  for (const b of group.children) b.setAttribute("aria-pressed", String(b === chosen));
};

// ===== Name + colour editor =====

/**
 * @param {object} o
 * @param {{getBoundingClientRect(): DOMRect}} o.anchor
 * @param {string} o.title
 * @param {string} [o.name]
 * @param {string} [o.color]
 * @param {string} o.saveLabel
 * @param {(name: string, color: string) => void} o.onSave
 * @param {() => void} [o.onDelete]  Shows a Delete button.
 */
export function openBookmarkEditor({ anchor, title, name = "", color, saveLabel, onSave, onDelete }) {
  const el = open(anchor, "bm-editor", title);
  if (!el) return;
  let chosen = color || BOOKMARK_COLORS[0];
  el.innerHTML = `<p class="ui-label">${escAttr(title)}</p>
    <input type="text" class="ui-field" placeholder="Name" aria-label="Name" value="${escAttr(name)}" />
    ${colorDots(DOTS, chosen)}
    <div class="bm-actions">${onDelete ? button("Delete", { kind: "quiet danger", attrs: { "data-act": "delete" } }) : ""}${button(escAttr(saveLabel), { kind: "primary", attrs: { "data-act": "save" } })}</div>`;
  current.place();

  const nameInput = el.querySelector("input");
  const save = () => {
    const value = nameInput.value;
    closeBookmarkPopup();
    onSave(value, chosen);
  };
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b?.dataset.color) { chosen = b.dataset.color; press(b.parentElement, b); }
    else if (b?.dataset.act === "save") save();
    else if (b?.dataset.act === "delete") { closeBookmarkPopup(); onDelete?.(); }
  });
  nameInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); save(); }
  });
  nameInput.focus();
  nameInput.select();
}

// ===== Colour palette (a stamped bookmark's icon) =====

/**
 * The palette on its own — a click on a colour applies it and closes.
 * `actions` add small text buttons under the dots (Copy link, Delete).
 * @param {object} o
 * @param {{getBoundingClientRect(): DOMRect}} o.anchor
 * @param {string} [o.color]
 * @param {(color: string) => void} o.onPick
 * @param {{label: string, danger?: boolean, run: () => void}[]} [o.actions]
 */
export function openBookmarkColorPalette({ anchor, color, onPick, actions = [] }) {
  const el = open(anchor, "bm-palette", "Colour");
  if (!el) return;
  el.innerHTML = colorDots(DOTS, color) + (actions.length ? `<div class="bm-actions">${actions.map((a, i) =>
    button(escAttr(a.label), { kind: a.danger ? "quiet danger" : "quiet", attrs: { "data-i": i } })).join("")}</div>` : "");
  current.place();
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    closeBookmarkPopup();
    if (b.dataset.color) onPick(b.dataset.color);
    else actions[Number(b.dataset.i)]?.run();
  });
}

// ===== List popup =====

let _openList = null;

/**
 * @param {object} o
 * @param {{getBoundingClientRect(): DOMRect}} o.anchor
 * @param {string} o.key  Identifies the bookmark set (a file id), so a
 *        change to it can rebuild an open list in place.
 * @param {() => object[]} o.getItems  `{ id, name, color }` and whatever
 *        the callbacks need.
 * @param {(bm: object) => string} [o.meta]  Right-hand caption (a page).
 * @param {(bm: object) => void} o.onPick
 * @param {(bm: object, rowRect: DOMRect) => void} [o.onEdit]
 * @param {(bm: object) => void | Promise<void>} o.onDelete
 * @param {(bm: object) => string | null} [o.linkText]  Markdown link a
 *        ⌘-drag of the row carries into a Doc.
 * @param {() => void} [o.onAdd]  Shows **Add bookmark** at the foot.
 */
export function openBookmarkListPopup(o) {
  const el = open(o.anchor, "bm-list", "Bookmarks");
  if (!el) return { rebuild() {} };
  const handle = current;
  const itemOf = (target) => (o.getItems() || []).find((b) => b.id === target.closest?.(".bm-row")?.dataset.bmId);

  const rebuild = () => {
    const items = o.getItems() || [];
    el.innerHTML = (items.map((bm) => `<div class="bm-row" data-bm-id="${escAttr(bm.id)}">
        <button type="button" class="bm-row-main">${bookmarkGlyph(bm.color, 14)}<span class="ui-list-name">${escAttr(bm.name || "Untitled")}</span>${
          o.meta ? `<span class="ui-help">${escAttr(o.meta(bm) || "")}</span>` : ""}</button>${
          o.onEdit ? iconButton(ICON_EDIT, "Edit bookmark", { attrs: 'data-act="edit"' }) : ""}${
          iconButton(ICON_CLOSE, "Delete bookmark", { className: "danger", attrs: 'data-act="delete"' })}
      </div>`).join("") || `<p class="ui-help">No bookmarks yet.</p>`)
      + (o.onAdd ? `<div class="ui-list bm-add"><button type="button" data-act="add">${BOOKMARK_ICON}Add bookmark</button></div>` : "");
    handle.place();
  };

  el.addEventListener("click", async (e) => {
    const act = e.target.closest("button")?.dataset.act;
    const bm = itemOf(e.target);
    if (act === "add") { closeBookmarkPopup(); o.onAdd(); }
    else if (!bm) return;
    else if (act === "edit") o.onEdit(bm, e.target.closest(".bm-row").getBoundingClientRect());
    else if (act === "delete") { await o.onDelete(bm); rebuild(); }
    else { closeBookmarkPopup(); o.onPick(bm); }
  });
  // ⌘-drag a row out as a markdown deep link — drops into any doc
  // editor or notebook canvas via the shared text-drag pipeline.
  el.addEventListener("pointerdown", async (e) => {
    const bm = o.linkText && e.target.closest(".bm-row-main") && itemOf(e.target);
    if (!bm) return;
    const { isCmdHeld } = await import("../cmd-button.js");
    if (!(e.metaKey || e.ctrlKey || isCmdHeld())) return;
    const text = o.linkText(bm);
    if (text) void startBookmarkLinkDrag(text, e);
  });

  rebuild();
  _openList = { key: o.key, rebuild, el };
  return { rebuild };
}

/** Rebuild the open list if it shows `key`'s bookmarks. */
export function refreshBookmarkList(key) {
  if (!_openList || _openList.key !== key) return;
  if (!_openList.el.isConnected) { _openList = null; return; }
  _openList.rebuild();
}

// ===== The stamp =====

let _stamp = null;

/**
 * Arm the stamp: the pointer becomes the ribbon (`body.bookmark-stamping-
 * <prefix>`, the key's prefix — each surface's CSS decides where the
 * cursor shows) until the surface
 * reports a placement (`endBookmarkStamp`), Escape is pressed, or another
 * stamp is armed. `key` says which surface may take the click.
 * @param {string} key
 * @param {() => void} [onCancel]
 */
export function startBookmarkStamp(key, onCancel) {
  endBookmarkStamp(true);
  const onKey = (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    endBookmarkStamp(true);
  };
  window.addEventListener("keydown", onKey, true);
  // `bookmark-stamping-pdf` / `-nb`: the key's prefix, so a surface's
  // cursor rule only lights up for its own stamp.
  const cls = `bookmark-stamping-${String(key).split(":")[0]}`;
  document.body.classList.add(cls);
  _stamp = { key, onCancel, onKey, cls };
}

/** The key of the armed stamp, or null. */
export function bookmarkStampKey() {
  return _stamp ? _stamp.key : null;
}

/** Disarm. `cancelled` runs the arming surface's onCancel. */
export function endBookmarkStamp(cancelled = false) {
  const s = _stamp;
  if (!s) return;
  _stamp = null;
  window.removeEventListener("keydown", s.onKey, true);
  document.body.classList.remove(s.cls);
  if (cancelled) s.onCancel?.();
}

/** ⌘-drag a bookmark out as a markdown link — into a Doc or onto a
 *  canvas, through the shared text-drag pipeline. */
export async function startBookmarkLinkDrag(text, initialEvent) {
  const { startTextDrag } = await import("../pane/text-drag.js");
  closeBookmarkPopup();
  startTextDrag({ text, initialEvent });
}
