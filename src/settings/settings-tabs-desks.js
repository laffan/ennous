/**
 * Sync > Desks sub-tab: where each desk is kept, and so which devices
 * have it. A desk is a folder of plain files, and Ennous moves nothing
 * between devices itself: one kept in Ennous stays on this device, one in
 * iCloud goes to every device on the account, and one in a folder goes
 * wherever that folder does.
 *
 * iCloud is in here only where it can be (sync/icloud.js): on a system or
 * a build without it the panel has two places for a desk and doesn't
 * mention a third.
 *
 * The panel reads the desks from disk, asks, and sends what was chosen to
 * the main window (sync/desk-storage.js).
 */
import { button, row, select } from "../ui/controls.js";
import { errorText } from "../ui/dialog.js";
import { escHtml, group, note } from "./settings-markup.js";
import { askHowToInternalize, askToCloseHere, askToLeaveICloud, askToMoveToICloud } from "../sync/desk-storage-ask.js";

const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

/** How long the main window has to say it has the request. */
const ANSWER_MS = 4000;

async function invoke(cmd, args) {
  const { invoke: call } = await import("@tauri-apps/api/core");
  return call(cmd, args);
}

// What was last read, so a redraw of the tab doesn't start from nothing.
let shown = null;
let working = false;
let said = { text: "", error: false };

export function renderDesksSubTab() {
  if (!IS_TAURI) return group("Desks", note("Where desks are kept can only be changed in the app."));
  return `<div id="desk-storage">${shown ? body(shown) : `<p class="ui-help">Loading…</p>`}</div>
    <p id="desk-storage-status" class="ui-help settings-status" role="status"></p>`;
}

/** Bind the sub-tab when it's on screen, and bring it up to date. */
export function bindDesksSubTab() {
  const host = document.getElementById("desk-storage");
  if (!host) return;
  host.addEventListener("change", (e) => {
    const desk = shown?.desks.find((d) => d.id === e.target.closest("[data-desk]")?.dataset.desk);
    if (desk) void choose(desk, e.target);
  });
  host.addEventListener("click", (e) => {
    const waiting = shown?.waiting[+e.target.closest("[data-open]")?.dataset.open];
    if (waiting) void send({ to: "open", folder: { path: waiting.path, bookmark: null } }, `Opening “${waiting.name}”…`);
  });
  paintStatus();
  void refresh();
}

// Desks change in the main window while this one is behind it.
if (typeof window !== "undefined") window.addEventListener("focus", () => { if (!working) void refresh(); });

// ===== What there is =====

async function read() {
  const { checkICloud, placeOfRoot } = await import("../sync/icloud.js");
  const [settings, roots, icloud] = await Promise.all([invoke("get_settings"), invoke("desk_list_roots"), checkICloud()]);
  const waiting = icloud === "ready" ? await invoke("icloud_desks_waiting").catch(() => []) : [];
  const listed = settings?.desks || [];
  const desk = (id, name, missing) => ({ id, name, missing, path: roots?.[id] || null, place: placeOfRoot(roots?.[id]) });
  return {
    icloud,
    waiting: waiting || [],
    desks: [
      ...listed.map((d) => desk(d.id, d.name || "Untitled desk", false)),
      // Registered here, but its folder couldn't be read at launch.
      ...Object.keys(roots || {}).filter((id) => !listed.some((d) => d.id === id))
        .map((id) => desk(id, String(roots[id]).split(/[\\/]/).filter(Boolean).pop(), true)),
    ],
  };
}

async function refresh() {
  if (!document.getElementById("desk-storage")) return;
  let html;
  try { shown = await read(); html = body(shown); }
  catch (e) { html = `<p class="ui-help">Couldn't read the desks: ${escHtml(errorText(e))}</p>`; }
  const host = document.getElementById("desk-storage");
  if (!host || working) return;
  const at = host.contains(document.activeElement) ? document.activeElement.id : "";
  host.innerHTML = html;
  if (at) document.getElementById(at)?.focus({ focusVisible: false });
}

// ===== How it reads =====

function body({ icloud, desks, waiting }) {
  const cloud = icloud === "ready";
  return group("Where desks are kept", [
    note(cloud
      ? "A desk in Ennous stays on this device. One in iCloud opens on every device signed in to your iCloud account. One in a folder is synced only if a service such as Dropbox or Syncthing syncs that folder; Ennous can't check that."
      : "A desk in Ennous stays on this device. One in a folder is synced only if a service such as Dropbox or Syncthing syncs that folder; Ennous can't check that. To have a desk on another device, open the same folder there with New desk."),
    icloud === "off" ? note("iCloud isn't available. Sign in to it on this device, and turn on iCloud Drive for Ennous, to keep desks there.") : "",
    ...desks.map((d) => deskRow(d, cloud)),
  ]) + (cloud ? group("In iCloud, not on this device", waiting.length
    ? waiting.map(waitingRow)
    : note("Every desk in iCloud is open here. Ones you add on other devices are listed here.")) : "");
}

