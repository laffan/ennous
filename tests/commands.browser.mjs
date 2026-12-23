// The command palette and its pickers, the shortcut sheet, and Zotero:
// inserting, saving PDFs, the highlights pane.
import assert from 'node:assert/strict';
import { openApp, closeApp } from './app-harness.mjs';

const SHOT = process.env.SHOT;
const DARK = !!process.env.DARK;
const PHONE = !!process.env.PHONE;

function answers() {
  const ref = (key, title, authors, year, collections, attachments = []) => ({ key, title, shortTitle: '', authors, firstAuthor: authors.split(',')[0], year, citekey: authors.slice(0, 4).toLowerCase() + year, collections, attachments });
  const refs = [
    ref('R1', 'Gravity and Grace', 'Weil, Simone', '1947', ['C1'], [{ key: 'P1', title: 'Weil 1947.pdf', isPdf: true }, { key: 'P2', title: 'Weil 1947 (scan).pdf', isPdf: true }]),
    ref('R2', 'The Pencil: A History of Design and Circumstance', 'Petroski, Henry', '1990', ['C2'], [{ key: 'P3', title: 'Petroski.pdf', isPdf: true }]),
    ref('R3', 'Slowness', 'Kundera, Milan', '1995', []),
  ];
  const raw = (key, color, text, page, comment = '') => ({ key, data: { annotationType: 'highlight', annotationColor: color, annotationText: text, annotationPageLabel: page, annotationComment: comment, annotationSortIndex: key } });
  window.__answer = (c) => {
    if (c === 'load_zotero_references') return JSON.stringify(refs);
    if (c === 'load_zotero_collections') return JSON.stringify([{ key: 'C1', name: 'Attention', parentKey: null }, { key: 'C2', name: 'Tools', parentKey: 'C1' }]);
    if (c === 'load_zotero_highlights') return JSON.stringify({ P3: [raw('A1', '#ffd400', 'The pencil is a tool for thinking with.', '14', 'Use in section 2'), raw('A2', '#2ea8e5', 'Design is the record of failure.', '31')] });
    if (c === 'download_zotero_pdf') return Promise.reject('no connection');
  };
}
const open = (more = {}) => openApp({ ...(PHONE ? { width: 393, height: 780 } : {}), ...more, settings: { zoteroUserId: '1', zoteroApiKey: 'k', ...(DARK ? { appearance: 'dark' } : {}) }, init: `(${answers})()` });
const shot = async (page, name) => { if (SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${SHOT}/cmd-${name}${DARK ? '-dark' : ''}${PHONE ? '-phone' : ''}.png` }); } };
const call = (page, path, name) => page.evaluate(async ([path, name]) => { await (await import(path))[name](window.__ennousState__); }, [path, name]);
const gone = (page) => page.waitForSelector('.ui-modal', { state: 'detached' });
const text = (page) => page.evaluate(() => window.__ennousState__.editor.view.state.doc.toString());

async function palette(page) {
  await page.locator('.cm-content').first().click();
  await page.keyboard.press('Meta+p');
  await page.waitForSelector('.cmd-palette-item');
  await shot(page, 'palette');
  await page.keyboard.type('shortcuts show');
  assert.equal(await page.locator('.cmd-palette-list [aria-current="true"]').count(), 1);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.shortcut-sheet');
  assert.equal(await page.locator('.cmd-palette').count(), 0);
  await shot(page, 'shortcuts');
  await page.keyboard.press('Escape');
  await gone(page);

  await page.keyboard.press('Meta+o');
  await page.waitForSelector('.cmd-palette-accessory');
  await page.locator('.cmd-palette-accessory').click();
  await page.waitForSelector('.cmd-palette-accessory[aria-pressed="true"]');
  await page.keyboard.press('ArrowDown');
  await shot(page, 'open');
  if (!PHONE) {
    await page.locator('.cmd-palette-item').filter({ hasText: 'Letters' }).hover();
    assert.equal(await page.locator('.cmd-palette-list [aria-current="true"]').count(), 1);
  }
  await page.locator('.cmd-palette-item').filter({ hasText: 'Letters' }).click();
  await page.waitForFunction(() => window.__ennousState__.currentFileId === 'letters');
  await call(page, '/src/command-palette.js', 'openDeskPalette');
  await shot(page, 'desks');
  await page.keyboard.press('Escape');
}

async function insert(page) {
  await page.evaluate(async () => { const s = window.__ennousState__; await (await import('/src/zotero.js')).openZoteroModal(s.editor.view, s); });
  await shot(page, 'zotero');
  await page.locator('.zlib-twisty').click();
  await page.locator('.zlib-row', { hasText: 'Tools' }).click();
  assert.equal(await page.locator('.zlib-items button').count(), 1);
  await page.locator('.zlib-row').first().click();
  await page.fill('.zotero-pick input', 'grace');
  await page.locator('.zotero-pick input').press('Enter');
  await page.waitForSelector('#zotero-target');
  assert.ok(await page.locator('#zotero-page').isHidden());
  await page.selectOption('#zotero-target', 'P1');
  await page.selectOption('#zotero-format', 'title-author');
  await page.fill('#zotero-page', '12');
  await shot(page, 'zotero-insert');
  await page.locator('.ui-modal').last().getByText('Back').click();
  assert.equal(await page.locator('.ui-modal').count(), 1, 'Back returns to the list');
  await page.locator('.zlib-items button').first().click();
  assert.equal(await page.inputValue('#zotero-format'), 'title-author', 'remembered');
  await page.selectOption('#zotero-target', 'P1');
  await page.fill('#zotero-page', '12');
  await page.keyboard.press('Enter');
  await gone(page);
  assert.ok((await text(page)).includes('[Gravity and Grace](zotero://open-pdf/library/items/P1?page=12) (Weil)'));
}

async function save(page) {
  await call(page, '/src/pdf/zotero-save-pdf.js', 'openZoteroSavePdfModal');
  assert.ok(await page.locator('.zlib-items button', { hasText: 'Slowness' }).isDisabled());
  await page.locator('.zlib-items button', { hasText: 'Pencil' }).click();
  await page.locator('.ui-modal').last().locator('.primary').click();
  await page.waitForSelector('.ui-dialog-error:visible');
  assert.match(await page.locator('.ui-dialog-error:visible').textContent(), /no connection/);
  await page.keyboard.press('Escape');
  await page.locator('.zlib-items .ui-tick').nth(0).click();
  await page.locator('.zlib-items .ui-tick').nth(1).click();
  assert.equal(await page.locator('.ui-modal .primary').textContent(), 'Save 2 PDFs');
  await shot(page, 'zotero-save');
  await page.locator('.ui-modal .primary').click();
  await gone(page);
  await page.waitForFunction(() => JSON.stringify(window.__ennousState__.fileTree).match(/"type":"pdf"/g)?.length === 2);
}

async function highlights(page) {
  await call(page, '/src/zotero/highlight-pane.js', 'openZoteroHighlightPane');
  await page.waitForSelector('.fp-zotero-highlights .zlib-items button');
  await shot(page, 'highlights-library');
  await page.locator('.fp-zotero-highlights .zlib-items button', { hasText: 'Grace' }).click();
  await page.getByLabel('Back to the library').click();
  await page.locator('.fp-zotero-highlights .zlib-items button', { hasText: '2 highlights' }).click();
  await page.waitForSelector('.zh-annot');
  await shot(page, 'highlights');
  await page.locator('.fp-zotero-highlights .ui-dots button').first().click();
  assert.equal(await page.locator('.zh-annot').count(), 1);
  await page.locator('.fp-zotero-highlights .ui-dots button').first().click();
  await page.locator('.fp-zotero-highlights input').fill('failure');
  assert.equal(await page.locator('.zh-annot').count(), 1);
}

const failed = (await Promise.allSettled([palette, insert, save, highlights].map(async (part) => {
  const page = await open();
  try { await part(page); }
  catch (e) { await page.screenshot({ path: `${SHOT || '/tmp'}/failed-${part.name}.png` }); throw new Error(`${part.name}: ${e.stack.slice(0, 600)}`); }
  assert.deepEqual(page.errors, [], part.name);
}))).filter((r) => r.reason);
for (const f of failed) console.error(f.reason.message);
if (!failed.length) console.log('commands: ok');
await closeApp();
