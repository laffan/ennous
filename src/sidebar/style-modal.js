/**
 * The style editor's form (left) and live preview (right), mounted by
 * style-editor-modal.js into its pane for whichever style is chosen.
 * Edits save themselves on a short debounce.
 *
 * The form is one column of labels and one of controls (style-form.js);
 * whatever a style keeps separately for each appearance has a Light and a
 * Dark column. The preview shows one of the two — its own switch says
 * which, and editing a colour in either column turns it to that one.
 */
import { escAttr, migrateStyle } from "./styles-panel-shared.js";
import { renderColorTable, bindColorTable } from "./style-modal-colors.js";
import { renderCursorSection, bindCursorSection } from "./style-modal-cursor.js";
import { renderPostSection, bindPostSection, endPostPreview } from "./style-modal-post.js";
import { renderLineIndicatorRows, bindLineIndicatorRows } from "./style-modal-line-indicator.js";
import { renderBackgroundSection, bindBackgroundSection, downloadStyleJson, endBackgroundPreview } from "./style-modal-background.js";
import { field, menuField, onSlider, onSwitch, sliderField, switchField } from "./style-form.js";
import { applyActiveStyle } from "../style-application.js";
import { segmented } from "../ui/controls.js";
import { ICON_MORE, iconButton } from "../ui/icons.js";
import { openMenu } from "../ui/menu.js";
import { installColorPickers } from "../ui/color-picker.js";
import { PREVIEW_MD, fontFallback, formatPreviewHtml, updatePreview as renderPreview } from "./style-modal-preview.js";
import {
  resolveHeadingSize, legacyHeaderScale, HEADING_SIZE_MIN, HEADING_SIZE_MAX,
} from "../editor/markdown-highlight.js";

const builtInFonts = ["Source Sans Pro", "Source Serif Pro", "Libre Franklin", "Libre Baskerville", "Karla", "Lora", "EB Garamond", "Inter", "Fira Code", "iA Writer Duo", "iA Writer Mono", "iA Writer Quattro"];
const systemFonts = [
  "Arial", "Avenir", "Avenir Next", "Baskerville", "Courier New",
  "Futura", "Garamond", "Georgia", "Gill Sans", "Helvetica",
  "Helvetica Neue", "Lucida Grande", "Menlo", "Monaco", "Optima",
  "Palatino", "SF Mono", "SF Pro", "Times New Roman", "Verdana",
];

/** Build a Style-shaped draft from global AppSettings — used when editing the Default style. */
function buildDefaultDraftFromSettings(state) {
  const s = state.settings;
  return {
    id: "__default__",
    name: "Default",
    fontFamily: s.fontFamily || null,
    fontSize: s.fontSize || null,
    lineHeight: s.lineHeight || null,
    lightThemeId: s.lightTheme || "ayuLight",
    darkThemeId: s.darkTheme || "dracula",
    lightColors: s.defaultLightColors ? { ...s.defaultLightColors } : {},
    darkColors: s.defaultDarkColors ? { ...s.defaultDarkColors } : {},
    suppressHeaderSize: !!s.normalizeHeaders,
    suppressHeaderColor: !!s.normalizeHeaderColor,
    underlineHeaders: !!s.underlineHeaders,
    headerScale: s.headerScale != null ? s.headerScale : 1.0,
    headingSize: resolveHeadingSize(s) ?? 1,
    blockCursor: !!s.blockCursor,
    cursorMode: s.cursorMode || (s.blockCursor ? "block" : "system"),
    cursorGlow: !!s.cursorGlow,
    cursorGlowLight: s.cursorGlowLight,
    cursorGlowDark: s.cursorGlowDark,
    cursorGlowIntensity: s.cursorGlowIntensity,
    cursorBlink: s.cursorBlink,
    cursorIdleAnimation: s.cursorIdleAnimation,
    lineIndicator: s.lineIndicator || "none",
    lineIndicatorUnderlineThickness: s.lineIndicatorUnderlineThickness ?? null,
    lineIndicatorHighlightThickness: s.lineIndicatorHighlightThickness ?? null,
    lineIndicatorFullWidth: s.lineIndicatorFullWidth ?? null,
    // Default style's post + background layers ride top-level
    // AppSettings fields so they persist alongside the other
    // Default-only knobs. `shaderLayer` is the retired single-overlay
    // shape; it comes along so migrateStyle can derive from it.
    shaderLayer: s.shaderLayer ? { ...s.shaderLayer } : null,
    postLayers: Array.isArray(s.postLayers)
      ? JSON.parse(JSON.stringify(s.postLayers))
      : s.postLayers ?? null,
    // Left raw (possibly undefined) so migrateStyle can seed it from a
    // legacy `shaderLayer.enabled` rather than reading absent as "on".
    postProcessingEnabled: s.postProcessingEnabled,
    backgroundLayers: Array.isArray(s.backgroundLayers)
      ? JSON.parse(JSON.stringify(s.backgroundLayers))
      : s.backgroundLayers ?? null,
    backgroundLayersEnabled: s.backgroundLayersEnabled !== false,
  };
}

