#!/usr/bin/env node
/**
 * Keep the interface in one piece: flag controls, dialogs and colours made
 * by hand where there is a shared one (src/ui/, src/styles/ui.css; see
 * "The shared layer" in README-TECHNICAL.md).
 *
 * A line that has a reason to differ says so, on it: `ui-ok: <reason>`.
 * Exits 1 with the list when there is anything else.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Is this colour (#rrggbb, #rgb, rgb(…)) a saturated blue — what a
 *  control that is on, or has the focus, tends to come out as? */
export function isAccentBlue(text) {
  let rgb;
  if (text[0] === "#") {
    const h = text.length < 7 ? [...text.slice(1, 4)].map((c) => c + c).join("") : text.slice(1, 7);
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else rgb = text.match(/[\d.]+/g).slice(0, 3).map(Number);
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max !== b || max < 110 || (max - min) / max < 0.4) return false;
  const hue = 240 + (60 * (r - g)) / (max - min);
  return hue >= 200 && hue <= 235;
}

const COLOR = /#[0-9a-f]{3,8}\b|rgba?\(\s*\d+[ ,]+\d+[ ,]+\d+/gi;

const RULES = [
  { in: /\.(js|ts)$/, test: (l) => /(^|[^.\w])(window\.)?(alert|confirm|prompt)\(/.test(l) && !/function /.test(l),
    say: "the system's alert, confirm or prompt; use ui/dialog.js" },
  { in: /\.(js|ts)$/, test: (l) => /type\s*[=:]\s*\\?["']checkbox["']/.test(l) && /<input|createElement|\.type|el\(/.test(l) && !l.includes("ui-switch"),
    say: "a checkbox; use switchBox (ui/controls.js)" },
  { in: /\.(js|ts)$/, except: "src/ui/controls.js", test: (l) => /<input[^>]*type=["']range|\.type\s*=\s*["']range["']/.test(l),
    say: "a bare slider; use slider or thinSlider (ui/controls.js)" },
  { in: /\.(js|ts)$/, except: "src/ui/controls.js", test: (l) => /<select[\s>]|createElement\(["']select["']\)/.test(l),
    say: "a bare menu; use select (ui/controls.js)" },
  { in: /\.css$/, test: (l) => /z-index:\s*\d{4,}/.test(l),
    say: "a stacking height by number; use a --z-… token (base.css)" },
  { in: /\.css$/, test: (l) => (l.match(COLOR) || []).some(isAccentBlue),
    say: "a blue; the interface has no accent, use the ink (--ui-…, --fg)" },
];

const strip = (line) => line.replace(/(^|\s)\/\/.*$/, "").replace(/^\s*\*.*$/, "").replace(/\/\*.*?\*\//g, "");

/** `[{ line, say }]` for one file's text. */
export function findDrift(path, text) {
  const rules = RULES.filter((r) => r.in.test(path) && r.except !== path);
  return text.split("\n").flatMap((raw, i) => (raw.includes("ui-ok:") ? []
    : rules.filter((r) => r.test(strip(raw))).map((r) => ({ line: i + 1, say: r.say }))));
}

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else if ([".js", ".ts", ".css"].includes(extname(p))) yield p;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const found = [...files(join(root, "src"))].flatMap((file) => {
    const path = relative(root, file).split(sep).join("/");
    return findDrift(path, readFileSync(file, "utf8")).map((d) => `  ${path}:${d.line} — ${d.say}`);
  });
  if (found.length) {
    console.log(`Interface made by hand (or say why on the line, "ui-ok: …"):\n${found.join("\n")}`);
    process.exit(1);
  }
  console.log("The interface uses the shared layer throughout.");
}
