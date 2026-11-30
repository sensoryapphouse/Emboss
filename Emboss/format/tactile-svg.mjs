// Tactile SVG Transpiler & Texture Engine for Emboss.
// Adapts visual SVG vector graphics for tactile reading:
// 1. Preserves black/dark outlines as crisp, solid tactile structural borders.
// 2. Maps distinct visual fill colors to mathematically distinct tactile textures (SVG patterns).
// 3. Extracts text labels, transcribes them into Braille (UEB/Nemeth), and injects protective halos.
// All physical sizes come from ./tactile-rules.mjs (R25): millimetres, with the BANA 2022-edition section of each rule.

import { styledTranslate } from './text-style.mjs';
import { rasterizeSvgToDotPadCells, rasterizeSvgToMonarchCells } from './tactile-display.mjs';
import { graphicsGrid, targetFlags, getDevice } from './devices.mjs';
import { MM, PX_PER_MM, unitsPerMm } from './tactile-rules.mjs';

/**
 * Standard tactile pattern definitions.
 * Each pattern creates a distinct physical feel under fingertips.
 */
// R25: patterns are drawn in millimetres on the braille dot grid (2.5 mm); `patternSvg(pattern, upm)` scales one to a picture that has `upm`
// user units per millimetre (rules.unitsPerMm). `svg` is the millimetre version. The spacings are Emboss's own designs, not BANA figures.
const mmPattern = (id, w, h, inner, rotate = 0) => (upm = 1) => {
  const tf = [upm !== 1 ? `scale(${+upm.toFixed(4)})` : '', rotate ? `rotate(${rotate} 0 0)` : ''].filter(Boolean).join(' ');
  return `<pattern id="${id}" width="${w}" height="${h}"${tf ? ` patternTransform="${tf}"` : ''} patternUnits="userSpaceOnUse">${inner}</pattern>`;
};
const PS = 'stroke="#333333" stroke-width="0.9"';
const def = (id, name, density, build) => ({ id, name, density, build, svg: build(1) });
export const TACTILE_PATTERNS = [
  def('tactile-pat-hatch45', 'Diagonal Hatch (45°)', 0.5, mmPattern('tactile-pat-hatch45', 5, 5, `<line x1="0" y1="0" x2="0" y2="5" ${PS} />`, 45)),
  def('tactile-pat-stipple', 'Dense Stipple (Dot Sandpaper)', 0.6, mmPattern('tactile-pat-stipple', 2.5, 2.5, '<circle cx="1.25" cy="1.25" r="0.6" fill="#333333" />')),
  def('tactile-pat-crosshatch', 'Crosshatch Grid', 0.7, mmPattern('tactile-pat-crosshatch', 5, 5, `<path d="M 5 0 L 0 0 0 5" fill="none" ${PS} />`)),
  def('tactile-pat-horizontal', 'Horizontal Ribs', 0.4, mmPattern('tactile-pat-horizontal', 5, 2.5, `<line x1="0" y1="1.25" x2="5" y2="1.25" ${PS} />`)),
  def('tactile-pat-polkadot', 'Polka Dots (Spaced Grid)', 0.35, mmPattern('tactile-pat-polkadot', 5, 5, '<circle cx="2.5" cy="2.5" r="0.9" fill="#333333" />')),
  def('tactile-pat-vertical', 'Vertical Ribs', 0.45, mmPattern('tactile-pat-vertical', 2.5, 5, `<line x1="1.25" y1="0" x2="1.25" y2="5" ${PS} />`)),
  def('tactile-pat-wave', 'Wavy Lines', 0.55, mmPattern('tactile-pat-wave', 7.5, 2.5, `<path d="M 0 1.25 Q 1.9 0, 3.75 1.25 T 7.5 1.25" fill="none" ${PS} />`)),
];
/** One pattern's SVG for a picture with `upm` user units per millimetre. */
export const patternSvg = (pattern, upm = 1) => pattern.build(upm);

/**
 * Normalizes hex, rgb, or named colors to lowercase hex string.
 * @param {string} color - CSS color string.
 * @returns {string|null}
 */
export function normalizeColor(color) {
  if (!color || typeof color !== 'string') return null;
  const c = color.trim().toLowerCase();
  if (c === 'none' || c === 'transparent') return 'none';
  if (c === '#fff' || c === '#ffffff' || c === 'rgb(255,255,255)' || c === 'rgb(255, 255, 255)' || c === 'white') return '#ffffff';
  if (c === '#000' || c === '#000000' || c === 'rgb(0,0,0)' || c === 'rgb(0, 0, 0)' || c === 'black') return '#000000';
  if (c.startsWith('#')) {
    if (c.length === 4) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
    return c.slice(0, 7);
  }
  const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (m) {
    const hex = ((1 << 24) + (Number(m[1]) << 16) + (Number(m[2]) << 8) + Number(m[3])).toString(16).slice(1);
    return `#${hex}`;
  }
  return c;
}

/**
 * Checks whether a color is considered "dark/border" (structural outline).
 * @param {string} color - Normalized hex or color string.
 * @returns {boolean}
 */
export function isDarkOutlineColor(color) {
  const norm = normalizeColor(color);
  if (!norm || norm === 'none' || norm === '#ffffff') return false;
  if (norm === '#000000') return true;
  if (norm.startsWith('#') && norm.length === 7) {
    const r = parseInt(norm.slice(1, 3), 16);
    const g = parseInt(norm.slice(3, 5), 16);
    const b = parseInt(norm.slice(5, 7), 16);
    // Relative luminance threshold for border classification
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum < 60;
  }
  return false;
}

/**
 * Default Braille translator for diagram labels and coordinate numbers.
 * @param {string} txt 
 * @returns {string} Unicode Braille
 */
