#!/usr/bin/env node
/**
 * Generate the third-party notices shown in Settings → Credits
 * (src/settings/credits-data.json, committed; the tab loads it lazily).
 *
 *   npm run credits            regenerate
 *   npm run credits -- --check exit 1 if the lockfiles changed since the
 *                              last run (scripts/macos-appstore.sh runs it)
 *
 * Re-run it after adding, removing or updating a dependency.
 *
 * What goes in, and how it is found:
 *  - Rust crates linked into the Apple builds: `cargo metadata` for the
 *    macOS and iOS targets, following normal dependencies only (build
 *    scripts and proc macros don't ship). Ennous's own path crates are
 *    left out.
 *  - npm packages bundled into the web code: a Vite build that writes
 *    nothing and records every module from node_modules in the output,
 *    lazily loaded chunks included. So a package that is only a build
 *    tool (vite, esbuild) is not listed, and one the code stops
 *    importing drops out by itself.
 *  - Fonts, the dictionary and data files, listed below by hand, because
 *    they are files rather than packages.
 *  Each entry carries the license files found next to it (LICENSE*,
 *  LICENCE*, COPYING*, NOTICE*, COPYRIGHT*). An entry with none gets the
 *  standard text of each license its SPDX expression names, from
 *  scripts/credits/spdx/ (copied from spdx/license-list-data).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "src/settings/credits-data.json");
const SPDX_DIR = resolve(ROOT, "scripts/credits/spdx");
const APPLE_TARGETS = ["aarch64-apple-darwin", "x86_64-apple-darwin", "aarch64-apple-ios"];
const LICENSE_FILE = /^(licen[cs]e|copying|notice|copyright)/i;

/** Files that ship with the app but aren't packages. */
const ASSETS = [
  { name: "iA Writer Duo", license: "OFL-1.1", url: "https://github.com/iaolo/iA-Fonts", files: ["src/assets/fonts/ia-writer-duo/LICENSE.md"] },
  { name: "iA Writer Mono", license: "OFL-1.1", url: "https://github.com/iaolo/iA-Fonts", files: ["src/assets/fonts/ia-writer-mono/LICENSE.md"] },
  { name: "iA Writer Quattro", license: "OFL-1.1", url: "https://github.com/iaolo/iA-Fonts", files: ["src/assets/fonts/ia-writer-quattro/LICENSE.md"] },
  { name: "Karla (PDF export)", license: "OFL-1.1", url: "https://github.com/googlefonts/karla", files: ["src-tauri/fonts/karla/OFL.txt"] },
  { name: "English (US) Hunspell dictionary, from SCOWL", license: "see text", url: "http://wordlist.aspell.net/", files: ["src-tauri/dictionaries/LICENSE"] },
  { name: "pdf.js standard fonts (Foxit)", license: "BSD-3-Clause", url: "https://github.com/mozilla/pdf.js", files: ["node_modules/pdfjs-dist/standard_fonts/LICENSE_FOXIT"] },
  { name: "pdf.js standard fonts (Liberation)", license: "OFL-1.1", url: "https://github.com/liberationfonts/liberation-fonts", files: ["node_modules/pdfjs-dist/standard_fonts/LICENSE_LIBERATION"] },
  { name: "pdf.js character maps (Adobe CMaps)", license: "BSD-3-Clause", url: "https://github.com/adobe-type-tools/cmap-resources", files: ["node_modules/pdfjs-dist/cmaps/LICENSE"] },
  { name: "pdf.js colour profiles", license: "see text", url: "https://github.com/mozilla/pdf.js", files: ["node_modules/pdfjs-dist/iccs/LICENSE"] },
  { name: "pdf.js image decoders (OpenJPEG, JBIG2, QCMS)", license: "see text", url: "https://github.com/mozilla/pdf.js",
    files: ["LICENSE_OPENJPEG", "LICENSE_PDFJS_OPENJPEG", "LICENSE_JBIG2", "LICENSE_PDFJS_JBIG2", "LICENSE_QCMS", "LICENSE_PDFJS_QCMS"].map((f) => `node_modules/pdfjs-dist/wasm/${f}`) },
  { name: "Google ML Kit Digital Ink Recognition (iPad)", license: "Google ML Kit Terms", url: "https://developers.google.com/ml-kit/terms",
    note: "Used under the ML Kit Terms of Service and the Google APIs Terms of Service: https://developers.google.com/ml-kit/terms" },
];

/** Packages that ship inside another package's prebuilt bundle, so the
 *  module graph never sees them: jszip's browser build (dist/jszip.min.js)
 *  carries pako, lie, immediate and setimmediate. */
const BUNDLED_INSIDE = { jszip: ["pako", "lie", "immediate", "setimmediate"] };

function sha(text) {
  return createHash("sha256").update(text).digest("hex");
}

function lockHashes() {
  const read = (p) => (existsSync(resolve(ROOT, p)) ? readFileSync(resolve(ROOT, p)) : "");
  return { cargo: sha(read("src-tauri/Cargo.lock")).slice(0, 16), npm: sha(read("package-lock.json")).slice(0, 16) };
}

if (process.argv.includes("--check")) {
  const current = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")).locks : null;
  const now = lockHashes();
  if (!current || current.cargo !== now.cargo || current.npm !== now.npm) {
    console.error("✗ src/settings/credits-data.json is out of date with the lockfiles: run `npm run credits`.");
    process.exit(1);
  }
  console.log("Credits are up to date with the lockfiles.");
  process.exit(0);
}

// ---- License texts, shared between entries ------------------------------

