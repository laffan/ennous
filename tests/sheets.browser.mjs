// The bigger dialogs: timer, export, split, combine.
import assert from 'node:assert/strict';
import { openApp, closeApp, pdf } from './app-harness.mjs';

const SHOT = process.env.SHOT;
const DARK = !!process.env.DARK;
const PHONE = !!process.env.PHONE;
const open = (more = {}) => openApp({
  ...(PHONE ? { width: 393, height: 780 } : {}), ...more,
  settings: { ...(DARK ? { appearance: 'dark' } : {}), ...more.settings },
  init: `window.__answer = (c) => c === 'render_doc_pdf' ? (window.__failing ? Promise.reject('typst: unknown font') : ${JSON.stringify(pdf(2))}) : c === 'plugin:dialog|save' ? window.__path ?? null : undefined;`,
});
const shot = async (page, name) => { if (SHOT) { await page.waitForTimeout(150); await page.screenshot({ path: `${SHOT}/sheet-${name}${DARK ? '-dark' : ''}${PHONE ? '-phone' : ''}.png` }); } };
const run = (page, path, name, ...args) => page.evaluate(async ([path, name, args]) => { await (await import(path))[name](window.__ennousState__, ...args); }, [path, name, args]);
const calls = (page, cmd) => page.evaluate((cmd) => window.__calls.filter((c) => c[0] === cmd).map((c) => c[1]), cmd);

async function timer(page) {
  const last = () => page.evaluate(() => window.__ennousState__.settings.timer);
  await run(page, '/src/timer/timer-sheet.js', 'openTimerSheet');
  await page.keyboard.type('The coda');
  assert.equal(await page.inputValue('#timer-length'), '60');
  await page.fill('#timer-lead-in', '5');
  await page.locator('#timer-length').press('ArrowUp');
  assert.match(await page.textContent('.timer-summary'), /^5 min warmup · 2 breaks of 3 min · done at /);
  await shot(page, 'timer');
  await page.click('#timer-breaks');
  assert.ok(await page.locator('#timer-break-every').isHidden());
  await page.fill('#timer-length', '');
  assert.ok(await page.locator('.ui-modal .primary').isDisabled());
  await page.fill('#timer-length', '90');
  await page.keyboard.press('Enter');
  let t = await last();
  assert.deepEqual([t.active.task, t.active.durationMs, t.active.breakEveryMs, t.last.hours, t.last.minutes, t.last.breakNever], ['The coda', 90 * 60000, 0, 1, 30, true]);
  await run(page, '/src/timer/timer-sheet.js', 'openTimerSheet');
  await page.locator('.ui-modal').getByText('Alarm').click();
  await page.fill('#timer-until', '23:59');
  await shot(page, 'alarm');
  await page.locator('.ui-modal .primary').click();
  t = await last();
  assert.deepEqual([t.active.mode, t.last.alarmHour, t.last.alarmMinute], ['alarm', 23, 59]);
}

