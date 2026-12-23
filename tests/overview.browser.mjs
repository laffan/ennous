// The Overview: its View popover, its rows, and going where they point.
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const page = await openApp({ height: 560 });
const count = (sel) => page.locator(`#right-panel-overlay ${sel}`).count();
const flip = (id) => page.click(`label[for=${id}]`);

await page.click('.right-panel-trigger');
await page.waitForSelector('.overview-heading');
assert.equal(await count('.overview-heading'), 5);
assert.equal(await count('.overview-flag'), 3, 'comments start hidden');
assert.equal(await count('.is-missing'), 1);

await page.click('.overview-view-btn');
const [pop, panel] = await page.evaluate(() => ['.overview-view', '#right-panel-overlay'].map((s) => document.querySelector(s).getBoundingClientRect().toJSON()));
assert.ok(pop.right <= panel.left, 'the popover leaves the outline in view');
await flip('overviewShowFlags');
await flip('overviewShowComments');
assert.equal(await count('.overview-flag'), 1, 'comments show without the other flags');
assert.ok(await page.isDisabled('#overviewWrapFlagText'));
await flip('overviewShowFlags');
await flip('overviewShowFlagTypes');
assert.deepEqual(await page.locator('.overview-flag-type').allTextContents(), ['Todo', 'Research', 'Missing']);
await page.$eval('#overviewHeadingFontSize', (e) => { e.value = 16; e.dispatchEvent(new Event('input', { bubbles: true })); });
assert.equal(await page.$eval('.overview-heading', (e) => getComputedStyle(e).fontSize), '16px');
await flip('overviewShowParagraphs');
assert.equal(await count('.overview-line'), 0);
await page.waitForTimeout(700);
const disk = await page.evaluate(() => window.__disk);
assert.deepEqual([disk.overviewShowComments, disk.overviewShowFlagTypes, disk.overviewHeadingFontSize, disk.overviewShowParagraphs], [true, true, 16, false]);

// Straight after a key press, which used to have the jump scrolled back.
await page.keyboard.press('Escape');
assert.equal(await page.locator('.overview-view').count(), 0);
await page.click('.overview-heading >> nth=3');
await page.waitForTimeout(400);
assert.match(await page.textContent('.overview-heading[aria-current]'), /Against the draft/);
await page.click('.overview-heading >> nth=1');
await page.waitForTimeout(300);
assert.match(await page.textContent('.overview-heading[aria-current]'), /The argument/);
assert.deepEqual(page.errors, []);
console.log('overview: ok');
await closeApp();