const texts = [];
const textIndex = new Map();
function addText(text) {
  const clean = text.replace(/\r\n/g, "\n").trim();
  const key = sha(clean.replace(/\s+/g, " "));
  if (!textIndex.has(key)) {
    textIndex.set(key, texts.length);
    texts.push(clean);
  }
  return textIndex.get(key);
}

function licenseFilesIn(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f) && statSync(join(dir, f)).isFile())
    .sort()
    .map((f) => addText(readFileSync(join(dir, f), "utf8")));
}

/** Standard texts for each SPDX id in an expression we have a copy of. */
function spdxTexts(expression) {
  const ids = String(expression || "").split(/[\s()/]+/).filter((t) => t && !/^(OR|AND|WITH)$/i.test(t));
  return [...new Set(ids)]
    .filter((id) => existsSync(join(SPDX_DIR, `${id}.txt`)))
    .map((id) => addText(readFileSync(join(SPDX_DIR, `${id}.txt`), "utf8")));
}

function entry({ name, version, license, url, texts: found, note }) {
  const own = found && found.length ? found : spdxTexts(license);
  return { name, ...(version ? { version } : {}), license: license || "unknown", ...(url ? { url } : {}), ...(note ? { note } : {}), texts: own };
}

// ---- Rust ---------------------------------------------------------------

function rustCrates() {
  const crates = new Map();
  for (const target of APPLE_TARGETS) {
    const meta = JSON.parse(execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", target], {
      cwd: resolve(ROOT, "src-tauri"), maxBuffer: 256 * 1024 * 1024,
    }).toString());
    const byId = new Map(meta.packages.map((p) => [p.id, p]));
    const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
    const seen = new Set();
    const stack = [meta.resolve.root];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      for (const dep of nodes.get(id)?.deps || []) {
        if (dep.dep_kinds.some((k) => k.kind === null)) stack.push(dep.pkg);
      }
    }
    for (const id of seen) {
      const p = byId.get(id);
      if (!p?.source) continue; // Ennous's own crates and plugins.
      crates.set(`${p.name}@${p.version}`, p);
    }
  }
  return [...crates.values()].map((p) => entry({
    name: p.name,
    version: p.version,
    license: p.license || (p.license_file ? "see text" : ""),
    url: p.repository || p.homepage || `https://crates.io/crates/${p.name}`,
    texts: licenseFilesIn(dirname(p.manifest_path)),
  }));
}

// ---- npm ----------------------------------------------------------------

async function npmPackages() {
  const { build } = await import("vite");
  const roots = new Set();
  const collect = {
    name: "ennous-credits-collect",
    generateBundle() {
      for (const id of this.getModuleIds()) {
        const path = id.replace(/^\0/, "").split("?")[0];
        const at = path.lastIndexOf(`${sep}node_modules${sep}`);
        if (at < 0) continue;
        const rest = path.slice(at + 14).split(sep);
        const name = rest[0].startsWith("@") ? `${rest[0]}/${rest[1]}` : rest[0];
        roots.add(join(path.slice(0, at + 14), ...name.split("/")));
      }
    },
  };
  await build({
    configFile: resolve(ROOT, "vite.config.js"),
    root: ROOT,
    logLevel: "silent",
    plugins: [collect],
    build: { write: false, emptyOutDir: false },
  });
  for (const [parent, inner] of Object.entries(BUNDLED_INSIDE)) {
    if (![...roots].some((dir) => dir.endsWith(`${sep}node_modules${sep}${parent}`))) continue;
    for (const name of inner) {
      const dir = resolve(ROOT, "node_modules", name);
      if (!existsSync(dir)) throw new Error(`Credits: ${name} (bundled in ${parent}) isn't installed.`);
      roots.add(dir);
    }
  }
  return [...roots].sort().map((dir) => {
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const repo = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
    const url = (repo || pkg.homepage || `https://www.npmjs.com/package/${pkg.name}`)
      .replace(/^git\+/, "").replace(/^git:\/\//, "https://").replace(/\.git$/, "")
      .replace(/^github:/, "https://github.com/");
    const license = typeof pkg.license === "string" ? pkg.license : pkg.license?.type || (pkg.licenses || []).map((l) => l.type || l).join(" OR ");
    return entry({ name: pkg.name, version: pkg.version, license, url, texts: licenseFilesIn(dir) });
  });
}

// ---- Assets -------------------------------------------------------------

function assets() {
  return ASSETS.map((a) => {
    const found = (a.files || []).map((f) => {
      const p = resolve(ROOT, f);
      if (!existsSync(p)) throw new Error(`Credits: ${f} is missing — update ASSETS in scripts/gen-credits.mjs.`);
      return addText(readFileSync(p, "utf8"));
    });
    return entry({ ...a, texts: found });
  });
}

const byName = (a, b) => a.name.localeCompare(b.name) || String(a.version).localeCompare(String(b.version));
const data = {
  format: "ennous-credits",
  version: 1,
  locks: lockHashes(),
  groups: [
    { id: "assets", title: "Fonts, dictionary and data", items: assets() },
    { id: "web", title: "Web libraries", items: (await npmPackages()).sort(byName) },
    { id: "rust", title: "Rust libraries", items: rustCrates().sort(byName) },
  ],
  texts,
};
writeFileSync(OUT, JSON.stringify(data, null, 1) + "\n");
const counts = data.groups.map((g) => `${g.items.length} ${g.title.toLowerCase()}`).join(", ");
console.log(`Wrote ${OUT}: ${counts}; ${texts.length} license texts.`);
