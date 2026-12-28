// Where desks are kept (Settings → Sync → Desks), and iCloud: who sees it,
// and what choosing it asks of Rust. Same setup as new-desk.browser.mjs.
import assert from 'node:assert/strict';
import { openApp, closeApp } from './app-harness.mjs';

const CONTAINER = '/Users/someone/Library/Mobile Documents/iCloud~io~natelaffan~ennouswriter/Documents';
const THESIS = '/Users/someone/Dropbox/Thesis';

/** The app with iCloud `state`, desks in `roots`, and Tauri's events going
 *  round, which app-harness.mjs leaves out: `__fire` is one arriving. */
const start = (state, { roots = {}, rust = {}, settings = {}, tree } = {}) => openApp({
  settings, tree,
  init: `(() => {
    const roots = ${JSON.stringify(roots)};
    window.__roots = roots;
    window.__rust = {
      icloud_status: { state: ${JSON.stringify(state)} }, icloud_desks_waiting: [], icloud_follow_moved_desks: [],
      desk_list_roots: () => ({ ...roots }),
      icloud_desk_folder: ({ name }) => ${JSON.stringify(CONTAINER)} + '/' + name,
      desk_make_local: ({ deskId, targetPath }) => { roots[deskId] = targetPath; return null; },
      desk_move_local_root: ({ deskId, targetPath }) => { roots[deskId] = targetPath; return targetPath; },
      desk_unregister_root: ({ deskId }) => { delete roots[deskId]; return null; },
      desk_make_internal: ({ deskId }) => { delete roots[deskId]; return '/data/' + deskId; },
      desk_reconcile: { added: 0, removed: 0, changed: [] },
      ...${JSON.stringify(rust)},
    };
    const T = window.__TAURI_INTERNALS__;
    const calls = new Map(), on = [];
    let n = 0;
    T.transformCallback = (cb) => { calls.set(++n, cb); return n; };
    window.__sent = [];
    window.__fire = (event, payload) => { for (const l of on) if (l.event === event) calls.get(l.handler)?.({ event, id: l.handler, payload }); };
    window.__answer = (c, a) => {
      if (c === 'plugin:event|listen') { on.push(a); return a.handler; }
      if (c === 'plugin:event|unlisten') { const i = on.findIndex((l) => l.handler === a.eventId); if (i >= 0) on.splice(i, 1); return null; }
      if (c === 'plugin:event|emit') { window.__sent.push([a.event, a.payload]); setTimeout(() => window.__fire(a.event, a.payload)); return null; }
      const r = window.__rust[c];
      return typeof r === 'function' ? r(a) : r;
    };
  })();`,
});
const calls = (page, cmd) => page.evaluate((cmd) => window.__calls.filter((c) => c[0] === cmd).map((c) => c[1]), cmd);
const sent = (page, event) => page.evaluate((event) => window.__sent.filter((e) => e[0] === event).map((e) => e[1]), event);
const settle = (page) => page.waitForTimeout(150);

/** Settings, as its own window is on a desktop, with a main window that
 *  has `error` to say to whatever it is asked. */
async function openPanel(page, { main = true, error = null } = {}) {
  await page.goto('http://localhost:5173/settings.html#sync/desks');
  await page.waitForSelector('#desk-storage .ui-row');
  if (main) {
    await page.evaluate((error) => {
      const fire = window.__fire;
      window.__fire = (event, payload) => {
        fire(event, payload);
        if (event !== 'desk-storage-request') return;
        fire('desk-storage-started', { id: payload.id });
        setTimeout(() => fire('desk-storage-done', { id: payload.id, error }), 40);
      };
    }, error);
  }
  return page.locator('.settings-panel');
}
const row = (page, id) => page.locator(`[data-desk="${id}"]`);
const places = (page, id) => row(page, id).locator('option').allTextContents();
const paletteFor = async (page, words) => {
  await page.evaluate(async () => (await import('/src/command-palette.js')).toggleCommandPalette(window.__ennousState__));
  await page.waitForSelector('.cmd-palette-item');
  await page.keyboard.type(words);
  await page.waitForTimeout(120);
  const found = await page.locator('.cmd-palette-item').allTextContents();
  await page.keyboard.press('Escape');
  return found.map((s) => s.trim());
};
const deskMenu = async (page, id) => {
  await page.evaluate(async (id) => {
    const { openRowMenu } = await import('/src/sidebar/files-panel-row-menu.js');
    openRowMenu(document.querySelector('#app button') || document.body, id, window.__ennousState__, false, () => {});
  }, id);
  const text = await page.locator('.ui-popover, .tree-row-menu').last().textContent();
  await page.keyboard.press('Escape');
  return text;
};

