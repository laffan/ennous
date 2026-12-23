/**
 * The style editor — three columns: every style, as cards
 * (style-rail-cards.js); the chosen one's settings; a live preview. The
 * last two are style-modal.js, mounted afresh for each style, which
 * flushes what was pending on the one before. Choosing a style here also
 * makes it the one in use.
 */
import { openStyleModal } from "./style-modal.js";
import { styleCardHtml, paintStyleCards } from "./style-rail-cards.js";
import { button, installSliderFill, segmented } from "../ui/controls.js";
import { ICON_CLOSE, iconButton } from "../ui/icons.js";
import appearanceLightRaw from "./sidebar_icons/appearance-light.svg?raw";
import appearanceDarkRaw from "./sidebar_icons/appearance-dark.svg?raw";
import appearanceAutoRaw from "./sidebar_icons/appearance-auto.svg?raw";
import { isMidnightActive } from "../midnight/midnight-mode.js";
import { setMidnightMode, chooseAppearance, currentAppearanceChoice } from "../midnight/midnight-controller.js";
import { MIDNIGHT_ICON } from "../midnight/midnight-icon.js";
import { showNotice } from "../ui/dialog.js";

const APPEARANCES = [["light", appearanceLightRaw, "Light"], ["dark", appearanceDarkRaw, "Dark"], ["auto", appearanceAutoRaw, "System"], ["midnight", MIDNIGHT_ICON, "Midnight"]];

