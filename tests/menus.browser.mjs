// The menus and small questions opened from a row, a pane, a link or a
// note, and the shuffle and book surfaces that have some of their own.
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const SHOT = process.env.SHOT;
const DARK = !!process.env.DARK;
const PHONE = !!process.env.PHONE;
const node = (id, name, type = 'document') => ({ id: `node-${id}`, fileId: id, type, name, children: [] });
const desk = (id, name, kids) => ({ id, type: 'desk', name, children: [
  ...kids,
  ...['inbox', 'images', 'archive', 'trash'].map((k) => ({ id: `__${k}__:${id}`, type: k === 'inbox' ? 'project' : 'folder', name: k, children: [] })),
] });
const tree = [desk('essays', 'Essays', [
  { id: 'book', type: 'project', name: 'The long book', children: [node('slow', 'On Slowness'), node('letters', 'Letters')] },
  node('intro', 'Introduction'),
]), desk('thesis', 'Thesis', [])];
const init = `window.__answer = (c, a) => c === 'load_zotero_references' ? JSON.stringify([{ key: 'ABCD', title: 'Paper', citekey: 'weil', attachments: [{ key: 'EFGH', isPdf: true }] }]) : c === 'check_spelling' ? (a.text.includes('small') ? [{ word: 'small', from: a.text.indexOf('small'), to: a.text.indexOf('small') + 5 }] : []) : c === 'spelling_suggestions' ? ['smell', 'stall'] : undefined;`;
const open = (more = {}) => openApp({ tree, init, ...(PHONE ? { width: 393, height: 780 } : {}), ...more, settings: { panelPosition: 'left', ...(DARK ? { appearance: 'dark' } : {}), ...more.settings } });
const shot = async (page, name) => { if (SHOT) { await page.waitForTimeout(350); await page.screenshot({ path: `${SHOT}/menu-${name}${DARK ? '-dark' : ''}${PHONE ? '-phone' : ''}.png` }); } };
const none = (page, what = '.ui-popover') => page.waitForSelector(what, { state: 'detached' });

async function rows() {
  const page = await open();
  await page.evaluate(async () => {
    const b = Object.assign(document.createElement('button'), { id: 'row', textContent: 'Row', style: 'position:fixed;left:180px;top:120px;z-index:50' });
    document.body.append(b);
    const { openRowMenu } = await import('/src/sidebar/files-panel-row-menu.js');
    window.__did = [];
    b.onclick = () => openRowMenu(b, window.__row, window.__ennousState__, false, (action, id, more) => window.__did.push([action, id, more.colorKey || '']));
    window.__row = 'book';
  });
  await page.click('#row');
  await shot(page, 'row-project');
  await page.locator('.tree-row-menu').getByLabel('New Doc').click();
  await none(page);
  await page.click('#row');
  await page.getByText('Convert to…').click();
  await page.click('#row');
  await page.locator('.tree-row-menu').getByLabel('Green').click();
  assert.deepEqual(await page.evaluate(() => window.__did.map((d) => [d[0], d[2]])), [['new-doc-here', ''], ['convert-project', ''], ['set-color', 'green']]);
  await page.evaluate(() => { window.__row = 'node-intro'; });
  await page.click('#row');
  await shot(page, 'row-doc');
  await page.keyboard.press('Escape');
  await none(page);
  await page.click('#row');
  await page.click('#row');
  await none(page); // its own button closes it
  await page.evaluate(() => window.__ennousState__.emit('show-ratchet-dropdown'));
  await page.waitForSelector('.ui-dialog .ratchet-durations');
  await page.getByLabel('Encourage typing').click();
  await shot(page, 'ratchet');
  await page.getByText('25 min').click();
  await none(page, '.ui-dialog');
  assert.ok(await page.evaluate(() => window.__ennousState__.ratchetMode));
  return page;
}

async function links() {
  const page = await open();
  await page.evaluate(async () => (await import('/src/links/zotero-link-menu.js')).openZoteroLinkMenu('zotero://select/library/items/ABCD', { x: 200, y: 200 }));
  await page.waitForSelector('.zotero-link-menu-import');
  await shot(page, 'zotero-link');
  await page.mouse.click(5, 700);
  await none(page);
  await page.evaluate(async () => {
    const { openWikilinkPopup } = await import('/src/links/wikilink-popup.js');
    openWikilinkPopup({ notes: [{ nodeId: 'a', name: 'Letters', type: 'document', path: 'Essays / The long book' }, { nodeId: 'b', name: 'Lettering', type: 'notebook', path: 'Essays' }], anchor: { left: 60, top: 100, bottom: 120 }, initialQuery: 'let', onPick() {}, onSelect() {}, onClose() {} });
    const { openCitationPopup } = await import('/src/links/citation-popup.js');
    openCitationPopup({ refs: [{ key: 'ABCD', title: 'Letter to Joë Bousquet', citekey: 'weil1942', firstAuthor: 'Weil', year: '1942' }], anchor: { left: 60, top: 300, bottom: 320 }, onPick() {}, onSelect() {}, onClose() {} });
  });
  assert.equal(await page.locator('.wikilink-popup').count(), 2);
  await shot(page, 'pickers');
  return page;
}

