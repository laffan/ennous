/* The selection's colours: rows of dots for text, background and border,
 * and the text styles saved from them, which are the whole app's
 * (`AppSettings.notebookTextStyles`). */

import type { DrawingState } from "../state";
import { COLOR_PALETTE, BACKGROUND_COLORS, TEXT_COLORS } from "../types";
import { dotsHtml } from "./color-dots";
import type { SelectionPopover } from "./selection-popovers";
// @ts-ignore — sibling JS module
import { button, escAttr, row } from "../../ui/controls.js";
// @ts-ignore — sibling JS module
import { ICON_CLOSE, iconButton } from "../../ui/icons.js";

interface SavedTextStyle {
  id: string;
  color: string;
  backgroundColor?: string;
  fontSize: number;
  borderColor?: string;
  borderWidth?: number;
}

interface AppStateBridge {
  settings?: { notebookTextStyles?: SavedTextStyle[] };
  updateSettings?: (p: Record<string, unknown>) => void;
  on?: (ev: string, fn: () => void) => void;
  off?: (ev: string, fn: () => void) => void;
}

function getAppState(): AppStateBridge | undefined {
  return (window as unknown as { __ennousState__?: AppStateBridge }).__ennousState__;
}

function getSavedTextStyles(): SavedTextStyle[] {
  const list = getAppState()?.settings?.notebookTextStyles;
  return Array.isArray(list) ? list : [];
}

function setSavedTextStyles(next: SavedTextStyle[]): void {
  const app = getAppState();
  if (app && typeof app.updateSettings === "function") {
    app.updateSettings({ notebookTextStyles: next });
  }
}

function genStyleId(): string {
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

/** None goes last. For text it was the same as black, so it isn't there. */
const withoutReset = (colors: readonly string[]) => colors.filter((c) => c !== "reset");
const TEXT = withoutReset(TEXT_COLORS);
const FILL = [...withoutReset(BACKGROUND_COLORS), "reset"];
const css = (color: string) => COLOR_PALETTE[color] || color;

/** The chip shows the style on itself. */
function chip(s: SavedTextStyle, fallback: string): string {
  const look = [
    `color:${!s.color || s.color === "auto" ? fallback : css(s.color)}`,
    s.backgroundColor && s.backgroundColor !== "auto" ? `background:${css(s.backgroundColor)}` : "",
    s.borderColor ? `box-shadow:inset 0 0 0 ${s.borderWidth || 2}px ${css(s.borderColor)}` : "",
    `font-size:${Math.max(10, Math.min(14, s.fontSize / 2))}px`,
  ].filter(Boolean).join(";");
  return `<span class="nb-style-chip"><button type="button" data-style="${escAttr(s.id)}" style="${escAttr(look)}" title="Use this style (${+s.fontSize}px)">Aa</button>${
    iconButton(ICON_CLOSE, "Delete style", { attrs: `data-delete="${escAttr(s.id)}"` })}</span>`;
}

/** `hasText` false: a drag area, which has a background and a border. */
export function colorsPopover(state: DrawingState, hasText: boolean): SelectionPopover {
  const el = document.createElement("div");
  const dots = (label: string, set: string) => row({ label, control: `<div class="ui-dots" role="group" aria-label="${label}" data-set="${set}"></div>`, className: "is-form" });
  el.innerHTML = `<h4 class="ui-label">Colours</h4>
    ${hasText ? dots("Text", "text") : ""}${dots("Background", "background")}${dots("Border", "border")}
    ${hasText ? `<h4 class="ui-label">Saved styles</h4><div class="nb-style-chips"></div>
    <div class="nb-style-actions">${button("Save this style", { attrs: { "data-act": "save" } })}${button("Clear", { kind: "quiet", attrs: { "data-act": "clear", title: "Reset colours and text size" } })}</div>` : ""}`;

  type Colored = { type: string; color?: string; strokeColor?: string; backgroundColor?: string; borderColor?: string; borderWidth?: number; fontSize: number };
  const selected = () => state.shapes.filter((s) => state.selectedIds.has(s.id)) as unknown as Colored[];
  const firstText = () => selected().find((s) => s.type === "text");
  const name = (value: string | undefined, colors: string[]) => (value ? colors.find((c) => c === value || COLOR_PALETTE[c] === value) : "reset");
  let drawn = "";

  function sync(): void {
    const text = firstText();
    const shape = text || selected().find((s) => s.type === "drag-area");
    if (!shape) return;
    const now: Record<string, string> = {
      text: dotsHtml(TEXT, name(text?.color, TEXT), state.theme),
      // A drag area's own grey stands for none.
      background: dotsHtml(FILL, text ? name(text.backgroundColor, FILL) : name(shape.strokeColor, FILL) || "reset", state.theme),
      border: dotsHtml(FILL, name(shape.borderColor, FILL), state.theme),
    };
    const styles = hasText ? getSavedTextStyles().map((s) => chip(s, state.theme.foreground)).join("") || '<p class="ui-help">None yet.</p>' : "";
    const key = Object.values(now).join() + styles;
    if (key === drawn) return;
    drawn = key;
    for (const set of el.querySelectorAll<HTMLElement>("[data-set]")) set.innerHTML = now[set.dataset.set!];
    const chips = el.querySelector(".nb-style-chips");
    if (chips) chips.innerHTML = styles;
  }

  el.addEventListener("click", (e) => {
    const b = (e.target as Element).closest("button");
    if (!b) return;
    const set = (b.closest("[data-set]") as HTMLElement | null)?.dataset.set;
    const color = b.dataset.color!;
    if (set === "text") state.changeSelectedColor(color);
    else if (set === "background") state.changeSelectedBackground(color);
    else if (set === "border") state.changeSelectedBorder(color);
    else if (b.dataset.style) {
      const s = getSavedTextStyles().find((x) => x.id === b.dataset.style);
      if (s) state.applyTextStyle({ color: s.color, backgroundColor: s.backgroundColor, fontSize: s.fontSize, borderColor: s.borderColor, borderWidth: s.borderWidth });
    } else if (b.dataset.delete) {
      setSavedTextStyles(getSavedTextStyles().filter((x) => x.id !== b.dataset.delete));
    } else if (b.dataset.act === "save") {
      const t = firstText();
      if (t) setSavedTextStyles([...getSavedTextStyles(), { id: genStyleId(), color: t.color || "#000000", backgroundColor: t.backgroundColor, fontSize: t.fontSize, borderColor: t.borderColor, borderWidth: t.borderWidth }]);
    } else if (b.dataset.act === "clear") {
      state.changeSelectedColor("black");
      state.changeSelectedBackground("reset");
      // What new text gets: Settings › Editor › Notebook text size.
      state.changeSelectedFontSize(state.fontSize);
    }
    sync();
  });
  sync();
  return { el, sync };
}
