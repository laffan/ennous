// The New desk dialog: where the desk's files are stored, starting from
// copies of others, and what each choice asks of Rust. What an import
// brings into the window is desk-transfer.browser.mjs's.
import assert from 'node:assert/strict';
import { openApp, closeApp } from './app-harness.mjs';

const THESIS = '/Users/someone/Dropbox/Thesis';
const ZIP = '/Users/someone/Downloads/Letters 2026-12-01.zip';

/** A page whose Rust answers from `window.__rust`, one value or function
 *  a command, with a desk of this name turning up once it has made it. */
const start = (over = {}) => openApp({
  init: `(() => {
    window.__rust = { desk_backup_default_folder: '/Users/someone/Backups', ...${JSON.stringify(over)} };
    window.__answer = (c, a) => { const r = window.__rust[c]; return typeof r === 'function' ? r(a) : r; };
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__made = [];
    window.__TAURI_INTERNALS__.invoke = async (c, a) => {
      const out = await invoke(c, a);
      if (c === 'desk_list_roots') return Object.fromEntries(window.__made.filter((d) => d.path).map((d) => [d.id, d.path]));
      return c === 'get_file_tree' ? [...out, ...window.__made.map(({ id, name }) => ({ id, type: 'desk', name, children: [
        { id: '__inbox__:' + id, type: 'project', name: 'Inbox', children: [] },
        ...['images', 'archive', 'trash'].map((k) => ({ id: '__' + k + '__:' + id, type: 'folder', name: k, children: [] })),
      ] }))] : out;
    };
  })();`,
});
const rust = (page, set) => page.evaluate((set) => Object.assign(window.__rust, set), set);
const calls = (page, cmd) => page.evaluate((cmd) => window.__calls.filter((c) => c[0] === cmd).map((c) => c[1]), cmd);
const active = (page) => page.evaluate(() => { const s = window.__ennousState__; return [s.settings.activeDeskId, s.settings.desks.find((d) => d.id === s.settings.activeDeskId)?.name]; });
const palette = async (page, label) => {
  await page.evaluate(async () => (await import('/src/command-palette.js')).toggleCommandPalette(window.__ennousState__));
  await page.waitForSelector('.cmd-palette-item');
  await page.keyboard.type(label);
  await page.waitForTimeout(100);
};
const open = async (page, label = 'New desk') => {
  await palette(page, label);
  await page.locator('.cmd-palette-item').filter({ hasText: label }).first().click();
  await page.waitForSelector('.new-desk');
  const box = page.locator('.new-desk');
  return {
    box,
    name: box.locator('#ui-dialog-name'),
    icon: box.locator('.new-desk-icon + button'),
    place: (v) => box.locator(`.new-desk-place [data-value="${v}"]`),
    folder: box.locator('.new-desk-place .ui-segmented-more'),
    from: (v) => box.locator(`.new-desk-from [data-value="${v}"]`),
    // What the kind of import selected needs.
    source: box.locator('.new-desk-from .ui-segmented-more').locator('visible=true'),
    main: box.locator('.ui-dialog-foot .primary'),
    error: box.locator('.ui-dialog-error'),
    browse: async (picked, peek) => {
      await rust(page, { 'plugin:dialog|open': picked, desk_peek_folder: peek });
      await looked(page, 'desk_peek_folder', () => box.locator('.new-desk-place .ui-segmented-more button').click());
    },
    take: async (picked, desks, kind = 'backup') => {
      await box.locator(`.new-desk-from [data-value="${kind}"]`).click();
      await rust(page, { 'plugin:dialog|open': picked, desk_import_peek: { desks, pending: [] } });
      await looked(page, 'desk_import_peek', () => box.locator('.new-desk-from .ui-segmented-more button').locator('visible=true').click());
    },
  };
};
/** Press something that has Rust look at what was picked, and let the
 *  dialog say what it found. */
const looked = async (page, cmd, press) => {
  const before = (await calls(page, cmd)).length;
  await press();
  await page.waitForFunction(([cmd, n]) => window.__calls.filter((c) => c[0] === cmd).length > n, [cmd, before]);
  await page.waitForTimeout(50);
};
const gone = (page) => page.waitForFunction(() => !document.querySelector('.new-desk'));

