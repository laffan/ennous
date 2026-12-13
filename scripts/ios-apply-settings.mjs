#!/usr/bin/env node
/**
 * Put the settings the App Store needs into the Tauri-generated iOS
 * project. `tauri ios init` regenerates src-tauri/gen/apple (gitignored),
 * so anything added to it by hand is lost on the next init; this script
 * re-applies it from files in the repo. It runs as part of
 * `npm run ios:init` and is safe to re-run.
 *
 *   1. Copies the privacy manifest (src-tauri/appstore/PrivacyInfo.xcprivacy,
 *      shared with the Mac build) into the app target's folder,
 *      gen/apple/<app>_iOS/. That folder is one of the target's sources
 *      in Tauri's project.yml, and XcodeGen puts an .xcprivacy file found
 *      there in Copy Bundle Resources (2.40.1 and later; 2.40.0 didn't).
 *   2. Regenerates the Xcode project with XcodeGen and checks that the
 *      manifest landed in the Resources phase.
 *   3. Re-runs scripts/ios-add-mlkit-pod.mjs, because regenerating drops
 *      the CocoaPods integration and its deployment-target repair.
 *   4. Warns when the iOS SDK is older than 26, which App Store Connect
 *      has refused for uploads since 28 April 2026. A warning, not an
 *      error: a development build to a device doesn't need it.
 *
 * Not here, because Tauri already does it from committed files:
 * ITSAppUsesNonExemptEncryption (src-tauri/Info.plist, merged into every
 * Apple build), URL schemes and document types (src-tauri/Info.ios.plist),
 * the deployment target (bundle.iOS.minimumSystemVersion). The device
 * family is left as Tauri generates it.
 */
import { copyFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MIN_SDK = 26;

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const appleDir = resolve(root, "src-tauri/gen/apple");
const specPath = resolve(appleDir, "project.yml");
const manifestSrc = resolve(root, "src-tauri/appstore/PrivacyInfo.xcprivacy");

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!existsSync(specPath)) {
  fail("src-tauri/gen/apple/project.yml doesn't exist: run `npm run ios:init` first.");
}

// The app target is the one Tauri names <app>_iOS.
const spec = readFileSync(specPath, "utf8");
const appTarget = (spec.match(/^  ([A-Za-z0-9_-]+_iOS):\s*$/m) || [])[1];
if (!appTarget) fail("Couldn't find the `<app>_iOS` target in project.yml.");

// 1. The privacy manifest.
const targetDir = resolve(appleDir, appTarget);
if (!existsSync(targetDir)) fail(`No ${targetDir} folder: the generated project isn't laid out as expected.`);
copyFileSync(manifestSrc, resolve(targetDir, "PrivacyInfo.xcprivacy"));
console.log(`Copied PrivacyInfo.xcprivacy into ${appTarget}/`);

// 2. Regenerate, then check where XcodeGen put the manifest.
try {
  execSync("xcodegen generate", { cwd: appleDir, stdio: "inherit" });
} catch {
  fail("`xcodegen generate` failed: install XcodeGen (`brew install xcodegen`, which `tauri ios init` needs too) and re-run.");
}
const xcodeproj = readdirSync(appleDir).find((f) => f.endsWith(".xcodeproj"));
const pbxproj = xcodeproj && resolve(appleDir, xcodeproj, "project.pbxproj");
if (!pbxproj || !existsSync(pbxproj)) fail("XcodeGen produced no .xcodeproj.");
if (!/PrivacyInfo\.xcprivacy in Resources/.test(readFileSync(pbxproj, "utf8"))) {
  fail(
    "PrivacyInfo.xcprivacy isn't in the app's Copy Bundle Resources phase. XcodeGen 2.40.0 " +
    "left .xcprivacy files out of every phase: update it (`brew upgrade xcodegen`) and re-run.",
  );
}
console.log("PrivacyInfo.xcprivacy is in Copy Bundle Resources.");

// 3. CocoaPods and the deployment-target repair.
try {
  execSync(`node "${resolve(root, "scripts/ios-add-mlkit-pod.mjs")}"`, { stdio: "inherit" });
} catch {
  fail("scripts/ios-add-mlkit-pod.mjs failed: see its output above.");
}

// 4. The SDK App Store Connect accepts.
try {
  const sdk = execSync("xcrun --sdk iphoneos --show-sdk-version", { encoding: "utf8" }).trim();
  if (parseInt(sdk, 10) < MIN_SDK) {
    console.warn(
      `\n⚠ The iOS SDK is ${sdk}. App Store Connect needs Xcode ${MIN_SDK} and the ` +
      `${MIN_SDK} SDK or later for uploads; development builds are unaffected.`,
    );
  }
} catch {
  console.warn("\n⚠ Couldn't ask xcrun for the iOS SDK version.");
}
