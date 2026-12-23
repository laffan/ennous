import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findDrift, isAccentBlue } from '../scripts/check-ui.mjs';

const count = (path, text) => findDrift(path, text).length;

test('flags what has a shared version', () => {
  assert.equal(count('src/a.js', 'if (confirm("Sure?")) go();'), 1);
  assert.equal(count('src/a.js', 'window.alert(text);'), 1);
  assert.equal(count('src/a.js', '`<input type="checkbox" id="x">`'), 1);
  assert.equal(count('src/a.js', 'box.type = "checkbox";'), 1);
  assert.equal(count('src/a.js', '`<input type="range">`'), 1);
  assert.equal(count('src/a.ts', 'document.createElement("select")'), 1);
  assert.equal(count('src/a.css', '.a { z-index: 9999; }'), 1);
  assert.equal(count('src/a.css', '.a { color: var(--accent, #3b82f6); }'), 1);
  assert.equal(count('src/a.css', '.a { background: rgba(66, 133, 244, 0.1); }'), 1);
});

test('leaves the rest alone', () => {
  assert.equal(count('src/a.js', 'dialog.confirm("x"); askConfirm({}); function prompt(a) {}'), 0);
  assert.equal(count('src/a.js', '// alert("x") is not used'), 0);
  assert.equal(count('src/a.js', 'if (entry.type === "checkbox") return;'), 0);
  assert.equal(count('src/a.js', '`<input type="checkbox" role="switch" class="ui-switch">`'), 0);
  assert.equal(count('src/ui/controls.js', '`<select id="x">`'), 0);
  assert.equal(count('src/a.css', '.a { z-index: 5; color: #c4262e; } .b { --past: #3b82f6; /* ui-ok: the past */ }'), 0);
});

test('blue, and not grey, teal or purple', () => {
  for (const c of ['#4285f4', '#4a90d9', 'rgba(59, 130, 246']) assert.ok(isAccentBlue(c), c);
  for (const c of ['#666', '#00bcd4', '#ab47bc', '#1f2329', 'rgba(128, 128, 128']) assert.ok(!isAccentBlue(c), c);
});
