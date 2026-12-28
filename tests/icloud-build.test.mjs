// The iCloud build: one container named the same everywhere, in no build
// that didn't ask for it, and put into the iOS project beside the widgets.
// node tests/icloud-build.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addEntitlements, addInfoProperties, appTargetOf } from '../scripts/ios-project.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const { identifier } = JSON.parse(read('src-tauri/tauri.conf.json'));
const CONTAINER = `iCloud.${identifier}`;

test('the container has one name', () => {
  const folder = CONTAINER.replaceAll('.', '~');
  assert.equal(read('src-tauri/src/icloud.rs').match(/CONTAINER_DIR: &str = "([^"]+)"/)[1], folder);
  assert.equal(read('src/sync/icloud.js').match(/CONTAINER = "([^"]+)"/)[1], `/Mobile Documents/${folder}/`);
  assert.ok(read('src-tauri/icloud/Info.plist').includes(`<key>${CONTAINER}</key>`));
  assert.equal(read('src-tauri/icloud/Entitlements.plist').split(`<string>${CONTAINER}</string>`).length - 1, 2);
});

test('an ordinary build has no iCloud in it', () => {
  for (const path of ['Info.plist', 'Info.ios.plist', 'tauri.conf.json', 'tauri.ios.conf.json', 'tauri.appstore.conf.json', 'appstore/Entitlements.plist']) {
    assert.doesNotMatch(read(`src-tauri/${path}`), /NSUbiquitousContainers|ubiquity|icloud-services/, path);
  }
});

// The parts of Tauri's project.yml the scripts write to.
const SPEC = `name: ennous
targets:
  ennous_iOS:
    type: application
    info:
      path: ennous_iOS/Info.plist
      properties:
        LSRequiresIPhoneOS: true
        CFBundleVersion: "0.3.0"
    entitlements:
      path: ennous_iOS/ennous_iOS.entitlements
    scheme:
      environmentVariables:
        RUST_LOG: info
    dependencies:
      - sdk: WebKit.framework
`;
const GROUP = { 'com.apple.security.application-groups': ['group.x'] };
const CLOUD = { 'com.apple.developer.ubiquity-container-identifiers': [CONTAINER] };
const entitled = (spec) => {
  const lines = spec.match(/^      properties: (\{.*\}) # ennous-entitlements$/gm);
  assert.equal(lines.length, 1, 'one entry, not a stack of them');
  return JSON.parse(lines[0].slice(lines[0].indexOf('{'), lines[0].lastIndexOf('}') + 1));
};

test('iCloud and the widgets go into the iOS project in either order', () => {
  assert.equal(appTargetOf(SPEC), 'ennous_iOS');
  for (const [first, second] of [[GROUP, CLOUD], [CLOUD, GROUP]]) {
    // XcodeGen writes the file from the spec in between.
    const once = addEntitlements(SPEC, first, {});
    const both = addEntitlements(once, second, entitled(once));
    assert.deepEqual(entitled(both), { ...GROUP, ...CLOUD });
    assert.equal(addEntitlements(both, second, entitled(both)), both, 'running it again changes nothing');
    assert.deepEqual(entitled(addEntitlements(once, second, {})), { ...GROUP, ...CLOUD }, 'XcodeGen failed in between');
  }
  // A line the widgets script wrote before the two shared this.
  const older = SPEC.replace('ennous_iOS.entitlements\n', `ennous_iOS.entitlements\n      properties: ${JSON.stringify(GROUP)} # ennous-widgets\n`);
  assert.deepEqual(entitled(addEntitlements(older, CLOUD, GROUP)), { ...GROUP, ...CLOUD });
  // Somebody's own properties are theirs to change.
  const own = SPEC.replace('ennous_iOS.entitlements\n', 'ennous_iOS.entitlements\n      properties:\n        a: b\n');
  assert.throws(() => addEntitlements(own, CLOUD, {}), /already declare properties/);
});

test('the Info.plist entry is added once, beside the others', () => {
  const info = { NSUbiquitousContainers: { [CONTAINER]: { NSUbiquitousContainerName: 'Ennous' } } };
  const once = addInfoProperties(SPEC, info);
  assert.ok(once.includes(`      properties:\n        NSUbiquitousContainers: ${JSON.stringify(info.NSUbiquitousContainers)} # ennous-info\n        LSRequiresIPhoneOS: true\n`));
  assert.equal(addInfoProperties(once, info), once);
});
