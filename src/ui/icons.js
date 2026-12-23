/** Icons the shared controls use: 24px, drawn in the text colour. */
const icon = (body) => `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON_CLOSE = icon(`<path d="M7 7l10 10M17 7 7 17"/>`);
export const ICON_CHEVRON_DOWN = icon(`<path d="M6.5 9.5 12 15l5.5-5.5"/>`);
export const ICON_CHEVRON_UP = icon(`<path d="M6.5 14.5 12 9l5.5 5.5"/>`);
export const ICON_SLIDERS = icon(`<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.5"/><circle cx="8" cy="16" r="2.5"/>`);

/** `kind` as for a button (ui/controls.js): "" | "danger". */
export function iconButton(svg, label, { className = "", attrs = "" } = {}) {
  return `<button type="button" class="ui-icon-button${className ? ` ${className}` : ""}" title="${label}" aria-label="${label}"${attrs ? ` ${attrs}` : ""}>${svg}</button>`;
}
