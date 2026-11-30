// ---- The graphic card (tactile graphic) mounted into a GraphicNode's DOM, and the graphic tools around it ----
// What the decorator listener builds for a graphic: the title bar (Size, Textures, Braille labels, + Label, Edit drawing / Make an editable copy, Delete), the sanitised preview (or the library's pins), the export line, the library panel, the description. R5, R21a, R27.
// Step 21 (R33, docs/editor-split-plan.md section 25; Paul's decision D-R7, 28/29 Nov 2026) moved the card out of editor.mjs: mountGraphicCard(key, val, el), the whole of the old `typeof val === 'object' && val.svg` branch.
// Step 24 (R33, docs/editor-split-plan.md section 28; D-R7, 30 Nov 2026) moved the graphic code that had stayed behind into this module too, so that `pendingGraphicFocus` has ONE owner (the card reads and clears it;
// libraryGraphicPanel sets it) and the card is no longer handed a getter and a setter for it. Moved here, unchanged apart from indentation and the changes named below:
//   the SVG sanitiser (SVG_CSS_PROPS, svgScopeSeq, svgDeclOk, svgValueOk, svgCleanStyleAttr, svgScopeSelectors, svgScopeCss, sanitizeSvgMarkup: module level, private; the card's preview uses it);
//   inside createGraphicCard: pendingGraphicFocus, libraryCardsTarget and refreshLibraryCardsIfTargetChanged, graphicWrapLabel, translateDiagramText, graphicsTarget, graphPlotOptions, plotAndInsertGraph, libraryGraphicPanel,
//   insertGraphicDiagram, tactileDrawHost (the drawing tool's host), openLibraryCopy, openTactileDrawing.
// editor.mjs keeps editor.registerDecoratorListener(...) at its old line and calls mountGraphicCard from the branch for this kind of decorator. It also keeps, at their old lines, every `window.*` hook assignment
// (window.insertGraphicDiagram, openLibraryCopy, openTactileDrawing, plotAndInsertGraph), the `installTactileDrawEntries` call and openGraphicDialog (the library dialog), which use what this factory returns.
// What editor.mjs hands in:
//   editor, announce, tOr                          the Lexical editor, the screen-reader announcer, the label helper
//   askText                                        the one-line text dialog (made later in the file: a wrapper)
//   ding                                           the chime (a hoisted function declaration in editor.mjs, handed in directly)
//   getActiveTable                                 the braille table in use (a const from createRender, made later in the file: a wrapper); only called when a label is translated
//   $isGraphicNode, $removeProtectedDecorator, keepKeysInText     node helpers that stay in editor.mjs
//   getLastKeys, linkByBlock                        from block-linking.mjs (made later in the file: wrappers); only called from the card's click handler
// It returns mountGraphicCard plus what editor.mjs and other modules call: refreshLibraryCardsIfTargetChanged (handed to createRender), graphicWrapLabel (applyGraphicsSwitch), graphicsTarget and graphPlotOptions and
// plotAndInsertGraph (the Graph dialog), insertGraphicDiagram, openLibraryCopy and openTactileDrawing (the window hooks, the slash command table, openGraphicDialog). translateDiagramText, libraryGraphicPanel and tactileDrawHost are private.
// Changed beyond indentation: `export`/`return`; the step 21 setPendingGraphicFocus(x) / getPendingGraphicFocus() are `pendingGraphicFocus = x` / `pendingGraphicFocus` again (as before step 21); the window hooks, the
// installTactileDrawEntries call and the libraryGraphicPanel / openLibraryCopy / openTactileDrawing / translateDiagramText / sanitizeSvgMarkup / graphicWrapLabel arguments are no longer handed in. Imports added for the moved code.

import { $getNodeByKey, $getRoot, $getSelection, $isRangeSelection, $insertNodeToNearestRoot } from '/web/editor/vendor-lexical.mjs';
import { settings } from '/web/editor/editor-state.mjs';
import { $createGraphicNode } from '/web/editor/editor-nodes.mjs';
import { iconEl } from '/web/icons.mjs';
import { t } from '/web/i18n.mjs';
import { graphicsOn } from '/web/settings.mjs';
import { graphicsTargetOf, getDevice } from '/format/devices.mjs';
import { applyGraphicOptions, createLeadLineSvg, transpileTactileSvgForDevice, defaultBrailleTranslator } from '/format/tactile-svg.mjs';
import { displayProfileOf, paperProfileOf, DISPLAY_PINS, pinsPreviewSvg, libraryCopyNotice, readLibraryGraphic, isLibraryGraphic, setLibraryFrame, libraryCopySvg, withLibraryCopyNotice } from '/format/tactile-library.mjs';
import { loadLibraryRecord, loadLibraryPaper } from '/web/tactile-library-store.mjs';
import { plotTactileFunction } from '/format/math-plotter.mjs';
import * as louis from '/engine/louis-browser.mjs';
import { brfToUnicodeBraille } from '/engine/brf-ascii.mjs';
import { makeTranslators } from '/web/braille-table.mjs';
import { recordProblem } from '/web/problem-report.mjs';


