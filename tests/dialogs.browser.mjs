// Dialogs: what Return, Escape, ⌘-letters and the dimmed page do, that
// nothing typed reaches the document behind, and the ones with settings.
import assert from 'node:assert/strict';
import { openApp, closeApp } from './app-harness.mjs';

const SHOT = process.env.SHOT;
const DARK = !!process.env.DARK;
const PHONE = !!process.env.PHONE;
const page = await openApp({
  ...(PHONE ? { width: 393, height: 780 } : {}),
  settings: DARK ? { appearance: 'dark' } : {},
});
const shot = async (name) => { if (SHOT) { await page.waitForTimeout(150); await page.screenshot({ path: `${SHOT}/dialog-${name}${DARK ? '-dark' : ''}${PHONE ? '-phone' : ''}.png` }); } };
const call = (path, name, ...args) => page.evaluate(async ([path, name, args]) => {
  const m = await import(path);
  window.__got = 'none';
  const at = args.indexOf('$state');
  if (at >= 0) args[at] = window.__ennousState__;
  for (const o of args) if (o && typeof o === 'object' && o !== window.__ennousState__) for (const k of ['onConfirm', 'onCancel', 'onPick']) if (o[k]) o[k] = (v) => { window.__got = [k, v ?? null]; };
  Promise.resolve(m[name](...args)).then((v) => { if (v !== undefined && typeof v !== 'object') window.__got = v; });
}, [path, name, args]);
const ask = (options) => call('/src/ui/dialog.js', 'askConfirm', options);
const got = () => page.evaluate(() => window.__got);
const up = () => page.locator('.ui-modal').count();
const text = () => page.evaluate(() => window.__ennousState__.editor.getContent());

await page.locator('.cm-content:visible').first().click();
const before = await text();

// A main button that can be undone takes Return.
await ask({ title: 'Duplicate document “On Slowness”?', message: 'A copy is made next to the original.', confirmLabel: 'Duplicate' });
await page.keyboard.type('nothing of this');
await page.keyboard.press('Enter');
assert.equal(await got(), true);
assert.equal(await up(), 0);
assert.equal(await text(), before, 'typing under a dialog stays out of the document');

// One that destroys doesn't, and is red; its letter works.
await ask({ title: 'Delete “Letters”?', message: 'It moves to the Trash and can be restored from there.', confirmLabel: 'Delete' });
assert.ok(await page.locator('.ui-modal .primary.danger').count());
await page.keyboard.press('Enter');
assert.equal(await up(), 1);
await page.keyboard.down('Meta');
assert.equal((await page.locator('.ui-key-hint').allTextContents()).join(' '), 'esc ⌘D');
await shot('confirm');
await page.keyboard.press('d');
await page.keyboard.up('Meta');
assert.equal(await got(), true);
assert.equal(await page.locator('.ui-key-hint').count(), 0);

