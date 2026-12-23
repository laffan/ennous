/**
 * Style editor — the colours, one table with a Light and a Dark column:
 * the theme, the five colours a style may override, the caret's, and the
 * caret's glow. Overrides live in the draft's `lightColors` /
 * `darkColors`; anything unset shows what is actually drawn, so a first
 * drag starts from the colour on screen.
 *
 * The line indicator's colour is beside the indicator itself
 * (style-modal-line-indicator.js): one set to "None" has no colour.
 *
 * The glow's rows exist only for a custom caret (the system's wears
 * none), and its colour only while that appearance glows. The draft
 * keeps the retired single `cursorGlow` in lockstep (on when either
 * appearance glows), for older clients reading the same JSON.
 */
import { getThemeById, themeList } from "../themes/index.js";
import { switchBox } from "../ui/controls.js";
import { openMenu } from "../ui/menu.js";
import { glowForAppearance } from "../editor/cursor-options.js";
import { resolveCursorMode } from "./styles-panel-shared.js";
import { themeColorFor, seedColorsFromTheme } from "./style-modal-preview.js";
import { appearanceTable, colorCell, menuField, onColor } from "./style-form.js";

const COLORS = [["bg", "Background"], ["fg", "Text"], ["header", "Headings"], ["links", "Links"], ["selection", "Selection"]];

const mapFor = (draft, tab) => (tab === "light" ? (draft.lightColors ||= {}) : (draft.darkColors ||= {}));
const themeIdFor = (draft, tab) => (tab === "light" ? draft.lightThemeId : draft.darkThemeId);

/** What is drawn when a colour has no override. A custom caret takes the
 *  theme's heading colour (block-cursor.js#resolveCursorPaint); the glow
 *  takes the caret's. */
function defaultColor(draft, key, tab, mode) {
  const themeId = themeIdFor(draft, tab);
  if (key === "cursorGlow" && mapFor(draft, tab).cursor) return mapFor(draft, tab).cursor;
  if (key.startsWith("cursor") && mode !== "system") {
    const heading = getThemeById(themeId)?.headingColor;
    if (heading) return heading;
  }
  return themeColorFor(key, themeId, tab);
}

export function renderColorTable(draft, settings) {
  const mode = resolveCursorMode(draft, settings);
  const cell = (key, name, tab) => {
    const set = mapFor(draft, tab)[key];
    const unset = defaultColor(draft, key, tab, mode);
    return colorCell(set || unset, {
      label: `${name}, ${tab}`,
      attrs: `data-color-key="${key}"`,
      reset: !!set && set.toLowerCase() !== unset.toLowerCase(),
    });
  };
  const colorRow = ([key, name]) => [name, cell(key, name, "light"), cell(key, name, "dark")];
  const theme = (tab) => menuField(`style-theme-${tab}`, getThemeById(themeIdFor(draft, tab))?.name || "Choose", { label: `Theme, ${tab}` });
  const rows = [["Theme", theme("light"), theme("dark")], ...COLORS.map(colorRow), colorRow(["cursor", "Caret"])];
  if (mode !== "system") {
    const glows = (tab) => glowForAppearance(draft, tab);
    const glow = (tab) => switchBox(`style-cursor-glow-${tab}`, glows(tab), { "aria-label": `Caret glow, ${tab}` });
    const glowColor = (tab) => (glows(tab) ? cell("cursorGlow", "Glow", tab) : "");
    rows.push(["Caret glow", glow("light"), glow("dark")]);
    if (glows("light") || glows("dark")) rows.push(["Glow colour", glowColor("light"), glowColor("dark")]);
  }
  return appearanceTable(rows);
}

/**
 * `showAppearance(tab)` turns the preview to the column being edited;
 * `hoverTheme(id | null)` tries a theme on it; `render` rebuilds the form.
 */
export function bindColorTable(root, { draft, showAppearance, hoverTheme, updatePreview, scheduleSave, render }) {
  const table = root.querySelector(".style-table");
  const tabOf = (el) => el.closest("[data-appearance]").dataset.appearance;

  for (const input of table.querySelectorAll("input[data-color-key]")) {
    onColor(input, (value) => {
      mapFor(draft, tabOf(input))[input.dataset.colorKey] = value;
      showAppearance(tabOf(input));
      updatePreview();
      scheduleSave();
    });
  }
  for (const btn of table.querySelectorAll("[data-reset]")) {
    btn.addEventListener("click", () => {
      delete mapFor(draft, tabOf(btn))[btn.dataset.colorKey];
      showAppearance(tabOf(btn));
      render();
      scheduleSave();
    });
  }
  for (const tab of ["light", "dark"]) {
    const btn = table.querySelector(`#style-theme-${tab}`);
    btn.addEventListener("click", () => {
      showAppearance(tab);
      // Its own kind first; the rest are there for anyone who wants a
      // light page at night.
      const other = tab === "light" ? "dark" : "light";
      const items = [tab, other].flatMap((type) => themeList.filter((t) => t.type === type).map((t) => ({
        label: t.name, value: t.id, group: type === "light" ? "Light" : "Dark", current: t.id === themeIdFor(draft, tab),
        onPick: () => {
          draft[`${tab}ThemeId`] = t.id;
          seedColorsFromTheme(draft, tab, t.id);
          render();
          scheduleSave();
        },
      })));
      openMenu(btn, items, { align: "start", label: "Theme", onHover: (it) => hoverTheme(it?.value ?? null) });
    });
    table.querySelector(`#style-cursor-glow-${tab}`)?.addEventListener("change", () => {
      // Both halves are written once either is touched, so the legacy
      // single flag stops standing in for the other appearance.
      const on = (t) => !!table.querySelector(`#style-cursor-glow-${t}`).checked;
      draft.cursorGlowLight = on("light");
      draft.cursorGlowDark = on("dark");
      draft.cursorGlow = draft.cursorGlowLight || draft.cursorGlowDark;
      showAppearance(tab);
      render();
      scheduleSave();
    });
  }
}
