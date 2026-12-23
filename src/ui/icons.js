/** Icons the shared controls use: 24px, drawn in the text colour. */
const icon = (body) => `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON_CLOSE = icon(`<path d="M7 7l10 10M17 7 7 17"/>`);
export const ICON_CHEVRON_DOWN = icon(`<path d="M6.5 9.5 12 15l5.5-5.5"/>`);
export const ICON_CHEVRON_UP = icon(`<path d="M6.5 14.5 12 9l5.5 5.5"/>`);
export const ICON_CHEVRON_LEFT = icon(`<path d="M14.5 6.5 9 12l5.5 5.5"/>`);
export const ICON_PLUS = icon(`<path d="M12 6v12M6 12h12"/>`);
export const ICON_MINUS = icon(`<path d="M6 12h12"/>`);
export const ICON_MORE = icon(`<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.6"/>`);
export const ICON_EYE = icon(`<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.6"/>`);
export const ICON_EYE_OFF = icon(`<path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM5 19 19 5"/><circle cx="12" cy="12" r="2.6"/>`);
export const ICON_GRIP = icon(`<path d="M9 7h.01M15 7h.01M9 12h.01M15 12h.01M9 17h.01M15 17h.01" stroke-width="2.4"/>`);
export const ICON_OPEN = icon(`<path d="M9 6.5h8.5V15M17 7 7 17"/>`);
export const ICON_EDIT = icon(`<path d="M5.5 18.5l3.8-.9L18.4 8.5 15.5 5.6 6.4 14.7z"/>`);
export const ICON_REFRESH = icon(`<path d="M18.5 8.5A7.2 7.2 0 1 0 19.2 13M18.8 4.5v4.2h-4.2"/>`);
export const ICON_SLIDERS = icon(`<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.5"/><circle cx="8" cy="16" r="2.5"/>`);

/** `kind` as for a button (ui/controls.js): "" | "danger". */
export function iconButton(svg, label, { className = "", attrs = "" } = {}) {
  return `<button type="button" class="ui-icon-button${className ? ` ${className}` : ""}" title="${label}" aria-label="${label}"${attrs ? ` ${attrs}` : ""}>${svg}</button>`;
}
