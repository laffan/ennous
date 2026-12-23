/**
 * Change icon — the one picker behind every custom-icon entry point:
 * the palette's "Change Desk Icon" and the "Change icon" row-menu entry
 * on folders and projects.
 *
 * The picker only chooses; the caller owns where the choice is stored
 * (`node.icon` on a folder or project, `desksMeta[deskId].icon` on a
 * desk). `onPick(name)` receives an icon name from the tiny-icons set,
 * or `null` for "Reset to default", and the modal closes either way.
 *
 * A search field over a grid of the whole set drawn at 30 px — the size
 * the desk switcher shows a desk's icon at. Typing filters the grid by
 * name and by each icon's search words, best match first; Return takes
 * the first icon still showing. It opens over the New desk dialog, which
 * stays put.
 */

import { escAttr } from "./controls.js";
import { openDialog } from "./dialog.js";
import { CUSTOM_ICON_NAMES, customIconSvg, customIconLabel, isCustomIcon, searchCustomIcons } from "./custom-icons.js";

/**
 * @param {{ title: string, subject: string, current: string|null,
 *           defaultIcon: string, onPick: (name: string|null) => void }} opts
 *   `subject` names what is being changed (the desk / folder / project);
 *   `defaultIcon` is the stock glyph's SVG markup, shown on the reset
 *   button so it says what resetting gives back.
 */
export function openIconPicker({ title, subject, current, defaultIcon, onPick }) {
  const active = isCustomIcon(current) ? current : null;
  const cells = CUSTOM_ICON_NAMES.map((name) => {
    const label = escAttr(customIconLabel(name));
    return `<button type="button" class="icon-picker-cell" aria-pressed="${name === active}"
      data-icon="${name}" title="${label}" aria-label="${label}">${customIconSvg(name, "icon-picker-glyph")}</button>`;
  }).join("");
  const dialog = openDialog({
    title,
    className: "icon-picker",
    width: 404,
    over: true,
    body: `
      <div class="icon-picker-subject">
        <span class="icon-picker-subject-icon">${active ? customIconSvg(active, "icon-picker-subject-glyph") : defaultIcon}</span>
        <span class="icon-picker-subject-name">${escAttr(subject)}</span>
      </div>
      <input class="ui-field icon-picker-search" type="search" data-own-keys="Enter" placeholder="Search by name or idea — pen, sea, night…" aria-label="Search icons"
             autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" />
      <div class="icon-picker-grid" role="group" aria-label="Icons">${cells}</div>
      <p class="ui-help icon-picker-empty" hidden>No icon matches.</p>`,
    buttons: [
      ...(active ? [{ id: "reset", label: "Reset to default", kind: "quiet", start: true, run: () => onPick(null) }] : []),
    ],
  });
  const search = dialog.el.querySelector(".icon-picker-search");
  const grid = dialog.el.querySelector(".icon-picker-grid");
  const empty = dialog.el.querySelector(".icon-picker-empty");
  const choose = (name) => {
    dialog.close();
    onPick(name);
  };
  grid.addEventListener("click", (e) => {
    const cell = e.target.closest(".icon-picker-cell");
    if (cell) choose(cell.dataset.icon);
  });

  // Matches names and each icon's search words (custom-icon-keywords.js)
  // and lays the hits out best first, so Enter takes the likeliest one.
  const cellByName = new Map([...grid.children].map((c) => [c.dataset.icon, c]));
  search.addEventListener("input", () => {
    const hits = searchCustomIcons(search.value);
    const shown = new Set(hits);
    for (const [name, cell] of cellByName) cell.hidden = !shown.has(name);
    for (const name of hits) grid.appendChild(cellByName.get(name));
    grid.scrollTop = 0;
    empty.hidden = hits.length > 0;
  });
  search.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const first = [...grid.children].find((c) => !c.hidden);
    if (first) choose(first.dataset.icon);
  });

  search.focus();
  grid.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
}
