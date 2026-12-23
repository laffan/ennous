// Popovers that were each their own: Add, bookmarks (PDFs, notebooks), a
// card's and a spine's colour, a PDF's contents. And the Courier.
import assert from 'node:assert/strict';
import { closeApp, openApp, pdf } from './app-harness.mjs';

const SHOT = process.env.SHOT;
const DARK = !!process.env.DARK;
const PHONE = !!process.env.PHONE;
const node = (id, name, type = 'document') => ({ id: `node-${id}`, fileId: id, type, name, children: [] });
const desk = (id, name, kids) => ({ id, type: 'desk', name, children: [
  { id: `__inbox__:${id}`, type: 'project', name: 'Inbox', children: kids },
  ...['images', 'archive', 'trash'].map((k) => ({ id: `__${k}__:${id}`, type: 'folder', name: k, children: [] })),
] });
const tree = [desk('essays', 'Essays', [node('slow', 'On Slowness'), node('letters', 'Letters'), node('board', 'Structure board', 'notebook'), node('paper', 'Paper', 'pdf')]), desk('thesis', 'Thesis', [node('intro', 'Introduction')])];
const init = `window.__answer = (c) => c === 'pdf_exists' ? true : c === 'load_pdf' ? new Uint8Array(${JSON.stringify(pdf(4))}) : c === 'load_pdf_registry' ? JSON.stringify({ format: 'ennous-pdfs', version: 1, items: { paper: { fileId: 'paper', title: 'Paper', bookmarks: [{ id: 'b1', page: 2, name: 'The pencil passage', color: '#ef5350' }, { id: 'b2', page: 3, name: 'Note 14', color: '#42a5f5' }] } } }) : undefined;`;
const open = (more = {}) => openApp({ tree, init, ...(PHONE ? { width: 393, height: 780 } : {}), ...more, settings: { ...(DARK ? { appearance: 'dark' } : {}), ...more.settings } });
const shot = async (page, name) => { if (SHOT) { await page.waitForTimeout(350); await page.screenshot({ path: `${SHOT}/pop-${name}${DARK ? '-dark' : ''}${PHONE ? '-phone' : ''}.png` }); } };
const none = (page) => page.waitForSelector('.ui-popover', { state: 'detached' });

