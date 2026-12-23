// The bar at the foot of Zen Focus: when it shows, what it sets, the way
// out — and Selection Focus, which has the same bar with one slider.
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const page = await openApp({ settings: { zenFocusFontSize: 30 } });
const is = (c) => page.$eval('.focus-bar-dock', (e, c) => e.classList.contains(c), c);
await page.click('.cm-content');
await page.keyboard.press('Meta+Shift+S');
await page.waitForSelector('.zen-focus-overlay');
assert.deepEqual([await is('is-near'), await is('is-open')], [true, false], 'the handle shows on entry');

await page.mouse.move(600, 300); assert.equal(await is('is-near'), false);
await page.mouse.move(600, 650); assert.deepEqual([await is('is-near'), await is('is-open')], [true, false]);
await page.mouse.move(600, 795); assert.equal(await is('is-open'), true);
await page.waitForTimeout(250);
const track = await page.locator('#focus-bar-1').boundingBox();
await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2);
assert.equal(await is('is-open'), true, 'stays while the pointer is on it');
if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/zen.png` });

// Dragging a slider off the bar keeps hold of it.
await page.mouse.down();
await page.mouse.move(track.x + track.width - 1, 300, { steps: 4 });
assert.equal(await is('is-open'), true);
await page.mouse.up();
await page.waitForFunction(() => document.activeElement.closest('.zen-focus-stage')); // the keys go back to the text
const size = await page.evaluate(() => window.__disk.zenFocusFontSize ?? null);
await page.waitForTimeout(600);
const now = await page.evaluate(() => window.__disk.zenFocusFontSize);
assert.ok(now > 60, `size ${size} → ${now}`);
assert.equal(await page.$eval('.zen-focus-overlay', (e) => e.style.getPropertyValue('--zen-font-size')), `${now}px`);

await page.mouse.move(600, 795);
await page.click('.focus-bar [data-value="5"]');
assert.equal(await page.getAttribute('.focus-bar [data-value="5"]', 'aria-pressed'), 'true');
await page.waitForTimeout(600);
assert.strictEqual(await page.evaluate(() => window.__disk.zenFocusWindow), 5);
await page.keyboard.type('x');
assert.deepEqual([await is('is-near'), await is('is-open')], [false, false], 'typing puts it away');

await page.mouse.move(600, 795);
await page.click('.focus-bar [data-exit]');
await page.waitForSelector('.zen-focus-overlay', { state: 'detached' });

// Selection Focus.
await page.click('.cm-content');
await page.keyboard.press('Shift+ArrowUp');
await page.keyboard.press('Meta+s');
const sel = await page.waitForSelector('.selection-focus-overlay', { timeout: 3000 }).catch(() => null);
assert.ok(sel, 'Selection Focus opens');
await page.mouse.move(600, 795);
assert.equal(await page.locator('.focus-bar input').count(), 1);
await page.$eval('.focus-bar input', (e) => { e.value = 200; e.dispatchEvent(new Event('input', { bubbles: true })); });
await page.waitForTimeout(600);
assert.equal(await page.evaluate(() => window.__disk.selectionFocusFontMultiplier), 2);
if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/selfocus.png` });
await page.click('.focus-bar [data-exit]');
await page.waitForSelector('.selection-focus-overlay', { state: 'detached' });
assert.deepEqual(page.errors, []);
console.log('zen bar: ok');
await closeApp();
