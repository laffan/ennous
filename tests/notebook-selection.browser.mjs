// What you can do with a notebook selection: the bar over it, its popovers
// (colours, size, align, arrange), an image's name, a highlight's colour.
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const text = (id, body, x, y, o = {}) => ({ id, type: 'text', text: body, position: { x, y }, fontSize: 16, fontFamily: 'sans-serif', color: '#000000', maxWidth: 160, layerId: 'l1', ...o });
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const board = JSON.stringify({
  version: 1, layers: [{ id: 'l1', name: 'Layer 1', hidden: false, locked: false }], camera: { x: 0, y: 0, zoom: 1 },
  shapes: [
    text('a', 'The wall faced the window', 420, 420), text('b', 'A second ==thought== here', 420, 520),
    { id: 'box', type: 'drag-area', position: { x: 640, y: 420 }, width: 300, height: 220, strokeColor: '#6b7280', backgroundColor: 'rgba(107, 114, 128, 0.04)', color: '#6b7280', layerId: 'l1' },
    ...['One', 'Two', 'Three'].map((t, i) => text(`k${i}`, t, 660, 450 + i * 50, { parentId: 'box' })),
    { id: 'img', type: 'image', src: pixel, name: 'window.png', position: { x: 200, y: 420 }, width: 120, height: 90, color: '#000', layerId: 'l1' },
  ],
});
const page = await openApp({ width: 1200, height: 800, files: { board }, file: 'board', settings: { lastFileId: null, lastNotebookId: 'board', appearance: process.env.DARK ? 'dark' : 'light' } });
const shot = (name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/ns-${name}${process.env.DARK ? '-dark' : ''}.png` });
await page.waitForSelector('.notebook-toolbar');
await page.evaluate(async () => {
  const url = performance.getEntriesByType('resource').find((r) => r.name.includes('/notebook/notebook-bridge.js')).name;
  window.__nb = (await import(url)).getCanvasInstance().state;
  window.__nb.camera = { x: 0, y: 0, zoom: 1 };
  window.__nb.notify('camera');
});
const select = (...ids) => page.evaluate((ids) => { window.__nb.selectedIds = new Set(ids); window.__nb.notify('selectedIds'); }, ids);
const shape = (id) => page.evaluate((id) => window.__nb.shapes.find((s) => s.id === id), id);
const bar = page.locator('.nb-selection');
const tool = (name) => bar.getByRole('button', { name, exact: true });
const names = () => bar.locator('button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label')));

assert.ok(await bar.isHidden());
await select('a');
assert.deepEqual(await names(), ['Colours', 'Text size', 'Rasterize as image', 'Delete']);
const below = await bar.boundingBox();
assert.ok(below.y + below.height < 420 && below.y > 360, 'just above the shape');

// Colours: dots, pressed for what the text has; the popover stays open
// while its own picks change the shape under it.
await tool('Colours').click();
const pop = page.locator('.nb-popover');
const dot = (set, color) => pop.locator(`[data-set="${set}"] [data-color="${color}"]`);
assert.equal(await dot('text', 'black').getAttribute('aria-pressed'), 'true');
assert.equal(await dot('background', 'reset').getAttribute('aria-pressed'), 'true');
await dot('text', 'red').click();
await dot('border', 'green').click();
assert.equal((await shape('a')).color, '#ea4335');
assert.equal((await shape('a')).borderColor, 'green');
assert.equal(await dot('text', 'red').getAttribute('aria-pressed'), 'true');
await pop.getByRole('button', { name: 'Save this style' }).click();
assert.equal(await pop.locator('.nb-style-chip').count(), 1);
await shot('colors');
const menu = await page.locator('.nb-popover').boundingBox();
assert.ok(menu.y + menu.height < below.y, 'a popover leaves what it changes in view');
await page.keyboard.press('Escape');

await tool('Text size').click();
await page.locator('#nb-text-size').fill('24');
assert.equal((await shape('a')).fontSize, 24);
await shot('size');
await page.keyboard.press('Escape');
await page.evaluate(() => window.__nb.undo());
assert.equal((await shape('a')).fontSize, 16);

await select('a', 'b');
assert.deepEqual((await names()).slice(0, 2), ['Align and distribute', 'Group']);
await tool('Align and distribute').click();
await shot('align');
await page.keyboard.press('Escape');
await tool('Group').click();
await tool('Ungroup').click();

// A drag area: the grid, and reordering, which says so and can be left.
await select('box');
await tool('Arrange contents').click();
await shot('arrange');
await pop.getByRole('button', { name: 'Arrange in a grid' }).click();
assert.notEqual((await shape('k1')).position.x, 660);
await pop.getByRole('button', { name: 'Insert' }).click();
assert.equal(await tool('Arrange contents').getAttribute('aria-pressed'), 'true');
const notice = page.locator('.nb-notice:visible');
assert.match(await notice.textContent(), /put it there/);
await shot('reorder');
await notice.getByRole('button', { name: 'Done' }).click();
assert.equal(await page.locator('.nb-notice:visible').count(), 0);
await tool(/^Pin/).click();
await tool('Unpin').click();

// An image is renamed in the bar; its extension is kept.
await select('img');
const name = page.getByRole('textbox', { name: 'Image name' });
assert.equal(await name.inputValue(), 'window');
await name.click();
await page.keyboard.type('door');
await shot('image');
await page.keyboard.press('Enter');
assert.equal((await shape('img')).name, 'door.png');

// Click a highlight: its colours open under the pointer.
await select();
assert.ok(await bar.isHidden());
const canvas = await page.evaluate(() => { const r = window.__nb.canvasEl.getBoundingClientRect(); return { x: r.left, y: r.top }; });
await page.mouse.click(canvas.x + 510, canvas.y + 530);
await page.waitForTimeout(400);
await select();
await shot('highlight');
await page.locator('.nb-highlight-picker').getByRole('button', { name: 'Green' }).click();
assert.deepEqual((await shape('b')).highlightColors, ['#34c759']);
assert.deepEqual(page.errors, []);
console.log('notebook selection: ok');
await closeApp();