async function papers() {
  const page = await open();
  await page.evaluate(async () => { await (await import('/src/sync/pdf-sync.js')).loadPdfRegistry?.(window.__ennousState__); await window.__ennousState__.openPdf('paper'); });
  await page.waitForSelector('.pdf-page-wrapper canvas');
  await page.evaluate(async () => {
    const m = await import('/src/pdf/pdf-bookmarks.js'), s = await import('/src/sync/pdf-sync.js');
    if (!s.getPdfBookmarks('paper').length) {
      await s.addPdfBookmark('paper', { page: 2, name: 'The pencil passage', color: '#ef5350' });
      await s.addPdfBookmark('paper', { page: 3, name: 'Note 14', color: '#42a5f5' });
    }
    window.__bm = m;
  });
  await page.locator('.pdf-bookmark-btn').click();
  assert.equal(await page.locator('.bm-row').count(), 2);
  await page.locator('.bm-row').first().hover();
  await shot(page, 'bookmarks');
  await page.locator('.bm-row').first().getByLabel('Edit bookmark').click();
  await shot(page, 'bookmark-edit');
  await page.keyboard.type('Pencils');
  await page.getByLabel('Green').click();
  assert.equal(await page.getByLabel('Green').getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Shift+Tab');
  await page.locator('.bm-editor input').press('Enter');
  await page.waitForFunction(() => /Pencils/.test(document.querySelector('.bm-list')?.textContent)); // back to the list
  await page.locator('.bm-row').last().getByLabel('Delete bookmark').click({ force: true });
  await page.waitForFunction(() => document.querySelectorAll('.bm-row').length === 1);
  await page.locator('.pdf-bookmark-btn').click();
  await none(page); // its own button closes it
  await page.evaluate(async () => {
    const { createOutlinePanel } = await import('/src/pdf/pdf-viewer-outline.js');
    const p = createOutlinePanel(document.querySelector('.pdf-scroll-area').parentElement, { goTo() {}, currentPage: () => 2 });
    p.setOutline([{ title: 'Introduction', pageIndex: 0, top: null, children: [] }, { title: 'The argument from attention', pageIndex: 1, top: null, children: [{ title: 'What the tools want', pageIndex: 1, top: 200, children: [] }] }, { title: 'Notes', pageIndex: null, children: [] }]);
    p.setOpen(true);
  });
  assert.equal(await page.locator('.pdf-outline-row.current').count(), 1);
  await shot(page, 'contents');
  return page;
}

async function notebooks() {
  const page = await open({ file: null, settings: { lastFileId: null, lastNotebookId: 'board' } });
  await page.locator('.bookmarks-panel-trigger').first().click();
  await page.getByText('Add bookmark').click();
  await page.waitForSelector('.nb-bookmark');
  await page.keyboard.press('Escape');
  await page.evaluate(async () => { (await import('/src/ui/bookmark-ui.js')).openBookmarkColorPalette({ anchor: document.querySelector('.nb-bookmark svg').parentElement, color: '#ab47bc', onPick: (c) => { window.__c = c; }, actions: [{ label: 'Copy link', run() {} }, { label: 'Delete', danger: true, run() {} }] }); });
  await shot(page, 'palette');
  await page.getByLabel('Orange').click();
  assert.equal(await page.evaluate(() => window.__c), '#ff9800');
  await none(page);
  return page;
}

async function adding() {
  const page = await open();
  await page.evaluate(async () => {
    const b = Object.assign(document.createElement('button'), { id: 'add', textContent: 'Add', style: 'position:fixed;left:20px;bottom:20px;z-index:50' });
    document.body.append(b);
    b.onclick = async () => (await import('/src/sidebar/add-popup.js')).mountAddPopup(window.__ennousState__, b);
  });
  await page.click('#add');
  await shot(page, 'add');
  await page.getByText('New folder').click();
  await page.waitForSelector('.ui-dialog');
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    const { createSpine } = await import('/src/stack/stack-spine.js');
    const made = createSpine({ fileId: 'letters', fileType: 'document', spineColor: '#22c55e' }, { onColorChange: (c) => { window.__spine = c; } });
    const el = made.el || made;
    el.style.cssText = 'position:fixed;left:200px;top:100px;height:300px;z-index:50';
    document.body.append(el);
  });
  await page.locator('.stack-spine-icon').click();
  assert.equal(await page.getByLabel('Green').getAttribute('aria-pressed'), 'true');
  await shot(page, 'spine');
  await page.getByLabel('No colour').click();
  assert.equal(await page.evaluate(() => window.__spine), null);
  return page;
}

async function courier() {
  const page = await open();
  const go = () => page.evaluate(async () => (await import('/src/courier/courier-sheet.js')).openCourier(window.__ennousState__));
  await go();
  await page.waitForSelector('.courier-root.open .sticky-note-text');
  await page.keyboard.type('Ask about the garden');
  await shot(page, 'courier');
  await page.getByText('Append', { exact: true }).click();
  await page.waitForSelector('.courier-doc-editor .cm-content');
  await page.fill('.courier-filter', 'let');
  assert.equal(await page.locator('.courier-list button').count(), 1);
  await page.waitForSelector('.courier-doc-editor .courier-tail-line');
  await shot(page, 'courier-append');
  await page.getByText('Card', { exact: true }).click();
  await page.waitForSelector('.courier-card-stage .ennous-card');
  await page.locator('.courier-list button', { hasText: 'Thesis' }).click();
  assert.match(await page.textContent('.courier-card-where'), /^Thesis/);
  await page.locator('.ennous-card [data-act="color"]').dispatchEvent('pointerdown', { button: 0, bubbles: true });
  await page.waitForSelector('.bm-palette');
  const z = await page.$eval('.bm-palette', (e) => +getComputedStyle(e).zIndex);
  assert.ok(z > 10010, 'the palette is over the sheet');
  await shot(page, 'courier-card');
  await page.keyboard.press('Escape');
  await none(page);
  assert.ok(await page.locator('.courier-root').count(), 'the first Escape closes the palette only');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.courier-root', { state: 'detached' });
  return page;
}

const failed = (await Promise.allSettled([papers, notebooks, adding, courier].map(async (part) => {
  let page;
  try { page = await part(); } catch (e) { throw new Error(`${part.name}: ${e.stack.slice(0, 600)}`); }
  assert.deepEqual(page.errors, [], part.name);
}))).filter((r) => r.reason);
for (const f of failed) console.error(f.reason.message);
if (!failed.length) console.log('popups: ok');
await closeApp();
