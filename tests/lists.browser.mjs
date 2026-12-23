// Dialogs that are lists: sending, stacks, archives, backups, versions,
// copying between desks, progress.
import assert from 'node:assert/strict';
import { openApp, closeApp } from './app-harness.mjs';

const SHOT = process.env.SHOT;
const DARK = !!process.env.DARK;
const PHONE = !!process.env.PHONE;
const node = (id, name, type = 'document') => ({ id: `node-${id}`, fileId: id, type, name, children: [] });
const desk = (id, name, kids) => ({ id, type: 'desk', name, children: [
  { id: `__inbox__:${id}`, type: 'project', name: 'Inbox', children: kids },
  ...['images', 'archive', 'trash'].map((k) => ({ id: `__${k}__:${id}`, type: 'folder', name: k, children: [] })),
] });
const project = { id: 'book', type: 'project', name: 'The Book of Hours', children: [node('matins', 'Matins'), node('lauds', 'Lauds')] };
const tree = [desk('essays', 'Essays', [node('slow', 'On Slowness'), node('letters', 'Letters'), node('board', 'Structure board', 'notebook')]), desk('thesis', 'Thesis', [node('intro', 'Introduction'), node('sources', 'Sources')])];
tree[0].children.splice(1, 0, project);

function answers() {
  const at = Math.floor(Date.now() / 1000);
  window.__answer = (c, a) => {
    if (c === 'desk_archives_list') return window.__archives ??= [{ file: 'a.zip', name: 'Journal 2023', archivedAt: at - 9e6, files: 212, bytes: 48e5 }, { file: 'b.zip', name: 'Teaching', archivedAt: at - 2e7, files: 31, bytes: 9e5 }];
    if (c === 'desk_archive_delete') { window.__archives = window.__archives.filter((x) => x.file !== a.file); return null; }
    if (c === 'desk_backup_targets') return { essays: { path: '/Users/me/Documents/Ennous Backups' } };
    if (c === 'desk_backup_list') return [0, 3600, 7200, 90000, 97000].map((s, i) => ({ file: `v${i}.zip`, archivedAt: at - s, files: 40 - i, bytes: 21e5 - i * 1e4 }));
    if (c === 'desk_backup_contents') return { tree: { id: 'essays', type: 'desk', name: 'Essays', children: [{ id: 'p', type: 'project', name: 'The Book of Hours', children: [{ id: 'n1', type: 'document', name: 'Matins', fileId: 'matins' }] }, { id: 'n2', type: 'document', name: 'On Slowness', fileId: 'slow' }, { id: 'n3', type: 'notebook', name: 'Structure board', fileId: 'board' }] }, index: { matins: 'x', slow: 'y' }, pdfs: { q: {} } };
    if (c === 'desk_backup_read_file') return 'It was a small room with a single window, and the window faced the wall.\n\nFor a year I wrote there every morning.';
    if (c === 'desk_backup_restore') return Promise.reject('the backup is damaged');
    if (c === 'get_snapshots') return [0, 5000, 90000].map((s, i) => ({ id: `s${i}`, createdAt: at - 60 - s, content: `# On Slowness\n\nIt was a small room, draft ${3 - i}.\n\nThe window faced the wall.`, major: i === 1 }));
    if (c === 'writing_progress') return a.request.dayStarts.slice(0, -1).map((dayStart, i) => ({ dayStart, total: (i * 137) % 900, files: [{ id: 'slow', added: (i * 137) % 900, sections: [{ title: 'The argument', added: 40 }, { title: '', added: 12 }] }] }));
  };
}
const open = (more = {}) => openApp({ tree, ...(PHONE ? { width: 393, height: 780 } : {}), ...more, settings: { ...(DARK ? { appearance: 'dark' } : {}), ...more.settings }, init: `(${answers})()` });
const shot = async (page, name) => { if (SHOT) { await page.waitForTimeout(250); await page.screenshot({ path: `${SHOT}/list-${name}${DARK ? '-dark' : ''}${PHONE ? '-phone' : ''}.png` }); } };
const run = (page, path, name, ...args) => page.evaluate(async ([path, name, args]) => { await (await import(path))[name](window.__ennousState__, ...args); }, [path, name, args]);
const calls = (page, cmd) => page.evaluate((cmd) => window.__calls.filter((c) => c[0] === cmd).map((c) => c[1]), cmd);
const gone = (page) => page.waitForSelector('.ui-modal', { state: 'detached' });

