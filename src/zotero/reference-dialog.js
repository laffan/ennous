/**
 * Pick from the Zotero library: a search over the folder tree and its
 * items (library-browser.js). Insert Reference (zotero.js) and Save PDF
 * (pdf/zotero-save-pdf.js) are both this, each opening its own dialog over
 * it for the reference picked.
 *
 * `onPick(ref, dialog)` gets a clicked row, or the first on Return. With
 * `tickable(ref)` the rows it allows carry a tick, the rest can't be
 * picked, and `button.label(n)` names a main button that takes the ticked
 * ones together: `button.run(refs, say)`.
 */
import { fuzzySearch, loadCollections, loadReferences } from "../zotero.js";
import { escAttr } from "../ui/controls.js";
import { openDialog, showNotice } from "../ui/dialog.js";
import { installListKeys } from "../ui/pick-dialog.js";
import { createLibraryBrowser } from "./library-browser.js";

/** Who and when: what tells two references apart under their titles. */
export const refMeta = (ref) => [ref.year, ref.authors].filter(Boolean).join(" — ");

export async function openReferenceDialog({ title, onPick, tickable, button, onClose }) {
  const refs = await loadReferences();
  if (!refs?.length) {
    await showNotice("No Zotero references yet", "Add your Zotero key and download your references in Settings → Zotero.");
    onClose?.();
    return null;
  }
  const collections = await loadCollections();
  const ticked = new Map();

  const d = openDialog({
    title, width: 720, tall: true, className: "zotero-pick", onClose,
    body: `<input class="ui-field" type="search" placeholder="Search your Zotero library" autocomplete="off" spellcheck="false" data-own-keys="Enter" /><div class="zotero-pick-library"></div>`,
    foot: button ? `<p class="ui-help"></p>` : "",
    buttons: button ? [{ id: "ok", label: button.label(0), kind: "primary", disabled: true, run: (say) => button.run([...ticked.values()], say) }] : [],
  });
  const input = d.el.querySelector("input");
  const browser = createLibraryBrowser({ host: d.el.querySelector(".zotero-pick-library"), refs, collections, onChange: () => draw() });
  const list = browser.itemsEl;
  list.classList.add("ui-list");

  function draw() {
    let found = fuzzySearch(browser.scopedRefs(), input.value);
    // What is ticked stays in sight while there is nothing to search for.
    if (!input.value.trim() && ticked.size) found = [...ticked.values(), ...found.filter((r) => !ticked.has(r.key))];
    list.innerHTML = found.map((r) => {
      const can = !tickable || tickable(r);
      return `<button type="button" data-key="${escAttr(r.key)}"${can ? "" : " disabled"}>${
        tickable ? `<span class="ui-tick" role="checkbox" aria-label="Take with others" aria-checked="${ticked.has(r.key)}"></span>` : ""}<span class="zotero-pick-ref"><span class="ui-list-name">${
        escAttr(r.shortTitle || r.title)}</span><span class="ui-help">${escAttr(refMeta(r))}${can ? "" : " (no PDF)"}</span></span></button>`;
    }).join("") || `<p class="ui-help">Nothing found.</p>`;
  }

  function tick(ref, box) {
    if (!ticked.delete(ref.key)) ticked.set(ref.key, ref);
    box.setAttribute("aria-checked", String(ticked.has(ref.key)));
    const ok = d.button("ok");
    ok.disabled = !ticked.size;
    ok.textContent = button.label(ticked.size);
    d.el.querySelector(".ui-dialog-foot .ui-help").textContent = [...ticked.values()].map((r) => r.shortTitle || r.title).join(", ");
  }

  list.addEventListener("click", (e) => {
    const key = e.target.closest("button")?.dataset.key;
    const ref = key && refs.find((r) => r.key === key);
    if (!ref) return;
    const box = e.target.closest(".ui-tick");
    if (box) tick(ref, box);
    else onPick(ref, d);
  });
  installListKeys(list);
  input.addEventListener("input", draw);
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    const first = list.querySelector("button:enabled");
    if (e.key === "ArrowDown") first?.focus();
    else if (e.key !== "Enter") return;
    else if (ticked.size) d.button("ok").click();
    else first?.click();
    e.preventDefault();
  });

  draw();
  input.focus();
  return d;
}

/** The dialog over it for one reference. Taken, both go; Back returns. */
export function openReferenceOptions(list, ref, { title, rows = "", confirmLabel, run }) {
  let done = false;
  return openDialog({
    title, over: true, width: 440, cancelLabel: "Back",
    body: `<p class="ui-label">${escAttr(ref.title)}</p><p class="ui-help">${escAttr(refMeta(ref))}</p>${rows ? `<div class="ui-section">${rows}</div>` : ""}`,
    buttons: [{ id: "ok", label: confirmLabel, kind: "primary", run: async (say) => { await run(say); done = true; } }],
    onClose: () => { if (done) list.close(); },
  });
}
