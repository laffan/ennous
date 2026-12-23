/**
 * What every settings pane is made of: a titled group of rows
 * (ui/controls.js), with an explanation either on the row it is about
 * (`row({ help })`) or, when it is about all of them, as a `note` under
 * the title. Styles: settings-window.css.
 */
import { escAttr as attr } from "../ui/controls.js";

export { escAttr } from "../ui/controls.js";

export function escHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

/** `title` and the parts are HTML; "" for a group that needs no title. */
export function group(title, parts, { id, className = "" } = {}) {
  return `<section class="settings-group${className ? ` ${className}` : ""}"${id ? ` id="${attr(id)}"` : ""}>
    ${title ? `<h2 class="ui-label">${title}</h2>` : ""}
    ${[].concat(parts).join("")}
  </section>`;
}

export const note = (html) => `<p class="ui-help settings-note">${html}</p>`;

/** Buttons that belong to a whole group, under its rows. */
export const actions = (...buttons) => `<div class="settings-actions">${buttons.join("")}</div>`;

export const ICON_CLOSE = `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>`;