export function defaultBrailleTranslator(txt) {
  if (!txt) return '';
  const numMap = { '0':'⠚', '1':'⠁', '2':'⠃', '3':'⠉', '4':'⠙', '5':'⠑', '6':'⠋', '7':'⠛', '8':'⠓', '9':'⠊' };
  const letterMap = {
    'a':'⠁', 'b':'⠃', 'c':'⠉', 'd':'⠙', 'e':'⠑', 'f':'⠋', 'g':'⠛', 'h':'⠓', 'i':'⠊', 'j':'⠚',
    'k':'⠅', 'l':'⠇', 'm':'⠍', 'n':'⠝', 'o':'⠕', 'p':'⠏', 'q':'⠟', 'r':'⠗', 's':'⠎', 't':'⠞',
    'u':'⠥', 'v':'⠧', 'w':'⠺', 'x':'⠭', 'y':'⠽', 'z':'⠵',
    'A':'⠠⠁', 'B':'⠠⠃', 'C':'⠠⠉', 'D':'⠠⠙', 'E':'⠠⠑', 'F':'⠠⠋', 'G':'⠠⠛', 'H':'⠠⠓', 'I':'⠠⠊', 'J':'⠠⠚',
    'K':'⠠⠅', 'L':'⠠⠇', 'M':'⠠⠍', 'N':'⠠⠝', 'O':'⠠⠕', 'P':'⠠⠏', 'Q':'⠠⠟', 'R':'⠠⠗', 'S':'⠠⠎', 'T':'⠠⠞',
    'U':'⠠⠥', 'V':'⠠⠧', 'W':'⠠⠺', 'X':'⠠⠭', 'Y':'⠠⠽', 'Z':'⠠⠵',
    '-':'⠤', '+': '⠬', '=': '⠐⠶', '.': '⠲', ',': '⠂', ' ': '⠀'
  };

  const trimmed = txt.trim();
  // Single letter standalone axis label in UEB math (e.g. "x", "y") -> Grade 1 indicator (dots 5-6)
  if (/^[a-zA-Z]$/.test(trimmed)) {
    const isUpper = trimmed === trimmed.toUpperCase();
    const low = trimmed.toLowerCase();
    return '⠰' + (isUpper ? '⠠' : '') + (letterMap[low] || low);
  }

  return txt.replace(/-?\d+(\.\d+)?|[a-zA-Z]|[^\s]/g, (token) => {
    if (/^-?\d+/.test(token)) {
      const isNeg = token.startsWith('-');
      const digits = isNeg ? token.slice(1) : token;
      let res = (isNeg ? '⠤' : '') + '⠼';
      for (const ch of digits) {
        if (ch === '.') res += '⠲';
        else if (numMap[ch]) res += numMap[ch];
      }
      return res;
    }
    let res = '';
    for (const ch of token) {
      res += letterMap[ch] || ch;
    }
    return res;
  });
}

/**
 * Transpiles an SVG graphic for tactile embossing.
 * @param {string} svgContent - Raw visual SVG string.
 * @param {Object} [options={}] - Transpilation options.
 * @param {boolean} [options.applyTextures=true] - Map colors to tactile patterns.
 * @param {boolean} [options.translateLabels=true] - Convert text labels to Braille.
 * @param {Function} [options.translator] - Custom Braille translation callback.
 * @param {number} [options.strokeWidth] - Target stroke width for structural borders in mm (default MM.outlineStroke).
 * @param {number} [options.unitsPerMm] - The picture's user units per millimetre (default: read from the SVG, unitsPerMm()).
 * @returns {{ svg: string, legend: Array<{ color: string, textureName: string, braille: string }>, warnings: string[] }}
 */
