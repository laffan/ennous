// The app in a browser over a small made-up desk, for the *.browser.mjs
// tests of one surface. Needs `npm run dev`; ENNOUS_PLAYWRIGHT_MODULE and
// ENNOUS_CHROMIUM as in startup.browser.mjs.
const { chromium } = await import(process.env.ENNOUS_PLAYWRIGHT_MODULE || 'playwright-core');

export const DOC = `# On Slowness

It was a small room with a single window, and the window faced the wall.

==TODO: open with the scene==

## The argument

Attention is not a resource. We say *spend* and *pay* as though it were.

==RESEARCH: Weil, letter to Bousquet, 1942==

### What the tools want

Every tool has a tempo. %%check the pencil claim%%

## Against the draft

The word draft promises a second version.

==MISSING: transition==

## Coda

${'The wall across from the window turned out to be painted.\n\n'.repeat(12)}`;

/** The bytes of a PDF of `n` pages, each with its number on it. */
export function pdf(n) {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${n}/Kids[${Array.from({ length: n }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  for (let i = 0; i < n; i++) {
    const text = `BT /F1 24 Tf 72 700 Td (Page ${i + 1} on slowness) Tj ET`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`, `<</Length ${text.length}>>stream\n${text}\nendstream`);
  }
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return p; });
  const xref = out.length;
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return [...Buffer.from(out, 'latin1')];
}

let browser;
export async function openApp({ width = 1300, height = 800, settings = {}, files = {}, tree, file = 'slow', init } = {}) {
  browser ??= await chromium.launch({ executablePath: process.env.ENNOUS_CHROMIUM || '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(({ bodies, tree, settings, file }) => {
    try { Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }); Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 0 }); } catch (_) {}
    const doc = (id, name, type = 'document') => ({ id: `node-${id}`, fileId: id, type, name, children: [] });
    const desk = (id, name, kids) => ({ id, type: 'desk', name, children: [
      { id: `__inbox__:${id}`, type: 'project', name: 'Inbox', children: kids },
      ...['images', 'archive', 'trash'].map((k) => ({ id: `__${k}__:${id}`, type: 'folder', name: k, children: [] })),
    ] });
    tree ??= [desk('essays', 'Essays', [doc('slow', 'On Slowness'), doc('letters', 'Letters'), doc('board', 'Structure board', 'notebook')]), desk('thesis', 'Thesis', [])];
    const disk = { appearance: 'light', activeDeskId: 'essays', desks: [{ id: 'essays', name: 'Essays' }, { id: 'thesis', name: 'Thesis' }], lastFileId: file, ...settings };
    window.__disk = disk;
    window.__bodies = bodies;
    window.__calls = [];
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
      transformCallback: () => 1, unregisterCallback() {}, convertFileSrc: (x) => x,
      invoke: async (cmd, args) => {
        window.__calls.push([cmd, args]);
        if (window.__answer) { const a = window.__answer(cmd, args); if (a !== undefined) return a; }
        if (cmd === 'get_settings') return structuredClone(disk);
        if (cmd === 'patch_settings') { Object.assign(disk, args.patch); return structuredClone(disk); }
        if (cmd === 'list_files') return Object.keys(bodies).map((id) => ({ id, name: id, content: null }));
        if (cmd === 'get_file_tree') return structuredClone(tree);
        if (cmd === 'load_file') return { id: args.id, name: args.id, content: bodies[args.id] ?? '', hash: 'h' };
        if (cmd === 'save_file_tree') return args.tree;
        if (cmd === 'file_availability') return { available: true, state: 'ready' };
        if (cmd === 'plugin:event|listen') return 1;
        if (/list|versions|backups|get_all|recent/i.test(cmd)) return [];
        return null;
      },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  }, { bodies: { slow: DOC, letters: '# Letters\n\nDear M.,\n\nThe garden is finished.', board: JSON.stringify({ version: 1, shapes: [], layers: [{ id: 'l1', name: 'Layer 1', visible: true, locked: false }], camera: { x: 0, y: 0, zoom: 1 } }), ...files }, tree, settings, file });
  if (init) await page.addInitScript(init);
  await page.goto('http://localhost:5173/');
  await page.waitForSelector(file ? '.cm-content:visible, canvas:visible' : '#app');
  await page.waitForTimeout(1200);
  return page;
}

/** The last line of a test: a closed browser can still hold node open. */
export const closeApp = async () => { await browser?.close(); process.exit(); };
