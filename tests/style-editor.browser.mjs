// The style editor: colours beside each other for light and dark, the
// preview following the one being edited, layers added from a menu, and
// the style's own actions.
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

const style = { id: 's1', name: 'Night desk', fontFamily: 'Georgia', lightThemeId: 'smoothy', darkThemeId: 'dracula', lightColors: {}, darkColors: {},
  cursorMode: 'block', cursorGlowDark: true, cursorGlowLight: false, lineIndicator: 'underline',
  postLayers: [{ id: 'v', type: 'vignette', enabled: true, blend: 'multiply', strength: 0.25, spread: 0.45, color: '#000000' }],
  backgroundLayers: [{ id: 'g', type: 'gradient', enabled: true, nodes: [{ x: 0.2, y: 0.3, color: '#7a6ff0' }, { x: 0.8, y: 0.6, color: '#f0a860' }] }] };

async function run(appearance, width = 1300, height = 860) {
  const page = await openApp({ width, height, settings: { appearance, styles: [structuredClone(style)], activeStyleId: 's1' } });
  const saved = () => page.evaluate(() => window.__ennousState__.settings.styles.find((s) => s.id === 's1'));
  const shot = (name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/style-${name}-${appearance}-${width}.png` });
  await page.evaluate(async () => (await import('/src/sidebar/style-editor-modal.js')).openStyleEditorModal(window.__ennousState__));
  await page.waitForTimeout(500);
  await shot('a');
  assert.equal(await page.inputValue('#style-name'), 'Night desk');
  assert.equal(await page.locator('.style-card[aria-current="true"]').getAttribute('data-id'), 's1');

  // Editing the other appearance's colour turns the preview to it.
  const other = appearance === 'light' ? 'dark' : 'light';
  const preview = () => page.$eval('.style-preview header [aria-pressed="true"]', (b) => b.dataset.value);
  assert.equal(await preview(), appearance);
  await page.$eval(`[data-appearance="${other}"] input[data-color-key="bg"]`, (i) => { i.value = '#123456'; i.dataset.alpha = '0.5'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  assert.equal(await preview(), other);
  assert.equal((await saved())[`${other}Colors`].bg, '#12345680');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#style-preview-pane')).backgroundColor.startsWith('rgba(18, 52, 86'), null, { timeout: 3000 });
  await page.$eval(`[data-appearance="${other}"] input[data-color-key="bg"]`, (i) => i.dispatchEvent(new Event('change', { bubbles: true })));

  // A theme: tried on under the pointer, put back, then chosen.
  await page.click('#style-theme-dark');
  await page.keyboard.press('ArrowDown');
  await shot('menu');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.ui-menu').count(), 0);
  assert.equal(await page.locator('.style-editor-modal').count(), 1, 'Escape closes the menu, not the editor');
  assert.equal((await saved()).darkThemeId, 'dracula');

  // Positive wording over the stored "suppress" flags.
  await page.click('#style-heading-sizes');
  assert.equal((await saved()).suppressHeaderSize, true);
  assert.equal(await page.locator('#style-header-scale').count(), 0);
  await page.click('#style-heading-sizes');

  // Layers: the amount on the row, the rest under it, a new one on top.
  const effects = page.locator('#style-effects');
  await effects.locator('[data-setting="strength"]').fill('0.6');
  assert.equal((await saved()).postLayers[0].strength, 0.6);
  await effects.locator('.style-layer-name').click();
  assert.ok(await effects.locator('[data-setting="spread"]').isVisible());
  await effects.locator('[data-layer-add]').click();
  await page.getByRole('menuitem', { name: 'Sepia' }).click();
  assert.deepEqual((await saved()).postLayers.map((l) => l.type), ['vignette', 'sepia']);
  assert.deepEqual(await effects.locator('.style-layer-name').allTextContents(), ['Sepia', 'Vignette']);
  const [from, to] = [await effects.locator('.style-layer-grip').first().boundingBox(), await effects.locator('.style-layer-grip').last().boundingBox()];
  if (width > 700) {
    await page.mouse.move(from.x + 5, from.y + 5);
    await page.mouse.down();
    await page.mouse.move(to.x + 5, to.y + to.height + 2, { steps: 6 });
    await page.mouse.up();
    assert.deepEqual((await saved()).postLayers.map((l) => l.type), ['sepia', 'vignette']);
  }
  await effects.locator('[data-layer-remove]').last().click();
  assert.equal((await saved()).postLayers.length, 1);
  const backs = page.locator('#style-backgrounds');
  await backs.locator('.style-layer-name').click();
  await shot('b');
  for (const kind of ['Caret', 'WebGL', 'Image']) {
    await backs.locator('[data-layer-add]').click();
    await page.getByRole('menuitem', { name: kind }).click();
    await shot(kind);
  }
  assert.deepEqual((await saved()).backgroundLayers.map((l) => l.type), ['gradient', 'caret', 'webgl', 'image']);
  await page.click('#style-backgrounds-on');
  assert.equal((await saved()).backgroundLayersEnabled, false);

  // The style's menu.
  await page.click('#style-actions');
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  assert.equal(await page.inputValue('#style-name'), 'Night desk copy');
  await page.click('#style-actions');
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.locator('.tree-delete-modal').getByText('Delete', { exact: true }).click();
  assert.equal(await page.evaluate(() => window.__ennousState__.settings.styles.filter((s) => s.name.startsWith('Night desk')).length), 1);
  assert.equal(await page.textContent('.style-form-head h2'), 'Default');

  // A new one, saved with its first edit.
  const cards = await page.locator('.style-card').count();
  await page.click('[data-rail="new"]');
  await page.keyboard.type('Paper');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.style-card').count(), cards + 1);
  await page.mouse.click(3, 3);
  assert.equal(await page.locator('.style-editor-modal').count(), 0);
  assert.deepEqual(page.errors, []);
}
await Promise.all([run('light'), run('dark'), run('light', 393, 800)]);
console.log('style editor: ok');
await closeApp();
