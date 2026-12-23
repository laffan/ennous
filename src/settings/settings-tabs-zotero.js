/**
 * Zotero settings tab — credentials, where Zotero links open (Zotero or
 * Zotero Helper — zotero/zotero-helper-links.js), reference download,
 * and PDF snapshot tuning. Extracted from settings-tabs.js.
 */

import { button, row, select } from "../ui/controls.js";
import { escAttr, escHtml, group, note } from "./settings-markup.js";

export function renderZoteroTab(s) {
  const connected = s.zoteroApiKey && s.zoteroUserId;
  const field = (label, id, type, placeholder, value) => row({ label, for: id,
    control: `<input type="${type}" class="ui-field" id="${id}" placeholder="${placeholder}" value="${escAttr(value || "")}" autocomplete="off" spellcheck="false" />` });
  const number = (label, id, min, max, step, value, unit) => row({ label, for: id,
    control: `<input type="number" class="ui-field settings-number" id="${id}" min="${min}" max="${max}" step="${step}" value="${escAttr(value)}" /><span class="settings-unit">${unit}</span>` });

  return group("Account", [
    note(`Your user ID and an API key connect your library. Create a key at <a href="https://www.zotero.org/settings/keys" target="_blank">zotero.org/settings/keys</a>.`),
    field("User ID", "zotero-user-id", "text", "12345678", s.zoteroUserId),
    field("API key", "zotero-api-key", "password", "Zotero API key", s.zoteroApiKey),
    `<div class="settings-actions settings-spread">
      <span id="zotero-test-status" class="ui-help settings-status" role="status"></span>
      ${button("Test connection", { id: "zotero-test-btn" })}
    </div>`,
  ])
  + group("Links", row({ label: "Open Zotero links in", for: "setting-zotero-link-app",
    help: "Citations, highlights and a PDF’s page buttons. Zotero Helper opens the PDF at the page or highlight, and downloads it first if it isn’t on this device. It has to be installed here, with the same library.",
    control: select("setting-zotero-link-app", [["zotero", "Zotero"], ["zoteroHelper", "Zotero Helper"]], s.zoteroLinkApp === "zoteroHelper" ? "zoteroHelper" : "zotero") }))
  + group("Library", [
    library("references", "References", connected, s.zoteroReferenceCount > 0
      && facts(s.zoteroReferenceCount, "reference", s.zoteroLastUpdate, s.zoteroFileSize)),
    library("highlights", "Highlights", connected, s.zoteroHighlightsLastUpdate
      && facts(s.zoteroHighlightCount, "highlight", s.zoteroHighlightsLastUpdate, s.zoteroHighlightsFileSize),
    "Lets the highlight browser open a paper’s highlights without asking Zotero."),
  ])
  + group("PDF snapshots", [
    note("The size a page is drawn at when you insert it with a reference."),
    number("Drawn height", "zotero-snapshot-render-height", 100, 6000, 50, s.zoteroSnapshotRenderHeight ?? 1500, "px"),
    number("Display height", "zotero-snapshot-display-height", 50, 2000, 10, s.zoteroSnapshotDisplayHeight ?? 300, "px"),
    number("Quality", "zotero-snapshot-quality", 1, 100, 1, s.zoteroSnapshotQuality ?? 90, "%"),
  ]);
}

function facts(count, noun, updated, size) {
  return [`${Number(count || 0).toLocaleString()} ${noun}${count === 1 ? "" : "s"}`, updated && `updated ${updated}`, size]
    .filter(Boolean).map(escHtml).join(" · ");
}

/** One download's row, and under it the progress bar, message and Cancel
 *  that show while it runs (settings/settings-zotero.js). With a file
 *  already on this device, Update fetches only what changed in the
 *  library since (the first one after an update of the app downloads in
 *  full, to build the library cache), and Download again replaces it
 *  whole; without one, a single Download. */
function library(job, label, connected, have, what) {
  const full = (text, kind, title) => button(text, { id: `zotero-download-${job}`, kind, attrs: { disabled: !connected, title } });
  return row({
    label,
    help: [have, what].filter(Boolean).join("<br>"),
    control: have
      ? full("Download again", "quiet", "Download the whole library again")
        + button("Update", { id: `zotero-sync-${job}`, attrs: { disabled: !connected, title: "Fetch only what was added, changed or deleted since the last download" } })
      : full("Download"),
  }) + `<div class="settings-progress" data-zotero-job="${job}" hidden>
      <div class="settings-progress-track"><i></i></div>
      <div class="settings-inline settings-spread"><span class="ui-help" role="status"></span>${button("Cancel", { kind: "quiet" })}</div>
    </div>`;
}
