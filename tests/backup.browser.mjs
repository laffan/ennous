// Backup App Data: the desktop asks where first; the iPad builds the zip
// and then the Files picker asks, so the page never sees a path to write to.
import assert from 'node:assert/strict';
import { openApp, closeApp } from './app-harness.mjs';

const IPAD = `Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15' });`;
const answers = (backup) => `window.__backup = ${JSON.stringify(backup)};
  window.__answer = (c) => {
    if (c === 'plugin:dialog|save') return '/Users/me/Backups/b.zip';
    if (c === 'backup_app_data') return window.__backup;
  };`;
const saved = (over = {}) => ({ path: '/Users/me/Backups/b.zip', bytes: 2048, file_count: 12, skipped: 0, ...over });
const open = async (init) => {
  const page = await openApp({ init });
  await page.evaluate(async () => { await (await import('/src/backup.js')).openBackupAppDataModal(window.__ennousState__); });
  return page;
};
const calls = (page, cmd) => page.evaluate((cmd) => window.__calls.filter((c) => c[0] === cmd).map((c) => c[1]), cmd);
const go = (page) => page.locator('.ui-modal [data-run="go"]');
const status = (page) => page.locator('.backup-state .ui-help');

// The desktop.
let page = await open(answers(saved()));
assert.equal(await go(page).textContent(), 'Choose location…');
await go(page).click();
await status(page).getByText('Saved').waitFor();
assert.equal(await status(page).textContent(), 'Saved 12 files (2.0 KB) to /Users/me/Backups/b.zip.');
let [args] = await calls(page, 'backup_app_data');
assert.equal(args.destination, '/Users/me/Backups/b.zip');
await page.close();

// The iPad: no save dialog, and no path handed over.
page = await open(IPAD + answers(null));
assert.equal(await go(page).textContent(), 'Back up…');
await go(page).click();
await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'backup_app_data'));
await page.waitForFunction(() => !document.querySelector('.ui-modal [data-run="go"]').disabled);
assert.ok(await page.locator('.backup-state').isHidden(), 'called off in Files: ready to go again');
assert.ok(await page.locator('.ui-dialog-error').isHidden());

await page.evaluate((r) => { window.__backup = r; }, saved({ path: '/private/var/mobile/Library/Mobile Documents/com~apple~CloudDocs/mine.zip', skipped: 1 }));
await go(page).click();
await status(page).getByText('Saved').waitFor();
assert.equal(await status(page).textContent(), "Saved 12 files (2.0 KB) as mine.zip. 1 couldn't be read and was left out.");
assert.equal((await calls(page, 'plugin:dialog|save')).length, 0);
[args] = await calls(page, 'backup_app_data');
assert.equal(args.destination, null);
assert.match(args.fileName, /^ennous-backup-\d{8}-\d{4}\.zip$/);
assert.deepEqual(page.errors, []);
console.log('backup ok');
await closeApp();
