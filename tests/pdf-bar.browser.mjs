// The PDF viewer's bar: docked under the pages at every layout and width,
// its buttons lit for what is on, and the fold filter.
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const N = 6;
function pdf() {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${N}/Kids[${Array.from({ length: N }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  for (let i = 0; i < N; i++) {
    const text = `BT /F1 24 Tf 72 700 Td (Page ${i + 1} on slowness) Tj ET`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`, `<</Length ${text.length}>>stream\n${text}\nendstream`);
  }
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return p; });
  const xref = out.length;
  out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return [...Buffer.from(out, 'latin1')];
}

const node = (id, name, type) => ({ id: `node-${id}`, fileId: id, type, name, children: [] });
const tree = [{ id: 'essays', type: 'desk', name: 'Essays', children: [
  { id: '__inbox__:essays', type: 'project', name: 'Inbox', children: [node('slow', 'On Slowness', 'document'), node('paper', 'Paper', 'pdf')] },
  ...['images', 'archive', 'trash'].map((k) => ({ id: `__${k}__:essays`, type: 'folder', name: k, children: [] })),
] }];

const bytes = pdf();
for (const [width, appearance] of [[1300, 'light'], [560, 'dark']]) {
  const page = await openApp({ width, height: 800, tree, settings: { appearance }, init: `window.__answer = (c) => c === 'pdf_exists' ? true : c === 'load_pdf' ? new Uint8Array(${JSON.stringify(bytes)}) : undefined;` });
  await page.evaluate(() => window.__ennousState__.openPdf('paper'));
  await page.waitForSelector('.pdf-page-wrapper canvas', { timeout: 8000 });
  await page.waitForTimeout(400);

  const press = async (label) => { await page.$eval(`.pdf-zoom-toolbar [aria-label^="${label}"], .pdf-zoom-toolbar [title^="${label}"]`, (b) => b.click()); await page.waitForTimeout(250); };
  const on = () => page.$$eval('.pdf-zoom-toolbar [aria-pressed="true"]', (bs) => bs.map((b) => (b.title || b.dataset.tip).split(' — ')[0]));
  const check = async (what) => {
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const bar = r('.pdf-zoom-toolbar'), area = r('.pdf-scroll-area'), viewer = r('.pdf-viewer');
      const el = document.querySelector('.pdf-scroll-area');
      return { gap: bar.top - area.bottom, foot: viewer.bottom - bar.bottom, h: bar.height, page: r('.pdf-page-wrapper').height, view: el.clientHeight };
    });
    assert.ok(m.gap >= -0.5, `${what}: the bar covers ${-m.gap}px of the pages`);
    assert.ok(Math.abs(m.foot) < 1 && m.h <= 42, `${what}: docked, one row (${JSON.stringify(m)})`);
    // Continuous top to bottom fits the width; the others fit the height too.
    if (/horizontal|paged/.test(what)) assert.ok(m.page <= m.view + 1, `${what}: a page fits above the bar (${JSON.stringify(m)})`);
  };
  await press('Horizontal'); await check('horizontal');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/pdf-${width}.png` });
  await press('Vertical'); await press('Fit two pages'); await check('two pages');
  assert.deepEqual(await on(), ['Fit two pages', 'Vertical scroll', 'Continuous']);
  await press('Paged'); await check('paged');
  assert.ok((await on()).includes('Paged'));
  await press('Zoom in'); await check('zoomed');
  assert.match(await page.textContent('.pdf-zoom-label'), /%$/);
  await press('Thumbnail view');
  assert.ok((await on()).includes('Thumbnail view'));
  await press('Thumbnail view');
  await press('Folded view');
  assert.ok((await on()).includes('Folded view'));
  await press('Filter fold');
  assert.match(await page.textContent('.pdf-fold-filter'), /No annotations yet/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.pdf-fold-filter').count(), 0);
  assert.deepEqual(page.errors, []);
}
console.log('pdf bar: ok');
await closeApp();