// Escape and the dimmed page cancel; a press that only ends there doesn't.
for (const way of ['escape', 'press']) {
  await ask({ title: 'Convert?', confirmLabel: 'Convert' });
  if (way === 'escape') await page.keyboard.press('Escape');
  else {
    const box = await page.locator('.ui-dialog').boundingBox();
    await page.mouse.move(box.x + 30, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(8, 8);
    await page.mouse.up();
    assert.equal(await up(), 1);
    await page.mouse.click(8, 8);
  }
  assert.equal(await got(), false, way);
  assert.equal(await up(), 0);
}

// A notice, over whatever is open.
await call('/src/ui/dialog.js', 'showNotice', "Couldn't move the desk's folder", 'Permission denied (os error 13)\n\nThe desk is still in its old folder.');
await shot('notice');
await page.keyboard.press('Escape');
assert.equal(await up(), 0);

// A name: trimmed, never empty.
const prompt = { title: 'New notebook', label: 'Name', placeholder: 'New Notebook', initialValue: 'New Notebook', confirmLabel: 'Create', onConfirm: true, onCancel: true };
await call('/src/ui/dialog.js', 'showPromptModal', prompt);
await shot('name');
await page.keyboard.type('   ');
assert.ok(await page.locator('.ui-modal .primary').isDisabled());
await page.keyboard.press('Enter');
assert.equal(await up(), 1);
await page.keyboard.type('Board “2” ');
await page.keyboard.press('Enter');
assert.deepEqual(await got(), ['onConfirm', 'Board “2”']);

// Where it goes.
await call('/src/sidebar/files-panel-shared.js', 'showCreateWithParentModal', { title: 'New project', placeholder: 'New Project', initialValue: 'New Project', parentFolders: [{ id: 'f1', name: 'Drafts & <notes>', depth: 0 }], onConfirm: true });
await page.selectOption('#ui-dialog-parent', 'f1');
await shot('location');
await page.keyboard.press('Escape');

// A choice. Options whose labels start alike take the next free letter.
await call('/src/ui/dialog.js', 'showChoiceModal', { title: 'Convert “Essays”', message: 'Everything in it comes along, whichever you pick.', onPick: true, onCancel: true, options: [
  { id: 'folder', label: 'Make it a folder', line: 'It loses its joined view, order and numbering.' },
  { id: 'desk', label: 'Make it a desk', line: 'The project is kept in the Archive.' }] });
assert.equal(await page.locator('.ui-choice svg').count(), 2, 'every option has its chevron');
assert.deepEqual(await page.locator('.ui-dialog-foot button').allTextContents(), ['Cancel'], 'Cancel is the only button');
await page.keyboard.down('Meta');
assert.deepEqual(await page.locator('.ui-key-hint').allTextContents(), ['⌘M', '⌘A', 'esc']);
await shot('choice');
await page.keyboard.press('a');
await page.keyboard.up('Meta');
assert.deepEqual(await got(), ['onPick', 'desk']);

// Arrow keys move between options and Return takes one.
await call('/src/ui/dialog.js', 'showChoiceModal', { title: '“Notes” is gone from the desk folder', cancelLabel: 'Decide later', onPick: true, onCancel: true, options: [
  { id: 'new', label: 'Save as a new document', line: 'Same place, same name.' },
  { id: 'drop', label: 'Let it go', line: 'Nothing is written.' }] });
assert.deepEqual(await page.locator('.ui-dialog-foot button').allTextContents(), ['Decide later']);
await page.keyboard.press('ArrowDown');
await page.keyboard.press('Enter');
assert.deepEqual(await got(), ['onPick', 'drop']);
assert.equal(await up(), 0);

// One that can't be undone asks again on a red button; Cancel there comes back.
await call('/src/ui/dialog.js', 'showChoiceModal', { title: 'Make “Channels” internal', onPick: true, onCancel: true, options: [
  { id: 'copy', label: 'Copy into Ennous', facts: [{ name: 'The folder', value: 'Stays as it is' }, { name: 'Other devices', value: 'Keep using it' }] },
  { id: 'move', label: 'Move into Ennous', facts: [{ name: 'The folder', value: 'No longer a desk', danger: true }, { name: 'Other devices', value: 'Lose the desk', danger: true }],
    confirm: { title: 'Move “Channels” into Ennous?', message: "The folder stops being a desk, on this device and every other. This can't be undone." } }] });
assert.equal(await page.locator('.ui-choice-facts .is-danger').count(), 2);
await shot('choice-facts');
await page.locator('.ui-choice').nth(1).click();
assert.equal(await up(), 2);
assert.equal(await page.locator('.ui-modal .primary.danger').textContent(), 'Move into Ennous');
await shot('choice-confirm');
await page.keyboard.press('Escape');
assert.equal(await up(), 1);
assert.equal(await got(), 'none', 'cancelling the confirmation takes nothing');
await page.locator('.ui-choice').nth(1).click();
await page.locator('.ui-modal .primary.danger').click();
assert.deepEqual(await got(), ['onPick', 'move']);
assert.equal(await up(), 0);

// A new desk, with its icon picked in a dialog over it. (What else it asks:
// new-desk.browser.mjs.)
await page.evaluate(() => { window.__answer = (cmd) => (cmd === 'desk_backup_default_folder' ? '/Users/someone/Documents/Ennous Backups' : undefined); });
await call('/src/sidebar/new-desk-flow.js', 'startNewDeskFlow', '$state');
await page.locator('.new-desk-icon + button').click();
await page.waitForSelector('.icon-picker');
await page.keyboard.type('pen');
await shot('icon');
await page.keyboard.press('Enter');
assert.equal(await up(), 1);
assert.ok(await page.locator('.new-desk-icon-glyph').count(), 'the icon picked is shown');
await shot('new-desk');
await page.keyboard.press('Escape');
assert.equal(await up(), 0);

// A word limit can't be under the count, and can be taken away.
await call('/src/ui/word-limit-modal.js', 'openWordLimitModal', '$state');
await page.keyboard.type('a5');
assert.equal(await page.inputValue('#word-limit-input'), '5');
assert.ok(await page.locator('.ui-modal .primary').isDisabled());
await shot('word-limit-low');
await page.fill('#word-limit-input', '1200');
await page.keyboard.press('Enter');
await call('/src/ui/word-limit-modal.js', 'openWordLimitModal', '$state');
assert.equal(await page.inputValue('#word-limit-input'), '1200');
await shot('word-limit');
await page.getByText('Remove limit').click();
assert.equal(await page.evaluate(async () => (await import('/src/editor/word-limit-store.js')).currentWordLimit(window.__ennousState__)), null);

// Campfire and Edge Lights preview on the page and put it back.
await call('/src/campfire/campfire-modal.js', 'openCampfireModal', '$state');
await page.locator('#cf-range').press('ArrowRight');
await shot('campfire');
await page.keyboard.press('Escape');
await call('/src/edge-lights/edge-lights-modal.js', 'openEdgeLightsModal', '$state');
await page.locator('[data-palette="custom"]').click();
await page.locator('.el-custom-row [data-step="1"]').click();
await page.getByText('Save preset').click();
await page.keyboard.type('Evening');
await page.keyboard.press('Enter');
assert.equal(await up(), 1, "Return in the preset's name is the name's");
assert.ok(await page.locator('.el-rail-row.current').getByText('Evening').count());
await shot('edge-lights');
await page.keyboard.press('Escape');
assert.equal(await up(), 0);

assert.equal(await text(), before);
assert.deepEqual(page.errors, []);
console.log('dialogs: ok');
await closeApp();