export function transpileTactileSvg(svgContent, options = {}) {
  if (!svgContent || typeof svgContent !== 'string') {
    return { svg: '', legend: [], warnings: ['Empty SVG content'] };
  }

  const applyTextures = options.applyTextures !== false;
  const translateLabels = options.translateLabels !== false;
  const upm = options.unitsPerMm || unitsPerMm(svgContent);
  const targetStroke = (options.strokeWidth || MM.outlineStroke) * upm;
  const rawTranslator = typeof options.translator === 'function' ? options.translator : null;
  const translator = (txt) => {
    if (rawTranslator) {
      const res = rawTranslator(txt);
      if (res && res !== txt) return res;
    }
    return defaultBrailleTranslator(txt);
  };
  const warnings = [];
  const legend = [];

  let cleanSvg = svgContent.trim();
  // Ensure xmlns is present
  if (!cleanSvg.includes('xmlns=')) {
    cleanSvg = cleanSvg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  // Use DOMParser if available in browser, or regex parser for node/worker
  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(cleanSvg, 'image/svg+xml');
      const svgEl = doc.documentElement;
      if (svgEl.tagName.toLowerCase() === 'parsererror') {
        warnings.push('XML Parser Error in SVG');
        return { svg: svgContent, legend: [], warnings };
      }

      // Ensure <defs> exists
      let defs = svgEl.querySelector('defs');
      if (!defs) {
        defs = doc.createElementNS('http://www.w3.org/2000/svg', 'defs');
        svgEl.insertBefore(defs, svgEl.firstChild);
      }

      // 1. Identify distinct fill colors
      const colorMap = new Map();
      let patternIdx = 0;

      const elements = Array.from(svgEl.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line'));
      elements.forEach((el) => {
        const fill = el.getAttribute('fill') || el.style.fill;
        const normFill = normalizeColor(fill);
        if (normFill && normFill !== 'none' && normFill !== '#ffffff' && normFill !== '#000000' && !normFill.startsWith('url(')) {
          if (!colorMap.has(normFill)) {
            const pat = TACTILE_PATTERNS[patternIdx % TACTILE_PATTERNS.length];
            colorMap.set(normFill, pat);
            patternIdx++;
          }
        }
      });

      // 2. Inject used patterns into <defs>
      if (applyTextures) {
        colorMap.forEach((pat, color) => {
          const tempDiv = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
          tempDiv.innerHTML = patternSvg(pat, upm);
          if (tempDiv.firstElementChild) {
            defs.appendChild(tempDiv.firstElementChild);
          }
          legend.push({
            color,
            textureName: pat.name,
            patternId: pat.id,
            braille: translator(pat.name),
          });
        });
      }

      // 3. Apply textures and normalize structural border strokes
      elements.forEach((el) => {
        const stroke = el.getAttribute('stroke') || el.style.stroke;
        const fill = el.getAttribute('fill') || el.style.fill;
        const normStroke = normalizeColor(stroke);
        const normFill = normalizeColor(fill);

        // Normalize borders / outlines
        if (isDarkOutlineColor(normStroke) || (!normStroke && isDarkOutlineColor(normFill) && el.tagName.toLowerCase() === 'path')) {
          el.setAttribute('stroke', '#000000');
          const currentSw = parseFloat(el.getAttribute('stroke-width') || '1');
          el.setAttribute('stroke-width', Math.max(targetStroke, currentSw).toFixed(1));
          el.setAttribute('stroke-linecap', 'round');
          el.setAttribute('stroke-linejoin', 'round');
        }

        // Apply tactile pattern fills
        if (applyTextures && normFill && colorMap.has(normFill)) {
          const pat = colorMap.get(normFill);
          el.setAttribute('fill', `url(#${pat.id})`);
          el.removeAttribute('fill-opacity');
        } else if (normFill === '#000000') {
          // Solid black fill stays dark or becomes dense stipple
          el.setAttribute('fill', '#111111');
        }
      });

      // 4. Translate visual <text> labels into discrete vector Braille cells
      if (translateLabels) {
        const textElements = Array.from(svgEl.querySelectorAll('text'));
        textElements.forEach((tEl) => {
          const rawText = tEl.textContent || '';
          if (!rawText.trim()) return;

          // R26: a label the maker has already put into braille (data-braille="1": the graph plotter lays its labels out in cells) is not translated again;
          // data-label (its role) and data-print (what it says in print) are kept on the group.
          const isBrl = tEl.getAttribute('data-braille') === '1';
          const brlText = isBrl ? rawText.trim() : translator(rawText.trim());
          const x = parseFloat(tEl.getAttribute('x')) || 0;
          const y = parseFloat(tEl.getAttribute('y')) || 0;
          const anchor = tEl.getAttribute('text-anchor') || 'start';

          // Standard tactile Braille cell geometry (in SVG user units)
          const dotR = MM.dotR * upm;
          const dx = MM.dot * upm; // col 0 to col 1
          const dy = MM.dot * upm; // row 0 to row 1 to row 2
          const cellW = dx + 2 * dotR;
          const cellH = 2 * dy + 2 * dotR;
          const cellSpacing = MM.cell * upm;
          const plate = MM.haloGap * upm / 2;   // blank space round the label (3.4.3.13 asks 3 mm all round; half each side of a cell, the neighbour supplies the rest)

          const chars = Array.from(brlText);
          const totalW = Math.max(cellW, (chars.length - 1) * cellSpacing + cellW);

          let startX = x;
          if (anchor === 'middle') startX = x - totalW / 2;
          else if (anchor === 'end') startX = x - totalW;

          const startY = y - cellH / 2; // Vertically center on coordinate tick

          const gGroup = doc.createElementNS('http://www.w3.org/2000/svg', 'g');
          gGroup.setAttribute('class', 'tactile-braille-label');
          gGroup.setAttribute('role', 'img');
          gGroup.setAttribute('aria-label', brlText);
          for (const a of ['data-label', 'data-print']) if (tEl.hasAttribute(a)) gGroup.setAttribute(a, tEl.getAttribute(a));

          const dotEls = [];   // R25: every plate is drawn before any dot, so a neighbour's plate can never cover a dot
          chars.forEach((ch, idx) => {
            const code = ch.charCodeAt(0);
            const curCellX = startX + idx * cellSpacing;

            // Protective white backdrop plate
            const rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
            rect.setAttribute('x', String((curCellX - plate).toFixed(1)));
            rect.setAttribute('y', String((startY - plate).toFixed(1)));
            rect.setAttribute('width', String((cellW + 2 * plate).toFixed(1)));
            rect.setAttribute('height', String((cellH + 2 * plate).toFixed(1)));
            rect.setAttribute('fill', '#ffffff');
            rect.setAttribute('rx', String(plate.toFixed(2)));
            gGroup.appendChild(rect);

            if (code >= 0x2800 && code <= 0x28ff) {
              const mask = code - 0x2800;
              const dotPositions = [
                { bit: 0x01, cx: curCellX + dotR, cy: startY + dotR },               // Dot 1
                { bit: 0x02, cx: curCellX + dotR, cy: startY + dotR + dy },          // Dot 2
                { bit: 0x04, cx: curCellX + dotR, cy: startY + dotR + 2 * dy },      // Dot 3
                { bit: 0x08, cx: curCellX + dotR + dx, cy: startY + dotR },          // Dot 4
                { bit: 0x10, cx: curCellX + dotR + dx, cy: startY + dotR + dy },     // Dot 5
                { bit: 0x20, cx: curCellX + dotR + dx, cy: startY + dotR + 2 * dy }, // Dot 6
                { bit: 0x40, cx: curCellX + dotR, cy: startY + dotR + 3 * dy },      // Dot 7
                { bit: 0x80, cx: curCellX + dotR + dx, cy: startY + dotR + 3 * dy }, // Dot 8
              ];

              dotPositions.forEach((dp) => {
                if (mask & dp.bit) {
                  const circle = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
                  circle.setAttribute('cx', dp.cx.toFixed(1));
                  circle.setAttribute('cy', dp.cy.toFixed(1));
                  circle.setAttribute('r', String(dotR));
                  circle.setAttribute('fill', '#000000');
                  dotEls.push(circle);
                }
              });
            }
          });
          dotEls.forEach((c) => gGroup.appendChild(c));

          tEl.parentNode.replaceChild(gGroup, tEl);
        });
      }

      // Check viewBox and add standard styling classes
      if (!svgEl.getAttribute('viewBox') && svgEl.getAttribute('width') && svgEl.getAttribute('height')) {
        const w = parseFloat(svgEl.getAttribute('width'));
        const h = parseFloat(svgEl.getAttribute('height'));
        if (w > 0 && h > 0) svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
      }
      svgEl.classList.add('tactile-svg-root');

      const serializer = new XMLSerializer();
      const outputSvg = serializer.serializeToString(svgEl);
      return { svg: outputSvg, legend, warnings };
    } catch (e) {
      warnings.push(`DOMParser transpilation error: ${e.message}`);
    }
  }

  // Fallback regex pattern injection for non-DOM / Node environments
  let result = cleanSvg;
  let defsBlock = '<defs>';
  TACTILE_PATTERNS.slice(0, 4).forEach((p) => { defsBlock += patternSvg(p, unitsPerMm(cleanSvg)); });
  defsBlock += '</defs>';

  if (result.includes('<defs>')) {
    result = result.replace('<defs>', defsBlock.replace('</defs>', ''));
  } else {
    result = result.replace(/<svg([^>]*)>/, `<svg$1>${defsBlock}`);
  }

  return { svg: result, legend: [], warnings };
}

/**
 * Generates an accessible BANA-compliant tactile lead line connecting a feature point to a Braille label.
 * @param {number} targetX - Target feature X coordinate
 * @param {number} targetY - Target feature Y coordinate
 * @param {number} labelX - Braille label X coordinate
 * @param {number} labelY - Braille label Y coordinate
 * @param {string} text - Print or Braille label text
 * @param {Object} [opts={}] - Options (translator, unitsPerMm: user units per millimetre of the picture, default CSS pixels)
 * @returns {string} SVG snippet for the lead line and Braille label
 */
