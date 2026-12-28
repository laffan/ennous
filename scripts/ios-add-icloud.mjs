#!/usr/bin/env node
/**
 * Add iCloud to the Tauri-generated iOS project, so desks can be kept in
 * it. Opt-in, because it adds a capability to the app's signature that
 * your Apple Developer team has to be able to provision, and a build that
 * can't sign it can't install at all. Without it the app says nothing
 * about iCloud anywhere. Run it after `npm run ios:init` (which
 * regenerates src-tauri/gen/apple and so drops it again):
 *
 *   npm run ios:init && npm run ios:add-icloud
 *
 * Before or after ios:add-widgets, and as often as you like. It takes the
 * entitlements and the Info.plist entry from src-tauri/icloud, the same
 * two files the macOS builds use, adds them to the app target in
 * gen/apple/project.yml and regenerates the Xcode project.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { addEntitlements, addInfoProperties, appTargetOf, readPlist, regenerate } from "./ios-project.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const appleDir = resolve(root, "src-tauri/gen/apple");
const specPath = resolve(appleDir, "project.yml");

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

if (!existsSync(specPath)) fail("src-tauri/gen/apple/project.yml doesn't exist — run `npm run ios:init` first.");
const original = readFileSync(specPath, "utf8");
const app = appTargetOf(original);
if (!app) fail("Couldn't find the `<app>_iOS` target in project.yml.");

const entitlements = readPlist(resolve(root, "src-tauri/icloud/Entitlements.plist"));
const info = readPlist(resolve(root, "src-tauri/icloud/Info.plist"));
const [container] = Object.keys(info.NSUbiquitousContainers || {});
if (!container) fail("Couldn't read src-tauri/icloud/Info.plist.");

try {
  let spec = addEntitlements(original, entitlements, readPlist(resolve(appleDir, `${app}/${app}.entitlements`)));
  spec = addInfoProperties(spec, info);
  if (spec !== original) writeFileSync(specPath, spec);
  regenerate(appleDir);
} catch (e) { fail(e.message); }

console.log(`\nDone: ${app} has iCloud Documents in ${container}.\n` +
  "In Xcode, under Signing & Capabilities, check that iCloud is there with that container ticked and that the target signs with your team.");