export function openStyleEditorModal(state) {
  const backdrop = document.createElement("div");
  backdrop.className = "style-editor-backdrop";
  backdrop.innerHTML = `
    <div class="style-editor-modal ui" role="dialog" aria-label="Styles">
      <div class="style-editor-rail">
        <div class="style-editor-rail-midnight"></div>
        <div class="style-editor-rail-list"></div>
        <div class="style-editor-rail-add">${button("New style", { attrs: { "data-rail": "new" } })}${button("Import", { kind: "quiet", attrs: { "data-rail": "import" } })}</div>
        <div class="style-editor-rail-appearance"><span class="ui-help">App appearance</span><div></div></div>
      </div>
      <div class="style-editor-pane"></div>
      ${iconButton(ICON_CLOSE, "Close", { className: "style-editor-close" })}
    </div>`;
  installSliderFill(backdrop);
  document.body.appendChild(backdrop);

  const pane = backdrop.querySelector(".style-editor-pane");
  let activeHandle = null;
  // Begin on the active style — Default if none. Resolved by id.
  let selectedId = state.settings.activeStyleId || "__default__";

  function targetFromId(id) {
    if (id === "__default__") return "__default__";
    const styles = state.settings.styles || [];
    return styles.find((s) => s.id === id) || "__default__";
  }

  function renderRail() {
    const listEl = backdrop.querySelector(".style-editor-rail-list");
    const styles = state.settings.styles || [];
    // Midnight mode is the fourth appearance: while it is on, its button
    // is the lit one, not the stored light / dark / system underneath.
    const appearance = currentAppearanceChoice(state.settings);
    const rows = [];

    // The Default card has no stored style object — synthesize one from
    // the global settings so it gets the same treatment as every user
    // style (its caret options are read off the settings themselves).
    const s = state.settings;
    const defaultStyle = {
      fontFamily: s.fontFamily || null,
      lineHeight: s.lineHeight || null,
      lightThemeId: s.lightTheme || "ayuLight",
      darkThemeId: s.darkTheme || "dracula",
      lightColors: s.defaultLightColors || {},
      darkColors: s.defaultDarkColors || {},
    };

    // A card per style (style-rail-cards.js): its name, then the style
    // in light and in dark, its caret drawn in each.
    rows.push(styleCardHtml(state, "__default__", "Default", selectedId === "__default__", defaultStyle));
    for (const st of styles) {
      rows.push(styleCardHtml(state, st.id, st.name || "Untitled", selectedId === st.id, st));
    }
    listEl.innerHTML = rows.join("");
    paintStyleCards(listEl, state, (id) => (id === "__default__" ? defaultStyle : styles.find((st) => st.id === id)));

    // Midnight mode paints over whichever style is chosen here, so while
    // it is on the list says so — the one place someone would otherwise
    // wonder why picking a style changes nothing on the page.
    const midnightEl = backdrop.querySelector(".style-editor-rail-midnight");
    midnightEl.innerHTML = isMidnightActive(state.settings)
      ? `<div class="midnight-reminder ui-help">Midnight mode is on. ${button("Turn off", { attrs: { "data-action": "midnight-off" } })}</div>`
      : "";

    backdrop.querySelector(".style-editor-rail-appearance div").innerHTML = segmented({
      options: APPEARANCES.map(([mode, svg, name]) => [mode, `<span title="${name}" aria-label="${name}">${svg}</span>`]),
      value: appearance,
      label: "App appearance",
    });
  }

  /** `target`: a style, "__default__", or null for a new one. */
  function mountEditor(target = targetFromId(selectedId)) {
    activeHandle?.flush();
    pane.innerHTML = "";
    activeHandle = openStyleModal(state, target, () => {
      // A new style gets its id with its first edit.
      if (!target) selectedId = (state.settings.styles || []).at(-1)?.id || selectedId;
      // The cards keep up with the edits.
      renderRail();
    }, { host: pane, onDelete: deleteStyleById, onDuplicate: duplicate });
  }

  function duplicate(style) {
    const copy = { ...JSON.parse(JSON.stringify(style)), id: `style_${Date.now()}`, name: `${style.name} copy` };
    delete copy._migrated;
    state.updateSettings({ styles: [...(state.settings.styles || []), copy] });
    choose(copy.id);
  }

  /** Make a style the one in use, and edit it. */
  function choose(id) {
    selectedId = id;
    const activeId = id === "__default__" ? null : id;
    state.setDeskGlobalStyleId(activeId);
    state.updateSettings({ activeStyleId: activeId });
    state.emit("style-changed");
    renderRail();
    mountEditor();
  }

  /** Drop a style and go back to the Default. (The style's own menu asks
   *  first.) */
  function deleteStyleById(id) {
    if (!id || id === "__default__") return;
    const styles = (state.settings.styles || []).filter((st) => st.id !== id);
    const updates = { styles };
    if (state.settings.activeStyleId === id) updates.activeStyleId = null;
    state.updateSettings(updates);
    if (selectedId === id) selectedId = "__default__";
    state.emit("style-changed");
    renderRail();
    mountEditor();
  }

  function close() {
    // The editor's own close() flushes pending edits AND tears down the
    // modal-scoped background / post-processing previews, re-applying the
    // active style so its effects return to the editor surface. A bare
    // flush() here used to strand those previews on a removed DOM node.
    if (activeHandle) activeHandle.close();
    activeHandle = null;
    document.removeEventListener("keydown", escHandler);
    backdrop.remove();
  }
  const escHandler = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", escHandler);

  backdrop.querySelector(".style-editor-close").addEventListener("click", close);
  backdrop.addEventListener("mousedown", (e) => { if (e.target === backdrop) close(); });

  backdrop.querySelector(".style-editor-rail-list").addEventListener("click", (e) => {
    const id = e.target.closest(".style-card")?.dataset.id;
    // (A new style is edited before it is in use, so its card still counts.)
    if (id && (id !== selectedId || id !== (state.settings.activeStyleId || "__default__"))) choose(id);
  });

  // A card is a button to the keyboard too.
  backdrop.querySelector(".style-editor-rail-list").addEventListener("keydown", (e) => {
    if ((e.key !== "Enter" && e.key !== " ") || !e.target.classList?.contains("style-card")) return;
    e.preventDefault();
    e.target.click();
  });

  backdrop.querySelector(".style-editor-rail-midnight").addEventListener("click", async (e) => {
    if (!e.target.closest('[data-action="midnight-off"]')) return;
    await setMidnightMode(state, false);
    renderRail();
  });

  backdrop.querySelector('[data-rail="new"]').addEventListener("click", () => {
    mountEditor(null);
    for (const card of backdrop.querySelectorAll(".style-card")) card.setAttribute("aria-current", "false");
    pane.querySelector("#style-name").focus();
  });

  backdrop.querySelector(".style-editor-rail-appearance").addEventListener("click", async (e) => {
    const mode = e.target.closest("[data-value]")?.dataset.value;
    if (!mode || currentAppearanceChoice(state.settings) === mode) return;
    // Light, Dark and System end midnight mode (it never sits under a
    // light appearance); Midnight starts it. Same path as the palette.
    await chooseAppearance(state, mode);
    renderRail();
    mountEditor();
  });

  // === Import styles from JSON ===
  const importInput = document.createElement("input");
  importInput.type = "file";
  importInput.accept = "application/json,.json";
  importInput.style.display = "none";
  backdrop.appendChild(importInput);

  function importStylesFromText(text) {
    let data;
    try { data = JSON.parse(text); } catch { void showNotice("Couldn't import styles", "That isn't valid JSON."); return; }
    let incoming = [];
    if (Array.isArray(data)) incoming = data;
    else if (data && Array.isArray(data.styles)) incoming = data.styles;
    else if (data && data.style && typeof data.style === "object") incoming = [data.style];
    else if (data && typeof data === "object") incoming = [data];
    incoming = incoming.filter((s) => s && typeof s === "object");
    if (!incoming.length) { void showNotice("Couldn't import styles", "There are no styles in that file."); return; }

    const existing = state.settings.styles || [];
    const names = new Set(existing.map((s) => s.name));
    const added = [];
    for (const s of incoming) {
      const copy = { ...s, id: "style_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7) };
      let nm = copy.name || "Imported Style";
      let i = 2;
      while (names.has(nm)) nm = `${copy.name || "Imported Style"} (${i++})`;
      copy.name = nm;
      names.add(nm);
      added.push(copy);
    }
    state.updateSettings({ styles: [...existing, ...added] });
    selectedId = added[added.length - 1].id;
    renderRail();
    mountEditor();
  }

  importInput.addEventListener("change", () => {
    const file = importInput.files && importInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { importStylesFromText(String(reader.result || "")); importInput.value = ""; };
    reader.readAsText(file);
  });
  backdrop.querySelector('[data-rail="import"]').addEventListener("click", () => importInput.click());

  renderRail();
  mountEditor();
}
