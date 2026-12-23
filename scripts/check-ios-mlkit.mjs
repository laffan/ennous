#!/usr/bin/env node
/**
 * Stop an iOS build that would leave Google ML Kit out.
 *
 * The app looks ML Kit's classes up by name while running, so a build
 * without them compiles, links and installs, and only fails when someone
 * recognizes handwriting. This runs before every `tauri ios build` and
 * `tauri ios dev` (src-tauri/tauri.ios.conf.json) and checks what
 * scripts/ios-add-mlkit-pod.mjs leaves behind. It changes nothing.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const POD = "GoogleMLKit/DigitalInkRecognition";
// The framework that holds MLKStrokePoint and the recognizer.
const FRAMEWORK = "MLKitDigitalInkRecognition";

const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
const list = (dir) => (existsSync(dir) ? readdirSync(dir) : []);

/** What is missing from the generated project in `appleDir`, in words;
 *  null when ML Kit is linked. */
export function mlkitProblem(appleDir) {
  if (!existsSync(appleDir)) return "there is no iOS project in src-tauri/gen/apple";

  const podfile = read(join(appleDir, "Podfile"));
  if (!new RegExp(`^[ \\t]*pod ['"]${POD}['"]`, "m").test(podfile)) return "the Podfile doesn't list its pod";
  if (!read(join(appleDir, "Podfile.lock")).includes(POD) || !existsSync(join(appleDir, "Pods", FRAMEWORK))) {
    return "its pod isn't installed";
  }

  // Each build configuration of the app has to load the framework whole:
  // nothing refers to it by symbol, so the linker would drop it.
  const support = join(appleDir, "Pods/Target Support Files");
  const configs = list(support)
    .filter((dir) => /^Pods-.*_iOS$/.test(dir))
    .flatMap((dir) => list(join(support, dir)).filter((f) => f.endsWith(".xcconfig")).map((f) => join(support, dir, f)));
  const loads = new RegExp(`-force_load "[^"]*/${FRAMEWORK}"`);
  if (!configs.length || !configs.every((f) => loads.test(read(f)))) return "the linker isn't told to load it";

  // XcodeGen writes the project anew, without what `pod install` put in it.
  const project = list(appleDir).find((f) => f.endsWith(".xcodeproj"));
  const pbxproj = project ? read(join(appleDir, project, "project.pbxproj")) : "";
  const names = configs.map((f) => f.split(/[\\/]/).pop());
  if (!names.every((name) => pbxproj.includes(`/* ${name} */;`))) return "the Xcode project was regenerated without CocoaPods";
  if (!list(appleDir).some((f) => f.endsWith(".xcworkspace"))) return "the CocoaPods workspace is missing";
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const appleDir = resolve(root, "src-tauri/gen/apple");
  const problem = mlkitProblem(appleDir);
  if (problem) {
    const fix = existsSync(appleDir) ? "npm run ios:add-mlkit" : "npm run ios:init";
    console.error(`\n✗ Google ML Kit isn't part of this iOS build: ${problem}.\n  Run \`${fix}\`, then build again.\n`);
    process.exit(1);
  }
  console.log("Google ML Kit is linked into the iOS project.");
}