function deskRow({ id, name, path, place, missing }, cloud) {
  const field = `desk-place-${id}`;
  const options = [
    ["app", "In Ennous"],
    ...(cloud || place === "icloud" ? [["icloud", "iCloud"]] : []),
    ...(place === "folder" ? [["folder", "Folder"], ["another", "Another folder…"]] : [["folder", "Folder…"]]),
    ...(place === "icloud" || missing ? [["closed", place === "icloud" ? "Not on this device" : "Forget this desk"]] : []),
  ].filter(([to]) => !missing || to === place || to === "closed");
  const help = place === "app" ? "On this device only."
    : place === "icloud" && !cloud ? "iCloud isn't available right now."
    : missing ? (place === "icloud" ? "It can't be found in iCloud." : `Its folder can't be found: ${shortPath(path)}`)
    : place === "icloud" ? "On every device signed in to your iCloud account."
    : shortPath(path);
  return row({
    label: escHtml(name), for: field, help: escHtml(help),
    attrs: { "data-desk": id, title: place === "folder" ? path : null },
    control: select(field, options, place, { disabled: working }),
  });
}

const waitingRow = ({ name, ready }, i) => row({
  label: escHtml(name),
  help: ready ? "" : "Still downloading from iCloud.",
  control: button("Open here", { attrs: { "data-open": i, disabled: working || !ready } }),
});

function shortPath(path) {
  const m = String(path).match(/^\/(?:Users|home)\/[^/]+(\/.*)?$/);
  return m ? `~${m[1] || ""}` : String(path);
}

function paintStatus() {
  const el = document.getElementById("desk-storage-status");
  if (!el) return;
  el.textContent = said.text;
  el.classList.toggle("settings-danger", said.error);
}

const say = (text, error = false) => { said = { text, error }; paintStatus(); };

// ===== Changing it =====

/** A place was picked for `desk`. The menu goes back to where the desk
 *  still is until it has moved. */
async function choose(desk, menu) {
  const to = menu.value;
  menu.value = desk.place;
  say("");
  try {
    const request = await ask(desk, to);
    if (request) await send({ deskId: desk.id, ...request }, `${request.to === "closed" ? "Closing" : request.how === "copy" ? "Copying" : "Moving"} “${desk.name}”…`);
  } catch (e) { say(errorText(e), true); }
  menu.isConnected && menu.focus({ focusVisible: false });
}

/** Whatever has to be settled first; null when the user backed out. */
async function ask({ name, place, missing }, to) {
  if (to === "icloud") return (await askToMoveToICloud(name, place)) ? { to } : null;
  if (to === "closed") return missing || (await askToCloseHere(name)) ? { to } : null;
  if (to === "app") {
    const how = await askHowToInternalize(name, place);
    return how && { to, how };
  }
  if (place === "icloud" && !(await askToLeaveICloud(name))) return null;
  const { pickFolder } = await import("../sync/desk-roots.js");
  const folder = await pickFolder("Choose an empty folder for this desk");
  return folder && { to: "folder", folder };
}

/** Have the main window do it, and say how it went. */
async function send(request, doing) {
  if (working) return;
  working = true;
  say(doing);
  for (const el of document.querySelectorAll("#desk-storage select, #desk-storage button")) el.disabled = true;
  try { await requestDeskStorage(request); say(""); }
  catch (e) { say(errorText(e), true); }
  working = false;
  await refresh();
}

/** Resolves when it is done; throws why it wasn't. */
async function requestDeskStorage(request) {
  const { emit, listen } = await import("@tauri-apps/api/event");
  const id = crypto.randomUUID();
  const stop = [];
  try {
    await new Promise((resolve, reject) => {
      const nobody = setTimeout(() => reject(new Error("The main window has to be open to change this.")), ANSWER_MS);
      const on = (name, take) => listen(name, ({ payload }) => { if (payload?.id === id) { clearTimeout(nobody); take(payload); } });
      Promise.all([
        on("desk-storage-started", () => {}),
        on("desk-storage-done", ({ error }) => (error ? reject(new Error(error)) : resolve())),
      ]).then((offs) => { stop.push(...offs); return emit("desk-storage-request", { id, ...request }); }).catch(reject);
    });
  } finally { for (const off of stop) off(); }
}