/**
 * @param {object} state
 * @param {object|"__default__"|null} existingStyle  A style, the Default
 *   (the global settings), or null for a new one.
 * @param {() => void} onDone  After each save.
 * @param {object} options
 * @param {HTMLElement} options.host
 * @param {(id: string) => void} options.onDuplicate  Copy this style.
 * @param {(id: string) => void} options.onDelete  Drop it (confirmed).
 * @returns {{ close(): void, flush(): void }}
 */
export function openStyleModal(state, existingStyle, onDone, { host: root, onDuplicate, onDelete }) {
  const isDefault = existingStyle === "__default__";
  const isNew = !existingStyle;
  const draft = isDefault
    // migrateStyle also normalizes the Default draft's legacy fields —
    // most importantly a WebGL2 shaderLayer, which now lives on as a
    // webgl background layer instead of a Post Processing overlay.
    ? migrateStyle(buildDefaultDraftFromSettings(state))
    : existingStyle
      ? JSON.parse(JSON.stringify(migrateStyle(existingStyle)))
      : {
          id: "", name: "", fontFamily: null, fontSize: null, lineHeight: null,
          lightThemeId: state.settings.lightTheme || "ayuLight",
          darkThemeId: state.settings.darkTheme || "dracula",
          lightColors: {}, darkColors: {},
          backgroundLayers: [],
        };

  // The half of the style the preview shows, starting with the one on
  // screen now.
  const { appearance } = state.settings;
  let shown = appearance === "light" || appearance === "sepia" ? "light"
    : appearance === "auto" && !window.matchMedia("(prefers-color-scheme: dark)").matches ? "light" : "dark";
  // A theme or font under the pointer in its menu wins over the draft in
  // the preview (null: nothing hovered; "" is the default font).
  let hoveredTheme = null;
  let hoveredFont = null;

  // Every colour in here opens the in-app picker instead of the
  // platform's colour panel; re-rendered sections are picked up.
  const disposeColorPickers = installColorPickers(root);

  // ── autosave ────────────────────────────────────────────────────────────
  // Edits flush to settings on a short debounce — there are no Save /
  // Cancel buttons. New user styles materialise on the first edit
  // (using the typed name or "Untitled" as a placeholder) and become
  // ordinary updates from then on.
  let createdNewStyle = !isNew;
  let saveTimer = null;
  // Set once the user deletes this style from the settings pane. The host
  // (Edit Styles shell) tears this editor down and remounts on Default, but
  // its `flush()` would otherwise re-commit the draft — and since the style
  // was just removed from `state.settings.styles`, applyDraftLive would
  // happily push it straight back. The guard makes every save path a no-op.
  let deleted = false;

  function applyDraftLive() {
    if (deleted) return;
    if (isDefault) {
      Object.assign(state.settings, {
        fontFamily: draft.fontFamily || state.settings.fontFamily,
        fontSize: draft.fontSize || state.settings.fontSize,
        lineHeight: draft.lineHeight || state.settings.lineHeight,
        lightTheme: draft.lightThemeId || state.settings.lightTheme,
        darkTheme: draft.darkThemeId || state.settings.darkTheme,
        defaultLightColors: draft.lightColors || {},
        defaultDarkColors: draft.darkColors || {},
        normalizeHeaders: !!draft.suppressHeaderSize,
        normalizeHeaderColor: !!draft.suppressHeaderColor,
        underlineHeaders: !!draft.underlineHeaders,
        headerScale: draft.headerScale != null ? draft.headerScale : 1.0,
        headingSize: resolveHeadingSize(draft) ?? 1,
        blockCursor: !!draft.blockCursor,
        cursorMode: draft.cursorMode || (draft.blockCursor ? "block" : "system"),
        cursorGlow: !!draft.cursorGlow,
        cursorGlowLight: draft.cursorGlowLight ?? null,
        cursorGlowDark: draft.cursorGlowDark ?? null,
        cursorGlowIntensity: draft.cursorGlowIntensity ?? null,
        cursorBlink: draft.cursorBlink ?? null,
        cursorIdleAnimation: draft.cursorIdleAnimation ?? null,
        lineIndicator: draft.lineIndicator || "none",
        lineIndicatorUnderlineThickness: draft.lineIndicatorUnderlineThickness ?? null,
        lineIndicatorHighlightThickness: draft.lineIndicatorHighlightThickness ?? null,
        lineIndicatorFullWidth: draft.lineIndicatorFullWidth ?? null,
        shaderLayer: draft.shaderLayer || null,
        postLayers: draft.postLayers || null,
        postProcessingEnabled: draft.postProcessingEnabled !== false,
        backgroundLayers: draft.backgroundLayers || null,
        backgroundLayersEnabled: draft.backgroundLayersEnabled !== false,
      });
    } else {
      const name = (draft.name || "").trim() || "Untitled";
      draft.name = name;
      delete draft._migrated;
      if (!state.settings.styles) state.settings.styles = [];
      if (!createdNewStyle) {
        draft.id = "style_" + Date.now();
        state.settings.styles.push(draft);
        createdNewStyle = true;
      } else {
        const idx = state.settings.styles.findIndex(s => s.id === draft.id);
        if (idx >= 0) state.settings.styles[idx] = draft;
        else state.settings.styles.push(draft);
      }
    }
    // `style-changed` → applyActiveStyle repaints the editor; `settings-changed`
    // re-runs editor.js's listener so font-size / line-height / block-cursor
    // edits land live instead of only on re-selecting the style.
    state.emit("style-changed");
    state.emit("settings-changed");
  }

  function commitDraft() {
    applyDraftLive();
    if (isDefault) {
      state.updateSettings({
        fontFamily: state.settings.fontFamily,
        fontSize: state.settings.fontSize,
        lineHeight: state.settings.lineHeight,
        lightTheme: state.settings.lightTheme,
        darkTheme: state.settings.darkTheme,
        defaultLightColors: state.settings.defaultLightColors,
        defaultDarkColors: state.settings.defaultDarkColors,
        normalizeHeaders: state.settings.normalizeHeaders,
        normalizeHeaderColor: state.settings.normalizeHeaderColor,
        underlineHeaders: state.settings.underlineHeaders,
        headerScale: state.settings.headerScale,
        headingSize: state.settings.headingSize,
        blockCursor: state.settings.blockCursor,
        cursorMode: state.settings.cursorMode,
        cursorGlow: state.settings.cursorGlow,
        cursorGlowLight: state.settings.cursorGlowLight,
        cursorGlowDark: state.settings.cursorGlowDark,
        cursorGlowIntensity: state.settings.cursorGlowIntensity,
        cursorBlink: state.settings.cursorBlink,
        cursorIdleAnimation: state.settings.cursorIdleAnimation,
        lineIndicator: state.settings.lineIndicator || "none",
        lineIndicatorUnderlineThickness: state.settings.lineIndicatorUnderlineThickness ?? null,
        lineIndicatorHighlightThickness: state.settings.lineIndicatorHighlightThickness ?? null,
        lineIndicatorFullWidth: state.settings.lineIndicatorFullWidth ?? null,
        shaderLayer: state.settings.shaderLayer || null,
        postLayers: state.settings.postLayers || null,
        postProcessingEnabled: state.settings.postProcessingEnabled,
        backgroundLayers: state.settings.backgroundLayers || null,
        backgroundLayersEnabled: state.settings.backgroundLayersEnabled,
      });
    } else {
      state.updateSettings({ styles: state.settings.styles });
    }
    if (onDone) onDone();
  }

  function scheduleSave() {
    if (deleted) return;
    applyDraftLive();
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; commitDraft(); }, 200);
  }

  // A burst of edits (a slider drag) applies once it rests rather than on
  // every tick; `flushSaveIdle` applies a pending burst at once.
  let idleTimer = null;
  function scheduleSaveIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { idleTimer = null; scheduleSave(); }, 150);
  }
  function flushSaveIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    scheduleSave();
  }

  function flushSave() {
    // A burst still resting has not been applied or saved yet: commit it.
    const resting = !!idleTimer;
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    if (resting && !deleted) {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      commitDraft();
      return;
    }
    if (deleted) { if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; } return; }
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; commitDraft(); }
  }

  function close() {
    flushSave();
    disposeColorPickers();
    root.innerHTML = "";
    // Drop both modal-driven previews, then re-apply the active style
    // so its own layers take the screen back. Background first: each
    // releases its scoped-preview lock synchronously, so the
    // applyActiveStyle inside endPostPreview can re-mount everything.
    endBackgroundPreview();
    endPostPreview(applyActiveStyle, state);
  }

  const save = () => { updatePreview(); scheduleSave(); };
  const defaultFont = state.settings.fontFamily || "EB Garamond";
  const px = (v) => `${v}px`;
  const times = (v) => `${v.toFixed(2)}×`;
  const lines = (v) => v.toFixed(2);

  function formHtml() {
    const font = draft.fontFamily;
    const size = draft.fontSize || state.settings.fontSize || 20;
    const lineHeight = draft.lineHeight || state.settings.lineHeight || 1.6;
    const heading = resolveHeadingSize(draft) ?? 1;
    const title = isDefault ? `<h2 class="ui-title">Default</h2>`
      : `<input type="text" id="style-name" class="ui-title" value="${escAttr(draft.name)}" placeholder="${isNew ? "New style" : "Untitled"}" spellcheck="false" aria-label="Style name" />`;
    return `<header class="style-form-head">${title}${iconButton(ICON_MORE, "Style actions", { attrs: 'id="style-actions" aria-haspopup="menu"' })}</header>
      <section class="style-section">${renderColorTable(draft, state.settings)}</section>
      <section class="style-section">
        <h3 class="ui-label">Text</h3>
        ${field("Font", menuField("style-font", font || `Default (${defaultFont})`, { style: `font-family: ${fontFallback(font || defaultFont)}` }), { id: "style-font" })}
        ${sliderField("style-font-size", "Size", { min: 12, max: 36, step: 1, value: size, text: px(size) })}
        ${sliderField("style-line-height", "Line height", { min: 1, max: 2.5, step: 0.05, value: lineHeight, text: lines(+lineHeight) })}
        ${renderLineIndicatorRows(draft)}
      </section>
      <section class="style-section">
        <h3 class="ui-label">Headings</h3>
        ${switchField("style-heading-color", "Use the heading colour", !draft.suppressHeaderColor)}
        ${switchField("style-underline-headers", "Underline", draft.underlineHeaders)}
        ${switchField("style-heading-sizes", "Larger by level", !draft.suppressHeaderSize)}
        ${draft.suppressHeaderSize ? "" : sliderField("style-header-scale", "Scale", {
          min: HEADING_SIZE_MIN, max: HEADING_SIZE_MAX, step: 0.05, value: heading, text: times(heading) })}
      </section>
      ${renderCursorSection(draft, state.settings)}
      ${renderPostSection(draft)}
      ${renderBackgroundSection(draft)}`;
  }

  root.innerHTML = `<div class="style-form"></div>
    <div class="style-divider" role="separator" aria-orientation="horizontal"></div>
    <div class="style-preview">
      <header><h3 class="ui-label">Preview</h3>${segmented({ options: [["light", "Light"], ["dark", "Dark"]], value: shown, label: "Preview" })}</header>
      <div class="style-modal-preview" id="style-preview-pane">
        <div class="style-preview-content">${formatPreviewHtml(PREVIEW_MD)}</div>
        <div class="style-preview-cursor-demo preview-active-line">
          <span class="preview-selected">clarity</span><span class="preview-cursor"></span> is.
        </div>
      </div>
    </div>`;
  const form = root.querySelector(".style-form");
  let previewLayers = null; // pushes the background layers for `shown`

  function updatePreview() {
    renderPreview(state, root, draft, shown, { themeId: hoveredTheme, fontFamily: hoveredFont });
  }

  function showAppearance(tab) {
    if (tab === shown) return;
    shown = tab;
    for (const b of root.querySelectorAll(".style-preview header [data-value]")) b.setAttribute("aria-pressed", String(b.dataset.value === tab));
    updatePreview();
    previewLayers?.();
  }
  root.querySelector(".style-preview header").addEventListener("click", (e) => {
    const b = e.target.closest("[data-value]");
    if (b) showAppearance(b.dataset.value);
  });
  bindDivider(root);

  /** Rebuild the form, keeping its scroll and the control in use. */
  function render() {
    const { scrollTop } = form;
    const at = form.contains(document.activeElement) ? document.activeElement.id : "";
    hoveredTheme = null;
    hoveredFont = null;
    form.innerHTML = formHtml();
    bind();
    updatePreview();
    form.scrollTop = scrollTop;
    if (at) document.getElementById(at)?.focus({ preventScroll: true });
  }

  function bind() {
    form.querySelector("#style-name")?.addEventListener("input", (e) => { draft.name = e.target.value; scheduleSave(); });
    const actions = form.querySelector("#style-actions");
    actions.addEventListener("click", () => openMenu(actions, styleActions(), { label: "Style actions" }));

    const fontBtn = form.querySelector("#style-font");
    fontBtn.addEventListener("click", () => openMenu(fontBtn, [["", defaultFont], ...builtInFonts.map((f) => [f, f, "Built in"]), ...systemFonts.map((f) => [f, f, "System"])]
      .map(([value, face, group]) => ({
        value, group, label: value || `Default (${face})`, style: `font-family: ${fontFallback(face)}`, current: (draft.fontFamily || "") === value,
        onPick: () => { draft.fontFamily = value || null; render(); scheduleSave(); },
      })), { align: "start", label: "Font", onHover: (it) => { hoveredFont = it ? it.value : null; updatePreview(); } }));

    onSlider(form, "#style-font-size", px, (v) => { draft.fontSize = v; save(); });
    onSlider(form, "#style-line-height", lines, (v) => { draft.lineHeight = v; save(); });
    onSwitch(form, "#style-heading-color", (on) => { draft.suppressHeaderColor = !on; save(); });
    onSwitch(form, "#style-underline-headers", (on) => { draft.underlineHeaders = on; save(); });
    onSwitch(form, "#style-heading-sizes", (on) => { draft.suppressHeaderSize = !on; render(); scheduleSave(); });
    // Heading size: 0 is the body size, 1 the default progression. The
    // preview follows every tick; the app-wide restyle (every editor's
    // highlight rebuilt) waits for the slider to rest, since running it
    // per tick is what made the drag stutter.
    onSlider(form, "#style-header-scale", times, (v) => {
      draft.headingSize = v;
      draft.headerScale = legacyHeaderScale(v);
      updatePreview();
      scheduleSaveIdle();
    });
    form.querySelector("#style-header-scale")?.addEventListener("change", flushSaveIdle);

    const ctx = { draft, render, scheduleSave, showAppearance, updatePreview, onLive: save };
    bindColorTable(form, { ...ctx, hoverTheme: (id) => { hoveredTheme = id; updatePreview(); } });
    bindLineIndicatorRows(form, draft, ctx);
    bindCursorSection(form, draft, ctx);
    bindPostSection(root, draft, scheduleSave);
    previewLayers = bindBackgroundSection(root, draft, scheduleSave, () => shown);
  }

  function styleActions() {
    const exportIt = { label: "Export", onPick: () => { flushSave(); downloadStyleJson({ ...draft, name: draft.name || "Default" }); } };
    const duplicate = { label: "Duplicate", onPick: () => { flushSave(); onDuplicate({ ...draft, name: draft.name || "Default" }); } };
    if (isDefault) return [duplicate, exportIt];
    const rename = { label: "Rename", onPick: () => form.querySelector("#style-name").select() };
    return createdNewStyle ? [rename, duplicate, exportIt, { label: "Delete", danger: true, onPick: confirmDelete }] : [rename];
  }

  async function confirmDelete() {
    const { showDeleteConfirmModal } = await import("./files-panel-shared.js");
    showDeleteConfirmModal("Delete style", `Delete the style "${draft.name || "Untitled"}"? This can't be undone.`, () => {
      // Stop this editor from saving the style back, then let the host
      // drop it and mount the Default.
      deleted = true;
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      onDelete(draft.id);
    });
  }

  render();
  return { close, flush: flushSave };
}

/** In a narrow window the preview is above the form; the bar between them
 *  drags. */
function bindDivider(root) {
  const divider = root.querySelector(".style-divider");
  const preview = root.querySelector(".style-preview");
  divider.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = preview.getBoundingClientRect().height;
    const room = root.getBoundingClientRect().height;
    divider.setPointerCapture(e.pointerId);
    const onMove = (me) => { preview.style.flexBasis = `${Math.max(120, Math.min(room - 120, startH + me.clientY - startY))}px`; };
    const onUp = () => {
      divider.removeEventListener("pointermove", onMove);
      divider.removeEventListener("pointerup", onUp);
      divider.removeEventListener("pointercancel", onUp);
    };
    divider.addEventListener("pointermove", onMove);
    divider.addEventListener("pointerup", onUp);
    divider.addEventListener("pointercancel", onUp);
  });
}

// The three-column Edit Styles entry point lives in `style-editor-modal.js`
// so this file stays under the 700-line repo cap. Re-exported here for
// callers that import from the historical location.
export { openStyleEditorModal } from "./style-editor-modal.js";

