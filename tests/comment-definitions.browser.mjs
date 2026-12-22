// A Doc holding an imported comment's `[>id]: …` definition draws, wherever
// the definition sits, with the definition hidden until the caret is on it.
// Runs like startup.browser.mjs; ENNOUS_CHROMIUM / ENNOUS_URL override the
// browser and the dev server.
const { chromium } = await import(process.env.ENNOUS_PLAYWRIGHT_MODULE || 'playwright-core');
import assert from 'node:assert/strict';
const url = process.env.ENNOUS_URL || 'http://localhost:5173';
const browser = await chromium.launch({executablePath: process.env.ENNOUS_CHROMIUM || '/usr/bin/chromium', headless:true, args:['--no-sandbox','--disable-dev-shm-usage']});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && /RangeError|plugin crashed/i.test(m.text())) errors.push(m.text().slice(0, 200)); });
await page.route('**/harness', route => route.fulfill({contentType:'text/html',body:'<style>body{margin:0}#editor-container{height:800px}</style><div id="app"><div id="editor-container"></div></div>'}));
await page.goto(url + '/harness');
const def = '[>a1]: Jo: HIDDEN %%cmnt id=1%%';
const docs = {
  middle: `# D\n\nx {>w<a1} y\n\n${def}\n\nend`,
  atEnd: `# D\n\nx {>w<a1} y\n\n${def}`,
  continued: `# D\n\nx {>w<a1} y\n\n${def}\n  HIDDEN more\n[>b2]: HIDDEN too\n\nend`,
  underItsAnchor: `# D\n\nx {>w<a1}\n${def}\nend`,
  firstLine: `${def}\n\nx {>w<a1} y`,
  afterTable: `# D\n\n| a | b |\n|---|---|\n| 1 | 2 |\n${def}\n\nend`,
  beforeTable: `# D\n\n${def}\n\n| a | b |\n|---|---|\n| 1 | 2 |\n`,
  aroundSeparator: `# D\n\n${def}\n---ennous-separator---\n[>b2]: HIDDEN\n\nend`,
  afterTab: `# D\n\n---Tab---\n${def}\n\nend`,
};
const results = await page.evaluate(async ({ docs }) => {
  const { AppState } = await import('/src/state/state.js');
  const { createEditor } = await import('/src/editor/editor.js');
  const state = new AppState();
  const editor = createEditor(document.getElementById('editor-container'), state);
  state.setEditor(editor);
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const out = {};
  for (const [name, text] of Object.entries(docs)) {
    try {
      const view = editor.view;
      editor.setContent(text);
      const shown = () => view.contentDOM.textContent.includes('HIDDEN');
      const away = text.startsWith('[>') ? text.length : 0;
      view.dispatch({ selection: { anchor: away } }); await frame();
      const hidden = !shown();
      view.dispatch({ selection: { anchor: text.indexOf('HIDDEN') } }); await frame();
      const revealed = shown();
      view.dispatch({ changes: { from: text.indexOf('HIDDEN'), insert: 'q' } }); await frame();
      view.dispatch({ selection: { anchor: away } }); await frame();
      out[name] = { hidden, revealed, hiddenAgain: !shown(), intact: view.state.doc.toString() === text.replace('HIDDEN', 'qHIDDEN') };
    } catch (e) { out[name] = { threw: e.message }; }
  }
  return out;
}, { docs });
await browser.close();
for (const [name, r] of Object.entries(results)) {
  assert.deepEqual(r, { hidden: true, revealed: true, hiddenAgain: true, intact: true }, `${name}: ${JSON.stringify(r)}`);
}
assert.deepEqual(errors, []);
console.log('OK', Object.keys(results).join(', '));
