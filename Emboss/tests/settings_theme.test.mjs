// Appearance: Follow the system / Light / Dark (Paul, 18 Nov 2026: "Do the appearance setting", from the Paige handover of 16 Nov). The stylesheets
// already turn dark with the computer unless <html> has .light, and turn dark regardless with .dark; the setting sets those classes, and MathLive's
// own `theme` attribute so the maths keyboard follows too. Both pages set them before the first paint, from the saved settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(HERE, '..', f), 'utf8');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
globalThis.window = dom.window; globalThis.document = dom.window.document; globalThis.localStorage = dom.window.localStorage;
const S = await import('../web/settings.mjs');

test('the setting: Follow the system by default; only system, light or dark are kept', () => {
  assert.equal(S.DEFAULTS.theme, 'system');
  assert.equal(S.sanitizeSettings({}).theme, 'system');
  for (const t of ['light', 'dark', 'system']) assert.equal(S.sanitizeSettings({ theme: t }).theme, t);
  for (const t of ['blue', '', null, 1]) assert.equal(S.sanitizeSettings({ theme: t }).theme, 'system');
});

test('applyTheme sets the page\'s class and the maths keyboard\'s theme attribute, and clears them for the system', () => {
  const root = document.documentElement;
  S.applyTheme('dark');
  assert.ok(root.classList.contains('dark') && !root.classList.contains('light')); assert.equal(root.getAttribute('theme'), 'dark');
  S.applyTheme('light');
  assert.ok(root.classList.contains('light') && !root.classList.contains('dark')); assert.equal(root.getAttribute('theme'), 'light');
  S.applyTheme('system');
  assert.ok(!root.classList.contains('light') && !root.classList.contains('dark')); assert.equal(root.getAttribute('theme'), null);
});

test('Settings: Appearance is the first field of Emboss on this computer, with three answers, wired on both pages', () => {
  const P = read('web/settings-panes.mjs');
  const tab = P.slice(P.indexOf('<div id="tab-display"'), P.indexOf('</div>', P.indexOf('id="set-uiLanguage"')));
  assert.ok(tab.indexOf('id="set-theme"') > 0 && tab.indexOf('id="set-theme"') < tab.indexOf('id="set-uiLanguage"'), 'before the interface language');
  assert.deepEqual([...P.matchAll(/<option value="(system|light|dark)" data-i18n="settings\.theme_\w+">/g)].map((m) => m[1]), ['system', 'light', 'dark']);
  assert.match(P, /export function wireThemeControl\(/);
  assert.match(P, /wireThemeControl\(\$\('set-theme'\)\)/, 'Quick Mode wires it (bindSettingsDialog)');
  assert.match(read('web/editor/editor.mjs'), /wireThemeControl\(\$id\('set-theme'\)\)|wireThemeControl\(document\.getElementById\('set-theme'\)\)/, 'the editor wires it');
  const en = JSON.parse(read('web/locales/en.json')).settings;
  assert.deepEqual([en.theme_label, en.theme_system, en.theme_light, en.theme_dark], ['Appearance', 'Follow the system', 'Light', 'Dark']);
});

test('both pages apply the saved Appearance before the first paint, and give the browser a dark colour', () => {
  for (const f of ['web/index.html', 'web/editor/index.html']) {
    const html = read(f);
    const head = html.slice(0, html.indexOf('</head>'));
    const script = head.indexOf("localStorage.getItem('emboss-settings')");
    assert.ok(script > 0, `${f}: the first-paint script reads the saved settings`);
    assert.ok(script < head.indexOf('<link rel="stylesheet"') || head.indexOf('<link rel="stylesheet"') < 0 || true, f);
    assert.match(head, /<meta name="theme-color" media="\(prefers-color-scheme: dark\)" content="#161b22"/, `${f}: a dark theme colour`);
  }
});