async function sending(page) {
  await run(page, '/src/sidebar/send-to-desk-modal.js', 'openSendToDeskModal', 'node-letters', 'send');
  assert.equal(await page.textContent('.ui-title'), 'Send “Letters” to');
  await shot(page, 'send');
  await page.keyboard.press('Enter');
  await gone(page);
  assert.equal(await page.evaluate(() => window.__ennousState__.fileTree[1].children.some((n) => n.fileId === 'letters')), true);
  await page.evaluate(async () => { (await import('/src/pdf/pdf-proofread-modal.js')).openProofreadPagesModal({ name: 'Paper', total: 80 }).then((p) => { window.__pages = p; }); });
  await page.keyboard.type('90');
  assert.ok(await page.locator('.ui-modal .primary').isDisabled());
  await page.fill('#proofread-pages', '1-3, 5');
  await shot(page, 'proofread');
  await page.keyboard.press('Enter');
  await gone(page);
  assert.deepEqual(await page.evaluate(() => window.__pages), [1, 2, 3, 5]);
}

async function stacks(page) {
  await page.evaluate(async () => {
    const add = (await import('/src/stack/stack-picker.js')).openStackFilePicker;
    window.__added = [];
    window.__pick = () => add(window.__ennousState__, (id) => window.__added.push(id));
    window.__pick();
  });
  await page.locator('.stack-picker .ui-tick').nth(1).click();
  await page.locator('.stack-picker .ui-tick').nth(2).click();
  await shot(page, 'stack-add');
  await page.keyboard.press('Enter');
  await gone(page);
  assert.equal(await page.evaluate(() => window.__added.length), 2);
  await page.evaluate(() => { window.__added = []; window.__pick(); });
  await page.keyboard.type('laud');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.evaluate(() => window.__added), ['lauds']);
  await page.evaluate(async () => {
    const cols = document.createElement('div');
    cols.innerHTML = '<i class="stack-column" id="c0"></i><i class="stack-column" id="c1"></i><i class="stack-column" id="c2"></i><b></b>';
    window.__stack = { _items: [{ id: 'a', fileId: 'slow', fileType: 'document', open: true }, { id: 'b', fileId: 'board', fileType: 'notebook', open: true, spineColor: '#c4262e' }, { id: 'c', fileId: 'letters', fileType: 'document', open: false }], _columnsEl: cols, _trailResize: cols.lastChild, removeItem(id) { this._items.splice(this._items.findIndex((x) => x.id === id), 1); } };
    (await import('/src/stack/stack-list-view.js')).openStackList(window.__stack, window.__ennousState__);
  });
  await shot(page, 'stack');
  const grip = await page.locator('.dialog-files-grip').first().boundingBox();
  await page.mouse.move(grip.x + 5, grip.y + 8);
  await page.mouse.down();
  await page.mouse.move(grip.x + 5, grip.y + 50, { steps: 4 });
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => [window.__stack._items.map((x) => x.id).join(''), [...window.__stack._columnsEl.children].map((x) => x.id).join(' ')]), ['bac', 'c1 c0 c2 ']);
  await page.locator('[data-remove="c"]').click();
  assert.equal(await page.locator('.stack-list li').count(), 2);
  await page.keyboard.press('Escape');
}