/** A build without iCloud, or a system that isn't Apple's: not a word. */
async function unseen() {
  const page = await start('unsupported', { roots: { thesis: THESIS } });
  assert.ok(!(await paletteFor(page, 'icloud')).some((s) => /icloud/i.test(s)));
  assert.doesNotMatch(await deskMenu(page, 'essays'), /icloud/i);
  assert.match(await deskMenu(page, 'essays'), /Make Local/);
  await page.evaluate(async () => { void (await import('/src/sidebar/new-desk-flow.js')).startNewDeskFlow(window.__ennousState__); });
  await page.waitForSelector('.new-desk');
  assert.deepEqual(await page.locator('.new-desk-place > .ui-segmented > button').evaluateAll((b) => b.map((x) => x.dataset.value)), ['app', 'folder']);
  assert.doesNotMatch(await page.textContent('.new-desk'), /icloud/i);

  const panel = await openPanel(page);
  assert.deepEqual(await page.locator('#sync-subtabs button').allTextContents(), ['Desks', 'Recovery', 'Log']);
  assert.doesNotMatch(await panel.textContent(), /icloud/i);
  assert.deepEqual(await places(page, 'essays'), ['In Ennous', 'Folder…']);
  assert.deepEqual(await places(page, 'thesis'), ['In Ennous', 'Folder', 'Another folder…']);
  assert.match(await row(page, 'thesis').textContent(), /~\/Dropbox\/Thesis/);
  for (const sub of ['recovery', 'log']) {
    await page.click(`#sync-subtabs [data-value=${sub}]`); await settle(page);
    assert.doesNotMatch(await panel.textContent(), /icloud/i, sub);
  }
  assert.deepEqual(await calls(page, 'icloud_desks_waiting'), []);
  assert.deepEqual(page.errors, []);
  return 'unseen without it';
}

/** The build has it, the device is signed out: Settings says why, and a
 *  desk already in iCloud is still shown as one. */
