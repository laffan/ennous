// Export Desk and Import Desk: what goes to Rust, and what a new desk
// brings into the window.
import assert from 'node:assert/strict';
import { openApp, closeApp } from './app-harness.mjs';

const calls = (page, cmd) => page.evaluate((cmd) => window.__calls.filter((c) => c[0] === cmd).map((c) => c[1]), cmd);
const settings = (page) => page.evaluate(() => structuredClone(window.__ennousState__.settings));
const palette = async (page, label) => {
  await page.evaluate(async () => (await import('/src/command-palette.js')).toggleCommandPalette(window.__ennousState__));
  await page.waitForSelector('.cmd-palette-item');
  await page.keyboard.type(label);
  await page.locator('.cmd-palette-item').filter({ hasText: label }).first().click();
};
const style = (id, name, more = {}) => ({ id, name, fontSize: 18, ...more });

async function exporting() {
  const page = await openApp({
    settings: {
      styles: [style('used', 'Mine'), style('other', 'Not used')],
      desksMeta: { essays: { globalStyleId: 'used' } },
      stickyNotes: [
        { id: 'a', kind: 'file', target: 'doc:slow', text: 'here' }, { id: 'b', kind: 'file', target: 'doc:elsewhere', text: 'not here' },
        { id: 'c', kind: 'desk', target: 'essays', text: 'in .ennousdesk already' },
      ],
      bookStyles: { 'node-slow': { size: 'a5' }, 'node-elsewhere': {} },
    },
    init: `window.__answer = (c) => c === 'plugin:dialog|save' ? window.__path ?? null
      : c === 'desk_export' ? (window.__failing ? Promise.reject('disk full') : { name: 'Essays', files: 3, pdfs: 2, missingPdfs: 1, bytes: 9 }) : undefined;`,
  });
  await palette(page, 'Export Desk');
  await page.waitForTimeout(300);
  const [ask] = await calls(page, 'plugin:dialog|save');
  assert.match(ask.options.defaultPath, /^Essays \d{4}-\d\d-\d\d\.zip$/);
  assert.equal((await calls(page, 'desk_export')).length, 0, 'cancelling the dialog exports nothing');

  await page.evaluate(() => { window.__path = '/tmp/Essays.zip'; });
  await palette(page, 'Export Desk');
  await page.waitForSelector('.ui-modal');
  const [sent] = await calls(page, 'desk_export');
  assert.equal(sent.deskId, 'essays');
  assert.equal(sent.path, '/tmp/Essays.zip');
  assert.deepEqual(sent.app.styles.map((s) => s.id), ['used']);
  assert.deepEqual(sent.app.stickies.map((s) => s.id), ['a']);
  assert.deepEqual(Object.keys(sent.app.bookStyles), ['node-slow']);
  assert.match(await page.textContent('.ui-modal'), /1 PDF left out/);
  await page.keyboard.press('Enter');

  await page.evaluate(() => { window.__failing = true; });
  await palette(page, 'Export Desk');
  await page.waitForFunction(() => /disk full/.test(document.querySelector('.ui-modal')?.textContent || ''));
  assert.deepEqual(page.errors, []);
  await page.close();
}

