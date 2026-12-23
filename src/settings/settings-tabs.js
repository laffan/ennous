/**
 * Settings tab rendering — entry point. Each render function takes
 * the settings object and returns markup built from ui/controls.js and
 * settings-markup.js. Larger tabs are split
 * into sibling files and re-exported here so settings-window.js can
 * import everything from one place:
 *   - settings-tabs-shortcuts.js   (Shortcuts tab + categories)
 *   - settings-tabs-sync.js        (Recovery / iCloud / Log tab)
 *   - settings-tabs-zotero.js      (Zotero tab)
 *   - settings-tabs-dry.js         (D.R.Y. tab)
 *   - settings-tabs-debug.js       (Build Info / Desk Storage / Activity Log)
 */
import { renderFlagsTab } from "../overview/overview-settings.js";
import { describeTripleTap } from "../ui/triple-tap-gestures.js";
import { row, select, segmented, slider, switchBox } from "../ui/controls.js";
import { escHtml, group, note } from "./settings-markup.js";

// Shared by the Show Shortcuts modal, which imports them from here.
export { escHtml, escAttr } from "./settings-markup.js";

// iPadOS 13+ reports as Macintosh; accept any positive maxTouchPoints
// (real Macs expose 0; some WKWebView versions on iPad only expose 1).
export function isIOSSettings() {
  if (/iPad|iPhone|iPod/.test(navigator.userAgent || "")) return true;
  const tp = navigator.maxTouchPoints || 0;
  return /Mac/i.test(navigator.platform || "") && tp > 0;
}

// Re-export sibling-file APIs so settings-window.js's single import
// statement keeps working without touching every call site.
export {
  shortcutCategories, shortcutDefs, normalizeShortcut, findConflict,
  renderShortcutsTab, renderShortcutKeys,
} from "./settings-tabs-shortcuts.js";
export { renderSyncTab } from "./settings-tabs-sync.js";
export { renderZoteroTab } from "./settings-tabs-zotero.js";
export { renderProofreadTab, bindProofreadTab } from "./settings-tabs-proofread.js";

export { renderDryTab, bindDryTab } from "./settings-tabs-dry.js";

// ===== General Tab =====
export function renderGeneralTab(s) {
  const onOff = (id, label, on) => row({ label, for: id, control: switchBox(id, on) });
  // Menu bar / dock visibility and always-on-top are Mac window
  // management; iOS has neither, so the rows aren't offered there.
  const windowRows = isIOSSettings() ? [
    onOff("setting-touch-mode", "Touch mode", s.touchMode),
    onOff("setting-hide-system-chrome", "Hide status bar in full screen", s.hideSystemChrome !== false),
  ] : [
    row({ label: "App visibility", for: "setting-visibility", control: select("setting-visibility",
      [["menubar", "Show only menu bar"], ["dock", "Show dock icon"], ["both", "Show both"]], s.visibility) }),
    onOff("setting-always-on-top", "Keep above other windows", s.alwaysOnTop),
  ];
  return group("Window", [...windowRows, onOff("setting-show-tooltips", "Show tooltips", s.showTooltips)])
    + group("Files", [
      onOff("setting-show-recent-files", "Show recent files", s.showRecentFiles),
      onOff("setting-auto-clear-inbox", "Clear empty inbox items on start", s.autoClearEmptyInbox !== false),
      row({ label: "Desks", for: "setting-desk-display-mode", control: select("setting-desk-display-mode",
        [["single", "Show single desk"], ["all", "Show all desks"]], s.deskDisplayMode === "all" ? "all" : "single") }),
    ])
    + group("Write Now", row({
      label: "Desk", for: "setting-write-now-desk",
      control: select("setting-write-now-desk", ...writeNowDesks(s)),
      help: `${writeNowTrigger(s)} for a fresh full-screen document on this desk, in Midnight mode, with the sidebar closed and Zen Focus on.`,
    }));
}

/** How Write Now is reached: its modifier tap, whichever one Shortcuts has
 *  given it, and the command palette. */
function writeNowTrigger(s) {
  const tap = describeTripleTap(s, "writeNow");
  return tap ? `${tap} (or run Write Now from the command palette)` : "Run Write Now from the command palette";
}

/** The Write Now desk choices: the desk in front at the time, or one of
 *  the desks. A stored desk that no longer exists reads as the current one. */
function writeNowDesks(s) {
  const desks = Array.isArray(s.desks) ? s.desks.filter((d) => d && d.id) : [];
  const chosen = desks.some((d) => d.id === s.writeNowDeskId) ? s.writeNowDeskId : "";
  return [[["", "The current desk"], ...desks.map((d) => [d.id, escHtml(d.name || "Desk")])], chosen];
}

