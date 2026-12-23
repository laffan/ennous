/**
 * Per-pane font-size override + popover. Drives the "A" affordance in
 * the pane titlebar; live updates a CSS custom property on the pane
 * root that CodeMirror's ennousTheme reads. Pulled out of pane-manager.js
 * so the lifecycle file stays focused on create/close/focus.
 */
import { panes } from "./pane-state.js";
import { applyTooltip } from "../tooltips.js";
import { ICON_MINUS, ICON_PLUS, iconButton } from "../ui/icons.js";
import { openPopover } from "../ui/popover.js";

export const FP_SIZE_MIN = 10;
export const FP_SIZE_MAX = 48;
export const FP_SIZE_STEP = 2;

/** Read the live --font-size CSS var as a fallback when a pane has no
 *  override yet — that way the first +/- click increments from the
 *  user's actual current size, not a hardcoded default. */
export function effectivePaneFontSize(pane) {
  if (typeof pane.fontSize === "number" && Number.isFinite(pane.fontSize)) return pane.fontSize;
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--font-size"));
  return Number.isFinite(v) ? v : 20;
}

/** Apply the font-size override to the pane's root element via a CSS
 *  variable. CodeMirror's ennousTheme reads `var(--font-size)`, so setting
 *  it on the pane element cascades down without needing a CM
 *  reconfigure. Pass null to clear and inherit the document default. */
export function applyPaneFontSize(pane) {
  if (!pane.el) return;
  if (typeof pane.fontSize === "number" && Number.isFinite(pane.fontSize)) {
    pane.el.style.setProperty("--font-size", pane.fontSize + "px");
  } else {
    pane.el.style.removeProperty("--font-size");
  }
}

function bumpOnePaneFontSize(pane, delta) {
  const next = Math.max(FP_SIZE_MIN, Math.min(FP_SIZE_MAX, effectivePaneFontSize(pane) + delta));
  pane.fontSize = next;
  applyPaneFontSize(pane);
}

/** Step a pane's font size by `delta` (px). When `allPanes` is true the
 *  same delta is applied to every open pane — Cmd-click in the popover
 *  routes through here. */
export function bumpPaneFontSize(pane, delta, allPanes, schedulePersist) {
  if (allPanes) {
    // Skip notebook panes — their content is a canvas, not flowed text,
    // so a font-size change wouldn't do anything useful.
    for (const [, p] of panes) {
      if (p.fileType !== "notebook") bumpOnePaneFontSize(p, delta);
    }
  } else {
    bumpOnePaneFontSize(pane, delta);
  }
  if (schedulePersist) schedulePersist();
}

export function togglePaneSizePopover(pane, anchorBtn, schedulePersist) {
  const size = () => `${Math.round(effectivePaneFontSize(pane))}px`;
  const el = document.createElement("div");
  el.innerHTML = `${iconButton(ICON_MINUS, "Smaller", { attrs: `data-by="${-FP_SIZE_STEP}"` })}<output>${size()}</output>${
    iconButton(ICON_PLUS, "Larger", { attrs: `data-by="${FP_SIZE_STEP}"` })}`;
  for (const b of el.querySelectorAll("button")) applyTooltip(b, `${b.getAttribute("aria-label")} (⌘ to apply to all panes)`);
  el.addEventListener("click", (e) => {
    const by = Number(e.target.closest("[data-by]")?.dataset.by);
    if (!by) return;
    bumpPaneFontSize(pane, by, e.metaKey || e.ctrlKey, schedulePersist);
    el.querySelector("output").textContent = size();
  });
  openPopover(anchorBtn, el, { label: "Text size", className: "ui-stepper-popover" });
}
