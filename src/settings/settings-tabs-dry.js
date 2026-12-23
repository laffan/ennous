/**
 * D.R.Y. settings tab — what counts as a repeat, and the words that never
 * do. One field both finds a word in the list and adds it; the list is
 * redrawn in place, so typing keeps the caret.
 */
import { DEFAULT_STOPWORDS } from "../editor/plugins/dry-highlight.js";
import { button, row, select, switchBox } from "../ui/controls.js";
import { ICON_CLOSE, escAttr, escHtml, group, note } from "./settings-markup.js";

export function renderDryTab(s) {
  return group("Detection", [
    row({ label: "Range", for: "setting-dry-range", control: select("setting-dry-range",
      [["paragraph", "Current paragraph"], ["two-paragraphs", "Two paragraphs"], ["document", "Full document"]], s.dryRange) }),
    row({ label: "Ignore proper nouns", for: "setting-dry-proper-nouns", control: switchBox("setting-dry-proper-nouns", s.dryIgnoreProperNouns) }),
    row({ label: "Include base word repeats", for: "setting-dry-base-words", control: switchBox("setting-dry-base-words", s.dryIncludeBaseWords) }),
  ])
  + group("Stopwords", [
    note("Common words to ignore when detecting repeats. Click one to remove it."),
    `<div class="settings-inline">
      <input type="text" class="ui-field" id="dry-word" placeholder="Search or add a word" aria-label="Search or add a word" autocomplete="off" autocapitalize="off" spellcheck="false" />
      ${button("Add", { id: "dry-add-btn" })}
    </div>
    <div class="settings-inline settings-spread">
      <span class="ui-help" id="dry-count" role="status"></span>
      ${button("Reset to defaults", { id: "dry-reset-btn", kind: "quiet" })}
    </div>
    <div class="settings-chips" id="dry-words"></div>`,
  ]);
}

export function bindDryTab(saveSetting, settings) {
  const field = document.getElementById("dry-word");
  const list = document.getElementById("dry-words");
  if (!field || !list) return;
  const add = document.getElementById("dry-add-btn");
  const words = () => settings.dryStopwords || DEFAULT_STOPWORDS;
  const typed = () => field.value.trim().toLowerCase();

  const paint = () => {
    const q = typed();
    const shown = words().filter((w) => w.includes(q)).sort();
    list.innerHTML = shown.map((w) =>
      `<button type="button" data-word="${escAttr(w)}" aria-label="Remove ${escAttr(w)}">${escHtml(w)}${ICON_CLOSE}</button>`).join("");
    document.getElementById("dry-count").textContent = q
      ? `${shown.length} of ${words().length} words`
      : `${words().length} word${words().length === 1 ? "" : "s"}`;
    add.disabled = !q || words().includes(q);
  };
  const save = (next) => { saveSetting("dryStopwords", next); paint(); };
  const addTyped = () => {
    const word = typed();
    if (!word || words().includes(word)) return;
    field.value = "";
    save([...words(), word].sort());
  };

  field.addEventListener("input", paint);
  field.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    addTyped();
  });
  add.addEventListener("click", () => { addTyped(); field.focus(); });
  list.addEventListener("click", (e) => {
    const word = e.target.closest("[data-word]")?.dataset.word;
    if (word != null) save(words().filter((w) => w !== word));
  });
  document.getElementById("dry-reset-btn").addEventListener("click", () => {
    field.value = "";
    save([...DEFAULT_STOPWORDS]);
  });
  paint();
}
