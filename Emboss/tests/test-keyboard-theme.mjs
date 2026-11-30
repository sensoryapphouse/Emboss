// DOES THE MATHS KEYBOARD FOLLOW THE APP'S THEME? (from the Paige handover of 16 Nov 2026, taken with the Appearance setting: Paul, 18 Nov 2026)
//
// MathLive's virtual keyboard has a dark look of its own keyed to the COMPUTER's setting (@media (prefers-color-scheme: dark) .ML__keyboard), so
// with the computer dark and Settings > Appearance held on Light it stayed dark inside a light app - and, the other way round, a light one in a
// dark app. The page now sets MathLive's own `theme` attribute with the Appearance choice (settings.mjs applyTheme, and the pages' first-paint
// script), which beats that rule.
//
// This opens the keyboard in every combination of the computer's setting and the Appearance choice and measures the colour it is actually
// painted (.MLK__backdrop), against the page's own ground: dark with dark, light with light. Then it changes Appearance in Settings while the
// page is open, which is the other way the attribute gets set.
//
// Usage: node Emboss/scripts/serve.mjs 8258 &   then   node Emboss/tests/test-keyboard-theme.mjs [port]
import { launchBrowser, ENGINE_LABEL } from './lib/launch-browser.mjs';

const PORT = Number(process.argv[2] || process.env.PORT || 8166);
let pass = 0;
const failures = [];
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ✓ ok    ${name}`); }
  else { failures.push({ name, detail }); console.error(`  ✖ FAIL  ${name}${detail ? ': ' + JSON.stringify(detail).slice(0, 800) : ''}`); }
};
const lum = (css) => {
  const m = String(css).match(/[\d.]+/g).map(Number);
  const f = (v) => { const u = v / 255; return u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
};
const isDark = (css) => lum(css) < 0.2;

const browser = await launchBrowser();
const errors = [];
const open = async (page) => {
  const p = await page.evaluate(() => { const r = document.querySelector('#editor .math-embed').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(p.x, p.y);
  await page.waitForSelector('.math-kb-btn', { timeout: 10000 });
  await page.click('.math-kb-btn');
  await page.waitForFunction(() => window.mathVirtualKeyboard && window.mathVirtualKeyboard.visible && document.querySelector('.MLK__backdrop'), null, { timeout: 15000 });
  await page.waitForTimeout(600);
};
const measure = (page) => page.evaluate(() => ({
  page: getComputedStyle(document.body).backgroundColor,
  keyboard: getComputedStyle(document.querySelector('.MLK__backdrop')).backgroundColor,
  attr: document.documentElement.getAttribute('theme'),
}));
const boot = async (ctx, theme) => {
  await ctx.addInitScript((t) => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: false, mode: 'bana', grade: 'g2', uiLanguage: 'en', theme: t })); } catch {} }, theme);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://localhost:${PORT}/web/editor/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.importFile === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  return page;
};

try {
  for (const system of ['light', 'dark']) {
    for (const theme of ['system', 'light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: system, locale: 'en-US' });
      const page = await boot(ctx, theme);
      await open(page);
      const m = await measure(page);
      const wantDark = theme === 'system' ? system === 'dark' : theme === 'dark';
      ok(`computer ${system}, Appearance "${theme}": the page is ${wantDark ? 'dark' : 'light'} and so is the maths keyboard`,
        isDark(m.page) === wantDark && isDark(m.keyboard) === wantDark, m);
      await ctx.close();
    }
  }
  // Changed in Settings with the page open, not only at load
  {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark', locale: 'en-US' });
    const page = await boot(ctx, 'system');
    await page.click('#settingsBtn');
    await page.click('.tab-btn[data-tab="tab-display"]');
    await page.selectOption('#set-theme', 'light');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await open(page);
    const m = await measure(page);
    ok('computer dark, Appearance changed to Light in Settings: the keyboard is light with the page', !isDark(m.page) && !isDark(m.keyboard) && m.attr === 'light', m);
    await ctx.close();
  }
  // Quick Mode: the same setting, the same classes (Emboss's own addition)
  for (const [system, theme, wantDark] of [['light', 'dark', true], ['dark', 'light', false], ['dark', 'system', true]]) {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: system, locale: 'en-US' });
    await ctx.addInitScript((t) => { try { localStorage.setItem('emboss-settings', JSON.stringify({ simpleMode: true, mode: 'bana', grade: 'g2', uiLanguage: 'en', theme: t })); } catch {} }, theme);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://localhost:${PORT}/web/index.html`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    ok(`Quick Mode, computer ${system}, Appearance "${theme}": the page is ${wantDark ? 'dark' : 'light'}`, isDark(bg) === wantDark, bg);
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'light', locale: 'en-US' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://localhost:${PORT}/web/index.html`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.click('#settingsBtn');
    await page.click('.tab-btn[data-tab="tab-display"]');
    const first = await page.evaluate(() => document.querySelector('#tab-display select')?.id);
    await page.selectOption('#set-theme', 'dark');
    await page.waitForTimeout(300);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('emboss-settings')).theme);
    ok('Quick Mode: Appearance is the first field of Emboss on this computer; Dark turns the page dark at once and is saved for the editor too', first === 'set-theme' && isDark(bg) && saved === 'dark', { first, bg, saved });
    await ctx.close();
  }
  ok('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
console.log(`\n=== Maths keyboard theme [${ENGINE_LABEL}]: ${pass} passed, ${failures.length} failed ===`);
if (failures.length) process.exit(1);
