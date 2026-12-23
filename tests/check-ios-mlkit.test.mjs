import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { mlkitProblem } from '../scripts/check-ios-mlkit.mjs';

const support = 'Pods/Target Support Files/Pods-ennous_iOS/Pods-ennous_iOS';
const force = 'OTHER_LDFLAGS = $(inherited) -force_load "$(PODS_ROOT)/MLKitDigitalInkRecognition/Frameworks/MLKitDigitalInkRecognition.framework/MLKitDigitalInkRecognition"\n';
const linked = {
  Podfile: "target 'ennous_iOS' do\n  pod 'GoogleMLKit/DigitalInkRecognition'\nend\n",
  'Podfile.lock': 'PODS:\n  - GoogleMLKit/DigitalInkRecognition (8.0.0):\n',
  'Pods/MLKitDigitalInkRecognition/Frameworks/x': '',
  [`${support}.debug.xcconfig`]: force,
  [`${support}.release.xcconfig`]: force,
  'ennous.xcodeproj/project.pbxproj': ['debug', 'release'].map((c) => `baseConfigurationReference = AB12 /* Pods-ennous_iOS.${c}.xcconfig */;\n`).join(''),
  'ennous.xcworkspace/contents.xcworkspacedata': '',
};

function problem(changes = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ennous-mlkit-'));
  try {
    for (const [path, text] of Object.entries({ ...linked, ...changes })) {
      if (text === null) continue;
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    return mlkitProblem(dir);
  } finally { rmSync(dir, { recursive: true }); }
}

test('passes a project with ML Kit linked', () => assert.equal(problem(), null));
test('says what is missing', () => {
  assert.match(mlkitProblem('/nowhere'), /no iOS project/);
  assert.match(problem({ Podfile: "target 'ennous_iOS' do\n  # pod 'GoogleMLKit/DigitalInkRecognition'\nend\n" }), /Podfile/);
  assert.match(problem({ 'Podfile.lock': null }), /installed/);
  assert.match(problem({ 'Pods/MLKitDigitalInkRecognition/Frameworks/x': null }), /installed/);
  assert.match(problem({ [`${support}.release.xcconfig`]: 'OTHER_LDFLAGS = $(inherited) -ObjC\n' }), /linker/);
  assert.match(problem({ 'ennous.xcodeproj/project.pbxproj': 'PRODUCT_NAME = Ennous;\n' }), /regenerated/);
  assert.match(problem({ 'ennous.xcworkspace/contents.xcworkspacedata': null }), /workspace/);
});