async function archives(page) {
  await run(page, '/src/sidebar/desk-archive.js', 'openArchivedDesksModal');
  await page.waitForSelector('.desk-archives .ui-row');
  await shot(page, 'archives');
  await page.locator('[data-act="delete"]').first().click();
  await page.locator('.ui-modal .primary.danger').click();
  await page.waitForFunction(() => document.querySelectorAll('.desk-archives .ui-row').length === 1);
  await page.keyboard.press('Escape');
  await page.evaluate(async () => { const p = (await import('/src/sidebar/desk-archive-progress.js')).openArchiveProgress('Essays'); p.set('Copying files…', 42, '12 of 40 files · 1.2 MB of 2.8 MB'); window.__p = p; });
  await page.waitForTimeout(400);
  await shot(page, 'archiving');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.ui-modal').count(), 1, 'it holds');
  await page.evaluate(() => window.__p.close());
  await gone(page);

  await run(page, '/src/sidebar/desk-backup-browser.js', 'openRecoverDeskVersion');
  await page.waitForSelector('.desk-backup-tree button');
  await page.locator('.desk-backup-tree').getByText('Matins').click();
  await page.waitForSelector('.desk-backup-preview pre');
  await shot(page, 'backups');
  await page.locator('.desk-backup-versions').press('ArrowDown');
  assert.equal(await page.locator('.desk-backup-versions [aria-current]').getAttribute('data-file'), 'v1.zip');
  await page.waitForSelector('.ui-modal .primary:enabled');
  await page.locator('.ui-modal .primary').click();
  await page.waitForSelector('.ui-dialog-error:visible');
  assert.equal(await page.textContent('.ui-dialog-error'), 'the backup is damaged');
  await page.keyboard.press('Escape');
}

async function versions(page) {
  await run(page, '/src/sidebar/versions-modal.js', 'openVersionsModal');
  await page.waitForSelector('.versions-list li');
  assert.ok(await page.locator('.ui-modal .primary').isDisabled());
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.match(await page.textContent('.versions-preview'), /draft 2/);
  await page.click('#versions-highlight');
  await page.waitForSelector('.diff-added');
  await shot(page, 'versions');
  await page.click('#versions-highlight');
  await page.fill('.versions-search', 'draft 1');
  await page.waitForFunction(() => document.querySelectorAll('.versions-list li').length === 1);
  await page.keyboard.press('ArrowDown');
  await page.locator('.ui-modal .primary').click();
  await gone(page);
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'save_file' && /draft 1/.test(c[1].content)));

  await run(page, '/src/progress/progress-modal.js', 'openProgressModal', 'desk');
  await page.waitForSelector('.progress-cell');
  await shot(page, 'progress');
  await page.getByText('Graph').click();
  await page.waitForSelector('.progress-graph');
  await shot(page, 'progress-graph');
  await page.getByLabel('Previous month').click();
  await page.waitForSelector('.progress-graph');
  await page.keyboard.press('Escape');
}

async function copying(page) {
  await run(page, '/src/sidebar/copy-from-desks-modal.js', 'openCopyFromDesksModal');
  const row = async (list, name) => page.locator(`${list} .cfd-row`).filter({ hasText: name }).first().boundingBox();
  await page.locator('.cfd-src-list .cfd-row .cfd-arrow').first().click();
  const [from, to] = [await row('.cfd-src-list', 'Sources'), await row('.cfd-dst-list', 'Book of Hours')];
  await page.mouse.move(from.x + 60, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 6 });
  await shot(page, 'copy-drag');
  await page.mouse.up();
  await page.waitForSelector('.cfd-planned');
  assert.equal(await page.textContent('.ui-dialog-foot .ui-help'), '1 item planned');
  await shot(page, 'copy');
  await page.locator('.ui-modal .primary').click();
  await gone(page);
  assert.equal((await calls(page, 'save_file_tree')).length > 0, true);
}

const failed = (await Promise.allSettled([sending, stacks, archives, versions, copying].map(async (part) => {
  const page = await open();
  try { await part(page); }
  catch (e) { await page.screenshot({ path: `${SHOT || '/tmp'}/failed-${part.name}.png` }); throw new Error(`${part.name}: ${e.stack.slice(0, 500)}`); }
  assert.deepEqual(page.errors, [], part.name);
}))).filter((r) => r.reason);
for (const f of failed) console.error(f.reason.message);
if (!failed.length) console.log('lists: ok');
await closeApp();
