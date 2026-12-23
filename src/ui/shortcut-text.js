/** How a stored shortcut reads on this machine. */
const IS_MAC = typeof navigator !== "undefined" && /Mac|iP(ad|hone|od)/.test(navigator.platform || navigator.userAgent || "");

/** A stored shortcut ("Mod+Shift+F") as the keys read ("⌘⇧F"). */
export function shortcutText(raw) {
  if (!raw) return "";
  const names = {
    ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
    Backspace: "⌫", Enter: "↩", Escape: "Esc", " ": "Space",
  };
  const parts = raw.split("+").filter(Boolean);
  const out = parts.map((p) => {
    if (/^(CmdOrCtrl|Mod)$/i.test(p)) return IS_MAC ? "⌘" : "Ctrl+";
    if (/^(Cmd|Meta)$/i.test(p)) return IS_MAC ? "⌘" : "Win+";
    if (/^Ctrl$/i.test(p)) return IS_MAC ? "⌃" : "Ctrl+";
    if (/^Shift$/i.test(p)) return IS_MAC ? "⇧" : "Shift+";
    if (/^(Alt|Option)$/i.test(p)) return IS_MAC ? "⌥" : "Alt+";
    return names[p] || (p.length === 1 ? p.toUpperCase() : p);
  });
  return out.join("");
}
