/**
 * Flags settings tab — manages flag types, colors, and custom flags.
 * Replaces the former Overview settings tab in the settings window.
 */

import { button, escAttr, row } from "../ui/controls.js";
import { ICON_CLOSE, group, note } from "../settings/settings-markup.js";

/** Fixed flag types that cannot be removed (only color can be changed) */
const FIXED_FLAGS = ["TODO", "MISSING", "COMMENT"];

const DEFAULT_FLAG_COLORS = {
  TODO: "#ffd700",
  MISSING: "#ff4444",
  COMMENT: "#888888",
  REWRITE: "#ff66aa",
  RESEARCH: "#66aaff",
};

const NEW_FLAG_COLOR = "#66aaff";
const DEFAULT_CUSTOM_FLAGS = [
  { name: "REWRITE", color: "#ff66aa" },
  { name: "RESEARCH", color: "#66aaff" },
];

/** Flags are matched whatever their case (overview-parser.js) and stored
 *  in capitals; here they read as words. */
const asWord = (name) => name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();

export function renderFlagsTab(settings) {
  const flagColors = settings.flagColors || { ...DEFAULT_FLAG_COLORS };
  const customFlags = settings.customFlags || DEFAULT_CUSTOM_FLAGS;
  const swatch = (color, name, data) =>
    `<input type="color" class="ui-swatch" value="${escAttr(color)}" aria-label="${escAttr(asWord(name))} colour" ${data} />`;

  return group("Built-in", FIXED_FLAGS.map((name) => row({
    label: asWord(name),
    control: swatch(flagColors[name] || DEFAULT_FLAG_COLORS[name], name, `data-flag-fixed="${name}"`),
  })))
  + group("Custom", [
    note("Write <code>==NAME: message==</code> in a document to use one."),
    ...customFlags.map((flag, i) => row({
      label: `<input type="text" class="ui-field flag-name" data-flag-idx="${i}" value="${escAttr(asWord(flag.name))}" placeholder="Name" aria-label="Flag name" maxlength="25" autocomplete="off" spellcheck="false" />`,
      control: swatch(flagColors[flag.name.toUpperCase()] || flag.color || NEW_FLAG_COLOR, flag.name, `data-flag-idx="${i}"`)
        + `<button type="button" class="ui-icon-button danger flag-delete" data-flag-idx="${i}" title="Remove flag" aria-label="Remove ${escAttr(asWord(flag.name))}">${ICON_CLOSE}</button>`,
    })),
    `<div class="settings-actions settings-spread">${button("Add flag", { id: "flag-add-btn" })}${button("Reset to defaults", { id: "flag-reset-btn", kind: "quiet" })}</div>`,
  ]);
}

/**
 * Bind Flags settings controls.
 * @param {function} saveSetting - Function to save a single setting key/value
 * @param {object} settings - Current settings object
 * @param {function} rerender - Function to re-render the settings UI
 */
export function bindFlagsTab(saveSetting, settings, rerender) {
  const colorsNow = () => ({ ...(settings.flagColors || DEFAULT_FLAG_COLORS) });
  const flagsNow = () => [...(settings.customFlags || DEFAULT_CUSTOM_FLAGS)];
  const save = (colors, flags) => {
    if (flags) saveSetting("customFlags", flags);
    saveSetting("flagColors", colors);
  };

  document.querySelectorAll("[data-flag-fixed]").forEach((input) => {
    input.addEventListener("input", () => {
      save({ ...colorsNow(), [input.dataset.flagFixed]: input.value });
    });
  });

  // No redraw as a colour changes: it would close the picker being dragged.
  document.querySelectorAll(".ui-swatch[data-flag-idx]").forEach((input) => {
    input.addEventListener("input", () => {
      const flags = flagsNow();
      const flag = flags[+input.dataset.flagIdx];
      flags[+input.dataset.flagIdx] = { ...flag, color: input.value };
      save({ ...colorsNow(), [flag.name.toUpperCase()]: input.value }, flags);
    });
  });

  document.querySelectorAll(".flag-name").forEach((input) => {
    input.addEventListener("change", () => {
      const idx = +input.dataset.flagIdx;
      const flags = flagsNow();
      const colors = colorsNow();
      const oldName = flags[idx].name.toUpperCase();
      const newName = input.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 25);
      const taken = FIXED_FLAGS.includes(newName)
        || flags.some((f, i) => i !== idx && f.name.toUpperCase() === newName);
      if (!newName || taken) {
        input.value = asWord(oldName);
        return;
      }
      // The colour moves with the name.
      const color = colors[oldName] || flags[idx].color;
      delete colors[oldName];
      colors[newName] = color;
      flags[idx] = { name: newName, color };
      save(colors, flags);
      rerender();
    });
  });

  document.querySelectorAll(".flag-delete").forEach((btn) => {
    btn.addEventListener("click", () => {
      const flags = flagsNow();
      const colors = colorsNow();
      const [gone] = flags.splice(+btn.dataset.flagIdx, 1);
      delete colors[gone.name.toUpperCase()];
      save(colors, flags);
      rerender();
    });
  });

  document.getElementById("flag-add-btn")?.addEventListener("click", () => {
    const flags = flagsNow();
    const colors = colorsNow();
    let name = "NEWFLAG";
    for (let n = 1; colors[name] || FIXED_FLAGS.includes(name) || flags.some((f) => f.name.toUpperCase() === name); n++) {
      name = `NEWFLAG${n}`;
    }
    save({ ...colors, [name]: NEW_FLAG_COLOR }, [...flags, { name, color: NEW_FLAG_COLOR }]);
    rerender();
    // Its name is a placeholder: ready to be typed over.
    [...document.querySelectorAll(".flag-name")].pop()?.select();
  });

  document.getElementById("flag-reset-btn")?.addEventListener("click", () => {
    save({ ...DEFAULT_FLAG_COLORS }, DEFAULT_CUSTOM_FLAGS.map((f) => ({ ...f })));
    rerender();
  });
}
