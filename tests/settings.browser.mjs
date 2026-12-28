// The settings window: every pane draws, and every control saves what it
// says it does. Same setup as startup.browser.mjs: npm run dev, then
// ENNOUS_PLAYWRIGHT_MODULE=… node tests/settings.browser.mjs
const { chromium } = await import(process.env.ENNOUS_PLAYWRIGHT_MODULE || 'playwright-core');
import assert from 'node:assert/strict';
const browser = await chromium.launch({executablePath: process.env.ENNOUS_CHROMIUM || '/usr/bin/chromium', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']});

async function open(settings, opts = {}) {
  const page = await browser.newPage({ viewport: { width: 760, height: 640 }, ...opts });
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('dialog', d => d.dismiss()); // nothing asks through the system's own
  await page.addInitScript((disk) => {
    window.saved = {};
    const snapshots = [{ deskId: 'a', file: '1.zip', name: 'Essays <b>', archivedAt: 1700000000, files: 3, bytes: 5000 }];
    window.calls = [];
    window.__TAURI_INTERNALS__ = { metadata:{currentWindow:{label:'settings'},currentWebview:{label:'settings'}}, transformCallback:()=>1, invoke: async (cmd, args) => {
      window.calls.push([cmd, args]);
      if (cmd === 'get_settings') return structuredClone(disk);
      if (cmd === 'patch_settings') { Object.assign(disk, args.patch); Object.assign(window.saved, args.patch); return structuredClone(disk); }
      if (cmd === 'list_grammar_rules') return ['RepeatedWords', 'NoOxfordComma', 'AnA'];
      if (cmd === 'desk_recovery_list') return snapshots;
      if (cmd === 'desk_recovery_delete') { snapshots.length = 0; return null; }
      if (cmd.startsWith('plugin:event|')) return 1;
      return null;
    } };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  }, settings);
  await page.goto('http://localhost:5173/settings.html');
  await page.waitForSelector('.settings-panel');
  return page;
}
const tab = (page, id) => page.click(`.settings-tab[data-tab="${id}"]`);
const saved = (page, key) => page.waitForTimeout(30).then(() => page.evaluate((k) => window.saved[k], key));

async function simpleControls() {
  const page = await open({ appearance: 'light', desks: [{ id: 'd1', name: 'A "desk"' }], dryStopwords: null });
  const panes = {
    general: { selects: { 'setting-visibility': ['visibility', 'both'], 'setting-desk-display-mode': ['deskDisplayMode', 'all'], 'setting-write-now-desk': ['writeNowDeskId', 'd1'] },
      switches: { 'setting-always-on-top': 'alwaysOnTop', 'setting-show-tooltips': 'showTooltips', 'setting-show-recent-files': 'showRecentFiles', 'setting-auto-clear-inbox': 'autoClearEmptyInbox' } },
    editor: { selects: { 'setting-typewriter-line-style': ['typewriterLineStyle', 'dashed'], 'setting-flow-connect-mode': ['flowConnectMode', 'horizontal'], 'setting-footnote-font-family': ['footnoteFontFamily', 'match'], 'setting-footnote-margin-side': ['footnoteMarginSide', 'split'] },
      switches: { 'setting-sticky-headers': 'stickyHeaders', 'setting-footnote-use-colors': 'footnoteUseColors' },
      sliders: { 'setting-typewriter-line-opacity': ['typewriterLineOpacity', 0.5, '50%'], 'setting-typewriter-line-thickness': ['typewriterLineThickness', 6, '6px'], 'setting-focus-mode-opacity': ['focusModeOpacity', 0.25, '25%'], 'setting-comment-opacity': ['commentOpacity', 1, '100%'], 'setting-zen-focus-font-size': ['zenFocusFontSize', 45, '45px'], 'setting-zen-focus-blur': ['zenFocusBlur', 2.5, '2.5×'], 'setting-notebook-font-size': ['notebookFontSize', 20, '20px'], 'setting-notebook-text-max-width': ['notebookTextMaxWidth', 500, '500px'], 'setting-footnote-font-size': ['footnoteFontSize', 75, '75%'] } },
    dry: { selects: { 'setting-dry-range': ['dryRange', 'document'] }, switches: { 'setting-dry-proper-nouns': 'dryIgnoreProperNouns', 'setting-dry-base-words': 'dryIncludeBaseWords' } },
    proofread: { switches: { 'setting-system-text-checks': 'systemTextChecks' } },
    privacy: { selects: { 'setting-privacy-mode': ['privacyMode', 'dummy'] } },
    zotero: { selects: { 'setting-zotero-link-app': ['zoteroLinkApp', 'zoteroHelper'] }, numbers: { 'zotero-snapshot-render-height': 'zoteroSnapshotRenderHeight', 'zotero-snapshot-display-height': 'zoteroSnapshotDisplayHeight', 'zotero-snapshot-quality': 'zoteroSnapshotQuality' } },
    debug: { switches: { 'setting-track-startup-timing': 'trackStartupTiming', 'setting-activity-log-enabled': 'activityLogEnabled', 'setting-debug-perf-hud': 'debugPerfHud' } },
  };
  let n = 0;
  for (const [id, { selects = {}, switches = {}, sliders = {}, numbers = {} }] of Object.entries(panes)) {
    await tab(page, id);
    for (const [el, [key, value]] of Object.entries(selects)) { await page.selectOption(`#${el}`, value); assert.equal(await saved(page, key), value, el); n++; }
    for (const [el, key] of Object.entries(switches)) {
      const was = await page.isChecked(`#${el}`);
      await page.click(`label[for="${el}"]`); // the whole label is a target
      assert.equal(await saved(page, key), !was, el); n++;
    }
    for (const [el, [key, value, text]] of Object.entries(sliders)) {
      await page.$eval(`#${el}`, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, value);
      assert.equal(await saved(page, key), value, el);
      const [out, fill, want] = await page.$eval(`#${el}`, (e) => [e.nextElementSibling.textContent, parseFloat(e.style.getPropertyValue('--p')), (e.value - e.min) / (e.max - e.min) * 100]);
      assert.equal(out, text, el); assert.ok(Math.abs(fill - want) < 0.2, `${el} fill`); n++;
    }
    for (const [el, key] of Object.entries(numbers)) { await page.fill(`#${el}`, '88'); await page.press(`#${el}`, 'Tab'); assert.equal(await saved(page, key), 88, el); n++; }
  }
  await tab(page, 'editor');
  await page.click('#setting-zen-focus-window [data-value="5"]');
  assert.equal(await saved(page, 'zenFocusWindow'), 5);
  assert.equal(await page.getAttribute('#setting-zen-focus-window [data-value="5"]', 'aria-pressed'), 'true');
  await tab(page, 'proofread');
  await page.click('#proofread-rule-RepeatedWords');
  assert.deepEqual(await saved(page, 'proofreadDisabledRules'), ['RepeatedWords']);
  assert.match(await page.textContent('.settings-panel'), /No Oxford comma/);
  await tab(page, 'privacy');
  await page.fill('#setting-dummy-text', 'Quarterly'); await page.waitForTimeout(600);
  assert.equal(await saved(page, 'dummyText'), 'Quarterly');
  assert.deepEqual(page.errors, []);
  return `${n + 3} controls`;
}

async function lists() {
  const page = await open({ appearance: 'dark', dryStopwords: null, shortcutBold: 'Mod+B', shortcutItalic: 'Mod+I' });
  // D.R.Y.: typing filters without losing the caret; one field adds too.
  await tab(page, 'dry');
  const all = await page.locator('#dry-words button').count();
  await page.click('#dry-word'); await page.keyboard.type('zebra');
  assert.equal(await page.inputValue('#dry-word'), 'zebra');
  assert.equal(await page.locator('#dry-words button').count(), 0);
  await page.keyboard.press('Enter');
  assert.ok((await saved(page, 'dryStopwords')).includes('zebra'));
  await page.click('#dry-words [data-word="zebra"]');
  assert.equal((await saved(page, 'dryStopwords')).length, all);
  await page.click('#dry-words [data-word="a"]'); await page.click('#dry-reset-btn');
  assert.equal((await saved(page, 'dryStopwords')).length, all);

  // Flags, from a settings file that has never stored any.
  await tab(page, 'flags');
  assert.deepEqual(await page.locator('.flag-name').evaluateAll((a) => a.map((e) => e.value)), ['Rewrite', 'Research']);
  await page.fill('.flag-name >> nth=0', 'fix me!'); await page.press('.flag-name >> nth=0', 'Tab');
  assert.deepEqual((await saved(page, 'customFlags')).map((f) => f.name), ['FIXME', 'RESEARCH']);
  assert.equal((await saved(page, 'flagColors')).FIXME, '#ff66aa');
  for (const name of ['todo', 'research', '']) {
    await page.fill('.flag-name >> nth=0', name); await page.press('.flag-name >> nth=0', 'Tab');
    assert.equal(await page.inputValue('.flag-name >> nth=0'), 'Fixme', `"${name}" is refused`);
  }
  await page.$eval('[data-flag-fixed=MISSING]', (e) => { e.value = '#123456'; e.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.equal((await saved(page, 'flagColors')).MISSING, '#123456');
  await page.click('#flag-add-btn');
  assert.equal(await page.evaluate(() => getSelection().toString()), 'Newflag', 'ready to be named');
  await page.click('.flag-delete >> nth=0');
  assert.deepEqual((await saved(page, 'customFlags')).map((f) => f.name), ['RESEARCH', 'NEWFLAG']);
  await page.click('#flag-reset-btn');
  assert.deepEqual((await saved(page, 'customFlags')).map((f) => f.name), ['REWRITE', 'RESEARCH']);

  // Sync: its sections (Desks is icloud-desks.browser.mjs's); a snapshot's
  // name is text.
  await tab(page, 'sync'); await page.click('#sync-subtabs [data-value=recovery]'); await page.waitForSelector('[data-snapshot]');
  assert.match(await page.textContent('[data-snapshot]'), /Essays <b> · 3 files · 5 KB/);
  await page.click('[data-recovery-action=restore]'); await page.waitForTimeout(80);
  assert.deepEqual(await page.evaluate(() => { const a = window.calls.find(c => c[0] === 'desk_recovery_restore')[1]; return [a.deskId, a.file]; }), ['a', '1.zip']);
  await page.click('[data-recovery-action=delete]'); await page.click('.ui-modal .primary.danger'); await page.waitForTimeout(80);
  assert.equal(await page.locator('[data-snapshot]').count(), 0);
  for (const id of ['desks', 'log', 'recovery']) {
    await page.click(`#sync-subtabs [data-value=${id}]`); await page.waitForTimeout(50);
    assert.equal(await page.getAttribute(`#sync-subtabs [data-value=${id}]`, 'aria-pressed'), 'true');
  }
  // Zotero: a download's bar shows only while there is something to say.
  await tab(page, 'zotero');
  const bar = '.settings-progress[data-zotero-job=references]';
  assert.equal(await page.isVisible(bar), false);
  await page.evaluate(() => dispatchEvent(new CustomEvent('ennous-zotero-progress', { detail: { kind: 'references', msg: 'Fetching', progress: 0.48 } })));
  assert.equal(await page.textContent(`${bar} [role=status]`), 'Fetching');
  assert.equal(await page.$eval(`${bar} i`, (e) => e.style.width), '48%');
  await page.evaluate(() => dispatchEvent(new CustomEvent('ennous-zotero-done', { detail: { kind: 'references' } })));
  assert.equal(await page.isVisible(bar), false);
  await tab(page, 'credits'); await page.waitForSelector('.credits-item');
  await page.fill('#credits-filter', 'ofl');
  assert.ok(await page.locator('.credits-item:visible').count() > 0);
  assert.deepEqual(page.errors, []);
  return 'lists';
}

async function shortcuts() {
  const page = await open({ appearance: 'light', shortcutBold: 'Mod+B', shortcutItalic: 'Mod+I' });
  await tab(page, 'shortcuts');
  await page.click('#shortcut-search-input'); await page.keyboard.type('blockq');
  assert.equal(await page.inputValue('#shortcut-search-input'), 'blockq', 'typing keeps the caret');
  assert.equal(await page.locator('.shortcut-record').count(), 1);
  await page.fill('#shortcut-search-input', '');
  // Far down the list: recording must not throw it back to the top.
  await page.locator('[data-shortcut-key=shortcutPdfPrevPage]').scrollIntoViewIfNeeded();
  const before = await page.$eval('.settings-content', (e) => e.scrollTop);
  await page.click('[data-shortcut-key=shortcutPdfPrevPage]');
  await page.keyboard.press('Control+Alt+J');
  assert.equal(await saved(page, 'shortcutPdfPrevPage'), 'Ctrl+Alt+J');
  assert.ok(Math.abs(await page.$eval('.settings-content', (e) => e.scrollTop) - before) < 5, 'keeps its place');
  // One recording at a time; Escape and leaving both abandon it.
  await page.click('[data-shortcut-key=shortcutPdfPrevPage]'); await page.click('[data-shortcut-key=shortcutPdfNextPage]');
  assert.equal(await page.locator('.recording').count(), 1);
  await page.keyboard.press('Escape'); assert.equal(await page.locator('.recording').count(), 0);
  assert.equal(await saved(page, 'shortcutPdfNextPage'), undefined);
  await page.click('[data-shortcut-key=shortcutPdfNextPage]'); await tab(page, 'dry');
  await page.click('#dry-word'); await page.keyboard.type('qq');
  assert.equal(await page.inputValue('#dry-word'), 'qq');
  assert.equal(await saved(page, 'shortcutPdfNextPage'), undefined);
  // A modifier tap moves to the action it is picked for, and General says so.
  await tab(page, 'shortcuts'); await page.selectOption('#triple-tap-courier', 'Alt*5');
  assert.equal((await saved(page, 'tripleTaps')).writeNow, '');
  await tab(page, 'general');
  assert.match(await page.textContent('.settings-panel'), /Run Write Now from the command palette for a fresh/);
  assert.deepEqual(page.errors, []);
  return 'shortcuts';
}

console.log('settings: ok —', (await Promise.all([simpleControls(), lists(), shortcuts()])).join(', '));
await browser.close();