// ===== Editor Tab =====
export function renderEditorTab(s) {
  const percent = (v) => `${(v * 100).toFixed(0)}%`;
  const amount = (label, id, [min, max, step], value, text, help) =>
    row({ label, for: id, help, control: slider({ id, min, max, step, value, text }) });
  const choice = (label, id, options, value, help) =>
    row({ label, for: id, help, control: select(id, options, value) });

  const lineOpacity = s.typewriterLineOpacity ?? 0.08;
  const lineThickness = s.typewriterLineThickness ?? 2;
  const dimmed = s.focusModeOpacity ?? 0.5;
  const comments = s.commentOpacity ?? 0.5;
  const zenSize = s.zenFocusFontSize || 30;
  const zenBlur = Number(s.zenFocusBlur ?? 1);
  const noteSize = s.notebookFontSize || 16;
  const noteWidth = s.notebookTextMaxWidth || 350;
  const footnoteSize = s.footnoteFontSize || 100;

  return group("Headings", row({ label: "Sticky headings", for: "setting-sticky-headers",
    control: switchBox("setting-sticky-headers", s.stickyHeaders) }))
  + group("Typewriter line", [
    amount("Opacity", "setting-typewriter-line-opacity", [0, 1, 0.01], lineOpacity, percent(lineOpacity)),
    amount("Thickness", "setting-typewriter-line-thickness", [1, 6, 1], lineThickness, `${lineThickness}px`),
    choice("Style", "setting-typewriter-line-style", [["solid", "Solid"], ["dashed", "Dashed"]], s.typewriterLineStyle || "solid"),
  ])
  + group("Focus mode", amount("Dimmed text", "setting-focus-mode-opacity", [0, 1, 0.05], dimmed, percent(dimmed),
    "Opacity of text outside the current sentence, and of any open panes."))
  + group("Comments", amount("Comment text", "setting-comment-opacity", [0.1, 1, 0.05], comments, percent(comments),
    "Opacity of <code>%%…%%</code> comments. Their markers dim to two thirds of this."))
  + group("Zen focus", [
    amount("Size", "setting-zen-focus-font-size", [18, 72, 1], zenSize, `${zenSize}px`),
    amount("Blur", "setting-zen-focus-blur", [0, 5, 0.1], zenBlur, `${zenBlur.toFixed(1)}×`,
      "Frosts the text as it scrolls under the faded edges. 0 turns it off."),
    row({ label: "Lines",
      help: "How many lines the cursor can move through before the page scrolls. 1 keeps it on the centre line.",
      control: segmented({ options: [1, 3, 5, 7].map((n) => [n, n]), value: s.zenFocusWindow || 1, label: "Lines", attrs: { id: "setting-zen-focus-window" } }) }),
    note("Text outside the current sentence dims as it does in focus mode."),
  ])
  + group("Notebook text", [
    amount("Default size", "setting-notebook-font-size", [10, 48, 1], noteSize, `${noteSize}px`,
      "For new text on the canvas. Existing text keeps its size."),
    amount("Maximum width", "setting-notebook-text-max-width", [200, 800, 10], noteWidth, `${noteWidth}px`,
      "For new text and brainstorm cards. Anything you have resized yourself keeps its width."),
  ])
  + group("Flowchart", choice("Edge connections", "setting-flow-connect-mode",
    [["closest", "Closest edge"], ["horizontal", "Left and right edges"]], s.flowConnectMode || "closest",
    "Closest joins the nearest pair of edges, so a child below its parent connects top to bottom. Left and right always leaves by the parent’s right edge and enters by the child’s left."))
  + group("Footnotes", [
    amount("Size", "setting-footnote-font-size", [50, 150, 5], footnoteSize, `${footnoteSize}%`),
    choice("Font", "setting-footnote-font-family",
      [["sans-serif", "Sans-serif"], ["serif", "Serif"], ["match", "Match main text"]], s.footnoteFontFamily || "sans-serif"),
    row({ label: "Use colours", for: "setting-footnote-use-colors", control: switchBox("setting-footnote-use-colors", s.footnoteUseColors !== false) }),
    choice("Margin placement", "setting-footnote-margin-side",
      [["closest", "Closest side"], ["split", "Split"], ["left", "Left only"], ["right", "Right only"]], s.footnoteMarginSide || "closest"),
  ]);
}

// ===== Flags Tab =====
export function renderFlagsSettingsTab(settings) {
  return renderFlagsTab(settings);
}

// ===== Debug Tab =====
// Lives in settings-tabs-debug.js (Build Info, Desk Storage, Activity
// Log); re-exported here so settings-window.js keeps one import site.
export { renderDebugTab, bindDebugTab } from "./settings-tabs-debug.js";

// ===== Privacy Tab =====
export function renderPrivacyTab(s) {
  const mode = s.privacyMode || "blackout";
  const dummy = s.dummyText || "";
  return group("", row({ label: "When private mode is on", for: "setting-privacy-mode",
    control: select("setting-privacy-mode", [["blackout", "Blackout (opaque boxes)"], ["dummy", "Dummy document"]], mode) }))
  + group("Dummy document", [
    note("Shown in place of your writing. Line breaks and formatting are removed on paste."),
    `<textarea class="ui-field" id="setting-dummy-text" rows="12" aria-label="Dummy document" placeholder="Paste something dull: a quarterly report, meeting notes">${escHtml(dummy)}</textarea>`,
    dummy.trim() ? `<p class="ui-help settings-count">${dummy.length.toLocaleString()} characters</p>` : "",
  ]);
}