export function createLeadLineSvg(targetX, targetY, labelX, labelY, text, opts = {}) {
  if (!text || !text.trim()) return '';
  const translator = typeof opts.translator === 'function' ? opts.translator : defaultBrailleTranslator;
  const brlText = translator(text.trim());

  const upm = opts.unitsPerMm || PX_PER_MM;
  const dotR = MM.dotR * upm;
  const dx = MM.dot * upm;
  const dy = MM.dot * upm;
  const cellW = dx + 2 * dotR;
  const cellH = 2 * dy + 2 * dotR;
  const cellSpacing = MM.cell * upm;
  const clear = MM.leadGap * upm;   // 3.4.3.6: the lead line ends at least 3 mm from the label

  const chars = Array.from(brlText);
  const totalW = Math.max(cellW, (chars.length - 1) * cellSpacing + cellW);

  // Label position
  const startX = labelX;
  const startY = labelY - cellH / 2;

  // Compute lead line connection point (closest point on Braille label bounding box, 3 mm clear: 3.4.3.6)
  let connX = startX;
  let connY = labelY;
  if (targetX > startX + totalW) {
    connX = startX + totalW + clear;
  } else if (targetX < startX) {
    connX = startX - clear;
  } else {
    connX = startX + totalW / 2;
    connY = targetY > labelY ? startY + cellH + clear : startY - clear;
  }

  // Pointer target dot (solid tactile dot touching target point)
  const pointerSvg = `<circle cx="${targetX.toFixed(1)}" cy="${targetY.toFixed(1)}" r="${(MM.poiR * upm).toFixed(1)}" fill="#000000" />`;
  // Thin solid lead line, the least significant line in the graphic (3.4.3.5)
  const lineSvg = `<line x1="${targetX.toFixed(1)}" y1="${targetY.toFixed(1)}" x2="${connX.toFixed(1)}" y2="${connY.toFixed(1)}" stroke="#000000" stroke-width="${(MM.leadStroke * upm).toFixed(2)}" stroke-linecap="round" />`;

  // Braille cells
  let cellsSvg = '';   // the plates
  let dotsSvg = '';    // R25: all plates first, then all dots
  chars.forEach((ch, idx) => {
    const code = ch.charCodeAt(0);
    const curCellX = startX + idx * cellSpacing;

    // Protective backdrop plate
    cellsSvg += `<rect x="${(curCellX - clear / 2).toFixed(1)}" y="${(startY - clear / 2).toFixed(1)}" width="${(cellW + clear).toFixed(1)}" height="${(cellH + clear).toFixed(1)}" fill="#ffffff" rx="${(clear / 2).toFixed(1)}" />`;

    if (code >= 0x2800 && code <= 0x28ff) {
      const mask = code - 0x2800;
      const dotPositions = [
        { bit: 0x01, cx: curCellX + dotR, cy: startY + dotR },
        { bit: 0x02, cx: curCellX + dotR, cy: startY + dotR + dy },
        { bit: 0x04, cx: curCellX + dotR, cy: startY + dotR + 2 * dy },
        { bit: 0x08, cx: curCellX + dotR + dx, cy: startY + dotR },
        { bit: 0x10, cx: curCellX + dotR + dx, cy: startY + dotR + dy },
        { bit: 0x20, cx: curCellX + dotR + dx, cy: startY + dotR + 2 * dy },
      ];

      dotPositions.forEach((dp) => {
        if (mask & dp.bit) {
          dotsSvg += `<circle cx="${dp.cx.toFixed(1)}" cy="${dp.cy.toFixed(1)}" r="${dotR}" fill="#000000" />`;
        }
      });
    }
  });

  return `<g class="tactile-lead-line-group" role="img" aria-label="${text}">
    ${pointerSvg}
    ${lineSvg}
    ${cellsSvg}${dotsSvg}
  </g>`;
}

/**
 * Generates an SVG tactile diagram block for inclusion in the Lexical editor model.
 * @param {string} svgContent - Transpiled or raw SVG.
 * @param {Object} [meta={}] - Graphic metadata.
 * @returns {Object} Emboss graphic block object.
 */
