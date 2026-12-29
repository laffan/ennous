// Items sent from Ennous Jot: which desks are offered to it, and what is
// done with one that arrived. Needs `npm run dev`; the environment is
// app-harness.mjs's. node tests/handoff.browser.mjs
import assert from 'node:assert/strict';
import { openApp, closeApp } from './app-harness.mjs';

const CLOUD = '/Users/someone/Library/Mobile Documents/iCloud~io~natelaffan~ennouswriter/Documents/Thesis';
const start = (arrived) => openApp({
  init: `(() => {
    window.__roots = { thesis: ${JSON.stringify(CLOUD)} };
    window.__arrived = ${JSON.stringify(arrived)};
    window.__answer = (c) => {
      if (c === 'desk_list_roots') return { ...window.__roots };
      if (c === 'icloud_status') return { state: 'ready' };
      if (c === 'icloud_follow_moved_desks' || c === 'icloud_desks_waiting') return [];
      if (c === 'desk_reconcile') return { added: 1, removed: 0, renamed: 0, reload: true };
      if (c === 'handoff_look') return window.__arrived.splice(0);
      if (c === 'plugin:event|listen') return 1;
    };
  })();`,
});
const calls = (page, cmd) => page.evaluate((cmd) => window.__calls.filter((c) => c[0] === cmd).map((c) => c[1]), cmd);

let page = await start([{ deskId: 'essays', title: 'A plan', kind: 'doc' }]);
await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'handoff_look'));
const [look] = await calls(page, 'handoff_look');
assert.deepEqual(look.desks.map((d) => d.id), ['essays', 'thesis']);
assert.deepEqual(look.offered, [{ id: 'essays', name: 'Essays' }], 'a desk in iCloud is one Jot writes to itself');
assert.equal(look.active, 'essays');
await page.getByText('“A plan” arrived from Jot, in Essays').waitFor();
assert.ok((await calls(page, 'desk_reconcile')).some((a) => a.deskId === 'essays'));
await page.evaluate(() => window.dispatchEvent(new Event('focus')));
await page.waitForFunction(() => window.__calls.filter((c) => c[0] === 'handoff_look').length > 1);
assert.deepEqual(page.errors, []);
await page.close();

page = await start([]);
await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'handoff_look'));
await page.waitForTimeout(300);
assert.equal(await page.getByText('from Jot').count(), 0);
await closeApp();
console.log('handoff: ok');
