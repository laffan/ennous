// Campfire Cursor: lit, there is always one fire, at the caret of the doc
// being written in, whichever doc that comes to be.
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const page = await openApp({ files: { letters: '# Letters\n\nTo Bousquet, in the spring.' }, settings: { blockCursor: true } });
await page.locator('#editor-container .cm-content').click();
await page.evaluate(async () => {
  const { toggleCampfire } = await import('/src/campfire/campfire.js');
  toggleCampfire(window.__ennousState__);
});
const vis = () => page.locator('#editor-container .cm-content').evaluate((c) => c.style.getPropertyValue('--cf-vis').trim());
await page.waitForTimeout(400);
assert.equal(await vis(), '1');
await page.keyboard.press('Meta+o');
await page.locator('.cmd-palette-item').filter({ hasText: 'Letters' }).first().click();
await page.waitForFunction(() => document.querySelector('#editor-container .cm-content').textContent.includes('Bousquet, in'));
await page.waitForTimeout(400);
assert.equal(await vis(), '1', 'still lit in the next doc');
assert.deepEqual(page.errors, []);
console.log('campfire: ok');
await closeApp();
