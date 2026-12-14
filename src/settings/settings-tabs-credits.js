/**
 * Settings → Credits: the app's version and the notices for everything
 * it ships that someone else made — fonts, the dictionary, pdf.js's data
 * files, and every web and Rust library in the build.
 *
 * The list is generated (scripts/gen-credits.mjs → credits-data.json,
 * about 1.4 MB) and loaded only when the tab is opened. Each entry is a
 * collapsed row; its license text goes into the DOM when it is opened,
 * so the tab stays light with 800-odd rows.
 *
 * The version line is also the switch for the Debug tab in release
 * builds: five taps within a few seconds show it, five more hide it
 * (`showDebugTab`, a field on `AppSettings`). Development builds always
 * show it (`debugTabVisible`).
 */
import "./settings-credits.css";
import { escHtml, escAttr } from "./settings-tabs.js";

const TAPS_TO_TOGGLE = 5;
const TAP_WINDOW_MS = 3000;

/** Debug tab: always in a development build, on request in a release. */
export function debugTabVisible(settings) {
  return !!(import.meta.env?.DEV || settings?.showDebugTab);
}

async function buildLabel() {
  try {
    const { BUILD_INFO: b } = await import("../build-info.generated.js");
    if (b?.version) return `Version ${b.version}${b.commit && b.commit !== "unknown" ? ` (${b.commit})` : ""}`;
  } catch (_) { /* unstamped bundle */ }
  return "Version unknown";
}

export function renderCreditsTab() {
  return `
    <div class="settings-section credits-about">
      <h2>Ennous</h2>
      <p class="credits-version" id="credits-version" role="button" tabindex="0">Version…</p>
      <p class="settings-help" id="credits-debug-note" hidden></p>
    </div>
    <div class="settings-section">
      <h2>Acknowledgements</h2>
      <p class="settings-help">Ennous is built with the fonts, data and open-source libraries below. Open an entry for its license.</p>
      <input type="search" class="settings-input credits-filter" id="credits-filter" placeholder="Filter by name or license…" autocomplete="off" spellcheck="false" />
      <div id="credits-list" class="credits-list"><p class="settings-help">Loading…</p></div>
    </div>
  `;
}

function itemHtml(item, groupIndex, itemIndex) {
  const version = item.version ? ` <span class="credits-item-version">${escHtml(item.version)}</span>` : "";
  return `
    <details class="credits-item" data-g="${groupIndex}" data-i="${itemIndex}"
      data-search="${escAttr(`${item.name} ${item.license}`.toLowerCase())}">
      <summary><span class="credits-item-name">${escHtml(item.name)}</span>${version}
        <span class="credits-item-license">${escHtml(item.license)}</span></summary>
      <div class="credits-item-body"></div>
    </details>`;
}

function fillItem(details, data) {
  const body = details.querySelector(".credits-item-body");
  if (!body || body.dataset.filled) return;
  body.dataset.filled = "1";
  const item = data.groups[+details.dataset.g]?.items[+details.dataset.i];
  if (!item) return;
  const link = item.url
    ? `<p><a href="#" class="credits-link" data-url="${escAttr(item.url)}">${escHtml(item.url)}</a></p>` : "";
  const note = item.note ? `<p class="settings-help">${escHtml(item.note)}</p>` : "";
  const texts = (item.texts || []).map((t) => `<pre class="credits-text">${escHtml(data.texts[t] || "")}</pre>`).join("");
  body.innerHTML = link + note + (texts || (item.note ? "" : `<p class="settings-help">License: ${escHtml(item.license)}</p>`));
}

async function openLink(url) {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } catch (_) {
    window.open(url, "_blank", "noopener");
  }
}

function bindFilter(list) {
  const input = document.getElementById("credits-filter");
  if (!input) return;
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    for (const group of list.querySelectorAll(".credits-group")) {
      let shown = 0;
      for (const row of group.querySelectorAll(".credits-item")) {
        const hit = !q || row.dataset.search.includes(q);
        row.hidden = !hit;
        if (hit) shown++;
      }
      group.hidden = shown === 0;
      const count = group.querySelector(".credits-group-count");
      if (count) count.textContent = String(shown);
    }
  });
}

/** Five taps on the version line flip `showDebugTab`. */
function bindDebugSwitch(settings, saveSetting, rerender) {
  const el = document.getElementById("credits-version");
  if (!el || import.meta.env?.DEV) return;
  let taps = [];
  const tap = async () => {
    const now = Date.now();
    taps = taps.filter((t) => now - t < TAP_WINDOW_MS).concat(now);
    if (taps.length < TAPS_TO_TOGGLE) return;
    taps = [];
    const show = !settings.showDebugTab;
    await saveSetting("showDebugTab", show);
    rerender();
    const fresh = document.getElementById("credits-debug-note");
    if (fresh) {
      fresh.hidden = false;
      fresh.textContent = show ? "The Debug tab is shown." : "The Debug tab is hidden.";
    }
  };
  el.addEventListener("click", tap);
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tap(); } });
}

export async function bindCreditsTab({ settings, saveSetting, rerender }) {
  const version = document.getElementById("credits-version");
  if (version) version.textContent = await buildLabel();
  bindDebugSwitch(settings, saveSetting, rerender);

  const list = document.getElementById("credits-list");
  if (!list) return;
  let data;
  try {
    data = (await import("./credits-data.json")).default;
  } catch (e) {
    list.innerHTML = `<p class="settings-help">Couldn't load the list: ${escHtml(e?.message || String(e))}</p>`;
    return;
  }
  if (!list.isConnected) return; // The tab was left while it loaded.
  list.innerHTML = data.groups.map((group, g) => `
    <section class="credits-group">
      <h3>${escHtml(group.title)} <span class="credits-group-count">${group.items.length}</span></h3>
      ${group.items.map((item, i) => itemHtml(item, g, i)).join("")}
    </section>`).join("");
  list.addEventListener("toggle", (e) => {
    if (e.target?.open && e.target.classList?.contains("credits-item")) fillItem(e.target, data);
  }, true);
  list.addEventListener("click", (e) => {
    const a = e.target.closest?.(".credits-link");
    if (!a) return;
    e.preventDefault();
    openLink(a.dataset.url);
  });
  bindFilter(list);
}