async function off() {
  const page = await start('off', { roots: { thesis: `${CONTAINER}/Thesis` } });
  assert.ok(!(await paletteFor(page, 'icloud')).some((s) => /icloud/i.test(s)));
  assert.doesNotMatch(await deskMenu(page, 'essays'), /icloud/i);
  const panel = await openPanel(page);
  assert.match(await panel.textContent(), /iCloud isn't available\. Sign in/);
  assert.deepEqual(await places(page, 'essays'), ['In Ennous', 'Folder…']);
  assert.equal(await row(page, 'thesis').locator('select').inputValue(), 'icloud');
  assert.match(await row(page, 'thesis').textContent(), /isn't available right now/);
  assert.deepEqual(page.errors, []);
  return 'signed out';
}

/** What the panel asks, and what it sends for each answer. */
async function panel() {
  const page = await start('ready', { roots: { thesis: `${CONTAINER}/Thesis` }, rust: {
    icloud_desks_waiting: [{ name: 'Letters <b>', path: `${CONTAINER}/Letters <b>`, ready: true }, { name: 'Notes', path: `${CONTAINER}/Notes`, ready: false }],
    'plugin:dialog|open': '/Users/someone/Essays',
  } });
  const box = await openPanel(page);
  const last = async () => { await settle(page); const { id, ...rest } = (await sent(page, 'desk-storage-request')).at(-1); assert.ok(id); return rest; };
  const pick = (id, to) => row(page, id).locator('select').selectOption(to);
  const answer = (label) => page.locator('.ui-modal').last().getByRole('button', { name: label, exact: false }).last().click();

  assert.deepEqual(await places(page, 'essays'), ['In Ennous', 'iCloud', 'Folder…']);
  assert.deepEqual(await places(page, 'thesis'), ['In Ennous', 'iCloud', 'Folder…', 'Not on this device']);

  // Backing out sends nothing, and the menu says where the desk still is.
  await pick('essays', 'icloud'); await answer('Cancel'); await settle(page);
  assert.equal(await row(page, 'essays').locator('select').inputValue(), 'app');
  assert.deepEqual(await sent(page, 'desk-storage-request'), []);

  await pick('essays', 'icloud'); await answer('Move to iCloud');
  assert.deepEqual(await last(), { deskId: 'essays', to: 'icloud' });
  await pick('essays', 'folder');
  assert.deepEqual(await last(), { deskId: 'essays', to: 'folder', folder: { path: '/Users/someone/Essays', bookmark: null } });
  await pick('thesis', 'folder'); await answer('Choose a folder');
  assert.equal((await last()).to, 'folder');
  await pick('thesis', 'closed'); await answer('Close here');
  assert.deepEqual(await last(), { deskId: 'thesis', to: 'closed' });
  await pick('thesis', 'app'); await answer('Copy into Ennous');
  assert.deepEqual(await last(), { deskId: 'thesis', to: 'app', how: 'copy' });
  await pick('thesis', 'app'); await answer('Move into Ennous'); await answer('Move into Ennous');
  assert.deepEqual(await last(), { deskId: 'thesis', to: 'app', how: 'move' });

  // One from another device; the one still arriving can't be opened yet.
  assert.match(await box.textContent(), /Letters <b>/);
  assert.equal(await page.locator('[data-open="1"]').isDisabled(), true);
  await page.click('[data-open="0"]');
  assert.deepEqual(await last(), { to: 'open', folder: { path: `${CONTAINER}/Letters <b>`, bookmark: null } });
  await settle(page);
  assert.equal(await page.textContent('#desk-storage-status'), '');
  assert.equal(await page.locator('#desk-storage select:disabled').count(), 0);
  assert.deepEqual(page.errors, []);
  return 'panel';
}

/** What goes wrong is said, and the panel can be used again. */
async function panelTrouble() {
  const page = await start('ready');
  await openPanel(page, { error: "One of this desk's files isn't on this device yet." });
  const move = async () => {
    await row(page, 'essays').locator('select').selectOption('icloud');
    await page.locator('.ui-modal').getByRole('button', { name: 'Move to iCloud' }).click();
  };
  await move(); await settle(page);
  assert.match(await page.textContent('#desk-storage-status.settings-danger'), /isn't on this device yet/);
  assert.equal(await row(page, 'essays').locator('select').isDisabled(), false);
  await openPanel(page, { main: false });
  await page.reload(); await page.waitForSelector('#desk-storage .ui-row');
  await move();
  await page.waitForSelector('#desk-storage-status.settings-danger');
  assert.match(await page.textContent('#desk-storage-status'), /main window has to be open/);
  return 'trouble is said';
}

/** The main window's end of it. */
async function mainWindow() {
  const page = await start('ready', { roots: { thesis: THESIS } });
  const ask = async (request) => {
    const id = String(Math.random());
    await page.evaluate(([id, r]) => window.__fire('desk-storage-request', { id, ...r }), [id, request]);
    await page.waitForFunction((id) => window.__sent.some((e) => e[0] === 'desk-storage-done' && e[1].id === id), id);
    assert.ok((await sent(page, 'desk-storage-started')).some((p) => p.id === id));
    return (await sent(page, 'desk-storage-done')).find((p) => p.id === id).error;
  };
  const root = (id) => page.evaluate((id) => window.__ennousState__.deskRoots[id], id);

  assert.equal(await ask({ deskId: 'essays', to: 'icloud' }), null);
  assert.deepEqual(await calls(page, 'desk_make_local'), [{ deskId: 'essays', targetPath: `${CONTAINER}/Essays`, bookmark: null }]);
  assert.equal(await root('essays'), `${CONTAINER}/Essays`);
  // From a folder it is a move from one folder to the other.
  assert.equal(await ask({ deskId: 'thesis', to: 'icloud' }), null);
  assert.deepEqual(await calls(page, 'desk_move_local_root'), [{ deskId: 'thesis', targetPath: `${CONTAINER}/Thesis`, bookmark: null }]);
  assert.match(await deskMenu(page, 'thesis'), /Move to a Folder/);
  // Closed here: only the record goes.
  assert.equal(await ask({ deskId: 'thesis', to: 'closed' }), null);
  assert.deepEqual(await calls(page, 'desk_unregister_root'), [{ deskId: 'thesis' }]);
  assert.deepEqual(await calls(page, 'desk_retire'), []);
  assert.deepEqual(await calls(page, 'desk_make_internal'), []);
  assert.match(await ask({ deskId: 'essays', to: 'closed' }), /only desk open here/);
  // Refused: the reason goes back, and nothing changes here.
  await page.evaluate(() => { window.__rust.desk_make_internal = () => Promise.reject("2 of this desk's files aren't on this device yet."); });
  assert.match(await ask({ deskId: 'essays', to: 'app', how: 'move' }), /aren't on this device yet/);
  assert.equal(await root('essays'), `${CONTAINER}/Essays`);
  assert.deepEqual(page.errors, []);
  return 'main window';
}

async function newDesk() {
  const page = await start('ready');
  assert.ok((await paletteFor(page, 'icloud')).some((s) => s.includes('Move Desk to iCloud')));
  assert.match(await deskMenu(page, 'essays'), /Move to iCloud/);
  await page.evaluate(async () => { void (await import('/src/sidebar/new-desk-flow.js')).startNewDeskFlow(window.__ennousState__); });
  await page.click('.new-desk [data-value="icloud"]');
  await page.fill('.new-desk #ui-dialog-name', 'Field notes');
  if (await page.locator('.new-desk #backup-on').count()) await page.uncheck('.new-desk #backup-on');
  await page.click('.new-desk .ui-dialog-foot .primary');
  await page.waitForSelector('.new-desk', { state: 'detached' });
  const [made] = await calls(page, 'desk_make_local');
  assert.equal(made.targetPath, `${CONTAINER}/Field notes`);
  assert.deepEqual(await page.evaluate(() => { const s = window.__ennousState__; const d = s.getActiveDesk(); return [d.name, s.deskRoots[d.id]]; }), ['Field notes', made.targetPath]);
  assert.deepEqual(page.errors, []);
  return 'new desk';
}

/** A launch with a desk in iCloud: the container is opened before the tree
 *  is read, and a desk renamed on another device takes its new name. */
async function launch() {
  const page = await start('ready', { roots: { essays: `${CONTAINER}/Essays (new)` } });
  const order = await page.evaluate(() => window.__calls.map((c) => c[0]).filter((c) => ['icloud_status', 'icloud_follow_moved_desks', 'get_file_tree'].includes(c)));
  assert.deepEqual(order.slice(0, 3), ['icloud_status', 'icloud_follow_moved_desks', 'get_file_tree']);
  assert.equal(await page.evaluate(() => window.__ennousState__.settings.desks[0].name), 'Essays (new)');
  const plain = await start('ready');
  assert.deepEqual(await calls(plain, 'icloud_follow_moved_desks'), [], 'nothing to open without one');
  assert.deepEqual([...page.errors, ...plain.errors], []);
  return 'launch';
}

const all = { unseen, off, panel, panelTrouble, mainWindow, newDesk, launch };
const wanted = process.argv.slice(2);
for (const [name, run] of Object.entries(all)) if (!wanted.length || wanted.includes(name)) console.log('ok', await run());
await closeApp();
