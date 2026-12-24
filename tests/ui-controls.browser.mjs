// The shared control layer (src/styles/ui.css, src/ui/controls.js,
// src/ui/popover.js, src/ui/ui-inks.js). Same setup as startup.browser.mjs:
// npm run dev, then ENNOUS_PLAYWRIGHT_MODULE=… node tests/ui-controls.browser.mjs
const { chromium } = await import(process.env.ENNOUS_PLAYWRIGHT_MODULE || 'playwright-core');
import assert from 'node:assert/strict';
const browser = await chromium.launch({executablePath: process.env.ENNOUS_CHROMIUM || '/usr/bin/chromium', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']});
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('**/harness', r => r.fulfill({contentType:'text/html',body:'<!DOCTYPE html><link rel="stylesheet" href="/src/styles/ui.css"><style>:root{--fg:#111;--bg:#fff;--z-popover:400}body{margin:0;height:600px}#a{position:absolute;left:700px;top:20px}#b{position:absolute;left:10px;top:560px}</style><button id="a">a</button><button id="b">b</button><div id="s" class="ui"></div>'}));
await page.goto('http://localhost:5173/harness');

// Secondary text reaches 4.5:1 on every theme whose own text does.
const inks = await page.evaluate(async () => {
  const { uiInks } = await import('/src/ui/ui-inks.js');
  const { themeBackgrounds, themeForegrounds } = await import('/src/theme-colors.js');
  return Object.keys(themeBackgrounds).filter(id => themeForegrounds[id])
    .map(id => ({ id, ...uiInks(themeForegrounds[id], themeBackgrounds[id]) }));
});
assert.ok(inks.length > 25, `themes checked: ${inks.length}`);
for (const t of inks) assert.ok(t.contrast >= 4.5 || t.ink2 === 100, `${t.id}: ${t.contrast.toFixed(2)} at ${t.ink2}%`);

// Controls: escaping, the slider's fill, and which options read as chosen.
const controls = await page.evaluate(async () => {
  const c = await import('/src/ui/controls.js');
  const s = document.getElementById('s');
  c.installSliderFill(s);
  s.innerHTML = c.row({ label: 'Size', for: 'x', help: 'Help', control: c.slider({ id: 'x', min: 10, max: 30, step: 1, value: 15 }) })
    + c.select('y', [['a"<', 'A'], [2, 'B']], '2') + c.segmented({ options: [['l', 'L'], ['r', 'R']], value: 'r', label: 'Side' })
    + c.switchBox('z', true) + c.switchBox('w', undefined);
  const x = document.getElementById('x'), before = x.style.getPropertyValue('--p');
  x.value = 25; x.dispatchEvent(new Event('input', { bubbles: true }));
  return { before, after: x.style.getPropertyValue('--p'), label: x.labels.length, y: document.getElementById('y').value,
    opt: document.getElementById('y').options[0].value, pressed: s.querySelector('[aria-pressed=true]').dataset.value,
    on: document.getElementById('z').checked, off: document.getElementById('w').checked };
});
assert.deepEqual(controls, { before: '25.0%', after: '75.0%', label: 1, y: '2', opt: 'a"<', pressed: 'r', on: true, off: false });

// Options with a line each: what one of them needs shows while it is
// pressed, and its text is as strong there as the label's.
const stacked = await page.evaluate(async () => {
  const c = await import('/src/ui/controls.js');
  const s = document.getElementById('s');
  s.innerHTML = c.segmented({ options: [['a', 'A', 'one'], ['b', 'B', 'two', '<p class="ui-help">more</p>']], value: 'a', label: 'Where' });
  const group = s.firstElementChild, more = s.querySelector('.ui-segmented-more');
  const ink = getComputedStyle(s).color, help = (el) => getComputedStyle(el.querySelector('.ui-help')).color === ink;
  const [a, b] = group.querySelectorAll('button');
  const before = { shown: more.offsetHeight > 0, a: help(a), b: help(b) };
  c.syncSegmented(group, 'b');
  return [before, { shown: more.offsetHeight > 0, a: help(a), b: help(b), more: help(more) }];
});
assert.deepEqual(stacked, [{ shown: false, a: true, b: false }, { shown: true, a: false, b: true, more: true }]);

// Popover: stays in the window, one at a time, and every way out of it.
await page.evaluate(async () => {
  const { openPopover } = await import('/src/ui/popover.js');
  window.closes = 0;
  for (const id of ['a', 'b']) document.getElementById(id).addEventListener('click', (e) =>
    openPopover(e.currentTarget, '<p style="height:200px">hello</p>', { label: id, onClose: () => window.closes++ }));
});
const pop = () => page.locator('.ui-popover');
const inWindow = async () => { const b = await pop().boundingBox(); return b.x >= 0 && b.y >= 0 && b.x + b.width <= 800 && b.y + b.height <= 600; };
await page.click('#a');
assert.equal(await pop().count(), 1); assert.ok(await inWindow(), 'right edge');
await page.click('.ui-popover p'); assert.equal(await pop().count(), 1, 'a press inside keeps it');
await page.click('#a'); assert.equal(await pop().count(), 0, 'its own button closes it');
await page.click('#a'); await page.click('#b');
assert.equal(await pop().count(), 1); assert.equal(await pop().getAttribute('aria-label'), 'b'); assert.ok(await inWindow(), 'bottom edge');
await page.mouse.click(400, 300); assert.equal(await pop().count(), 0, 'a press outside closes it');
await page.click('#a'); await page.keyboard.press('Escape'); assert.equal(await pop().count(), 0, 'Escape closes it');
assert.equal(await page.evaluate(() => document.activeElement.id), 'a', 'and focus goes back to its button');
await page.click('#a'); await page.setViewportSize({ width: 800, height: 150 }); await page.waitForTimeout(50);
assert.ok((await pop().boundingBox()).height <= 150, 'a short window scrolls it');
assert.equal(await page.evaluate(() => window.closes), 4);
assert.deepEqual(errors, []);
await browser.close();
console.log(`ui controls: ok (${inks.length} themes, faintest ${Math.min(...inks.map(t => t.contrast)).toFixed(2)}:1)`);
