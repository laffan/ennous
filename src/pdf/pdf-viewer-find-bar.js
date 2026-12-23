/**
 * The viewer's find bar: ⌘F (or the magnifier in the bottom bar) brings
 * it up over the top right of the pages. Typing searches (after a short
 * pause, pdf-viewer-search.js) and opens a list of the matches under the
 * field — each with its page and a few lines of the text around it, a
 * hundred at a time with "Show more matches" below — where a click shows
 * that match. Enter / ⇧Enter and the arrows step through the matches;
 * Escape closes the list, then the bar (its hits go with it).
 */
import { ICON_CHEVRON_DOWN, ICON_CHEVRON_UP, ICON_CLOSE } from "../ui/icons.js";
import { SEARCH_ICON } from "./pdf-viewer-icons.js";

const DEBOUNCE_MS = 250;
/** Matches listed at a time; "Show more matches" adds as many again. */
const PAGE = 100;

/**
 * @param {HTMLElement} host  Where the bar sits (over the pages)
 * @param {object} search     createPdfSearch's handle
 * @param {function} [onClose] The bar was closed (focus goes back to the pages)
 */
export function createFindBar(host, search, onClose) {
  const bar = document.createElement("div");
  bar.className = "pdf-find-bar ui";
  bar.style.display = "none";
  bar.innerHTML = `
    <div class="find-cells ui-float"><div class="find-cells-row">
      <span class="pdf-find-glyph">${SEARCH_ICON}</span>
      <input type="text" class="pdf-find-input" placeholder="Find in this PDF" aria-label="Find in this PDF" spellcheck="false" autocomplete="off">
      <output class="pdf-find-count"></output>
      <hr><button type="button" class="pdf-find-step" data-dir="-1" title="Previous match (⇧Enter)" aria-label="Previous match">${ICON_CHEVRON_UP}</button>
      <button type="button" class="pdf-find-step" data-dir="1" title="Next match (Enter)" aria-label="Next match">${ICON_CHEVRON_DOWN}</button>
      <hr><button type="button" class="pdf-find-close" title="Close (Esc)" aria-label="Close">${ICON_CLOSE}</button>
    </div></div>
    <div class="pdf-find-hits ui-float ui-list" role="listbox" style="display:none"></div>`;
  host.appendChild(bar);
  const input = bar.querySelector(".pdf-find-input");
  const count = bar.querySelector(".pdf-find-count");
  const list = bar.querySelector(".pdf-find-hits");
  const [prevBtn, nextBtn] = bar.querySelectorAll(".pdf-find-step");

  let status = null;
  let shown = PAGE;
  let listOpen = false;
  let timer = 0;

  const run = (q) => {
    clearTimeout(timer);
    shown = PAGE;
    search.search(q);
  };

  function setListOpen(on) {
    listOpen = on;
    renderList();
  }

  function renderList() {
    const hits = status?.query ? status.hits : [];
    const visible = listOpen && hits.length > 0;
    list.style.display = visible ? "" : "none";
    if (!visible) return;
    const current = status.current;
    list.innerHTML = "";
    hits.slice(0, shown).forEach((h, i) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "pdf-find-hit";
      if (i === current - 1) row.setAttribute("aria-current", "true");
      row.dataset.hit = String(i);
      row.setAttribute("role", "option");
      const page = document.createElement("span");
      page.className = "pdf-find-hit-page";
      page.textContent = `p. ${h.page}`;
      const text = document.createElement("span");
      text.className = "pdf-find-hit-text";
      const mark = document.createElement("mark");
      mark.textContent = h.match;
      text.append(h.before, mark, h.after);
      row.append(page, text);
      row.addEventListener("click", () => {
        search.goTo(i);
        setListOpen(false);
      });
      list.appendChild(row);
    });
    if (hits.length > shown) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "pdf-find-more";
      more.textContent = `Show more matches (${hits.length - shown} more)`;
      more.addEventListener("click", () => { shown += PAGE; renderList(); });
      list.appendChild(more);
    }
    list.querySelector(".pdf-find-hit[aria-current]")?.scrollIntoView({ block: "nearest" });
  }

  search.onChange((s) => {
    status = s;
    count.textContent = !s.query ? ""
      : s.total ? `${s.current} of ${s.total}${s.done ? "" : "+"}`
      : s.done ? "None" : "…";
    prevBtn.disabled = nextBtn.disabled = !s.total;
    renderList();
  });

  /** A query the search hasn't run yet (still being typed) is searched
   *  rather than stepped. */
  const step = (dir) => {
    if (status?.query !== input.value.trim()) run(input.value);
    else search.step(dir);
  };

  input.addEventListener("input", () => {
    setListOpen(true);
    clearTimeout(timer);
    timer = setTimeout(() => run(input.value), DEBOUNCE_MS);
  });
  input.addEventListener("focus", () => setListOpen(true));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (listOpen && status?.hits.length) setListOpen(false);
      else close();
    } else if ((e.metaKey || e.ctrlKey) && (e.key === "f" || e.key === "F")) {
      // ⌘F again: select what is there, to type over it.
      e.preventDefault();
      e.stopPropagation();
      input.select();
    }
  });
  prevBtn.addEventListener("click", () => step(-1));
  nextBtn.addEventListener("click", () => step(1));
  bar.querySelector(".pdf-find-close").addEventListener("click", () => close());
  // A press outside the bar closes the list (not the bar or its hits).
  const onDocPointerDown = (e) => {
    if (listOpen && !bar.contains(e.target)) setListOpen(false);
  };
  document.addEventListener("pointerdown", onDocPointerDown, true);

  function open() {
    bar.style.display = "";
    input.focus();
    input.select();
  }

  function close() {
    if (bar.style.display === "none") return;
    clearTimeout(timer);
    bar.style.display = "none";
    listOpen = false;
    input.value = "";
    search.clear();
    onClose?.();
  }

  return {
    open,
    close,
    isOpen: () => bar.style.display !== "none",
    destroy() {
      clearTimeout(timer);
      search.onChange(null);
      document.removeEventListener("pointerdown", onDocPointerDown, true);
      bar.remove();
    },
  };
}
