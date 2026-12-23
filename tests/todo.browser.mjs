// The to-do list: the composer that opens when used, an open to-do's
// desk, file and colour, the states (a tick unticks), and sub-to-dos.
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const T = (id, title, o = {}) => ({ id, deskId: 'essays', title, notes: '', status: 'inactive', done: false, fileId: null, checklist: [], createdAt: 1, ...o });
const todos = [
  T('a', 'Rewrite the opening 45m', { status: 'active', fileId: 'slow', fileType: 'document', checklist: [{ id: 's1', title: 'Cut the first paragraph', status: 'complete', done: true }, { id: 's2', title: 'Describe the wall', status: 'inactive' }] }),
  T('b', 'Reply to M. about the garden', { status: 'primed', fileId: 'letters', fileType: 'document' }),
  T('c', 'Renew library card', { deskId: null }),
  T('d', 'Find the French for the Weil letter', { notes: 'The 1942 letter to **Bousquet**.', checklist: [{ id: 's3', title: 'Ask the archive', status: 'inactive' }] }),
  T('e', 'Type up index cards', { color: 'yellow' }),
  T('f', 'Send chapter two', { deskId: 'thesis' }),
  T('g', 'Order paper', { status: 'complete', done: true, doneAt: 5 }),
];

async function run(appearance) {
  const page = await openApp({ height: 960, settings: { todos, appearance } });
  const store = (id) => page.evaluate((id) => window.__ennousState__.settings.todos.find((t) => t.id === id), id);
  const row = (id) => page.locator(`.todo-item[data-id="${id}"]`);
  await page.evaluate(async () => (await import('/src/todo/todo-panel.js')).openTodoPanel(window.__ennousState__));
  await page.waitForTimeout(400);

  assert.deepEqual(await page.$$eval('.todo-group-name', (e) => e.map((x) => x.textContent)), ['Up next', 'Unassigned', 'Essays', 'Thesis']);
  assert.equal(await page.isVisible('.todo-composer-body'), false, 'the composer is one line');

  // An open to-do.
  await row('d').locator('.todo-title').click();
  await page.waitForTimeout(100);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/todo-${appearance}.png` });
  await row('d').locator('[data-color-key="green"]').click();
  assert.equal((await store('d')).color, 'green');
  assert.equal(await row('d').locator('[data-color-key="green"]').getAttribute('aria-pressed'), 'true');
  await row('d').locator('.todo-sub-new').fill('Check Gallimard');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Then the library');
  await row('d').locator('.todo-title').click(); // typed, not entered: kept
  assert.deepEqual((await store('d')).checklist.map((s) => s.title), ['Ask the archive', 'Check Gallimard', 'Then the library']);

  // Its file: found by name, then let go of; and its desk.
  await row('d').locator('.todo-file-pick').click();
  await page.keyboard.type('lett');
  assert.equal(await page.locator('.todo-file-picker .ui-list button').count(), 1);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/todo-pick-${appearance}.png` });
  await page.keyboard.press('Enter');
  assert.equal((await store('d')).fileId, 'letters');
  await row('d').locator('.todo-desk-select').selectOption('thesis');
  assert.deepEqual([(await store('d')).deskId, (await store('d')).fileId], ['thesis', null]);
  assert.ok(await row('d').evaluate((e) => e.classList.contains('open') && !!e.closest('[data-desk-id="thesis"]')));
  await row('d').locator('.todo-file-pick').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.todo-file-picker').count(), 0);
  assert.equal(await page.locator('.todo-panel').count(), 1, 'Escape closes the picker, not the panel');

  // Ticks: forward, back with ⌘, and a completed one unticks.
  await row('c').locator('.todo-status').first().click();
  assert.equal((await store('c')).status, 'primed');
  await row('c').locator('.todo-status').first().click({ modifiers: ['Meta'] });
  assert.equal((await store('c')).status, 'inactive');
  await page.waitForTimeout(700);
  await page.click('.todo-completed-toggle');
  await row('g').locator('.todo-status').first().hover();
  assert.match(await row('g').locator('.todo-status').first().getAttribute('aria-label'), /untick/);
  await row('g').locator('.todo-status').first().click();
  assert.deepEqual([(await store('g')).status, (await store('g')).done, (await store('g')).doneAt], ['inactive', false, null]);

  // A new one.
  await page.click('.todo-composer-title');
  assert.equal(await page.isVisible('.todo-composer-body'), true);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/todo-new-${appearance}.png` });
  await page.keyboard.type('Buy ink');
  await page.selectOption('#todo-composer-desk', '');
  await page.click('[data-composer="add"]');
  const made = await page.evaluate(() => window.__ennousState__.settings.todos.find((t) => t.title === 'Buy ink'));
  assert.equal(made.deskId, null);
  assert.equal(await page.isVisible('.todo-composer-body'), false);
  assert.ok(await page.evaluate(() => document.activeElement.classList.contains('todo-composer-title')));

  await page.mouse.click(200, 700);
  await page.waitForSelector('.todo-panel', { state: 'detached' });
  assert.deepEqual(page.errors, []);
}
await Promise.all([run('light'), run('dark')]);
console.log('todo: ok');
await closeApp();
