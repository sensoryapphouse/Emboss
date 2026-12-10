// Cleanup batch item 5 (fable-review-11nov.md, R30 follow-up): the Insert menu's Equation item (#btnMath, role="menuitem") carried aria-pressed, which a menu item
// may not have (axe aria-allowed-attr). Inserting an equation is an action, not a switch, so the item has no pressed state for a screen reader; the
// "the caret is in an equation" highlight is kept as a visual state (data-in-math="true"). An axe scan (WCAG 2 A/AA) of the open Insert menu, with the
// Graphic submenu open, in light and dark, finds nothing.
//
// Usage: node Emboss/scripts/serve.mjs 8175 &   then   [EMBOSS_ENGINE=chrome|webkit|firefox] node Emboss/tests/test-insert-menu-axe.mjs [port]
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv[2] || process.env.PORT || 8137);
const AXE = fileURLToPath(new URL('./vendor/axe-core/axe.min.js', import.meta.url));
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 600) : ''}`); }
};
const browser = await launchBrowser();
try {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: scheme });
    await ctx.addInitScript(() => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', graphics: true, transcriberTools: true })); } catch {} });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://localhost:${PORT}/web/editor/index.html?tools=1`, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.modelToLexical === 'function', null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    console.log(`=== ${ENGINE_LABEL}, ${scheme} ===`);
    ok(`[${scheme}] the Equation item has role menuitem and no aria-pressed`, await page.evaluate(() => { const b = document.getElementById('btnMath'); return b.getAttribute('role') === 'menuitem' && !b.hasAttribute('aria-pressed'); }));
    await page.evaluate(async () => { window.markDocumentClean(); window.modelToLexical({ blocks: [{ type: 'para', text: 'x' }] }); await window.render(); });
    await page.waitForTimeout(400);
    // put the caret in an equation: the visual state is data-in-math, still no aria-pressed
    await page.click('#editor p');
    await page.click('#btnInsertMenu'); await page.click('#btnMath');
    await page.waitForSelector('#editor math-field', { timeout: 10000 });
    await page.waitForTimeout(600);
    await page.evaluate(() => document.querySelector('#editor math-field').focus());
    await page.waitForTimeout(300);
    ok(`[${scheme}] with the caret in an equation the item is marked data-in-math, and still has no aria-pressed`, await page.evaluate(() => { const b = document.getElementById('btnMath'); return b.getAttribute('data-in-math') === 'true' && !b.hasAttribute('aria-pressed'); }));
    await page.click('#editor p');
    await page.waitForTimeout(300);
    ok(`[${scheme}] and data-in-math is off again outside an equation`, await page.evaluate(() => document.getElementById('btnMath').getAttribute('data-in-math') !== 'true'));
    await page.click('#btnInsertMenu'); await page.click('#btnGraphicMenu');
    if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.addScriptTag({ path: AXE });
    const v = await page.evaluate(() => window.axe.run(document.getElementById('insertDropdown'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'best-practice'] }, rules: { region: { enabled: false } } }).then((r) => r.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join('; ')}`)));
    ok(`[${scheme}] axe: nothing to fix in the open Insert menu (with the Graphic submenu)`, v.length === 0, v);
    ok(`[${scheme}] no page error`, errors.length === 0, errors);
    await ctx.close();
  }
} finally { await browser.close(); }
console.log(`\n=== insert-menu-axe [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) { console.error('Failures:', failures.map((f) => f.name)); process.exit(1); }