// ----- In the app -----
{
  const page = await start();

  // The old entry's words find New desk, and there is no other entry.
  await palette(page, 'Use Local Folder as Desk');
  const found = await page.locator('.cmd-palette-item').allTextContents();
  assert.ok(found.some((t) => /New desk/.test(t)), found.join('|'));
  assert.ok(!found.some((t) => /Use Local Folder/.test(t)));
  await page.keyboard.press('Escape');

  let d = await open(page);
  assert.equal(await page.locator('.ui-modal').count(), 1, 'one dialog asks everything');
  assert.equal(await d.place('app').getAttribute('aria-pressed'), 'true');
  assert.ok(!await page.locator('#new-desk-import').isChecked());
  assert.ok(await d.folder.isHidden());
  assert.ok(await d.from('folder').isHidden());
  const order = await d.box.locator('.ui-label, .ui-row > label').allTextContents();
  assert.deepEqual(order.map((t) => t.trim()), ['Name', 'Icon', 'Where should desk files be stored?', 'Import', 'Backups', 'Folder']);
  await page.keyboard.type('Weil');
  await page.keyboard.press('Enter');
  await gone(page);
  assert.equal((await active(page))[1], 'Weil');
  assert.equal((await calls(page, 'desk_open_folder_as_desk')).length, 0);
  assert.equal((await calls(page, 'desk_import')).length, 0);
  assert.equal((await calls(page, 'desk_backup_set_target')).length, 1, 'backups are on');

  // Cancelled, it does nothing.
  d = await open(page);
  await d.place('folder').click();
  await page.keyboard.press('Escape');
  await gone(page);
  assert.equal((await active(page))[1], 'Weil');
  assert.deepEqual(page.errors, []);
  await page.close();
}
console.log('app ok');

// ----- In a folder -----
{
  const page = await start();
  let d = await open(page);
  await d.name.fill('Typed');
  await d.place('folder').click();
  assert.ok(await d.main.isDisabled(), 'a folder has to be picked');

  // It names the desk; going back to App gives the typed name back.
  await d.browse(THESIS, { kind: 'files', files: 12 });
  await d.folder.getByText('The 12 files already in it become part of the desk.').waitFor();
  assert.equal(await d.name.inputValue(), 'Thesis');
  assert.ok(await d.name.isDisabled());
  assert.ok(await d.main.isEnabled());
  await d.place('app').click();
  assert.equal(await d.name.inputValue(), 'Typed');
  assert.ok(await d.name.isEnabled());
  await d.place('folder').click();

  // One that hasn't come down from iCloud can't be used yet.
  await d.browse(THESIS, { kind: 'pending' });
  await d.folder.getByText("hasn't finished downloading").waitFor();
  assert.ok(await d.main.isDisabled());

  // While it works nothing in it can change, and it can't be dismissed;
  // what Rust refuses is said there, with everything still filled in.
  await d.browse(THESIS, { kind: 'empty' });
  await page.evaluate(() => { window.__rust.desk_open_folder_as_desk = () => new Promise((_, no) => { window.__refuse = no; }); });
  await d.main.click();
  await d.main.getByText('Creating…').waitFor();
  assert.ok(await d.box.locator('.ui-dialog-body').evaluate((el) => el.inert));
  await page.keyboard.press('Escape');
  assert.equal(await d.box.count(), 1);
  await page.evaluate(() => window.__refuse('Permission denied (os error 13)'));
  await d.error.getByText('Permission denied').waitFor();
  assert.ok(await d.main.isEnabled());
  assert.equal(await d.main.textContent(), 'Create');
  assert.ok(!await d.box.locator('.ui-dialog-body').evaluate((el) => el.inert));
  assert.equal(await d.name.inputValue(), 'Thesis');

  // A desk another device keeps there is opened, not made.
  await d.browse(THESIS, { kind: 'desk' });
  await d.main.getByText('Open').waitFor();
  assert.ok(await d.icon.isDisabled(), 'it has its icon');
  await page.evaluate((path) => { window.__rust.desk_open_folder_as_desk = () => { window.__made = [{ id: 'joined', name: 'Thesis', path }]; return { deskId: 'joined', adopted: true, absorbed: 0 }; }; }, THESIS);
  await d.main.click();
  await gone(page);
  assert.equal((await calls(page, 'desk_open_folder_as_desk')).at(-1).path, THESIS);
  assert.equal((await active(page))[0], 'joined');
  assert.equal(await page.locator('.ui-modal').count(), 0);
  assert.deepEqual(page.errors, []);
  await page.close();
}
console.log('folder ok');