async function importing() {
  // Rust's answer to a Hush desk: on disk already, ids fresh.
  const imported = [{
    deskId: 'new', name: 'Old Thesis', files: 1, fromHush: true, missing: ['Lost chapter'],
    pdfs: [{ fileId: 'p1', cached: true, entry: { title: 'Weil' } }],
    app: {
      styles: [style('s-same', 'Paper'), style('s-new', 'Ink', { fontSize: 30 }), style('s-unused', 'Unused')],
      stickies: [{ id: 'old', kind: 'file', target: 'doc:chapter', text: 'from Hush' }, { id: 'x', kind: 'file', target: 'doc:slow', text: 'not this desk' }],
      bookStyles: { 'node-chapter': { size: 'a5' } },
    },
  }];
  const desk = { id: 'new', type: 'desk', name: 'Old Thesis', children: [
    { id: '__inbox__:new', type: 'project', name: 'Inbox', children: [{ id: 'node-chapter', fileId: 'chapter', type: 'document', name: 'Chapter', lockedStyleId: 's-new', children: [] }] },
    ...['images', 'archive', 'trash'].map((k) => ({ id: `__${k}__:new`, type: 'folder', name: k, children: [] })),
  ] };
  const page = await openApp({
    settings: { styles: [style('mine', 'Paper'), style('mine2', 'Ink')], stickyNotes: [{ id: 'keep', kind: 'file', target: 'doc:slow', text: 'mine', x: 5, y: 5 }] },
    files: { chapter: '# Chapter' },
    init: `(() => {
      const desk = ${JSON.stringify(desk)}, imported = ${JSON.stringify(imported)};
      const invoke = window.__TAURI_INTERNALS__.invoke;
      let done = false;
      window.__answer = (c, a) => c === 'plugin:dialog|open' ? '/tmp/old.husharchive'
        : c === 'desk_import_peek' ? { desks: ['Old Thesis'], pending: [] }
        : c === 'desk_import' ? (window.__failing ? Promise.reject('There is no desk in that zip.') : (done = true, imported))
        : c === 'desk_meta_get' && a.deskId === 'new' ? { styleId: 's-same', lastFileId: 'chapter', lastFileType: 'document',
            stickies: [{ id: 'ds', kind: 'desk', target: 'new', text: 'on the desk' }], todos: [{ id: 'td', deskId: 'new', title: 'Cut it' }] }
        : undefined;
      window.__TAURI_INTERNALS__.invoke = async (c, a) => {
        const out = await invoke(c, a);
        return c === 'get_file_tree' && done ? [...out, structuredClone(desk)] : out;
      };
    })();`,
  });
  await page.evaluate(() => { window.__failing = true; });
  await palette(page, 'Import Desk');
  await page.locator('.new-desk-from [data-value="backup"]').click();
  await page.locator('.new-desk-from').getByText('Browse…').locator('visible=true').click();
  await page.locator('.new-desk-from').getByText('old.husharchive').waitFor();
  await page.locator('.new-desk .primary').click();
  await page.locator('.new-desk .ui-dialog-error').getByText('no desk in that zip').waitFor();
  assert.equal((await settings(page)).desks.length, 2);

  // It is still filled in: press again.
  await page.evaluate(() => { window.__failing = false; });
  await page.locator('.new-desk .primary').click();
  await page.waitForFunction(() => /Lost chapter/.test(document.querySelector('.ui-modal')?.textContent || ''));
  assert.equal((await calls(page, 'desk_import')).at(-1).path, '/tmp/old.husharchive');
  // The last one: the one it replaces is still fading.
  assert.match(await page.locator('.import-toast').last().textContent(), /Imported “Old Thesis” from Hush/);

  await page.waitForTimeout(1500); // the sticky module's own save
  const s = await settings(page);
  assert.equal(s.activeDeskId, 'new');
  assert.ok(s.desks.some((d) => d.id === 'new' && d.name === 'Old Thesis'));
  // An identical style is used, a different one of the same name added.
  assert.equal(s.desksMeta.new.globalStyleId, 'mine');
  // (Boot adds the presets to the list.)
  assert.deepEqual(s.styles.map((x) => x.name).filter((n) => /Paper$|Ink|Unused/.test(n) && n !== 'Typewriter Paper'), ['Paper', 'Ink', 'Ink (2)']);
  assert.equal(s.bookStyles['node-chapter'].size, 'a5');
  const notes = s.stickyNotes.map((n) => n.text).sort();
  assert.deepEqual(notes, ['from Hush', 'mine', 'on the desk']);
  assert.notEqual(s.stickyNotes.find((n) => n.text === 'from Hush').id, 'old');
  assert.ok(s.todos.some((t) => t.id === 'td' && t.deskId === 'new'));
  // Nothing wrote an empty style or list over what the desk came with.
  for (const { patch } of (await calls(page, 'desk_meta_set')).filter((c) => c.deskId === 'new')) {
    assert.equal(patch.stickies.length, 1);
    assert.equal(patch.todos.length, 1);
    assert.equal(patch.styleId, 'mine');
  }
  assert.deepEqual(page.errors, []);
  await page.close();
}

await exporting();
console.log('export ok');
await importing();
console.log('import ok');
await closeApp();