async function doc(page) {
  await run(page, '/src/sidebar/doc-export-modal.js', 'openDocExportModal');
  await page.waitForSelector('.doc-export-preview canvas');
  await page.locator('#export-heading').press('ArrowRight');
  await page.click('#export-stripComments');
  await page.waitForTimeout(600);
  const sent = (await calls(page, 'render_doc_pdf')).at(-1);
  // Switched on, a comment stays in; flags are left out to begin with.
  assert.deepEqual([sent.args.stripComments, sent.args.stripFlags, sent.args.headerScale], [false, true, 1.05]);
  await shot(page, 'export-pdf');
  // Called off in the save dialog, it stays; saved, it goes.
  await page.locator('.ui-modal .primary').click();
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.ui-modal').count(), 1);
  assert.equal(await page.locator('.ui-modal .primary').textContent(), 'Export');
  // What went wrong is said in the dialog.
  await page.evaluate(() => { window.__failing = true; });
  await page.selectOption('#export-spacing', '2');
  await page.locator('.ui-modal .primary').click();
  await page.waitForSelector('.ui-dialog-error:visible');
  assert.match(await page.textContent('.ui-dialog-error'), /unknown font/);
  await shot(page, 'export-failed');
  await page.evaluate(() => { window.__failing = false; window.__path = '/tmp/On Slowness.pdf'; });
  await page.locator('.ui-modal .primary').click();
  await page.waitForSelector('.ui-modal', { state: 'detached' });
  assert.equal((await calls(page, 'write_binary_file')).length, 1);

  await run(page, '/src/sidebar/doc-export-modal.js', 'openDocExportModal');
  await page.getByText('Markdown', { exact: true }).click();
  await page.waitForTimeout(500);
  assert.match(await page.textContent('.doc-export-text'), /^# On Slowness/);
  assert.ok(await page.getByText('Save to desk').isHidden());
  await page.click('#export-showTitleMd');
  await page.waitForTimeout(500);
  assert.doesNotMatch(await page.textContent('.doc-export-text'), /On Slowness/);
  await shot(page, 'export-md');
  await page.keyboard.press('Escape');
}

async function headings(page) {
  await page.evaluate(() => { const s = window.__ennousState__; for (const k of ['splitDocAtHeadings', 'combineDocsIntoDoc', 'convertHeadingsToTabs']) s[k] = async (...a) => { window.__did = [k, ...a]; }; });
  const did = () => page.evaluate(() => window.__did);
  await run(page, '/src/sidebar/split-at-headings-modal.js', 'openSplitAtHeadingsModal');
  await page.selectOption('#heading-level', '2');
  assert.match(await page.textContent('.ui-section .ui-label'), /^\d files$/);
  await page.click('#heading-deleteOriginal');
  await shot(page, 'split');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ui-modal', { state: 'detached' });
  assert.deepEqual(await did(), ['splitDocAtHeadings', 'node-slow', { level: 2, convertH1sToTabs: false, deleteOriginal: true }]);
  await run(page, '/src/sidebar/convert-headings-to-tabs-modal.js', 'openConvertHeadingsToTabsModal');
  await page.keyboard.press('Escape');
  await run(page, '/src/sidebar/combine-files-modal.js', 'openCombineFilesModal', [{ fileId: 'slow', name: 'On Slowness' }, { fileId: 'letters', name: 'Letters' }, { fileId: 'third', name: 'Third' }]);
  const grip = await page.locator('.dialog-files-grip').first().boundingBox();
  await page.mouse.move(grip.x + 5, grip.y + 8);
  await page.mouse.down();
  await page.mouse.move(grip.x + 5, grip.y + 80, { steps: 4 });
  await shot(page, 'combine');
  await page.mouse.up();
  await page.locator('.ui-modal .primary').click();
  await page.waitForSelector('.ui-modal', { state: 'detached' });
  assert.deepEqual(await did(), ['combineDocsIntoDoc', ['letters', 'third', 'slow'], { name: 'Combined Document', deleteOriginals: false }]);
}

async function notebook() {
  const page = await open({ settings: { lastFileId: null, lastNotebookId: 'board' } });
  await page.waitForFunction(async () => (await import('/src/notebook/notebook-bridge.js')).getCanvasInstance());
  await run(page, '/src/sidebar/notebook-export-modal.js', 'openNotebookExportModal');
  await page.waitForSelector('.ui-modal');
  assert.ok(await page.locator('#export-margin').isHidden());
  await page.getByText('Everything').click();
  await page.locator('.ui-modal').getByText('PDF').click();
  await shot(page, 'export-notebook');
  await page.locator('[data-value="ennousnote"]').click();
  assert.equal(await page.locator('.ui-modal .ui-row:visible').count(), 1);
  await page.keyboard.press('Escape');
  return page;
}

const parts = await Promise.all([
  ...[timer, doc, headings].map(async (part) => { const page = await open(); await part(page); return page; }),
  notebook(),
]);
for (const page of parts) assert.deepEqual(page.errors, []);
console.log('sheets: ok');
await closeApp();