// Untrusted SVG (imported .html/.epub/.svg, or handed over from Quick Mode) is rendered
// with innerHTML for the graphic preview and written into the HTML export. Strip every
// vector for script: <script>, <foreignObject> (arbitrary HTML), on* handlers, and any
// href that is not a same-document fragment (javascript:, data:, remote). Returns the
// serialised <svg> or '' when the markup is not an SVG at all.
//
// S1 audit #23 (15 Oct 2026, Paul's decision F2): the SVG is put inline, so a <style> in it was a stylesheet for the WHOLE page
// (`body{--x:1}`, `*{display:none}`), and a url() in a rule, a style attribute or a presentation attribute was a request the
// graphic could make. Now:
//  - every rule of an embedded <style> is scoped to this graphic (its root carries a unique data-gscope), so it can colour the
//    drawing and nothing else; at-rules (@import, @font-face, @media, @keyframes …) are dropped, a rule whose selector holds a backslash
//    or a brace is dropped, and only SVG painting/text properties (and --custom ones) survive, in <style> and in style="…";
//  - a url() anywhere (rule, style attribute, presentation attribute such as fill/filter/mask) may name only a fragment of the
//    same document (url(#g)); a declaration or attribute with any other url(), or an image-set(), expression() or image(),
//    is removed;
//  - an animation that sets an href is removed.
const SVG_CSS_PROPS = new Set(['alignment-baseline', 'baseline-shift', 'clip', 'clip-path', 'clip-rule', 'color', 'color-interpolation', 'color-interpolation-filters', 'color-rendering', 'direction', 'display', 'dominant-baseline', 'fill', 'fill-opacity', 'fill-rule', 'filter', 'flood-color', 'flood-opacity', 'font', 'font-family', 'font-kerning', 'font-size', 'font-size-adjust', 'font-stretch', 'font-style', 'font-variant', 'font-weight', 'image-rendering', 'isolation', 'letter-spacing', 'lighting-color', 'marker', 'marker-end', 'marker-mid', 'marker-start', 'mask', 'mix-blend-mode', 'opacity', 'paint-order', 'shape-rendering', 'stop-color', 'stop-opacity', 'stroke', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity', 'stroke-width', 'text-anchor', 'text-decoration', 'text-rendering', 'transform', 'transform-box', 'transform-origin', 'unicode-bidi', 'vector-effect', 'visibility', 'white-space', 'word-spacing', 'writing-mode']);
let svgScopeSeq = 0;
// One CSS declaration is kept when its property is allowed and every url() in its value is a bare same-document fragment.
function svgDeclOk(prop, value) {
  prop = prop.trim().toLowerCase();
  if (!(SVG_CSS_PROPS.has(prop) || /^--[\w-]+$/.test(prop))) return false;
  return svgValueOk(value);
}
function svgValueOk(value) {
  const v = String(value);
  if (/[\\]|expression\s*\(|image-set\s*\(|image\s*\(|-moz-binding|behavior\s*:|javascript:|@import|<|>/i.test(v)) return false;
  const re = /url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi;
  let m; let count = 0;
  while ((m = re.exec(v))) { count++; const arg = (m[1] ?? m[2] ?? m[3] ?? '').trim(); if (!/^#[\w.:-]+$/.test(arg)) return false; }
  if ((v.match(/url\s*\(/gi) || []).length !== count) return false;   // a url( the pattern could not read
  return true;
}
function svgCleanStyleAttr(text) {
  return String(text).split(';').map((d) => {
    const i = d.indexOf(':'); if (i < 0) return '';
    const prop = d.slice(0, i); const val = d.slice(i + 1);
    return svgDeclOk(prop, val) ? `${prop.trim()}:${val.trim()}` : '';
  }).filter(Boolean).join(';');
}
// The selectors of one rule, each turned into "descendant of this graphic"; `svg`/`:root` mean the graphic's own root.
function svgScopeSelectors(sel, scope) {
  const root = `svg[data-gscope="${scope}"]`;
  const out = [];
  for (let one of sel.split(',')) {
    one = one.trim();
    if (!one || /[\\{};@]|\/\*/.test(one)) return [];                    // an escape, brace or at-sign: not a selector we trust
    if (/^(?:html|body)\b/i.test(one)) continue;                        // cannot match inside the graphic
    if (/^:root\b/i.test(one)) { out.push(root + one.slice(5)); continue; }
    if (/^svg(?![\w-])/i.test(one)) { out.push(root + one.slice(3)); out.push(`${root} ${one}`); continue; }
    out.push(`${root} ${one}`);
  }
  return out;
}
function svgScopeCss(css, scope) {
  css = String(css).replace(/\/\*[\s\S]*?\*\//g, ' ');
  const out = [];
  let i = 0;
  while (i < css.length) {
    while (i < css.length && /\s/.test(css[i])) i++;
    if (i >= css.length) break;
    if (css[i] === '@') {                                               // an at-rule: skip it whole (to its ; or its balanced block)
      let depth = 0; let j = i;
      for (; j < css.length; j++) { const c = css[j]; if (c === '{') depth++; else if (c === '}') { depth--; if (depth <= 0) { j++; break; } } else if (c === ';' && depth === 0) { j++; break; } }
      i = j; continue;
    }
    const open = css.indexOf('{', i);
    if (open < 0) break;
    const close = css.indexOf('}', open);
    const selector = css.slice(i, open);
    const body = close < 0 ? css.slice(open + 1) : css.slice(open + 1, close);
    i = close < 0 ? css.length : close + 1;
    if (body.includes('{')) { continue; }                               // nested block (not valid here): drop it
    const sels = svgScopeSelectors(selector, scope);
    if (!sels.length) continue;
    const decls = svgCleanStyleAttr(body);
    if (decls) out.push(`${sels.join(', ')} { ${decls} }`);
  }
  return out.join('\n');
}
function sanitizeSvgMarkup(svg) {
  if (!svg || typeof svg !== 'string') return '';
  let doc;
  try { doc = new DOMParser().parseFromString(svg, 'image/svg+xml'); } catch { return ''; }
  const root = doc.documentElement;
  if (!root || root.nodeName === 'parsererror' || root.localName !== 'svg') return '';
  for (const el of Array.from(root.querySelectorAll('script, foreignObject, iframe, object, embed, link, meta'))) el.remove();
  for (const el of Array.from(root.querySelectorAll('set, animate'))) {
    if (/href/i.test(el.getAttribute('attributeName') || '')) el.remove();
  }
  const scope = `g${++svgScopeSeq}x${Math.random().toString(36).slice(2, 8)}`;
  root.setAttribute('data-gscope', scope);
  const walk = (el) => {
    for (const a of Array.from(el.attributes)) {
      const name = a.name.toLowerCase();
      const val = a.value.trim();
      if (name.startsWith('on')) { el.removeAttribute(a.name); continue; }
      if (name === 'data-gscope' && el !== root) { el.removeAttribute(a.name); continue; }
      if ((name === 'href' || name === 'xlink:href' || name.endsWith(':href')) && !val.startsWith('#')) { el.removeAttribute(a.name); continue; }
      if (/javascript:|data:text\/html/i.test(val)) { el.removeAttribute(a.name); continue; }
      if (name === 'style') { const c = svgCleanStyleAttr(val); if (c) el.setAttribute(a.name, c); else el.removeAttribute(a.name); continue; }
      if (/url\s*\(|image-set\s*\(|expression\s*\(/i.test(val) && !svgValueOk(val)) el.removeAttribute(a.name);
    }
    for (const c of Array.from(el.children)) walk(c);
  };
  walk(root);
  for (const st of Array.from(root.querySelectorAll('style'))) {
    const css = svgScopeCss(st.textContent || '', scope);
    if (css) { st.textContent = css; st.removeAttribute('media'); st.removeAttribute('type'); st.removeAttribute('src'); } else st.remove();
  }
  return new XMLSerializer().serializeToString(root);
}

export function createGraphicCard({ editor, announce, tOr, askText, ding, getActiveTable, $isGraphicNode, $removeProtectedDecorator, keepKeysInText,
  getLastKeys, linkByBlock }) {
  let pendingGraphicFocus = null;   // R21a: { key, cls } of the card tick box just changed, so the rebuilt card gives the keyboard back to it

  function mountGraphicCard(key, val, el) {
    if (el.querySelector('.graphic-preview-svg-wrap')) return;
    el.innerHTML = '';
    const bar = document.createElement('div');
    bar.className = 'graphic-context-bar';
    
    const titleSpan = document.createElement('strong');
    titleSpan.textContent = val.title || val.alt || 'Tactile Diagram';
    bar.appendChild(titleSpan);
    // R27 (Paul, 14 Nov 2026): a graphic from the tactile library carries its record (format/tactile-library.mjs). Its artwork is its maker's, so the
    // card offers no Textures, Braille labels, + Label or drawing tool; it shows the frames of its adaptation sequence and its teaching keys instead.
    const lib = readLibraryGraphic(val.svg);
    const libDisplay = lib ? displayProfileOf(graphicsTargetOf(settings)) : null;   // 'monarch' | 'dotpad' when the document is made for that display

    // R5 (fable-review-11nov.md; Paul, 11 Nov 2026: stage 1): a size list and two tick boxes in place of three hard-coded buttons that cycled and read "Size: Half Page",
    // "Textures: ON", "Braille: ON". All words come from the language file (app.graphic.*). The stored values are unchanged (compact / half / full; textures; brailleLabels).
    const sizeWrap = document.createElement('label');
    sizeWrap.className = 'graphic-context-field fmt-graphics';
    sizeWrap.title = tOr('app.graphic.size_list_title', 'How much of the braille page the picture takes: small, half a page or a full page');
    const sizeText = document.createElement('span');
    sizeText.textContent = tOr('app.graphic.size_label', 'Size');
    const selSize = document.createElement('select');
    selSize.className = 'graphic-size-select';
    for (const [v, k, fb] of [['compact', 'size_compact', 'Small'], ['half', 'size_half', 'Half page'], ['full', 'size_full', 'Full page']]) {
      const o = document.createElement('option');
      o.value = v; o.textContent = tOr('app.graphic.' + k, fb);
      selSize.appendChild(o);
    }
    selSize.value = ['compact', 'half', 'full'].includes(val.size) ? val.size : 'half';
    selSize.addEventListener('click', (e) => e.stopPropagation());
    selSize.addEventListener('keydown', (e) => e.stopPropagation());   // arrow keys choose a size; they must not move the document's caret
    selSize.addEventListener('change', (e) => {
      e.stopPropagation();
      const nextSize = selSize.value;
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isGraphicNode(n)) {
          n.setSize(nextSize);
          el.className = 'doc-graphic-block size-' + nextSize;
        }
      });
    });
    sizeWrap.append(sizeText, selSize);
    bar.appendChild(sizeWrap);

    const tickBox = (cls, labelKey, labelFallback, titleKey, titleFallback, checked, apply) => {
      const wrap = document.createElement('label');
      wrap.className = 'graphic-context-field fmt-graphics';
      wrap.title = tOr(titleKey, titleFallback);
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = cls;
      cb.checked = !!checked;
      cb.addEventListener('click', (e) => e.stopPropagation());
      cb.addEventListener('keydown', (e) => e.stopPropagation());
      cb.addEventListener('change', (e) => {
        e.stopPropagation();
        const next = cb.checked;
        pendingGraphicFocus = { key, cls };   // the card is rebuilt by the change (updateDOM): the new tick box takes the keyboard back
        editor.update(() => { const n = $getNodeByKey(key); if ($isGraphicNode(n)) apply(n, next); });
      });
      const text = document.createElement('span');
      text.textContent = tOr(labelKey, labelFallback);
      wrap.append(cb, text);
      bar.appendChild(wrap);
    };
    if (!lib) {
      tickBox('graphic-textures-box', 'app.graphic.textures_label', 'Textures', 'app.graphic.textures_title', 'Toggle colour-to-tactile texture mapping', val.textures, (n, v) => n.setTextures(v));
      tickBox('graphic-labels-box', 'app.graphic.labels_label', 'Braille labels', 'app.graphic.labels_title', 'Toggle automatic braille label transcription', val.brailleLabels, (n, v) => n.setBrailleLabels(v));
    }

    const btnLeadLine = document.createElement('button');
    btnLeadLine.type = 'button';
    btnLeadLine.className = 'graphic-context-btn';
    btnLeadLine.textContent = `+ ${t('app.graphic.add_label')}`;
    btnLeadLine.title = t('app.graphic.add_label_title');
    btnLeadLine.addEventListener('click', async (e) => {
      e.stopPropagation();
      const text = await askText({
        title: tOr('app.ask_text.label_title', 'Add a label'), label: tOr('app.ask_text.label_label', 'Label text'),
        hint: tOr('app.ask_text.label_hint', 'A short word or phrase for what the line points to, for example Vertex, Nucleus or Resistor.'), value: 'Feature',
        opener: btnLeadLine,
      });
      if (!text) return;
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isGraphicNode(n)) {
          let svg = n.getSvg();
          // Compute target near center and label in open top-left margin
          const targetX = 210, targetY = 160, labelX = 60, labelY = 40;
          const leadSvg = createLeadLineSvg(targetX, targetY, labelX, labelY, text, {
            translator: translateDiagramText
          });
          if (svg.includes('</svg>')) {
            svg = svg.replace('</svg>', `${leadSvg}</svg>`);
            n.setSvg(svg);
          }
        }
      });
    });
    if (!lib) bar.appendChild(btnLeadLine);

    // W14: the drawing tool (a Transcriber tool): a real button, double-click, or Enter on the picture opens this graphic for editing.
    const btnEditDrawing = document.createElement('button');
    btnEditDrawing.type = 'button';
    btnEditDrawing.className = 'graphic-context-btn';
    btnEditDrawing.textContent = tOr('app.graphic.edit_drawing', 'Edit drawing');
    btnEditDrawing.title = tOr('app.graphic.edit_drawing_title', 'Open this picture in the drawing tool');
    btnEditDrawing.addEventListener('click', (e) => { e.stopPropagation(); openTactileDrawing(key); });
    if (!lib) bar.appendChild(btnEditDrawing);
    else {
      const btnCopy = document.createElement('button');
      btnCopy.type = 'button';
      btnCopy.className = 'graphic-context-btn graphic-library-copy';
      btnCopy.textContent = tOr('app.graphic.library_copy', 'Make an editable copy');
      btnCopy.title = tOr('app.graphic.library_copy_hint', 'Open a copy of this graphic in the drawing tool. The library graphic stays as it was.');
      btnCopy.addEventListener('click', (e) => { e.stopPropagation(); openLibraryCopy(key); });
      bar.appendChild(btnCopy);
    }

    const btnDel = document.createElement('button');
    btnDel.type = 'button';
    btnDel.className = 'graphic-context-btn danger';
    btnDel.replaceChildren(iconEl('trash', 'icon icon-inline'), ` ${t('common.delete')}`);
    btnDel.title = t('app.graphic.delete_title');
    btnDel.addEventListener('click', (e) => {
      e.stopPropagation();
      editor.update(() => {
        const n = $getNodeByKey(key);
        if ($isGraphicNode(n)) $removeProtectedDecorator(n);
      }, { onUpdate: keepKeysInText });
    });
    bar.appendChild(btnDel);
    // With the graphics switch off (R20) the card keeps its title, its description and Delete only: every other button is a tactile-graphics tool (class fmt-graphics,
    // hidden by body:not(.graphics-on)). The graphic itself, its SVG and its fields are untouched.
    for (const b of bar.querySelectorAll('.graphic-context-btn:not(.danger)')) b.classList.add('fmt-graphics');

    const svgWrap = document.createElement('div');
    svgWrap.className = 'graphic-preview-svg-wrap size-' + (val.size || 'half');
    // The SVG came from an imported .html/.epub/.svg — untrusted. Strip anything
    // that can run script before it becomes live DOM.
    const libSel = lib && libDisplay ? lib.displays[libDisplay] : null;
    const libFrame = libSel ? libSel.frames[lib.frame[libDisplay] - 1] : null;
    if (libFrame) {
      // A document made for a pin display shows the frame as that display raises it: the library's own pins, never the paper drawing squeezed onto the grid.
      svgWrap.classList.add('graphic-pins-wrap');
      svgWrap.innerHTML = pinsPreviewSvg(libFrame.pins, DISPLAY_PINS[libDisplay].across, DISPLAY_PINS[libDisplay].down);
    } else {
      svgWrap.innerHTML = sanitizeSvgMarkup(applyGraphicOptions(val.svg, val));   // R21a: Textures / Braille labels off change what is shown, never the stored SVG
      // R27: on paper the card shows the drawing made for the paper in use. The document keeps the swell drawing; for an Index (or Romeo/Juliet)
      // or a ViewPlus/APH embosser that meaning's own drawing is fetched from the library and shown in its place (the print pages use the same).
      const libProfile = lib ? paperProfileOf(graphicsTargetOf(settings)) : 'swell';
      svgWrap.dataset.libraryProfile = lib ? 'swell' : '';
      if (lib && libProfile !== 'swell') {
        loadLibraryRecord(lib.id).then((rec) => loadLibraryPaper(rec, libProfile)).then((text) => {
          if (!svgWrap.isConnected || paperProfileOf(graphicsTargetOf(settings)) !== libProfile) return;
          svgWrap.innerHTML = sanitizeSvgMarkup(text);
          svgWrap.dataset.libraryProfile = libProfile;
        }).catch((e) => console.warn('tactile library drawing for the card:', e));
      }
    }
    svgWrap.tabIndex = 0;
    svgWrap.setAttribute('role', 'group');
    svgWrap.dataset.graphicName = val.title || val.alt || 'Tactile graphic';
    svgWrap.setAttribute('aria-label', lib
      ? (libFrame && libSel.frames.length > 1
        ? tOr('app.graphic.library_frame_aria', '{name}, frame {n} of {total}: {title}').replace('{name}', svgWrap.dataset.graphicName).replace('{n}', lib.frame[libDisplay]).replace('{total}', libSel.frames.length).replace('{title}', libFrame.title || '')
        : tOr('app.graphic.library_aria', '{name}, a graphic from the tactile graphics library').replace('{name}', svgWrap.dataset.graphicName))
      : graphicWrapLabel(svgWrap.dataset.graphicName));
    if (!lib) {
      svgWrap.addEventListener('dblclick', () => { if (graphicsOn(settings)) openTactileDrawing(key); });
      svgWrap.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === svgWrap && graphicsOn(settings)) { e.preventDefault(); e.stopPropagation(); openTactileDrawing(key); } });
    }

    el.appendChild(bar);
    // R21 (fable-review-11nov.md; Paul, 11 Nov 2026: stage 1): what each export carries. The BRF holds one note line, "[Tactile graphic: title]" (format/document.mjs
    // traceTactileGraphic), unless the block has dot rows (`lines`), which the BRF draws in braille cells; eBraille carries the drawing itself (format/ebraille.mjs).
    // The editor's graphics never have dot rows (a GraphicNode keeps only its SVG), so the second wording is there for a block that does.
    const exportsEl = document.createElement('div');
    exportsEl.className = 'graphic-card-exports fmt-graphics';
    exportsEl.textContent = (Array.isArray(val.lines) && val.lines.length)
      ? tOr('app.graphic.exports_dots', 'In the BRF file: drawn in braille dots. In eBraille: the picture.')
      : tOr('app.graphic.exports_note', 'In the BRF file: its title, then a note saying a tactile graphic is here, with its description and key. In eBraille: the picture.')   // R22: the BRF lays the graphic out as BANA 5.3.1 / 5.4.1 / 5.6.2 say;
    el.appendChild(exportsEl);
    if (lib) el.appendChild(libraryGraphicPanel(key, lib, libDisplay));
    const copyOf = !lib && libraryCopyNotice(val.svg);
    if (copyOf) {   // an editable copy of a library graphic: say so, and how the displays get it
      const p = document.createElement('p');
      p.className = 'graphic-library-copy-note fmt-graphics';
      p.textContent = tOr('app.graphic.library_copy_note', 'Adapted from "{label}" in the tactile graphics library ({notice}). On a Monarch or Dot Pad it is shown by fitting the drawing to the pins.').replace('{label}', copyOf.label).replace('{notice}', copyOf.notice);
      el.appendChild(p);
    }
    if (val.alt && val.alt !== val.title) {   // the description: shown on the card only while the graphics switch is off (R20), when the editing buttons are gone
      const descEl = document.createElement('div');
      descEl.className = 'graphic-card-desc';
      descEl.textContent = val.alt;
      el.appendChild(descEl);
    }
    el.appendChild(svgWrap);
    if (pendingGraphicFocus && pendingGraphicFocus.key === key) { el.querySelector('.' + pendingGraphicFocus.cls)?.focus({ preventScroll: true }); pendingGraphicFocus = null; }

    el.addEventListener('click', (e) => {
      if (e.target.closest('.graphic-preview-bar')) return;
      const bIdx = el.dataset.blockIdx != null ? Number(el.dataset.blockIdx) : getLastKeys().indexOf(key);
      if (!Number.isNaN(bIdx) && bIdx >= 0) {
        linkByBlock(bIdx, true);
      }
    });
  }

  // R27: the card of a library graphic shows what the document's "Made for" answer needs (a display's frames and pins, or the paper drawing and its
  // size). When that answer changes the cards are rebuilt: each library graphic is marked changed, with no change to it and no undo step of its own.
  let libraryCardsTarget;
  function refreshLibraryCardsIfTargetChanged() {
    const tgt = graphicsTargetOf(settings);
    if (libraryCardsTarget === undefined) { libraryCardsTarget = tgt; return; }
    if (tgt === libraryCardsTarget) return;
    libraryCardsTarget = tgt;
    editor.update(() => {
      const walk = (nodes) => { for (const n of nodes) { if ($isGraphicNode(n)) { if (isLibraryGraphic(n.getSvg())) n.markDirty(); } else if (typeof n.getChildren === 'function') walk(n.getChildren()); } };
      walk($getRoot().getChildren());
    }, { tag: 'history-merge' });
  }

  const graphicWrapLabel = (name) => `${name}.${graphicsOn(settings) ? ' Press Enter to edit the drawing.' : ''}`;
  // Relaxed braille: a tactile graphic's labels stay as they were (fully contracted) - they are short, sit in a drawn layout, and the
  // reader-profile decision (A91) is about the running text; the label's room on the graphic is worked out from this braille.
  function translateDiagramText(txt) {
    if (!txt || !txt.trim()) return '';
    try {
      const brf = makeTranslators(louis, getActiveTable()).translate(txt.trim(), 0);
      if (brf) {
        const uni = brfToUnicodeBraille(brf);
        if (uni && uni !== txt) return uni;
      }
    } catch (_) {}
    return defaultBrailleTranslator(txt.trim());
  }

  // The device a tactile graphic is made for (Paul, 4 Nov 2026): the Monarch or DotPad a template is "Made for", else its paper embosser model (P-K: the model
  // says which graphics a job can have).
  // R1 (Paul, 11 Nov 2026): it is devices.mjs graphicsTargetOf(settings); text-only paper has no target, so the graphic is drawn in the plain (Index-like) look, as for the old "generic".
  function graphicsTarget() { return graphicsTargetOf(settings) || 'generic'; }

  // R26: `extra` is the Graph dialog's choices: { xMin, xMax, yMin, yMax, showGrid }.
  function graphPlotOptions(extra = {}) {
    return {
      brailleCode: settings.brailleCode || 'en-ueb-g2',
      targetDevice: graphicsTarget(),
      embosser: graphicsTarget(),
      autoScaleY: true,
      translator: translateDiagramText,
      ...extra,
    };
  }

  function plotAndInsertGraph(latex, targetNodeKey, extra = {}) {
    if (!latex || !latex.trim() || !graphicsOn(settings)) return;   // the graphics switch is off (R20): no plotting
    try {
      const plot = plotTactileFunction(latex, graphPlotOptions(extra));

      editor.update(() => {
        const graphNode = $createGraphicNode(
          plot.svg,
          plot.title,
          plot.title,
          true,
          true
        );
        if (targetNodeKey) {
          const targetNode = $getNodeByKey(targetNodeKey);
          if (targetNode) {
            const topLevel = targetNode.getTopLevelElement();
            if (topLevel) {
              topLevel.insertAfter(graphNode);
              return;
            }
          }
        }
        const sel = $getSelection();
        if ($isRangeSelection(sel)) $insertNodeToNearestRoot(graphNode);
        else $getRoot().append(graphNode);
      });

      announce(t('app.graphic.plotted', { latex }));
      ding();
    } catch (err) {
      console.error('Plot error:', err);
      announce(t('app.graphic.plot_failed', { message: err.message }));
    }
  }

  // R27 (Paul, 14 Nov 2026: "Preserve adaptation frame sequences and teaching keys"): what the card of a library graphic says and offers.
  //   - always: that it is from the library and has not been checked by touch; its teaching key (collapsed);
  //   - in a document made for a pin display, when the meaning has an adaptation sequence there: Previous frame / Next frame, a list of the
  //     frames, "Frame 2 of 5", the frame's title and teaching key, every frame's key in one place, and why it is in frames (the reason, and
  //     what must be kept). Choosing a frame changes which pins the previews and the display show; the document keeps every frame;
  //   - on paper: its size in millimetres, and for one of the 22 exceptions that it is printed at its original size and never reduced.
  // A graphics tool: hidden while the graphics switch is off (class fmt-graphics), like the card's other controls.
  function libraryGraphicPanel(key, lib, display) {
    const L = (k, fb, vars = {}) => Object.entries(vars).reduce((s, [n, v]) => s.replaceAll(`{${n}}`, v), tOr('app.graphic.' + k, fb));
    const panel = document.createElement('div');
    panel.className = 'graphic-library-panel fmt-graphics';
    const add = (tag, cls, text, parent = panel) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; parent.appendChild(e); return e; };
    const quiet = (elx) => { for (const ev of ['click', 'keydown', 'mousedown', 'pointerdown']) elx.addEventListener(ev, (e) => e.stopPropagation()); return elx; };   // the keys and clicks stay with the control, not the document
    const details = (cls, summary) => { const d = add('details', cls); quiet(d); add('summary', '', summary, d); return d; };
    add('p', 'graphic-library-note', L('library_note', 'From the tactile graphics library. Not yet checked by touch: try it with the reader before relying on it.'));

    const sel = display ? lib.displays[display] : null;
    const device = display ? (getDevice(display)?.plain || display) : '';
    if (sel && sel.frames.length > 1) {
      const n = lib.frame[display], total = sel.frames.length, f = sel.frames[n - 1];
      const setFrame = (to, cls) => {
        if (!(to >= 1 && to <= total) || to === n) return;
        pendingGraphicFocus = { key, cls };   // the card is rebuilt by the change: the control that was used takes the keyboard back
        editor.update(() => { const nd = $getNodeByKey(key); if ($isGraphicNode(nd)) nd.setSvg(setLibraryFrame(nd.getSvg(), display, to)); });
        announce(L('library_frame_announce', 'Frame {n} of {total}: {title}', { n: to, total, title: sel.frames[to - 1].title || '' }));
      };
      const row = add('div', 'graphic-frame-row');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', L('library_frames_label', 'Frames on the {device}', { device }));
      const prev = quiet(add('button', 'graphic-context-btn graphic-frame-prev', L('library_frame_previous', 'Previous frame'), row));
      prev.type = 'button'; prev.disabled = n <= 1;
      prev.addEventListener('click', () => setFrame(n - 1, n - 1 <= 1 ? 'graphic-frame-next' : 'graphic-frame-prev'));
      const pick = quiet(add('select', 'graphic-frame-select', null, row));
      pick.setAttribute('aria-label', L('library_frame_choose', 'Choose a frame'));
      for (const fr of sel.frames) { const o = add('option', '', L('library_frame_option', '{n}. {title}', { n: fr.n, title: fr.title || '' }), pick); o.value = String(fr.n); }
      pick.value = String(n);
      pick.addEventListener('change', () => setFrame(Number(pick.value), 'graphic-frame-select'));
      const next = quiet(add('button', 'graphic-context-btn graphic-frame-next', L('library_frame_next', 'Next frame'), row));
      next.type = 'button'; next.disabled = n >= total;
      next.addEventListener('click', () => setFrame(n + 1, n + 1 >= total ? 'graphic-frame-prev' : 'graphic-frame-next'));
      const pos = add('span', 'graphic-frame-pos', L('library_frame_position', 'Frame {n} of {total}', { n, total }), row);
      pos.setAttribute('role', 'status');
      const cur = add('div', 'graphic-frame-key');
      add('strong', '', f.title || '', cur);
      add('p', '', f.key || '', cur);
      const all = details('graphic-frame-all', L('library_all_keys', 'All {total} frames and their keys', { total }));
      const ol = add('ol', '', null, all);
      for (const fr of sel.frames) { const li = add('li', '', null, ol); add('strong', '', fr.title || '', li); add('span', '', ' ' + (fr.key || ''), li); }
      const why = details('graphic-frame-why', L('library_why_frames', 'Why it is in frames'));
      add('p', '', sel.reason || '', why);
      if (sel.acceptanceRequirement) { const p = add('p', '', null, why); add('strong', '', L('library_must_keep', 'What must be kept:') + ' ', p); p.append(sel.acceptanceRequirement); }
    } else if (sel) {
      add('p', 'graphic-library-fact', L('library_one_frame', 'On the {device}: one frame, made for its pins.', { device }));
    } else {
      const w = String(+Number(lib.paper.widthMm).toFixed(1)), h = String(+Number(lib.paper.heightMm).toFixed(1));
      if (lib.paper.autoFit === false) add('p', 'graphic-library-fact graphic-library-exception', L('library_exception', 'Larger than one page: it is printed at its original size, {w} × {h} mm, on a sheet of its own. Emboss never reduces it.', { w, h }));
      else add('p', 'graphic-library-fact', L('library_size', 'On paper: {w} × {h} mm, printed at that size.', { w, h }));
      const frames = ['monarch', 'dotpad'].filter((d) => lib.displays[d].frames.length > 1).map((d) => L('library_frames_on', '{device}: {n} frames', { device: getDevice(d)?.plain || d, n: lib.displays[d].frames.length }));
      if (frames.length) add('p', 'graphic-library-fact', L('library_frames_elsewhere', 'On a pin display it is read as a sequence of frames ({list}).', { list: frames.join('; ') }));
    }
    const tk = lib.paper.teachingKey && typeof lib.paper.teachingKey === 'object' ? lib.paper.teachingKey : null;
    if (tk && (tk.text || tk.limitation)) {
      const d = details('graphic-library-key', L('library_teaching_key', 'Teaching key'));
      if (tk.text) add('p', '', tk.text, d);
      if (tk.limitation) add('p', '', tk.limitation, d);
    }
    return panel;
  }

  async function insertGraphicDiagram(rawSvg, meta = {}) {
    const transpiled = meta.raw ? { svg: rawSvg } : await transpileTactileSvgForDevice(rawSvg, {   // meta.raw (W14): a drawing made in the drawing tool is already tactile
      brailleCode: settings.brailleCode || 'en-ueb-g2',
      targetDevice: graphicsTarget(),
      embosser: graphicsTarget(),
      applyTextures: true,
      translateLabels: true,
      translator: translateDiagramText,
      title: meta.title || meta.alt || 'Tactile diagram',
      alt: meta.alt || meta.title || 'Tactile diagram',
    });

    editor.update(() => {
      const node = $createGraphicNode(
        transpiled.svg,
        meta.alt || meta.title || 'Tactile diagram',
        meta.title || meta.alt || 'Tactile diagram',
        true,
        true
      );
      const sel = $getSelection();
      if ($isRangeSelection(sel)) $insertNodeToNearestRoot(node);
      else $getRoot().append(node);
    });

    announce(t('app.graphic.inserted', { title: meta.title || meta.alt || t('app.graphic.default_title') }));
    ding();
  }

  // W14: the tactile drawing tool (Emboss/web/tactile-draw/), loaded the first time it is used. `key` is an existing graphic block, or none for a new one.
  const tactileDrawHost = {
    cells: () => settings.cells || 38,
    lines: () => settings.lines || 25,
    standard: () => (settings.mode === 'ukaaf' ? 'ukaaf' : 'bana'),   // R28: the drawing tool's checks follow the document's standard
    display: () => displayProfileOf(graphicsTargetOf(settings)),        // a document made for a Monarch or Dot Pad: the drawing tool's Pins view
    translate: (txt) => translateDiagramText(txt),
    fallback: (txt) => defaultBrailleTranslator(txt),
    announce: (msg) => announce(msg),
    read: (key) => editor.getEditorState().read(() => { const n = $getNodeByKey(key); return $isGraphicNode(n) ? { svg: n.getSvg(), title: n.getTitle(), alt: n.getAlt() } : null; }),
    // an editable copy of a library graphic keeps its "adapted from" and licence notice through every save (the drawing tool writes only what it knows)
    update: (key, v) => { editor.update(() => { const n = $getNodeByKey(key); if ($isGraphicNode(n)) { n.setSvg(withLibraryCopyNotice(v.svg, libraryCopyNotice(n.getSvg()))); n.setTitle(v.title || n.getTitle()); n.setAlt(v.alt || v.title || n.getAlt()); } }); announce('Drawing saved in the document.'); },
    insert: (v) => insertGraphicDiagram(v.svg, { title: v.title || 'Tactile diagram', alt: v.alt || v.title || 'Tactile diagram', raw: true }),
  };
  // "Make an editable copy" of a library graphic (Paul, 14 Nov 2026: "3. YES"): its swell drawing opens in the drawing tool as a new drawing, at its
  // own size (never shrunk); saving puts the copy after the library graphic, which stays as it was. The copy carries "adapted from" and the licence.
  async function openLibraryCopy(key) {
    if (!graphicsOn(settings)) return { saved: false };
    try {
      const cur = editor.getEditorState().read(() => { const n = $getNodeByKey(key); return $isGraphicNode(n) ? { svg: n.getSvg(), title: n.getTitle(), size: n.getSize() } : null; });
      const lib = cur && readLibraryGraphic(cur.svg);
      if (!lib) return { saved: false };
      const rec = await loadLibraryRecord(lib.id);
      const base = libraryCopySvg(cur.svg, rec);
      const notice = libraryCopyNotice(base);
      const title = tOr('app.graphic.library_copy_title', '{label} (adapted)').replace('{label}', rec.label);
      const mod = await import('/web/tactile-draw/index.mjs');
      return await mod.openTactileDraw({
        svg: base, title, alt: rec.label, keepSize: true,
        openMessage: tOr('app.graphic.library_copy_open', 'An editable copy of "{label}" from the tactile graphics library. Its lines and areas are as the library drew them; the library graphic stays as it was. On a Monarch or Dot Pad the copy is shown by fitting the drawing to the pins, not with the library\'s hand-made frames.').replace('{label}', rec.label),
        cells: tactileDrawHost.cells(), lines: tactileDrawHost.lines(), standard: tactileDrawHost.standard(), display: tactileDrawHost.display(),
        translate: tactileDrawHost.translate, fallback: tactileDrawHost.fallback, announce: tactileDrawHost.announce,
        saveLabel: tOr('app.graphic.library_copy_save', 'Save the copy'),
        onSave: (v) => {
          editor.update(() => {
            const n = $getNodeByKey(key);
            const copy = $createGraphicNode(withLibraryCopyNotice(v.svg, notice), v.alt || rec.label, v.title || title, true, true, cur.size);
            if ($isGraphicNode(n)) n.insertAfter(copy); else $getRoot().append(copy);
          });
          announce(tOr('app.graphic.library_copy_saved', 'The copy was put after the library graphic.'));
        },
      });
    } catch (err) {
      recordProblem('report', `The editable copy could not open: ${err?.message || err}`, { stack: err?.stack || '' });
      announce(tOr('app.graphic.library_copy_failed', 'The editable copy could not open. Check the internet connection and try again.'));
    } finally { editor.focus(); }
    return { saved: false };
  }
  async function openTactileDrawing(key = null) {
    if (!graphicsOn(settings)) return { saved: false };   // the graphics switch is off (R20): the drawing tool cannot be opened
    try {
      const mod = await import('/web/tactile-draw/index.mjs');
      return await mod.drawTactileGraphic(tactileDrawHost, key);
    } catch (err) {
      recordProblem('report', `The drawing tool could not open: ${err?.message || err}`, { stack: err?.stack || '' });
      announce(t('ui.drawing_tool_failed'));
    } finally { editor.focus(); }
  }

  return { mountGraphicCard, refreshLibraryCardsIfTargetChanged, graphicWrapLabel, graphicsTarget, graphPlotOptions, plotAndInsertGraph, insertGraphicDiagram, openLibraryCopy, openTactileDrawing };
}