// ----- Importing -----
{
  const page = await start();
  const imported = (list) => page.evaluate((list) => {
    window.__rust.desk_import = () => {
      window.__made = [...window.__made, ...list.map(({ deskId, name }) => ({ id: deskId, name }))];
      return list.map((x) => ({ files: 1, fromHush: false, plain: false, missing: [], skipped: [], pdfs: [], app: {}, ...x }));
    };
  }, list);

  let d = await open(page, 'Import Desk');
  assert.ok(await page.locator('#new-desk-import').isChecked());
  assert.equal(await d.from('folder').getAttribute('aria-pressed'), 'true');
  assert.equal(await d.source.count(), 1, 'only the one selected shows what it needs');
  assert.ok(await d.main.isDisabled(), 'something has to be picked');

  // What has nothing to import says so under the buttons.
  await page.evaluate((zip) => Object.assign(window.__rust, { 'plugin:dialog|open': zip, desk_import_peek: () => Promise.reject('There is no desk in that zip.') }), ZIP);
  await d.from('backup').click();
  await d.source.locator('button').click();
  await d.source.getByText('There is no desk in that zip.').waitFor();
  assert.ok(await d.main.isDisabled());

  // It brings its name, numbered when a desk here has it, until one is typed.
  await d.take(ZIP, ['Essays']);
  await d.source.getByText('Letters 2026-12-01.zip').waitFor();
  assert.equal(await d.name.inputValue(), 'Essays (2)');
  // Each kind keeps its own pick, and the one selected is what counts.
  await d.from('folder').click();
  await d.source.getByText('None chosen').waitFor();
  assert.ok(await d.main.isDisabled());
  assert.equal(await d.name.inputValue(), 'Untitled desk');
  await d.from('backup').click();
  await d.source.getByText('Letters 2026-12-01.zip').waitFor();
  assert.ok(await d.main.isEnabled());
  await d.name.fill('Old essays');
  await d.take(ZIP, ['Letters']);
  assert.equal(await d.name.inputValue(), 'Old essays');
  await imported([{ deskId: 'i1', name: 'Letters' }]);
  await d.main.click();
  await gone(page);
  assert.equal((await calls(page, 'desk_import')).at(-1).path, ZIP);
  assert.deepEqual(await active(page), ['i1', 'Old essays']);

  // A plain folder: what stayed behind is said.
  d = await open(page, 'Import Desk');
  await d.take(THESIS, ['Thesis'], 'folder');
  assert.equal((await calls(page, 'plugin:dialog|open')).at(-1).options.directory, true);
  await imported([{ deskId: 'i2', name: 'Thesis (2)', plain: true, skipped: ['budget.xlsx'] }]);
  await d.main.click();
  await gone(page);
  await page.getByText('1 file Ennous can\'t open stayed in the folder: “budget.xlsx”').waitFor();
  await page.keyboard.press('Enter');
  assert.deepEqual(await active(page), ['i2', 'Thesis (2)']);

  // Into a folder: an empty one only, and only one desk.
  d = await open(page, 'Import Desk');
  await d.take(ZIP, ['One', 'Two']);
  await d.place('folder').click();
  await d.browse(THESIS, { kind: 'empty' });
  await d.folder.getByText('more than one desk in it').waitFor();
  assert.ok(await d.main.isDisabled());
  assert.equal(await d.name.inputValue(), 'One, Two');
  await d.take(ZIP, ['Letters']);
  await d.browse(THESIS, { kind: 'files', files: 2 });
  await d.folder.getByText('Choose an empty one').waitFor();
  assert.ok(await d.main.isDisabled());
  await d.browse(THESIS, { kind: 'empty' });
  await d.folder.getByText("The desk takes the folder's name.").waitFor();
  await imported([{ deskId: 'i3', name: 'Letters' }]);
  await page.evaluate(() => { window.__rust.desk_make_local = ({ targetPath }) => { window.__made.at(-1).path = targetPath; return null; }; });
  await d.main.click();
  await gone(page);
  const [moved] = await calls(page, 'desk_make_local');
  assert.deepEqual([moved.deskId, moved.targetPath], ['i3', THESIS]);
  assert.deepEqual(await active(page), ['i3', 'Thesis']);

  // Refused there, the desk is kept in the app and that is said.
  d = await open(page, 'Import Desk');
  await d.take(ZIP, ['Letters']);
  await d.place('folder').click();
  await d.browse('/Volumes/Stick', { kind: 'empty' });
  await d.folder.getByText("The desk takes the folder's name.").waitFor();
  await imported([{ deskId: 'i4', name: 'Letters' }]);
  await page.evaluate(() => { window.__rust.desk_make_local = () => Promise.reject('Read-only file system'); });
  await d.main.click();
  await gone(page);
  await page.getByText('Read-only file system').waitFor();
  assert.equal((await active(page))[0], 'i4');
  assert.deepEqual(page.errors, []);
  await page.close();
}
console.log('import ok');
await closeApp();
