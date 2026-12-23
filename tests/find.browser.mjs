// Find in the open file (⌘F) and across the desk (⇧⌘F).
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const shot = (page, name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/${name}.png` });
const text = (page) => page.evaluate(() => window.__ennousState__.editor.view.state.doc.toString());

async function inFile() {
  const page = await openApp({ settings: { appearance: 'dark' } });
  const q = (n) => `.quick-find-bar [data-qf="${n}"]`;
  await page.click('.cm-content', { position: { x: 60, y: 10 } });
  await page.keyboard.press('Meta+f');
  await page.keyboard.type('window');
  const total = (await text(page)).match(/window/gi).length;
  assert.match(await page.textContent(q('count')), new RegExp(`^\\d+ of ${total}$`));
  assert.equal(await page.isVisible(q('replace')), false);
  await page.click(q('twirl'));
  assert.equal(await page.textContent(q('go')), `Replace ${total}`);
  await page.waitForTimeout(200); await shot(page, 'qf');
  const box = await page.locator('.quick-find-bar').boundingBox();
  assert.equal(box.width, 224);
  await page.keyboard.type('door');
  await page.click(q('go'));
  assert.equal((await text(page)).match(/window/gi), null);
  assert.equal(await page.textContent(q('count')), 'None');
  assert.equal(await page.isDisabled(q('go')), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.quick-find-bar').count(), 0);
  await page.keyboard.press('Meta+z');
  assert.equal((await text(page)).match(/window/gi).length, total, 'one undo puts them all back');
  assert.deepEqual(page.errors, []);
}

async function acrossDesk() {
  const page = await openApp({ files: { letters: '# Letters\n\nDear M.,\n\nThe garden is finished. It is slower work there, but the light is better.' } });
  await page.evaluate(() => window.__ennousState__.emit('show-find-panel', {}));
  await page.waitForSelector('.find-panel');
  const status = () => page.textContent('.find-panel-status .ui-help');
  await page.fill('.find-panel-input', 'the');
  await page.waitForSelector('.find-match[aria-current="true"]');
  const all = await page.locator('.find-match').count();
  assert.equal(await status(), `1 of ${all}, in 2 files`);
  await page.click('[data-step="1"]');
  assert.equal(await status(), `2 of ${all}, in 2 files`);
  await page.click('[data-mode="word"]'); await page.waitForTimeout(200);
  assert.ok(await page.locator('.find-match').count() < all, 'whole word narrows it');

  // Folding a file; stepping into it opens it again.
  await page.locator('.find-section-header').first().click();
  assert.equal(await page.locator('.find-section').first().locator('.find-match').count(), 0);
  await page.click('[data-step="1"]');
  assert.ok(await page.locator('.find-section').first().locator('.find-match').count() > 0);

  await page.click('.find-panel-twirl');
  await page.fill('.find-panel-replace-input', 'THE');
  assert.match(await page.textContent('.find-panel-replace-all-btn'), /^Replace \d+ in 2 documents$/);
  await page.waitForTimeout(200); await shot(page, 'ff');

  // It asks, and Cancel — or Return, by accident — changes nothing.
  const before = await text(page);
  await page.click('.find-panel-replace-all-btn');
  await page.waitForSelector('.tree-delete-modal');
  assert.match(await page.textContent('.tree-delete-modal'), /Replace \d+ matches in 2 documents\?.*Only the open document can be undone/s);
  await page.keyboard.press('Enter');
  await page.click('.tree-delete-cancel');
  assert.equal(await text(page), before);
  assert.equal(await page.evaluate(() => window.__calls.filter(([c]) => c === 'save_file').length), 0);

  // Another file that changed since the search keeps the change.
  await page.evaluate(() => { window.__bodies.letters += '\n\nWritten since, by the gate.'; });
  await page.click('.find-panel-replace-all-btn');
  await page.click('.tree-delete-confirm');
  await page.waitForFunction(() => window.__calls.some(([c, a]) => c === 'save_file' && a.id === 'letters'));
  const saved = await page.evaluate(() => window.__calls.find(([c, a]) => c === 'save_file' && a.id === 'letters')[1].content);
  assert.match(saved, /THE garden is finished\.[^]*Written since, by THE gate\./);
  assert.ok(!/\bthe\b/.test(await text(page)));

  await page.click('[data-mode="regex"]');
  await page.fill('.find-panel-input', '(');
  await page.waitForTimeout(250);
  assert.equal(await status(), 'Not a valid expression yet');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.find-panel').count(), 0);
  assert.deepEqual(page.errors, []);
}

await Promise.all([inFile(), acrossDesk()]);
console.log('find: ok');
await closeApp();