async function spelling() {
  const page = await open();
  await page.locator('#editor-container .cm-content').click();
  await page.evaluate(() => window.__ennousState__.toggleSpellcheck());
  await page.locator('.ennous-spellcheck-error').click();
  await page.waitForSelector('.ennous-spellcheck-popover .ui-list');
  await shot(page, 'spelling');
  await page.locator('.ennous-spellcheck-popover button', { hasText: 'stall' }).click();
  await none(page);
  assert.match(await page.locator('#editor-container .cm-content').textContent(), /It was a stall room/);
  return page;
}

async function notes() {
  const page = await open();
  await page.evaluate(async () => (await import('/src/sticky/sticky-notes.js')).addSticky(window.__ennousState__, 'desk'));
  await page.locator('.sticky-note-context').click();
  await page.waitForSelector('.sticky-scope-menu');
  assert.equal(await page.locator('.sticky-scope-menu [aria-current]').textContent(), 'Desk');
  await shot(page, 'sticky');
  await page.locator('.sticky-scope-menu button', { hasText: 'App' }).click();
  await page.waitForSelector('.sticky-note.sticky-global');
  await page.evaluate(async () => (await import('/src/pane/pane-manager.js')).createPane('letters', 'Letters', 'document', 60, 200));
  await page.waitForSelector('.floating-pane');
  await page.evaluate(async () => {
    const { panes } = await import('/src/pane/pane-state.js');
    const { togglePaneSizePopover } = await import('/src/pane/pane-size-popover.js');
    const pane = [...panes.values()][0];
    togglePaneSizePopover(pane, pane.el.querySelector('.floating-pane-btn'));
  });
  const size = () => page.locator('.ui-stepper-popover output').textContent().then(parseFloat);
  const was = await size();
  await page.getByLabel('Larger').click();
  assert.equal(await size(), was + 2);
  await shot(page, 'pane-size');
  await page.keyboard.press('Escape');
  await none(page);
  return page;
}

async function shuffle() {
  const page = await open();
  const begin = () => page.evaluate(async () => {
    const v = window.__ennousState__.editorView || (await import('/node_modules/.vite/deps/@codemirror_view.js')).EditorView.findFromDOM(document.querySelector('#editor-container .cm-editor'));
    v.focus();
    const from = v.state.doc.toString().indexOf('Attention'), to = v.state.doc.toString().indexOf('though it were.') + 15;
    v.dispatch({ selection: { anchor: from, head: to } });
    return (await import('/src/editor/shuffle-editor.js')).openShuffleEditor(window.__ennousState__, 'list-current');
  });
  assert.equal(await begin(), true);
  await page.waitForSelector('.shuffle-node');
  await page.locator('.shuffle-editor-toolbar').getByLabel('Keyboard shortcuts').click();
  await shot(page, 'shuffle-keys');
  await page.keyboard.press('Escape');
  await none(page);
  assert.ok(await page.locator('.shuffle-editor-overlay').count(), 'Escape closed the popover only');
  await page.locator('.shuffle-node').first().hover();
  await page.keyboard.press('d');
  await page.waitForSelector('.shuffle-node.in-margin');
  await shot(page, 'shuffle');
  await page.getByText('Done', { exact: true }).click();
  await page.waitForSelector('.shuffle-compare');
  await shot(page, 'shuffle-compare');
  await page.keyboard.press('Escape');
  await none(page, '.ui-dialog');
  assert.ok(await page.locator('.shuffle-editor-overlay').count());
  await page.keyboard.press('Escape');
  await page.getByText('Keep original').click();
  await none(page, '.shuffle-editor-overlay');
  await none(page, '.ui-dialog');
  return page;
}

async function book() {
  const page = await open();
  await page.evaluate(async () => (await import('/src/book/book-view.js')).openBookView(window.__ennousState__, 'book'));
  await page.locator('.bk-style-btn').click();
  await page.waitForSelector('.bk-style-fonts');
  await page.getByText('Lora', { exact: true }).click();
  assert.equal(await page.locator('.bk-style-fonts [aria-current]').textContent(), 'Lora');
  await page.fill('#bk-fontSize', '22');
  assert.equal(await page.locator('#bk-fontSize + output').textContent(), '22px');
  await shot(page, 'book-style');
  await page.keyboard.press('Escape');
  await none(page);
  assert.ok(await page.locator('.bk-style-btn').count(), 'the book is still open');
  return page;
}

const failed = (await Promise.allSettled([rows, links, spelling, notes, shuffle, book].map(async (part) => {
  let page;
  try { page = await part(); } catch (e) { throw new Error(`${part.name}: ${e.stack.slice(0, 600)}`); }
  assert.deepEqual(page.errors, [], part.name);
}))).filter((r) => r.reason);
for (const f of failed) console.error(f.reason.message);
if (!failed.length) console.log('menus: ok');
await closeApp();
