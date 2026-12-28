/**
 * What the scripts that add a capability to the Tauri-generated iOS
 * project share (ios-add-widgets.mjs, ios-add-icloud.mjs).
 *
 * Capabilities go into gen/apple/project.yml, the XcodeGen spec, and never
 * straight into the files it describes: XcodeGen *writes* every target's
 * entitlements and Info.plist from their `properties` each time it runs,
 * so anything added to a file by hand is gone after the next one.
 */
import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { resolve } from "node:path";

/** On every line these scripts add to an entry of Tauri's own, so a later
 *  run replaces it instead of stacking another. */
const MARK = "# ennous";

/** The app target is the one Tauri names <app>_iOS. */
export const appTargetOf = (spec) => (spec.match(/^  ([A-Za-z0-9_-]+_iOS):\s*$/m) || [])[1] || null;

/** A property list as an object, {} when there is none to read. */
export function readPlist(path) {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(execSync(`plutil -convert json -o - "${path}"`, { encoding: "utf8" }));
  } catch {
    console.warn(`Couldn't read ${path} with plutil; starting from empty.`);
    return {};
  }
}

/** `a` with `b`'s keys: lists get what they lack, anything else is b's. */
export function mergeKeys(a, b) {
  const out = { ...a };
  for (const [key, value] of Object.entries(b)) {
    out[key] = Array.isArray(value) && Array.isArray(out[key]) ? [...new Set([...out[key], ...value])] : value;
  }
  return out;
}

/** The spec with `wanted` among the app's entitlements. Tauri's entry
 *  names only the file, so what the file holds already (`current`) is
 *  carried over with it, and what an earlier run put in the spec, which
 *  isn't in the file yet if XcodeGen failed then. Written as JSON, which
 *  YAML reads. Throws when the spec isn't laid out as expected. */
export function addEntitlements(spec, wanted, current) {
  const target = appTargetOf(spec);
  const path = `${target}/${target}.entitlements`;
  // "# ennous-widgets" is how lines were marked before there were two scripts.
  let earlier = {};
  let out = spec.replace(/^[ \t]*properties: (\{.*\}) # ennous-(?:widgets|entitlements)\n/gm, (_, json) => {
    earlier = mergeKeys(earlier, JSON.parse(json));
    return "";
  });
  const entry = new RegExp(`^(    entitlements:\\s*\\n      path: ${path.replace(/[.]/g, "\\.")}[ \\t]*\\n)`, "m");
  if (!entry.test(out)) throw new Error(`Couldn't find ${target}'s entitlements entry (path: ${path}) in project.yml.`);
  if (new RegExp(`${entry.source}      properties:`, "m").test(out)) {
    throw new Error(`${target}'s entitlements already declare properties in project.yml. Add these by hand: ${JSON.stringify(wanted)}`);
  }
  const all = JSON.stringify(mergeKeys(mergeKeys(current, earlier), wanted));
  out = out.replace(entry, (found) => `${found}      properties: ${all} ${MARK}-entitlements\n`);
  return out;
}

/** The spec with `wanted` among the app's Info.plist properties, which
 *  Tauri's entry does list. */
export function addInfoProperties(spec, wanted) {
  const target = appTargetOf(spec);
  let out = spec.replace(/^[ \t]*[A-Za-z]+: .* # ennous-info\n/gm, "");
  const entry = new RegExp(`^    info:\\s*\\n      path: ${target}/Info\\.plist[ \\t]*\\n      properties:[ \\t]*\\n`, "m");
  if (!entry.test(out)) throw new Error(`Couldn't find ${target}'s Info.plist properties in project.yml.`);
  const lines = Object.entries(wanted).map(([key, value]) => `        ${key}: ${JSON.stringify(value)} ${MARK}-info\n`).join("");
  out = out.replace(entry, (found) => found + lines);
  return out;
}

/** Regenerate the Xcode project from the spec, then put CocoaPods back on
 *  it, which regenerating drops. Throws with what to do about it. */
export function regenerate(appleDir) {
  try {
    execSync("xcodegen generate", { cwd: appleDir, stdio: "inherit" });
  } catch {
    throw new Error("`xcodegen generate` failed — install XcodeGen (`brew install xcodegen`, which `tauri ios init` needs too) and re-run.");
  }
  if (!existsSync(resolve(appleDir, "Podfile"))) return;
  try {
    execSync("pod install", { cwd: appleDir, stdio: "inherit" });
  } catch {
    throw new Error("`pod install` failed — run it manually in src-tauri/gen/apple.");
  }
}