export function createGraphicBlock(svgContent, meta = {}) {
  return {
    type: 'graphic',
    id: meta.id || `graphic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    svg: svgContent,
    alt: meta.alt || 'Tactile graphic diagram',
    title: meta.title || '',
    widthCells: Number(meta.widthCells) || 40,
    heightLines: Number(meta.heightLines) || 15,
    textures: meta.textures !== false,
    brailleLabels: meta.brailleLabels !== false,
  };
}

/**
 * Renders an authentic physical tactile simulation preview onto an HTML5 Canvas.
 * Supports all 5 physical hardware targets:
 *  - 'swell': Continuous carbon-black vector outlines & pure white interiors (BANA/UKAAF standard).
 *  - 'viewplus' / 'tiger': 8-height 3D variable punch depth relief with negative-space gutters.
 *  - 'monarch': 32x10 multiline dynamic tactile display with silver actuated pins.
 *  - 'dotpad': 30x10 graphic grid + dedicated 20-cell Braille text line.
 *  - 'index': 1-bit mechanical embossed dots with calibrated clearance.
 * 
 * @param {HTMLCanvasElement} canvas - Target canvas
 * @param {string} svgString - Tactile SVG
 * @param {Object} [opts={}] - Rendering options (embosser, widthCells, heightLines, targetDevice)
 */
function getContainFit(imgW, imgH, boxX, boxY, boxW, boxH) {
  const imgAspect = (imgW > 0 && imgH > 0) ? (imgW / imgH) : 1;
  const boxAspect = boxW / boxH;
  let drawW = boxW;
  let drawH = boxH;
  let drawX = boxX;
  let drawY = boxY;
  if (imgAspect > boxAspect) {
    drawH = boxW / imgAspect;
    drawY = boxY + (boxH - drawH) / 2;
  } else {
    drawW = boxH * imgAspect;
    drawX = boxX + (boxW - drawW) / 2;
  }
  return { drawX, drawY, drawW, drawH };
}

function getSvgIntrinsicDimensions(svgStr, img) {
  let natW = (img && img.naturalWidth) || 100;
  let natH = (img && img.naturalHeight) || 100;
  const vbMatch = svgStr.match(/viewBox=["']\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*["']/i);
  if (vbMatch) {
    const vbW = parseFloat(vbMatch[3]);
    const vbH = parseFloat(vbMatch[4]);
    if (vbW > 0 && vbH > 0) {
      natW = vbW;
      natH = vbH;
    }
  } else {
    const wMatch = svgStr.match(/width=["']([-\d.]+)(?:px)?["']/i);
    const hMatch = svgStr.match(/height=["']([-\d.]+)(?:px)?["']/i);
    if (wMatch && hMatch) {
      const w = parseFloat(wMatch[1]);
      const h = parseFloat(hMatch[1]);
      if (w > 0 && h > 0) {
        natW = w;
        natH = h;
      }
    }
  }
  return { natW, natH };
}

/**
 * The pin grid (rows of 0/1) a picture carries ready-made for a pin display: the graph plotter puts the discrete pin plot into the SVG as
 * `data-monarch-matrix` (96 x 40 pins, packed 2 x 4 to a byte: 48 x 10 bytes) and `data-dotpad-matrix` (60 x 40: 30 x 10 bytes). R26: the braille
 * pane's Monarch preview draws from this, the same pins the Monarch emulator shows, instead of squeezing the paper drawing onto 96 x 40.
 * @param {string} svgString
 * @param {'monarch'|'dotpad'} target
 * @returns {Uint8Array[]|null} `rows` arrays of `across` pins, or null if the picture carries no matrix for that device
 */
export function precomputedPinGrid(svgString, target) {
  const g = graphicsGrid(target);
  if (!g || typeof svgString !== 'string') return null;
  const m = svgString.match(new RegExp(`data-${target}-matrix=["']([0-9a-fA-F]+)["']`));
  const cols = g.across / 2, lines = g.down / 4;
  if (!m || m[1].length < cols * lines * 2) return null;
  const grid = Array.from({ length: g.down }, () => new Uint8Array(g.across));
  for (let cr = 0; cr < lines; cr++) {
    for (let cc = 0; cc < cols; cc++) {
      const mask = parseInt(m[1].slice((cr * cols + cc) * 2, (cr * cols + cc) * 2 + 2), 16) || 0;
      const px = cc * 2, py = cr * 4;
      for (const [bit, dx, dy] of [[0x01, 0, 0], [0x02, 0, 1], [0x04, 0, 2], [0x08, 1, 0], [0x10, 1, 1], [0x20, 1, 2], [0x40, 0, 3], [0x80, 1, 3]]) {
        if (mask & bit) grid[py + dy][px + dx] = 1;
      }
    }
  }
  return grid;
}

export async function renderTactileDotCanvas(canvas, svgString, opts = {}) {
  if (!canvas || !svgString || typeof document === 'undefined') return;

  const target = opts.targetDevice || opts.embosser || 'index';
  // R1: what each target id means comes from format/devices.mjs (targetFlags); a target with no look of its own (a text embosser, Romeo) is drawn like an Index
  const { isSwell, isTiger, isMonarch, isDotpad, isIndex: isIndexTarget } = targetFlags(target);
  const isIndex = isIndexTarget || (!isSwell && !isTiger && !isMonarch && !isDotpad);

  const widthCells = opts.widthCells || 38;
  const heightLines = opts.heightLines || 15;

  let normalizedSvg = svgString || '';
  if (normalizedSvg && !normalizedSvg.includes('xmlns=')) {
    normalizedSvg = normalizedSvg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  // Extract precomputed dotpad matrix & braille line if embedded
  let precomputedDotpadMatrix = null;
  let precomputedBrailleLine = '';
  if (typeof normalizedSvg === 'string') {
    const matMatch = normalizedSvg.match(/data-dotpad-matrix=["']([0-9a-fA-F]+)["']/);
    if (matMatch && matMatch[1] && matMatch[1].length >= 600) {
      const hex = matMatch[1];
      precomputedDotpadMatrix = new Uint8Array(300);
      for (let i = 0; i < 300; i++) {
        precomputedDotpadMatrix[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0;
      }
    }
    const brailleMatch = normalizedSvg.match(/data-braille-line=["']([^"']+)["']/);
    if (brailleMatch && brailleMatch[1]) {
      precomputedBrailleLine = brailleMatch[1];
    }
  }

  // If DotPad simulation is active and matrix is not precomputed, compute it dynamically via morphological thinning
  if (isDotpad && !precomputedDotpadMatrix && typeof document !== 'undefined') {
    precomputedDotpadMatrix = await rasterizeSvgToDotPadCells(normalizedSvg, 60, 40);
  }

  // Derive title for Line 0 if not present
  if (!precomputedBrailleLine && typeof normalizedSvg === 'string') {
    const titleMatch = normalizedSvg.match(/<title>([^<]+)<\/title>/i) || normalizedSvg.match(/aria-label=["']([^"']+)["']/i);
    if (titleMatch && titleMatch[1]) {
      const rawTitle = titleMatch[1].trim();
      const brl = defaultBrailleTranslator(rawTitle);
      precomputedBrailleLine = brl.slice(0, 20).padEnd(20, '⠀');
    }
  }

  // Grid dimensions
  let cols;
  let rows;

  // Grid sizes come from devices.mjs (R24): displays have their real pin grid; paper embossers a real dot density over the page.
  if (isDotpad) {
    // DotPad: 60 pins wide x 40 tall (30x10 cells) + 4 pin rows for the dedicated 20-cell Braille text reading row
    const g = graphicsGrid('dotpad');
    cols = g.across;
    rows = precomputedBrailleLine ? g.down + 6 : g.down;
  } else if (isMonarch) {
    // APH Monarch: 96 x 40 equidistant pins (3,840), every pin used for graphics
    const g = graphicsGrid('monarch');
    cols = g.across;
    rows = g.down;
  } else {
    // Paper embossers (ViewPlus Tiger / APH, Index): dots per inch over a page of widthCells x heightLines (6.2 mm x 10 mm each)
    const g = graphicsGrid(getDevice(target)?.graphics?.type === 'dpi' ? target : 'index', { cells: widthCells, lines: heightLines })
      || graphicsGrid('index', { cells: widthCells, lines: heightLines });
    cols = g.across;
    rows = g.down;
  }

  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 2) : 2;
  const displayWidth = Math.min(canvas.clientWidth || 420, 520);
  const displayHeight = Math.round(displayWidth * (rows / cols));

  canvas.width = displayWidth * dpr;
  canvas.height = displayHeight * dpr;
  canvas.style.width = `${displayWidth}px`;
  canvas.style.height = `${displayHeight}px`;

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  // 1. Swell Paper (Continuous Vector Relief)
  if (isSwell) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, displayWidth, displayHeight);

    // Left margin binding clearance (25 mm, MM.bindingMargin: not a BANA or UKAAF figure), on a canvas that shows the page widthCells wide
    const leftMargin = Math.round(MM.bindingMargin * displayWidth / (widthCells * MM.cell));

    await new Promise((resolve) => {
      // Enforce BANA outline standard (strip solid black fills, bold black strokes)
      // Braille label groups are left as they are: their dots are black on white plates, and turning every fill white would blank the dots.
      const inMm = /data-units=["']mm["']/.test(normalizedSvg);
      const cleanSwellSvg = normalizedSvg.split(/(<g class="tactile-braille-label"[\s\S]*?<\/g>)/).map((part, i) => (i % 2 === 1 ? part : part
        .replace(/fill="([^"]+)"/g, (match, val) => {
          if (val.toLowerCase() === 'none' || val.toLowerCase() === 'transparent') return match;
          return 'fill="#ffffff"';
        })
        .replace(/stroke="[^"]+"/g, 'stroke="#000000"')
        // a bold outline for swell paper. R26: in a picture drawn in millimetres (the graph plotter's, the drawing tool's) the lines keep their order of strength - grid lines the
        // least distinct, axes stronger, plotted lines the strongest (BANA 6.6.2.2) - each made half as heavy again, with a floor of 0.6 mm; any other picture gets one outline weight, as before.
        .replace(/stroke-width="([^"]+)"/g, (m, v) => (inMm ? `stroke-width="${Math.max(parseFloat(v) * 1.5, 0.6).toFixed(2)}"` : `stroke-width="${(MM.outlineStroke * 1.5 * unitsPerMm(normalizedSvg)).toFixed(2)}"`)))).join('');

      const blob = new Blob([cleanSwellSvg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const { natW, natH } = getSvgIntrinsicDimensions(cleanSwellSvg, img);
        const fit = getContainFit(natW, natH, leftMargin, 10, displayWidth - leftMargin - 15, displayHeight - 20);

        // Draw subtle tactile relief shadow
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
        ctx.shadowBlur = 3;
        ctx.shadowOffsetY = 1.5;
        ctx.drawImage(img, fit.drawX, fit.drawY, fit.drawW, fit.drawH);
        ctx.restore();

        // Draw crisp carbon-black vector line
        ctx.drawImage(img, fit.drawX, fit.drawY, fit.drawW, fit.drawH);
        URL.revokeObjectURL(url);
        resolve();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve();
      };
      img.src = url;
    });
    return;
  }

  // 2. Discrete Pin Rendering (ViewPlus Tiger, Monarch, Dot Pad, Index)
  const renderW = 880;
  const graphicRows = rows;
  const renderH = Math.round(renderW * (graphicRows / cols));

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = renderW;
  sampleCanvas.height = renderH;
  const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  sCtx.fillStyle = '#ffffff';
  sCtx.fillRect(0, 0, renderW, renderH);

  await new Promise((resolve) => {
    const blob = new Blob([normalizedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const { natW, natH } = getSvgIntrinsicDimensions(normalizedSvg, img);
      const fit = getContainFit(natW, natH, 0, 0, renderW, renderH);
      sCtx.drawImage(img, fit.drawX, fit.drawY, fit.drawW, fit.drawH);
      URL.revokeObjectURL(url);
      resolve();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    img.src = url;
  });

  const highResData = sCtx.getImageData(0, 0, renderW, renderH).data;

  // Background styling
  if (isMonarch) {
    ctx.fillStyle = '#111622';
    ctx.fillRect(0, 0, displayWidth, displayHeight);
  } else if (isDotpad) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, displayWidth, displayHeight);
  } else if (isTiger) {
    ctx.fillStyle = '#faf7ee';
    ctx.fillRect(0, 0, displayWidth, displayHeight);
  } else {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, displayWidth, displayHeight);
  }

  const graphicDisplayH = displayHeight;
  const stepX = displayWidth / cols;
  const stepY = graphicDisplayH / graphicRows;
  const pinRadius = Math.min(stepX, stepY) * 0.40;

  const sampleStepX = renderW / cols;
  const sampleStepY = renderH / graphicRows;

  // Pre-unpack discrete pin grid for DotPad if precomputed matrix is present
  let directPinGrid = isMonarch ? precomputedPinGrid(normalizedSvg, 'monarch') : null;   // R26: the Monarch preview is the plotter's own 96 x 40 pins, as in the emulator
  if (isDotpad && precomputedDotpadMatrix) {
    directPinGrid = Array.from({ length: rows }, () => new Uint8Array(cols));
    for (let cellRow = 0; cellRow < 10; cellRow++) {
      for (let cellCol = 0; cellCol < 30; cellCol++) {
        const mask = precomputedDotpadMatrix[cellRow * 30 + cellCol];
        const px = cellCol * 2;
        const py = cellRow * 4;

        if (mask & 0x01) directPinGrid[py][px] = 1;         // Dot 1
        if (mask & 0x02) directPinGrid[py + 1][px] = 1;     // Dot 2
        if (mask & 0x04) directPinGrid[py + 2][px] = 1;     // Dot 3
        if (mask & 0x08) directPinGrid[py][px + 1] = 1;     // Dot 4
        if (mask & 0x10) directPinGrid[py + 1][px + 1] = 1; // Dot 5
        if (mask & 0x20) directPinGrid[py + 2][px + 1] = 1; // Dot 6
        if (mask & 0x40) directPinGrid[py + 3][px] = 1;     // Dot 7
        if (mask & 0x80) directPinGrid[py + 3][px + 1] = 1; // Dot 8
      }
    }

    // Unpack bottom 20-cell Braille text reading row (rows 42..45)
    if (precomputedBrailleLine && rows >= 44) {
      const bChars = Array.from(precomputedBrailleLine);
      const startCell = Math.max(0, Math.floor((30 - 20) / 2)); // Center 20 cells in 30-cell row
      for (let ci = 0; ci < Math.min(20, bChars.length); ci++) {
        const code = bChars[ci].charCodeAt(0);
        const mask = (code >= 0x2800 && code <= 0x28ff) ? (code - 0x2800) : 0;
        const cellCol = startCell + ci;
        const px = cellCol * 2;
        const py = 42;

        if (mask & 0x01) directPinGrid[py][px] = 1;
        if (mask & 0x02) directPinGrid[py + 1][px] = 1;
        if (mask & 0x04) directPinGrid[py + 2][px] = 1;
        if (mask & 0x08) directPinGrid[py][px + 1] = 1;
        if (mask & 0x10) directPinGrid[py + 1][px + 1] = 1;
        if (mask & 0x20) directPinGrid[py + 2][px + 1] = 1;
        if (mask & 0x40) directPinGrid[py + 3][px] = 1;
        if (mask & 0x80) directPinGrid[py + 3][px + 1] = 1;
      }
    }
  }

  // Render physical pins
  for (let r = 0; r < graphicRows; r++) {
    for (let c = 0; c < cols; c++) {
      let pinActive = false;
      let dominantR = 255, dominantG = 255, dominantB = 255;
      let maxInverted = 0;

      if (directPinGrid) {
        pinActive = directPinGrid[r]?.[c] === 1;
      } else {
        const centerX = Math.floor((c + 0.5) * sampleStepX);
        const centerY = Math.floor((r + 0.5) * sampleStepY);

        const radiusSampleX = Math.max(1, Math.floor(sampleStepX * 0.40));
        const radiusSampleY = Math.max(1, Math.floor(sampleStepY * 0.40));

        for (let dy = -radiusSampleY; dy <= radiusSampleY; dy++) {
          const sy = centerY + dy;
          if (sy < 0 || sy >= renderH) continue;
          for (let dx = -radiusSampleX; dx <= radiusSampleX; dx++) {
            const sx = centerX + dx;
            if (sx < 0 || sx >= renderW) continue;

            const idx = (sy * renderW + sx) * 4;
            const red = highResData[idx];
            const green = highResData[idx + 1];
            const blue = highResData[idx + 2];
            const alpha = highResData[idx + 3];

            if (alpha > 32) {
              const brightness = 0.299 * red + 0.587 * green + 0.114 * blue;
              const inv = (255 - brightness) * (alpha / 255);
              if (inv > maxInverted) {
                maxInverted = inv;
                dominantR = red;
                dominantG = green;
                dominantB = blue;
              }
            }
          }
        }
        const threshold = isMonarch ? 55 : (isTiger ? 10 : 50);
        pinActive = maxInverted >= threshold;
      }

      const cx = (c + 0.5) * stepX;
      const cy = (r + 0.5) * stepY;

      if (!pinActive) {
        // Inactive pin well guide matrix on dynamic displays
        if (isMonarch || isDotpad) {
          ctx.beginPath();
          ctx.arc(cx, cy, pinRadius * 0.35, 0, Math.PI * 2);
          ctx.fillStyle = isDotpad ? '#1e293b' : '#1c2536';
          ctx.fill();
        }
        continue;
      }

      if (isMonarch) {
        // APH Monarch: Silver Actuated Tactile Pin
        ctx.beginPath();
        ctx.arc(cx, cy, pinRadius * 0.9, 0, Math.PI * 2);
        ctx.fillStyle = '#f1f5f9';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 2;
        ctx.fill();
        ctx.shadowBlur = 0;
      } else if (isDotpad) {
        // DotPad 320: High-density dynamic tactile pin matrix
        ctx.save();
        ctx.shadowColor = '#00f0ff';
        ctx.shadowBlur = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, pinRadius * 0.88, 0, Math.PI * 2);
        ctx.fillStyle = '#0284c7';
        ctx.fill();
        ctx.restore();

        // Raised cap
        ctx.beginPath();
        ctx.arc(cx, cy, pinRadius * 0.72, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();

        // Specular highlight
        ctx.beginPath();
        ctx.arc(cx - pinRadius * 0.22, cy - pinRadius * 0.22, pinRadius * 0.28, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.fill();
      } else if (isTiger) {
        // ViewPlus Tiger: 8-Height 3D Variable Relief
        let heightLevel = 1;
        let dotColor = '#94a3b8';

        if (maxInverted >= 210 || (dominantR < 45 && dominantG < 45 && dominantB < 45)) {
          heightLevel = 7;
          dotColor = '#000000';
        } else if (dominantR > 180 && dominantG > 160 && dominantB < 90) {
          heightLevel = 2;
          dotColor = '#d97706';
        } else if (dominantG > dominantR + 25 && dominantG > dominantB + 25) {
          heightLevel = 3;
          dotColor = '#16a34a';
        } else if (dominantB > dominantR + 25 && dominantG > dominantR) {
          heightLevel = 4;
          dotColor = '#0d9488';
        } else if (dominantB > dominantR + 25 && dominantB > dominantG + 25) {
          heightLevel = 5;
          dotColor = '#2563eb';
        } else if (dominantR > dominantG + 35 && dominantR > dominantB + 35) {
          heightLevel = 6;
          dotColor = '#dc2626';
        } else {
          heightLevel = maxInverted >= 175 ? 6 : (
            maxInverted >= 140 ? 5 : (
              maxInverted >= 105 ? 4 : (
                maxInverted >= 70 ? 3 : (
                  maxInverted >= 35 ? 2 : 1
                )
              )
            )
          );
          const TIGER_PALETTE = ['#ffffff', '#94a3b8', '#d97706', '#16a34a', '#0d9488', '#2563eb', '#1e3a8a', '#000000'];
          dotColor = TIGER_PALETTE[heightLevel];
        }

        const rRad = pinRadius * (0.45 + (heightLevel / 7) * 0.65);

        ctx.beginPath();
        ctx.arc(cx + 0.6, cy + 0.8, rRad, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.20)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, rRad, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.fill();

        if (heightLevel === 7) {
          ctx.lineWidth = 0.6;
          ctx.strokeStyle = '#000000';
          ctx.stroke();
        }

        if (heightLevel >= 2) {
          ctx.beginPath();
          ctx.arc(cx - rRad * 0.25, cy - rRad * 0.25, rRad * 0.28, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.fill();
        }
      } else {
        // Index Braille: 1-Bit Uniform Mechanical Dot
        ctx.beginPath();
        ctx.arc(cx + 0.5, cy + 0.6, pinRadius, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, pinRadius, 0, Math.PI * 2);
        ctx.fillStyle = '#1e293b';
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx - pinRadius * 0.28, cy - pinRadius * 0.28, pinRadius * 0.32, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.fill();
      }
    }
  }

  // If DotPad has a reading text line, draw a subtle physical divider between graphic area and text line
  if (isDotpad && precomputedBrailleLine && rows >= 44) {
    const dividerY = 40.5 * stepY;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.0;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(8, dividerY);
    ctx.lineTo(displayWidth - 8, dividerY);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/**
 * Transpiles an SVG vector graphic tailored to a specific target device:
 * - 'viewplus' / 'tiger' / 'aph': 8-Height 3D topography relief (Heights 7, 5, 3, 1).
 * - 'swell' / 'piaf': Solid black outlines, white interiors, 25mm binding margin (MM.bindingMargin).
 * - 'dotpad': Discrete 60x40 pin matrix and 20-cell UEB title embedded in data attributes.
 * - 'monarch': Discrete 64x40 pin matrix embedded in data attributes.
 * - 'index': BANA 1-bit mechanical dot matrix with line patterns.
 * @param {string} svgString
 * @param {Object} [options={}]
 * @returns {Promise<{ svg: string, legend: Array, warnings: Array, matrix?: Uint8Array, brailleLine?: string }>}
 */
export async function transpileTactileSvgForDevice(svgString, options = {}) {
  const target = options.targetDevice || options.embosser || 'dotpad';
  const base = transpileTactileSvg(svgString, options);

  if (target === 'dotpad' || target === 'monarch') {
    const isMonarch = target === 'monarch';
    // R26: the Monarch is 96 x 40 pins (devices.mjs; it was 64), packed 48 x 10 bytes and carried as data-monarch-matrix; the DotPad is 60 x 40 (30 x 10 bytes), data-dotpad-matrix.
    const matrix = isMonarch ? await rasterizeSvgToMonarchCells(base.svg) : await rasterizeSvgToDotPadCells(base.svg);
    const attr = isMonarch ? 'data-monarch-matrix' : 'data-dotpad-matrix';
    const hex = Array.from(matrix, (b) => b.toString(16).padStart(2, '0')).join('');

    let title = options.title || options.alt || '';
    if (!title) {
      const tm = base.svg.match(/<title>([^<]+)<\/title>/i) || base.svg.match(/aria-label=["']([^"']+)["']/i);
      if (tm && tm[1]) title = tm[1];
    }
    const brailleLine = defaultBrailleTranslator(title || 'Tactile Diagram').slice(0, 20).padEnd(20, '⠀');

    let adaptedSvg = base.svg;
    if (adaptedSvg.includes('<svg')) {
      adaptedSvg = adaptedSvg.replace(new RegExp(`\\s${attr}="[0-9a-fA-F]*"`), '');   // never a second copy of an attribute the picture already has
      const hasLine = /\sdata-braille-line=/.test(adaptedSvg);   // the plotter's own reading line is kept
      adaptedSvg = adaptedSvg.replace('<svg', `<svg ${attr}="${hex}"${hasLine ? '' : ` data-braille-line="${brailleLine}"`}`);
    }
    return { ...base, svg: adaptedSvg, matrix, brailleLine };
  }

  return base;
}


// ===== R30/R21a: the tactile graphic card's Textures and Braille labels boxes (kept in this file: every page's precache list and the build already hold it) =====
// The tactile graphic card's two tick boxes (R30/R21a, fable-review-11nov.md; Paul's decisions of 11-13 Nov 2026): "Textures" and "Braille labels".
// They used to be stored and saved and read by nothing. applyGraphicOptions turns a graphic's stored SVG into the SVG to show or export:
//   textures off       every area drawn with a pattern fill (fill="url(#...)") becomes a plain outline: no fill, and a solid outline if it had none;
//   braille labels off the braille label groups are replaced by their print text (the drawing tool's labels: data-t-kind="label"; the transpiler's:
//                      class="tactile-braille-label", which keeps its print text in data-print). A braille label with no print text of its own is kept,
//                      so no label is ever lost.
// It is a transform at render/export time only: the stored SVG is never edited, so turning a box back on gives back exactly what was there. Pure string
// work (no DOM), so the page, the headless tests and the exporters all use the one function. The root element and its data-* attributes (data-key ...) are left alone.

const SHAPE_TAG = /<(rect|circle|ellipse|polygon|path)\b[^>]*>/g;

function plainOutlines(svg) {
  const w = +(MM.outlineStroke * unitsPerMm(svg)).toFixed(3);
  return svg.replace(SHAPE_TAG, (tag) => {
    if (!/fill\s*[=:]\s*["']?url\(/.test(tag)) return tag;
    let t = tag.replace(/fill="url\([^)]*\)"/g, 'fill="none"').replace(/fill='url\([^)]*\)'/g, "fill='none'").replace(/(style="[^"]*?)fill\s*:\s*url\([^)]*\)/g, '$1fill:none');
    const stroke = t.match(/\sstroke="([^"]*)"/);
    if (stroke && stroke[1] !== 'none') return t;
    const outline = `stroke="#000" stroke-width="${w}"`;
    if (stroke) return t.replace(/\sstroke="none"/, ` ${outline}`);
    return t.replace(/\s*\/?>$/, (end) => ` ${outline}${end.trim() === '/>' ? '/>' : '>'}`);
  });
}

function printLabels(svg) {
  // the drawing tool's labels: the braille <text> becomes the print text, drawn at its natural width
  svg = svg.replace(/(<g\b[^>]*\sdata-t-kind="label"[^>]*\sdata-print="([^"]*)"[^>]*>)([\s\S]*?)(<\/g>)/g, (all, open, print, inner, close) => {
    if (!/<text\b/.test(inner)) return all;
    const text = inner.replace(/<text\b([^>]*)>[\s\S]*?<\/text>/, (_, attrs) => {
      const fs = attrs.match(/font-size="([\d.]+)"/);
      let a = attrs.replace(/\s(textLength|lengthAdjust)="[^"]*"/g, '');
      if (fs) a = a.replace(fs[0], `font-size="${+(parseFloat(fs[1]) * 0.55).toFixed(2)}"`);
      return `<text${a}>${print}</text>`;
    });
    return open + text + close;
  });
  // the transpiler's labels: a group of plates and dots, with its print text in data-print
  return svg.replace(/<g\b[^>]*\sclass="tactile-braille-label"[^>]*>[\s\S]*?<\/g>/g, (g) => {
    const print = g.match(/\sdata-print="([^"]*)"/);
    const r = g.match(/<rect\b[^>]*\sx="(-?[\d.]+)"[^>]*\sy="(-?[\d.]+)"[^>]*\swidth="([\d.]+)"[^>]*\sheight="([\d.]+)"/)
      || g.match(/<rect\b[^>]*\sx="(-?[\d.]+)"\s+y="(-?[\d.]+)"\s+width="([\d.]+)"\s+height="([\d.]+)"/);
    if (!print || !print[1] || !r) return g;
    const [, x, y, , h] = r;
    return `<text class="tactile-print-label" x="${x}" y="${(+y + +h / 2).toFixed(2)}" font-size="${(+h * 0.55).toFixed(2)}" dominant-baseline="central" fill="#000">${print[1]}</text>`;
  });
}

/**
 * @param {string} svg the stored SVG
 * @param {{ textures?: boolean, brailleLabels?: boolean }} [opts] false switches that part off (anything else leaves it on)
 * @returns {string} the SVG to show or export
 */
export function applyGraphicOptions(svg, opts = {}) {
  if (typeof svg !== 'string' || !svg) return svg;
  let out = svg;
  if (opts.textures === false) out = plainOutlines(out);
  if (opts.brailleLabels === false) out = printLabels(out);
  return out;
}

/**
 * The two boxes as the saved file carries them. A tactile graphic is saved as its SVG (an <img> holding a data URI), and nothing else of the card survives a save
 * and reopen, so a box that is OFF is written on the SVG's root as data-textures="off" / data-braille-labels="off" - at save time only, on the copy that goes into
 * the file; the SVG in the editor stays as it is. markGraphicOptions replaces any marker already there; readGraphicOptions is what a reopen reads (both default on).
 */
export function markGraphicOptions(svg, opts = {}) {
  if (typeof svg !== 'string') return svg;
  return svg.replace(/<svg\b[^>]*>/i, (root) => {
    const r = root.replace(/\sdata-(textures|braille-labels)="[^"]*"/g, '');
    const add = `${opts.textures === false ? ' data-textures="off"' : ''}${opts.brailleLabels === false ? ' data-braille-labels="off"' : ''}`;
    return add ? r.replace(/\s*(\/?)>$/, `${add}$1>`) : r;
  });
}
export function readGraphicOptions(svg) {
  const root = (String(svg || '').match(/<svg\b[^>]*>/i) || [''])[0];
  return { textures: !/\sdata-textures="off"/.test(root), brailleLabels: !/\sdata-braille-labels="off"/.test(root) };
}
