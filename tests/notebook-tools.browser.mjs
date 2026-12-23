// The notebook toolbar: tools and what is pressed, the brush editor and the
// strip under the brush in use, layers, background, docking and putting away.
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const width = +(process.env.W || 1200);
const page = await openApp({ width, height: 800, file: 'board', settings: { lastFileId: null, lastNotebookId: 'board', appearance: process.env.DARK ? 'dark' : 'light' } });
const shot = (name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/nb-${name}${process.env.DARK ? '-dark' : ''}-${width}.png` });
await page.waitForSelector('.notebook-toolbar');
const pressed = () => page.$$eval('.notebook-toolbar [aria-pressed="true"]', (els) => els.map((e) => e.getAttribute('aria-label')));
const tool = (name) => page.locator('.notebook-toolbar').getByRole('button', { name, exact: true });
const strokes = async () => {
  await page.waitForTimeout(120);
  return page.evaluate(async () => {
    // As the app loaded it: Vite adds a query to a module it has updated.
    const url = performance.getEntriesByType('resource').find((r) => r.name.includes('/notebook/notebook-bridge.js')).name;
    return (await import(url)).getCanvasInstance().state.shapes.filter((s) => s.type === 'draw').length;
  });
};

assert.deepEqual(await pressed(), ['Select']);
await shot('bar');
await tool('Brush 2').click();
assert.deepEqual(await pressed(), ['Brush 2']);
const mini = page.locator('.nb-mini');
assert.ok(await mini.isVisible());
const [bar, strip] = [await page.locator('.notebook-toolbar').boundingBox(), await mini.boundingBox()];
assert.ok(Math.abs(strip.y - (bar.y + bar.height)) < 1.5, 'the strip hangs from the bar');
assert.ok(strip.height < 20);
await shot('mini');

// The strip: size by dragging past the end of its track, colour, line.
const thin = await page.locator('.nb-mini .ui-thin').boundingBox();
const size = async () => +(await page.textContent('.nb-mini output'));
const from = await size();
await page.mouse.move(thin.x + 10, thin.y + 8);
await page.mouse.down();
await page.mouse.move(thin.x + 40, thin.y + 90, { steps: 5 });
assert.ok(await page.locator('.nb-mini-preview').isVisible());
await shot('size');
await page.mouse.up();
assert.equal(await size(), from + 15);
assert.ok(await page.locator('.nb-mini-preview').isHidden());
await page.keyboard.press('ArrowRight');
assert.equal(await size(), from + 16);
await mini.locator('[data-straight]').click();
assert.equal(await mini.locator('[data-straight]').getAttribute('aria-pressed'), 'true');
await mini.locator('[data-straight]').click();
await mini.locator('[data-color][aria-pressed="true"]').click();
await shot('palette');
await page.locator('.nb-mini-palette [data-color="#16a34a"]').click();
assert.equal(await page.locator('.nb-mini-palette').count(), 0);
assert.equal(await mini.locator('[aria-pressed="true"][data-color]').getAttribute('data-color'), '#16a34a', 'the third dot is the last colour chosen');

// The editor, from a second click on the brush; the strip steps aside.
await tool('Brush 2').click();
const editor = page.locator('.nb-brush-editor');
assert.ok(await editor.isVisible() && await mini.isHidden());
await shot('editor');
await editor.getByRole('button', { name: 'Bristle' }).click();
assert.equal(await editor.locator('[data-tip="brush-3"]').getAttribute('aria-pressed'), 'true');
assert.ok(await page.locator('#nb-brush-blend').isHidden());
await editor.getByRole('button', { name: 'Highlighter' }).click();
assert.ok(await page.locator('#nb-brush-blend').isVisible());
await editor.getByRole('button', { name: 'Pen', exact: true }).click();

// A click outside closes it and leaves no dot; a stroke is drawn.
const at = { x: 300, y: 560 };
await page.mouse.click(at.x, at.y);
assert.equal(await editor.count(), 0);
assert.equal(await strokes(), 0);
await tool('Brush 2').click();
await page.mouse.move(at.x, at.y);
await page.mouse.down();
await page.mouse.move(at.x + 60, at.y + 20, { steps: 6 });
await page.mouse.up();
assert.equal(await editor.count(), 0);
assert.equal(await strokes(), 1);
await tool('Brush 2').click();
await page.keyboard.press('Escape');
assert.equal(await editor.count(), 0);

// Layers: add, rename, Escape gives a rename up without closing.
await tool('Layers').click();
await page.getByRole('button', { name: 'Add layer' }).click();
assert.equal(await page.locator('.nb-layer').count(), 2);
await page.locator('.nb-layer-name').first().dblclick();
await page.keyboard.type('Ink');
await page.keyboard.press('Escape');
assert.ok(await page.locator('.nb-layers').isVisible());
await page.locator('.nb-layer-name').first().dblclick();
await page.keyboard.type('Ink');
await page.keyboard.press('Enter');
assert.equal(await page.locator('.nb-layer-name').first().textContent(), 'Ink');
await shot('layers');
await page.keyboard.press('Escape');

await page.locator('.notebook-corner-controls').getByRole('button', { name: 'Background' }).click();
assert.equal(await page.locator('#nb-bg-snap-size').count(), 0);
await page.click('#nb-bg-snap');
assert.equal(await page.locator('#nb-bg-snap-size').count(), 1);
await shot('background');
await page.selectOption('#nb-bg-pattern', 'blank');
assert.equal(await page.locator('#nb-bg-spacing').count(), 0);
await page.keyboard.press('Escape');

await tool('Lasso').click();
await tool('Lasso').click();
assert.ok(await page.locator('#nb-lasso-hold').isVisible());
await shot('lasso');
await page.keyboard.press('Escape');

// Dragged to the side it docks upright; a click on the grip puts it away.
await tool('Brush 1').click();
const grip = page.locator('.nb-grip');
const box = await grip.boundingBox();
await page.mouse.move(box.x + 8, box.y + 12);
await page.mouse.down();
await page.mouse.move(300, 300, { steps: 6 });
await shot('drag');
const zone = await page.locator('.notebook-snap-zone').last().boundingBox();
await page.mouse.move(zone.x + 30, zone.y + 200, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(100);
assert.ok(await page.$eval('.notebook-toolbar', (b) => b.classList.contains('is-vertical') && b.offsetHeight > b.offsetWidth));
await shot('left');
const upright = await page.locator('.nb-mini .ui-thin').boundingBox();
const before = await size();
await page.mouse.move(upright.x + 8, upright.y + 30);
await page.mouse.down();
await page.mouse.move(upright.x + 8, upright.y + 10, { steps: 4 });
await page.mouse.up();
assert.equal(await size(), before + 10);
await grip.click();
assert.ok(await page.locator('.notebook-toolbar').isHidden() && await mini.isHidden());
await page.locator('.notebook-tool-pill').click();
assert.ok(await page.locator('.notebook-toolbar').isVisible() && await page.locator('.notebook-tool-pill').isHidden());
assert.deepEqual(page.errors, []);
console.log('notebook tools: ok');
await closeApp();
