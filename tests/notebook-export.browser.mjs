// Exporting a notebook with something selected: the selection is the first
// choice of what to export, and it goes out alone.
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const layerId = 'l1';
const text = (id, body, x, y, o = {}) => ({ id, type: 'text', text: body, position: { x, y }, fontSize: 16, color: '#000000', maxWidth: 160, layerId, ...o });
const area = (id, x, y, width, height, backgroundColor) => ({ id, type: 'drag-area', position: { x, y }, width, height, strokeColor: '#6b7280', color: '#6b7280', backgroundColor, layerId });
const stroke = (id, color, y) => ({ id, type: 'draw', color, size: 12, layerId, points: Array.from({ length: 30 }, (_, i) => ({ x: 680 + i * 6, y, pressure: 0.5 })) });
const board = JSON.stringify({
  version: 1, layers: [{ id: 'l1', name: 'Layer 1', hidden: false, locked: false }, { id: 'l2', name: 'Layer 2', hidden: false, locked: false }], camera: { x: 0, y: 0, zoom: 1 },
  shapes: [
    text('far', 'Somewhere else', 60, 900, { layerId: 'l2' }), text('loose', 'A stray thought', 420, 420),
    area('box', 640, 420, 300, 220, 'rgba(107, 114, 128, 0.04)'),
    text('one', 'One', 660, 450, { parentId: 'box' }), text('two', 'Two', 660, 550, { parentId: 'box' }),
    stroke('mine', '#0000ff', 520), stroke('other', '#ff0000', 600),
  ],
  flowEdges: [{ id: 'in', from: 'one', to: 'two' }, { id: 'out', from: 'two', to: 'loose' }],
});
const page = await openApp({
  width: 1200, height: 800, files: { board }, file: 'board', settings: { lastFileId: null, lastNotebookId: 'board' },
  init: () => { window.__answer = (cmd, args) => (cmd === 'plugin:dialog|save' ? `/out/${args.options.defaultPath}` : undefined); },
});
await page.waitForSelector('.notebook-toolbar');
await page.evaluate(async () => {
  const url = performance.getEntriesByType('resource').find((r) => r.name.includes('/notebook/notebook-bridge.js')).name;
  window.__nb = (await import(url)).getCanvasInstance().state;
});
const select = (...ids) => page.evaluate((ids) => { window.__nb.selectedIds = new Set(ids); window.__nb.notify('selectedIds'); }, ids);
const open = async () => { await page.evaluate(() => window.__ennousState__.emit('export-current-file')); await page.waitForSelector('.ui-modal'); };
const modal = page.locator('.ui-modal');
const press = (name) => modal.getByRole('button', { name, exact: true }).click();
const areas = () => modal.locator('[data-group="scope"] button:visible').evaluateAll((b) => b.map((x) => (x.getAttribute('aria-pressed') === 'true' ? `[${x.textContent}]` : x.textContent)));
/** Export as it stands; the file's name, and what `read` makes of its bytes. */
async function save(read) {
  await press('Export');
  await page.waitForSelector('.ui-modal', { state: 'detached' });
  return page.evaluate(async (read) => {
    const [, { path, bytes }] = window.__calls.filter(([c]) => c === 'write_binary_file').pop();
    return { path, ...(await new Function(`return (${read})`)()(new Uint8Array(bytes))) };
  }, read.toString());
}
const picture = async (bytes) => {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  let red = 0, blue = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60) red++;
    if (data[i + 2] > 200 && data[i] < 60 && data[i + 1] < 60) blue++;
  }
  return { width: bitmap.width, height: bitmap.height, red: red > 20, blue: blue > 20 };
};
const notebook = async (bytes) => {
  const { default: JSZip } = await import('/node_modules/.vite/deps/jszip.js');
  const zip = await JSZip.loadAsync(bytes);
  return { content: JSON.parse(await zip.file('data.json').async('string')) };
};

// Nothing selected: as it was.
await select();
await open();
assert.deepEqual(await areas(), ["[What's on screen]", 'Everything']);
assert.ok(await page.locator('#export-margin').isHidden());
await press('Everything');
const all = await save(picture);
assert.ok(all.red && all.blue);

// A drag area and a stroke of two that cross it.
await select('box', 'mine');
await open();
assert.deepEqual(await areas(), ['[Selection]', "What's on screen", 'Everything']);
assert.ok(await page.locator('#export-margin').isVisible());
if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/notebook-export-selection.png` });
const some = await save(picture);
assert.equal(some.path, '/out/Structure board.png');
assert.ok(Math.abs(some.width - 380) < 20 && Math.abs(some.height - 300) < 20, `${some.width}×${some.height}: the box and its margin`);
assert.ok(some.blue && !some.red, 'the stroke that was not selected is not in it');

// As a notebook: the selection, or everything; there is no screen to cut to.
await open();
await press("What's on screen");
await press('Notebook');
assert.deepEqual(await areas(), ['Selection', '[Everything]']);
await press('PNG');
assert.deepEqual(await areas(), ['Selection', "[What's on screen]", 'Everything']);
await press('Selection');
await press('Notebook');
const { content } = await save(notebook);
assert.deepEqual(content.shapes.map((s) => s.id).sort(), ['box', 'mine', 'one', 'two']);
assert.deepEqual(content.flowEdges.map((e) => e.id), ['in']);
assert.deepEqual(content.layers.map((l) => l.id), ['l1']);

// Out of its drag area, a shape has no parent to look for.
await select('one');
await open();
await press('Notebook');
const alone = (await save(notebook)).content;
assert.deepEqual(alone.shapes.map((s) => [s.id, s.parentId]), [['one', undefined]]);

// The PDF's own text is the selection's.
await open();
await press('PDF');
const pdf = await save((bytes) => ({ text: new TextDecoder('latin1').decode(bytes).match(/\([^()\n]*\) Tj/g) }));
assert.deepEqual(pdf.text, ['(One) Tj']);
assert.equal(await page.evaluate(() => window.__nb.selectedIds.size), 1, 'still selected');

// The canvas lets go of pictures far from the screen; an export has them.
await page.evaluate((layerId) => {
  const dot = Object.assign(document.createElement('canvas'), { width: 40, height: 40 });
  const ctx = dot.getContext('2d');
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, 40, 40);
  const dataUrl = dot.toDataURL();
  const nb = window.__nb;
  nb.shapes = Array.from({ length: 14 }, (_, i) => ({ id: `pic${i}`, type: 'image', position: { x: 0, y: i * 3000 }, width: 100, height: 100, dataUrl, layerId }));
  nb.selectedIds = new Set(nb.shapes.map((s) => s.id));
  nb.notify('shapes');
  nb.notify('selectedIds');
}, layerId);
await open();
const pictures = await save(async (bytes) => {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  const k = bitmap.height / (13 * 3000 + 100 + 80);
  return { red: Array.from({ length: 14 }, (_, i) => { const [r, g] = ctx.getImageData(Math.round(90 * k), Math.round((90 + i * 3000) * k), 1, 1).data; return r > 200 && g < 60; }) };
});
assert.deepEqual(pictures.red, Array(14).fill(true));

assert.deepEqual(page.errors, []);
console.log('notebook-export: ok');
await closeApp();
