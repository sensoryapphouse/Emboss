// Mathematical Function to Tactile SVG & Discrete Display Plotter for Emboss.
// Takes LaTeX or standard algebraic expressions (e.g. "x^2 - 4", "y = \sin(x)", "\frac{1}{2}x + 3")
// and generates mathematically exact tactile coordinate graphs:
// 1. Direct 60x40 discrete pin-grid plotting for dynamic displays (DotPad 320, Monarch) with
//    crisp 1-pin axes, 1-pin ticks, continuous Bresenham curves, and discrete Braille cell injection.
// 2. Isotropic 1:1 aspect ratio tactile SVG graphs with BANA/UKAAF compliance for paper embossers.
// 3. UEB Math formula encoding for the dedicated 20-cell Braille text reading row.

import { transpileTactileSvg, defaultBrailleTranslator } from './tactile-svg.mjs';
import { charToDotMask } from './tactile-display.mjs';
import { graphicsGrid, targetFlags } from './devices.mjs';
import { MM, PIN, LINE_DASHES } from './tactile-rules.mjs';   // R25: the one set of tactile rules, in millimetres

// The viewBox is in millimetres; the width and height attributes (unitless, so screen pixels, as the drawing tool's own SVGs do) only set the size on screen:
// 2 pixels to the millimetre makes the graph the size it was before R25, so it fits the editor's graphic card.
const SCREEN_PX_PER_MM = 2;
const DOTPAD_GRID = graphicsGrid('dotpad');     // 60 x 40 pins

// ---- R26: the geometry the paper graph is laid out with (millimetres) ----
const CELL_W = MM.dot + 2 * MM.dotR;              // one braille cell, dot edge to dot edge
const CELL_H = 2 * MM.dot + 2 * MM.dotR;          // three dot rows
const PLATE = MM.haloGap / 2;                     // the white plate round a label cell (tactile-svg.mjs; the neighbour supplies the other half of 3.4.3.13's 3 mm)
const DIGIT_CELL = /[⠁⠃⠉⠙⠑⠋⠛⠓⠊⠚]/;   // braille a-j: the cells of the digits 1-9, 0
// Samples for the line styles in the key, as braille cells for the BRF (5.8.4.3): solid, dashed, dotted, dash-dot.
const KEY_SAMPLES = ['⠤⠤⠤⠤', '⠤⠤⠀⠤', '⠐⠀⠐⠀', '⠤⠀⠐⠀'];
const brlWidth = (brl) => { const n = Array.from(String(brl)).length; return n ? (n - 1) * MM.cell + CELL_W : 0; };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtNum = (v) => { const r = +Number(v).toFixed(6); return String(Object.is(r, -0) ? 0 : r); };
/** Round tick/grid steps (1, 2, 5 times a power of ten) from `lo` up to `hi`. */
function niceSteps(lo, hi) {
  const out = [];
  for (let e = Math.floor(Math.log10(Math.max(lo, 1e-9))) - 1; e <= Math.ceil(Math.log10(Math.max(hi, 1e-9))) + 1; e++) {
    for (const m of [1, 2, 5]) out.push(+(m * 10 ** e).toFixed(9));
  }
  const ok = out.filter((s) => s >= lo * 0.999 && s <= hi * 1.001).sort((a, b) => a - b);
  return ok.length ? ok : [hi || 1];
}
/** Multiples of `step` inside [min, max], not 0 (the axes cross there). */
function tickValues(min, max, step) {
  const out = [];
  for (let k = Math.ceil(min / step - 1e-9); k <= Math.floor(max / step + 1e-9); k++) if (k !== 0) out.push(+(k * step).toFixed(9));
  return out;
}
/** Liang-Barsky: the part of segment p0-p1 inside box {l,t,r,b}, or null. */
function clipSegment(p0, p1, box) {
  let t0 = 0, t1 = 1;
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  for (const [p, q] of [[-dx, p0[0] - box.l], [dx, box.r - p0[0]], [-dy, p0[1] - box.t], [dy, box.b - p0[1]]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [[p0[0] + t0 * dx, p0[1] + t0 * dy], [p0[0] + t1 * dx, p0[1] + t1 * dy]];
}
function densify(a, b, step) {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
  const out = [];
  for (let i = 0; i <= n; i++) out.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
  return out;
}
const ptBoxDist = (p, bx) => Math.hypot(Math.max(bx.x - p[0], 0, p[0] - bx.r), Math.max(bx.y - p[1], 0, p[1] - bx.b));
const MONARCH_GRID = graphicsGrid('monarch');   // 96 x 40 pins (R24)

/**
 * R30/R21a (fable-review-11nov.md): the typed form of a function ("x^2 - 4", "sin(x)", "sqrt(x)/2") as LaTeX, so the key of a graph can carry it as maths
 * and the BRF can braille it in the document's maths code instead of the typed caret. Input that is already LaTeX (it has a backslash) only loses its spaces.
 * @param {string} s the right-hand side of the equation, as typed
 * @returns {string} LaTeX
 */
export function plainToLatex(s) {
  let t = String(s || '').trim();
  if (!t) return '';
  if (t.includes('\\')) return t.replace(/\s+/g, ' ');
  t = t.replace(/\s+/g, '');
  // sqrt(...) and abs(...) with balanced brackets
  const wrap = (name, open, close) => {
    for (;;) {
      const i = t.search(new RegExp(`\\b${name}\\(`));
      if (i < 0) return;
      let depth = 0, j = i + name.length;
      for (; j < t.length; j++) { if (t[j] === '(') depth++; else if (t[j] === ')' && --depth === 0) break; }
      if (j >= t.length) return;
      t = t.slice(0, i) + open + t.slice(i + name.length + 1, j) + close + t.slice(j + 1);
    }
  };
  wrap('sqrt', '\\sqrt{', '}');
  wrap('abs', '\\left|', '\\right|');
  t = t.replace(/\b(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|cot|sec|csc|ln|log|exp)\b/g, '\\$1')
    .replace(/\bpi\b/g, '\\pi')
    .replace(/\*/g, '\\cdot ')
    .replace(/\^(-?[A-Za-z0-9.]+|\([^()]*\))/g, (_, e) => `^{${e.replace(/^\((.*)\)$/, '$1')}}`);
  return t;
}

/**
 * Normalizes LaTeX math strings into standard evaluatable JavaScript math expressions.
 * @param {string} latex 
 * @returns {string} Clean JS expression in terms of x
 */
export function latexToMathJs(latex) {
  if (!latex) return '';
  let expr = String(latex).trim();

  // Strip "y =", "f(x) =", "g(x) =" prefix
  expr = expr.replace(/^(y\s*=|f\s*\(\s*x\s*\)\s*=|g\s*\(\s*x\s*\)\s*=)\s*/i, '');

  // Handle \cdot or \times
  expr = expr.replace(/\\cdot|\\times/g, ' * ');

  // Handle implicit multiplication before functions, radicals, or e^
  expr = expr.replace(/(\d+)\s*\\?(sin|cos|tan|ln|log|exp|abs|sqrt|cbrt)\b/g, '$1 * $2');
  expr = expr.replace(/(\d+)\s*\\?e\^/g, '$1 * e^');
  expr = expr.replace(/([)])\s*\\?(sin|cos|tan|ln|log|exp|abs|sqrt|cbrt)\b/g, '$1 * $2');

  // Balanced fraction parser \frac{numerator}{denominator}
  let fracIdx = 0;
  while ((fracIdx = expr.indexOf('\\frac')) !== -1) {
    let p = fracIdx + 5;
    while (p < expr.length && /\s/.test(expr[p])) p++;
    if (expr[p] !== '{') break;
    let numStart = p + 1;
    let depth = 1;
    p++;
    while (p < expr.length && depth > 0) {
      if (expr[p] === '{') depth++;
      else if (expr[p] === '}') depth--;
      p++;
    }
    let numEnd = p - 1;
    let numerator = expr.slice(numStart, numEnd);

    while (p < expr.length && /\s/.test(expr[p])) p++;
    if (expr[p] !== '{') break;
    let denStart = p + 1;
    depth = 1;
    p++;
    while (p < expr.length && depth > 0) {
      if (expr[p] === '{') depth++;
      else if (expr[p] === '}') depth--;
      p++;
    }
    let denEnd = p - 1;
    let denominator = expr.slice(denStart, denEnd);

    let replacement = `((${numerator})/(${denominator}))`;
    expr = expr.slice(0, fracIdx) + replacement + expr.slice(p);
  }

  // Handle nth root \sqrt[n]{x}
  expr = expr.replace(/\\sqrt\[3\]\{([^{}]+)\}/g, 'Math.cbrt($1)');
  expr = expr.replace(/\\sqrt\[([0-9.]+)\]\{([^{}]+)\}/g, 'Math.pow($2, 1/($1))');

  // Handle square root \sqrt{...}
  expr = expr.replace(/\\sqrt\{([^{}]+)\}/g, 'sqrt($1)');
  expr = expr.replace(/\\sqrt\s*([a-zA-Z0-9.]+)/g, 'sqrt($1)');

  // Handle nested absolute value \left| ... \right| or | ... |
  while (/\\left\|([^|]+)\\right\|/.test(expr)) {
    expr = expr.replace(/\\left\|([^|]+)\\right\|/g, 'Math.abs($1)');
  }
  while (/\|([^|]+)\|/.test(expr)) {
    expr = expr.replace(/\|([^|]+)\|/g, 'Math.abs($1)');
  }

  // Handle e^x, e^{...} -> Math.exp(...)
  expr = expr.replace(/(?<![a-zA-Z0-9_])e\^\{([^{}]+)\}/g, 'Math.exp($1)');
  expr = expr.replace(/(?<![a-zA-Z0-9_])e\^([a-zA-Z0-9_.-]+)/g, 'Math.exp($1)');

  // Handle powers: x^{2} -> x ** (2), x^2 -> x ** (2)
  expr = expr.replace(/\^\{([^{}]+)\}/g, ' ** ($1)');
  expr = expr.replace(/\^([0-9a-zA-Z.]+)/g, ' ** ($1)');

  // Disambiguate unary minus before exponentiation: -x ** (2) -> -1 * ((x) ** (2))
  expr = expr.replace(/(^|[+\-*/(,=])\s*-\s*([a-zA-Z0-9_.]+)\s*\*\*\s*(\([^()]+\)|[a-zA-Z0-9_.]+)/g, '$1 -1 * (($2) ** $3)');

  // Strip backslashes from known functions
  expr = expr.replace(/\\(sin|cos|tan|ln|log|exp|abs|sqrt|cbrt)\b/g, '$1');
  expr = expr.replace(/\\pi\b/g, 'Math.PI');
  expr = expr.replace(/\\e\b/g, 'Math.E');

  // Wrap functions with Math namespace
  expr = expr.replace(/(?<!\.)\b(sin|cos|tan|exp|abs|sqrt|cbrt)\s*\(/g, 'Math.$1(');
  expr = expr.replace(/(?<!\.)\bln\s*\(/g, 'Math.log(');
  expr = expr.replace(/(?<!\.)\blog\s*\(/g, 'Math.log10(');

  // Handle implicit multiplication (e.g. 2x -> 2*x, 3(x) -> 3*(x), )x -> )*x)
  expr = expr.replace(/(\d+)\s*([xXtT])/g, '$1 * $2');
  expr = expr.replace(/(^|[^a-zA-Z0-9_.])(\d+)\s*\(/g, '$1$2 * (');
  expr = expr.replace(/([)])\s*([xXtT0-9(])/g, '$1 * $2');
  expr = expr.replace(/([)])\s*Math\./g, '$1 * Math.');
  expr = expr.replace(/\b([xX])\s*([(])/g, '$1 * $2');

  return expr;
}

/**
 * Evaluates an algebraic function for a given x value.
 * @param {string} jsExpr - Expression in terms of x
 * @param {number} x - Input value
 * @returns {number|null} Output value, or null if undefined/infinity/NaN
 */
export function evaluateFunction(jsExpr, x) {
  try {
    const fn = new Function('x', 'Math', `return (${jsExpr});`);
    const y = fn(x, Math);
    if (typeof y !== 'number' || isNaN(y) || !isFinite(y)) return null;
    return y;
  } catch (_) {
    return null;
  }
}

/**
 * Checks if a LaTeX math expression represents a plottable algebraic function of x.
 * @param {string} latex 
 * @returns {boolean}
 */
export function isPlottableEquation(latex) {
  if (!latex || typeof latex !== 'string') return false;
  const s = latex.trim();
  if (s.length < 1) return false;

  // Reject matrices, tables, cases, multi-equations
  if (s.includes('\\begin{') || s.includes('\\matrix') || s.includes('\\pmatrix') || s.includes('\\bmatrix') || s.includes('\\cases') || s.includes('\\\\')) {
    return false;
  }

  // Reject summation, product, integral without clear single-variable function format
  if (s.includes('\\sum') || s.includes('\\prod') || s.includes('\\int')) {
    return false;
  }

  // Must contain an independent variable (x, t, or theta)
  // R26: "2x + 1" has an x too (\b[xX]\b missed it: no word boundary between a digit and x), so the Graph dialog refused the most ordinary line there is.
  if (!/(?<![A-Za-z\\])[xX](?![A-Za-z])|[tT]|\\theta/.test(s)) {
    return false;
  }

  const expr = latexToMathJs(s);
  if (!expr) return false;

  const testVal1 = evaluateFunction(expr, 1);
  const testVal2 = evaluateFunction(expr, 2);
  return (testVal1 !== null && typeof testVal1 === 'number') || (testVal2 !== null && typeof testVal2 === 'number');
}

/**
 * Formats a clean UEB Math representation of the equation for the 20-cell text row (Line 0 on DotPad).
 * @param {string[]} eqList
 * @param {Array<{ type: string, x: number, y: number }>} [pois]
 * @returns {string} 20-character padded Unicode Braille string
 */
export function formatUebMathLine(eqList = [], pois = []) {
  if (!eqList.length) eqList = ['x'];
  let firstEq = eqList[0].replace(/^(y\s*=|f\(x\)\s*=|g\(x\)\s*=)\s*/i, '').trim();

  // Convert LaTeX math constructs into UEB equivalents
  firstEq = firstEq.replace(/\\?frac\{([^{}]+)\}\{([^{}]+)\}/g, '⠹$1⠐⠌$2⠼');
  firstEq = firstEq.replace(/\\?sqrt\{([^{}]+)\}/g, '⠜$1⠻');
  firstEq = firstEq.replace(/\\?sqrt\s*([a-zA-Z0-9]+)/g, '⠜$1⠻');
  firstEq = firstEq.replace(/\\?ln\b/g, '⠇⠝');
  firstEq = firstEq.replace(/\\?log\b/g, '⠇⠕⠛');
  firstEq = firstEq.replace(/\\?sin\b/g, '⠎⠊⠝');
  firstEq = firstEq.replace(/\\?cos\b/g, '⠉⠕⠎');
  firstEq = firstEq.replace(/\\?tan\b/g, '⠞⠁⠝');
  firstEq = firstEq.replace(/\be\^x\b/g, '⠑⠔⠭');
  firstEq = firstEq.replace(/\be\^\{([^{}]+)\}/g, '⠑⠔$1');
  firstEq = firstEq.replace(/\be\^([a-zA-Z0-9.]+)/g, '⠑⠔$1');

  // Convert formula tokens to UEB Math:
  let formulaUeb = '⠰⠰⠰⠽⠀⠐⠶⠀';
  let formattedExpr = firstEq
    .replace(/\^2\b/g, '⠔⠼⠃')
    .replace(/\^3\b/g, '⠔⠼⠉')
    .replace(/\^([0-9]+)/g, (_, n) => `⠔${defaultBrailleTranslator(n)}`)
    .replace(/\bx\b/g, '⠭')
    .replace(/\+/g, '⠐⠬')
    .replace(/-/g, '⠐⠤')
    .replace(/\*/g, '⠐⠡')
    .replace(/\//g, '⠐⠌')
    .replace(/(\d+)/g, (m) => defaultBrailleTranslator(m));

  formulaUeb += formattedExpr + '⠰⠄';

  // If there are roots, append them if space permits
  const roots = (pois || []).filter((p) => p.type === 'root');
  if (roots.length > 0 && formulaUeb.length <= 13) {
    const rootStrs = roots.slice(0, 2).map((r) => defaultBrailleTranslator(r.x.toFixed(0)));
    const withRoots = `${formulaUeb}⠀${rootStrs.join('⠂')}`;
    if (withRoots.length <= 20) {
      return withRoots.slice(0, 20).padEnd(20, '⠀');
    }
  }

  return formulaUeb.slice(0, 20).padEnd(20, '⠀');
}

/**
 * Computes optimal, feature-centric domain and range bounds for tactile coordinate graphing.
 * Uses roots, extrema, and intercepts to frame curves cleanly without extreme distortion or squishing.
 * @param {string[]} eqList
 * @param {Object} opts
 * @returns {{ xMin: number, xMax: number, yMin: number, yMax: number }}
 */
export function calculateOptimalPlotBounds(eqList, opts = {}) {
  if (typeof opts.xMin === 'number' && typeof opts.xMax === 'number' &&
      typeof opts.yMin === 'number' && typeof opts.yMax === 'number') {
    return { xMin: opts.xMin, xMax: opts.xMax, yMin: opts.yMin, yMax: opts.yMax };
  }

  // Normalize and split any comma-separated equations
  const normalizedEqList = (Array.isArray(eqList) ? eqList : [eqList])
    .flatMap((s) => String(s || '').split(/[,;]+/))
    .map((s) => s.trim())
    .filter(Boolean);

  if (!normalizedEqList.length) normalizedEqList.push('x');

  const widthPins = opts.widthPins || (opts.width ? Math.round(opts.width / 7) : 60);
  const heightPins = opts.heightPins || (opts.height ? Math.round(opts.height / 7) : 40);
  const availW = Math.max(16, widthPins - 8);
  const availH = Math.max(16, heightPins - 8);
  const aspect = availW / availH; // 1.5 for DotPad (60x40), 2.4 for Monarch (96x40)

  const evalStep = 0.05;
  const features = [];
  const yAtZero = [];
  let isTrig = false;

  normalizedEqList.forEach((eqStr) => {
    if (/sin|cos|tan/i.test(eqStr)) isTrig = true;
    const expr = latexToMathJs(eqStr);
    let prevY = null;
    let prevSlope = null;

    const y0 = evaluateFunction(expr, 0);
    if (y0 !== null && isFinite(y0)) yAtZero.push(y0);

    for (let x = -10; x <= 10.001; x += evalStep) {
      const y = evaluateFunction(expr, x);
      if (y !== null && isFinite(y)) {
        // Detect Root (sign change in y)
        if (prevY !== null && ((prevY < 0 && y >= 0) || (prevY > 0 && y <= 0))) {
          const rootX = x - evalStep * (y / (y - prevY));
          features.push({ type: 'root', x: rootX, y: 0 });
        }
        // Detect Extrema / Vertex
        if (prevY !== null) {
          const slope = (y - prevY) / evalStep;
          if (prevSlope !== null && ((prevSlope > 0 && slope < 0) || (prevSlope < 0 && slope > 0))) {
            features.push({ type: 'extrema', x, y });
          }
          prevSlope = slope;
        }
        prevY = y;
      } else {
        prevY = null;
        prevSlope = null;
      }
    }
  });

  const nearFeatures = features.filter((f) => Math.abs(f.x) <= 8 && Math.abs(f.y) <= 12);

  let spanY = 5;
  if (isTrig) {
    spanY = 2.5;
  } else if (nearFeatures.length > 0) {
    const minFy = Math.min(...nearFeatures.map(f => f.y));
    const maxFy = Math.max(...nearFeatures.map(f => f.y));
    const maxAbsY = Math.max(Math.abs(minFy), Math.abs(maxFy), 1.5);
    spanY = Math.min(8, Math.max(3, Math.ceil(maxAbsY + 1.2)));
  } else if (yAtZero.length > 0) {
    const y0 = yAtZero[0];
    spanY = Math.min(8, Math.max(3, Math.ceil(Math.abs(y0) + 1.5)));
  }

  let spanX = Math.round(spanY * aspect);
  if (!isTrig && nearFeatures.length > 0) {
    const minFx = Math.min(...nearFeatures.map(f => f.x));
    const maxFx = Math.max(...nearFeatures.map(f => f.x));
    const maxAbsX = Math.max(Math.abs(minFx), Math.abs(maxFx), 2);
    spanX = Math.max(spanX, Math.ceil(maxAbsX + 1.5));
    spanY = Math.max(spanY, Math.round(spanX / aspect));
  } else if (isTrig) {
    spanX = Math.max(spanX, 7);
  }

  const xMin = typeof opts.xMin === 'number' ? opts.xMin : -spanX;
  const xMax = typeof opts.xMax === 'number' ? opts.xMax : spanX;
  const yMin = typeof opts.yMin === 'number' ? opts.yMin : -spanY;
  const yMax = typeof opts.yMax === 'number' ? opts.yMax : spanY;

  return { xMin, xMax, yMin, yMax };
}

/**
 * Direct Discrete Pin-Grid Math Plotter for DotPad (60x40 pins, 30x10 cells) and Monarch (96x40 pins).
 * Plots functions directly onto a 2D pin array with 100% mathematical precision:
 * - 1:1 isotropic aspect ratio (no horizontal stretching or flattening)
 * - Single-pin wide axes ($x=x_0$, $y=y_0$) with clean 1-pin arrowheads
 * - 1-pin tick marks at integer units
 * - Unbroken, single-pin continuous curve paths using Bresenham's line algorithm
 * - Standard discrete Braille cell injection for 'y' and 'x' axis labels with cleared halos
 * 
 * @param {string} latexOrExpr
 * @param {Object} [opts]
 * @returns {{ matrix: Uint8Array, brailleLine: string, widthPins: number, heightPins: number, pins: Uint8Array, pointsOfInterest: Array }}
 */
export function plotFunctionToPinGrid(latexOrExpr, opts = {}) {
  const eqList = String(latexOrExpr || '')
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (!eqList.length) eqList.push('x');

  const widthPins = opts.widthPins || 60;   // DotPad 320 = 60 pins (30 cells)
  const heightPins = opts.heightPins || 40; // DotPad 320 = 40 pins (10 rows)
  const numCellsW = Math.floor(widthPins / 2);
  const numCellsH = Math.floor(heightPins / 4);

  // 1. Evaluate optimal bounds and sample curves
  const bounds = calculateOptimalPlotBounds(eqList, opts);
  const xMin = bounds.xMin;
  const xMax = bounds.xMax;
  const yMin = bounds.yMin;
  const yMax = bounds.yMax;

  const curves = [];
  const pointsOfInterest = [];

  const evalStep = 0.05;
  eqList.forEach((eqStr) => {
    const expr = latexToMathJs(eqStr);
    const pts = [];
    let prevY = null;
    let prevSlope = null;

    for (let x = xMin; x <= xMax + 0.001; x += evalStep) {
      const y = evaluateFunction(expr, x);
      if (y !== null && isFinite(y)) {
        pts.push({ x, y });

        // Detect Root (sign change in y)
        if (prevY !== null && ((prevY < 0 && y >= 0) || (prevY > 0 && y <= 0))) {
          const rootX = x - evalStep * (y / (y - prevY));
          pointsOfInterest.push({ type: 'root', x: rootX, y: 0 });
        }

        // Detect Extrema / Vertex (slope sign change)
        if (prevY !== null) {
          const slope = (y - prevY) / evalStep;
          if (prevSlope !== null && ((prevSlope > 0 && slope < 0) || (prevSlope < 0 && slope > 0))) {
            // Refine vertex/extrema using 3-point parabolic interpolation for exact mathematical coordinate
            const prev2Y = pts[pts.length - 3]?.y;
            let extX = x - evalStep;
            let extY = prevY;
            if (prev2Y !== undefined && prev2Y !== null) {
              const denom = 2 * (prev2Y - 2 * prevY + y);
              if (Math.abs(denom) > 1e-9) {
                const delta = ((prev2Y - y) * evalStep) / denom;
                if (Math.abs(delta) <= evalStep) {
                  extX = (x - evalStep) + delta;
                  const refinedY = evaluateFunction(expr, extX);
                  if (refinedY !== null && isFinite(refinedY)) extY = refinedY;
                }
              }
            }
            // Snap near-integers (e.g. -0.9999999 -> -1.0)
            if (Math.abs(extX - Math.round(extX)) < 1e-4) {
              extX = Math.round(extX);
              const snappedY = evaluateFunction(expr, extX);
              if (snappedY !== null && isFinite(snappedY)) extY = snappedY;
            }
            if (Math.abs(extY - Math.round(extY)) < 1e-4) extY = Math.round(extY);
            pointsOfInterest.push({ type: 'extrema', x: extX, y: extY });
          }
          prevSlope = slope;
        }
        prevY = y;
      } else {
        pts.push({ x, y: null });
        prevY = null;
        prevSlope = null;
      }
    }
    curves.push({ expr, pts });
  });

  // 2. Compute isotropic 1:1 scale
  // Reserve margin for arrowheads and braille labels (4 pins margin)
  const marginPinsX = 4;
  const marginPinsY = 4;
  const availablePinsW = widthPins - 2 * marginPinsX;
  const availablePinsH = heightPins - 2 * marginPinsY;

  const xRange = xMax - xMin;
  const yRange = yMax - yMin;

  const scaleX = availablePinsW / xRange;
  const scaleY = availablePinsH / yRange;
  // Strictly locked 1:1 aspect ratio: 1 math unit in X == 1 math unit in Y
  const scale = Math.min(scaleX, scaleY);

  // Pin origin (0, 0)
  const originPinX = Math.round(widthPins / 2 - ((xMin + xMax) / 2) * scale);
  const originPinY = Math.round(heightPins / 2 + ((yMin + yMax) / 2) * scale);

  const toPinX = (x) => Math.round(originPinX + x * scale);
  const toPinY = (y) => Math.round(originPinY - y * scale);

  // Pin Buffer (60 x 40)
  const pins = new Uint8Array(widthPins * heightPins);
  const setPin = (x, y) => {
    if (x >= 0 && x < widthPins && y >= 0 && y < heightPins) pins[y * widthPins + x] = 1;
  };
  const clearPin = (x, y) => {
    if (x >= 0 && x < widthPins && y >= 0 && y < heightPins) pins[y * widthPins + x] = 0;
  };
  const getPin = (x, y) => {
    if (x >= 0 && x < widthPins && y >= 0 && y < heightPins) return pins[y * widthPins + x];
    return 0;
  };
  const labelBoxes = [];   // the clear box (PIN.labelClear pins all round) of each braille label drawn; ticks keep out of them

  // 3. Helper to draw Single-Pin X and Y Axes with 1-Pin Arrowheads and Ticks
  const minAxisX = Math.max(2, toPinX(xMin));
  const maxAxisX = Math.min(widthPins - 3, toPinX(xMax));
  const minAxisY = Math.max(2, toPinY(yMax));
  const maxAxisY = Math.min(heightPins - 3, toPinY(yMin));

  const drawAxesAndTicks = () => {
    // X-Axis (row = originPinY)
    if (originPinY >= 0 && originPinY < heightPins) {
      for (let px = minAxisX; px <= maxAxisX; px++) {
        setPin(px, originPinY);
      }
      // X-Axis Arrowhead at maxAxisX
      setPin(maxAxisX - 1, originPinY - 1);
      setPin(maxAxisX, originPinY);
      setPin(maxAxisX - 1, originPinY + 1);
    }

    // Y-Axis (col = originPinX)
    if (originPinX >= 0 && originPinX < widthPins) {
      for (let py = minAxisY; py <= maxAxisY; py++) {
        setPin(originPinX, py);
      }
      // Y-Axis Arrowhead at minAxisY (top)
      setPin(originPinX - 1, minAxisY + 1);
      setPin(originPinX, minAxisY);
      setPin(originPinX + 1, minAxisY + 1);
    }

    // 4. Draw tick marks on the tactile rules (tactile-rules.mjs PIN): PIN.tickReach pins each side of the axis (3.4.3.4), at least PIN.tickSpacing pins
    // apart (3.4.3.9: the first of 1, 2, 5, 10 ... units that is far enough apart), and never into a label's clear box (3.4.3.12).
    const steps = []; for (let f = 1; f <= 1000; f *= 10) steps.push(f, 2 * f, 5 * f);
    const tickStep = steps.find((s) => s * scale >= PIN.tickSpacing) ?? 1000;
    const tickPin = (px, py) => { if (!labelBoxes.some((b) => px >= b.x0 && px <= b.x1 && py >= b.y0 && py <= b.y1)) setPin(px, py); };
    for (let x = Math.ceil(xMin); x <= Math.floor(xMax); x += tickStep) {
      if (x === 0) continue;
      const px = toPinX(x);
      if (px >= minAxisX + 1 && px <= maxAxisX - 2 && originPinY >= 0 && originPinY < heightPins) {
        for (let d = 1; d <= PIN.tickReach; d++) { tickPin(px, originPinY - d); tickPin(px, originPinY + d); }
      }
    }

    for (let y = Math.ceil(yMin); y <= Math.floor(yMax); y += tickStep) {
      if (y === 0) continue;
      const py = toPinY(y);
      if (py >= minAxisY + 2 && py <= maxAxisY - 1 && originPinX >= 0 && originPinX < widthPins) {
        for (let d = 1; d <= PIN.tickReach; d++) { tickPin(originPinX - d, py); tickPin(originPinX + d, py); }
      }
    }
  };

  // 5. Draw Continuous Function Curves (Bresenham's Line Algorithm)
  const drawBresenhamLine = (x0, y0, x1, y1, pattern = 'solid') => {
    let dx = Math.abs(x1 - x0);
    let dy = Math.abs(y1 - y0);
    let sx = x0 < x1 ? 1 : -1;
    let sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let stepCount = 0;

    while (true) {
      let draw = true;
      if (pattern === 'dashed') {
        draw = (stepCount % 5) < 3; // 3 pins on, 2 pins off
      } else if (pattern === 'dotted') {
        draw = (stepCount % 3) === 0; // 1 pin on, 2 pins off
      }
      if (draw) setPin(x0, y0);
      stepCount++;

      if (x0 === x1 && y0 === y1) break;
      let e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
  };

  const PATTERNS = ['solid', 'dashed', 'dotted', 'solid'];
  curves.forEach((curve, curveIdx) => {
    const pattern = PATTERNS[curveIdx % PATTERNS.length];
    let prevPx = null;
    let prevPy = null;

    // High density sampling (0.25 pin step in x)
    const pinSampleStep = 0.25 / scale;
    for (let x = xMin; x <= xMax + 0.001; x += pinSampleStep) {
      const y = evaluateFunction(curve.expr, x);
      if (y !== null && isFinite(y) && y >= yMin - 2 && y <= yMax + 2) {
        const px = toPinX(x);
        const py = toPinY(y);
        if (prevPx !== null && prevPy !== null) {
          // Connect consecutive points with Bresenham line
          drawBresenhamLine(prevPx, prevPy, px, py, pattern);
        } else {
          setPin(px, py);
        }
        prevPx = px;
        prevPy = py;
      } else {
        prevPx = null;
        prevPy = null;
      }
    }
  });

  // 6. Points of Interest Markers (Roots & Extrema)
  if (opts.showPoints !== false) {
    pointsOfInterest.forEach((poi) => {
      const px = toPinX(poi.x);
      const py = toPinY(poi.y);
      if (px >= 2 && px < widthPins - 2 && py >= 2 && py < heightPins - 2) {
        if (poi.type === 'root') {
          // Solid cross/diamond root marker
          setPin(px, py);
          setPin(px - 1, py);
          setPin(px + 1, py);
          setPin(px, py - 1);
          setPin(px, py + 1);
        } else {
          // Hollow ring vertex marker
          setPin(px - 1, py - 1);
          setPin(px, py - 1);
          setPin(px + 1, py - 1);
          setPin(px - 1, py + 1);
          setPin(px, py + 1);
          setPin(px + 1, py + 1);
          setPin(px - 1, py);
          setPin(px + 1, py);
          clearPin(px, py);
        }
      }
    });
  }

  // 7. Inject Standard Discrete Braille Cells for 'y' and 'x' Labels with Cleared Halo
  const drawBrailleLabel = (startPx, startPy, textOrChars) => {
    const str = typeof textOrChars === 'string' ? textOrChars : String.fromCharCode(textOrChars);
    const chars = Array.from(str);

    chars.forEach((ch, idx) => {
      const mask = charToDotMask(ch);
      const px = startPx + (idx * 3); // 2 pins for cell + 1 pin blank column spacer
      const py = startPy;

      if (px < 0 || px >= widthPins - 1 || py < 0 || py >= heightPins - 3) return;

      // Clear a protective gutter of PIN.labelClear pins round the cell (3.4.3.12) and keep ticks out of it
      const gc = PIN.labelClear;
      labelBoxes.push({ x0: px - gc, x1: px + 1 + gc, y0: py - gc, y1: py + 3 + gc });
      for (let dy = -gc; dy <= 3 + gc; dy++) {
        for (let dx = -gc; dx <= 1 + gc; dx++) {
          clearPin(px + dx, py + dy);
        }
      }

      // Set discrete Braille dots (1 pin per dot)
      if (mask & 0x01) setPin(px, py);           // Dot 1
      if (mask & 0x02) setPin(px, py + 1);       // Dot 2
      if (mask & 0x04) setPin(px, py + 2);       // Dot 3
      if (mask & 0x08) setPin(px + 1, py);       // Dot 4
      if (mask & 0x10) setPin(px + 1, py + 1);   // Dot 5
      if (mask & 0x20) setPin(px + 1, py + 2);   // Dot 6
      if (mask & 0x40) setPin(px, py + 3);       // Dot 7
      if (mask & 0x80) setPin(px + 1, py + 3);   // Dot 8
    });
  };

  const drawBrailleCell = (cellCol, cellRow, charOrMask) => {
    drawBrailleLabel(cellCol * 2, cellRow * 4, charOrMask);
  };

  if (opts.showBrailleLabels !== false) {
    // Braille 'y' (⠽) placed neatly beside positive Y-axis arrowhead
    const yLabelX = originPinX <= widthPins - 6 ? originPinX + 3 : originPinX - 5;
    const yLabelY = Math.max(0, Math.min(heightPins - 4, minAxisY));
    drawBrailleLabel(yLabelX, yLabelY, '⠽');

    // Braille 'x' (⠭) placed cleanly above the positive X-axis arrowhead
    const xLabelX = Math.max(0, Math.min(widthPins - 3, maxAxisX - 3));
    const xLabelY = originPinY >= 5 ? originPinY - 5 : originPinY + 3;
    drawBrailleLabel(xLabelX, xLabelY, '⠭');
  }

  // Draw/refresh axes and arrowheads so they remain 100% crisp and unbroken
  drawAxesAndTicks();

  // 8. Convert 60x40 Pin Grid to 300-Byte Matrix (30 cols x 10 rows)
  const matrix = new Uint8Array(numCellsW * numCellsH);
  for (let cellRow = 0; cellRow < numCellsH; cellRow++) {
    for (let cellCol = 0; cellCol < numCellsW; cellCol++) {
      const px = cellCol * 2;
      const py = cellRow * 4;

      const d1 = getPin(px, py);
      const d2 = getPin(px, py + 1);
      const d3 = getPin(px, py + 2);
      const d4 = getPin(px + 1, py);
      const d5 = getPin(px + 1, py + 1);
      const d6 = getPin(px + 1, py + 2);
      const d7 = getPin(px, py + 3);
      const d8 = getPin(px + 1, py + 3);

      const mask = (d1 << 0) | (d2 << 1) | (d3 << 2) | (d4 << 3) |
                   (d5 << 4) | (d6 << 5) | (d7 << 6) | (d8 << 7);
      matrix[cellRow * numCellsW + cellCol] = mask;
    }
  }

  const brailleLine = formatUebMathLine(eqList, pointsOfInterest);

  return {
    matrix,
    brailleLine,
    widthPins,
    heightPins,
    pins,
    xDomain: [xMin, xMax],
    yDomain: [yMin, yMax],
    pointsOfInterest
  };
}

/**
 * Generates a complete tactile SVG plot from a LaTeX/math expression or multi-curve list.
 * Supports multiple curves (e.g. "x^2 - 4, 2x + 1"), automatic points of interest (roots/extrema),
 * strictly isotropic 1:1 aspect ratio, and custom device adaptations:
 * - ViewPlus Tiger / APH PixBlaster: 8-Height 3D elevation palette (Heights 7, 5, 3, 6, 4) with 3D tactile relief.
 * - Index Braille: 1-bit mechanical dot matrix with BANA line styles (Solid, Dashed, Dotted, Dash-Dot) and BANA Key.
 * - Swell Paper: Carbon-black vector outlines with 25mm binding clearance and protective halos.
 * - DotPad 320 & Monarch: Direct discrete 60x40 / 96x40 pin matrix generation + 20-cell UEB Math reading row.
 * - Text Embossers: Formatted mathematical summary with root/vertex table for transcriber note mode.
 * 
 * @param {string} latexOrExpr - Formula string e.g. "x^2 - 4" or "x^2 - 4, 2x + 1"
 * @param {Object} [opts] - Plotting options
 * @returns {{ svg: string, title: string, xDomain: [number, number], yDomain: [number, number], matrix: Uint8Array, brailleLine: string, textSummary: string, warnings: string[] }}
 */
export function plotTactileFunction(latexOrExpr, opts = {}) {
  const eqList = String(latexOrExpr || '')
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (!eqList.length) eqList.push('x');

  const targetDevice = opts.targetDevice || opts.embosser || 'dotpad';
  const { isDotpad, isMonarch, isTiger, isSwell, isIndex } = targetFlags(targetDevice);   // R1: devices.mjs says what each target is
  const isDisplay = isDotpad || isMonarch;

  // Generate the discrete pin matrix first for true mathematical ground truth
  const pinPlot = plotFunctionToPinGrid(latexOrExpr, {
    widthPins: isMonarch ? MONARCH_GRID.across : DOTPAD_GRID.across,
    heightPins: isMonarch ? MONARCH_GRID.down : DOTPAD_GRID.down,
    xMin: opts.xMin,
    xMax: opts.xMax,
    yMin: opts.yMin,
    yMax: opts.yMax,
    autoScaleY: opts.autoScaleY !== false,
    showPoints: opts.showPoints !== false,
    showBrailleLabels: true,
  });

  const [xMin, xMax] = pinPlot.xDomain;
  const [yMin, yMax] = pinPlot.yDomain;

  const showKey = opts.showKey !== false && (eqList.length > 1 || opts.showKey === true);
  const showPoints = opts.showPoints !== false;
  // Dynamic tactile displays suppress background grid lines to avoid clutter; paper embossers show light grid
  const showGrid = typeof opts.showGrid === 'boolean' ? opts.showGrid : !isDisplay;
  const showNumbers = typeof opts.showNumbers === 'boolean' ? opts.showNumbers : !isDisplay;

  // R26 (BANA Tactile Graphics 2022, 6.6): every label is translated here, in the document's code (opts.translator), so the layout knows how many cells it is and the
  // transpiler does not translate it again (data-braille).
  const rawTr = typeof opts.translator === 'function' ? opts.translator : null;
  const tr = (txt) => {
    let out = '';
    if (rawTr) { const r = rawTr(txt); if (r && r !== txt) out = r; }
    return String(out || defaultBrailleTranslator(txt)).trim();
  };
  // Numeric indicators on the axis numbers (the one switch that TG-AXIS-NUM-1 in the questions register decides): the 2022 text keeps them on a single-quadrant
  // graph (6.6.2.1: "shown ... for all single-quadrant Cartesian graphs") and takes them off a multiple-quadrant one (6.6.2 and 6.6.3.1: "Numeric indicators are not
  // inserted before numbers on the vertical and horizontal axes"). `axisNumericIndicators`: 'auto' (default, that rule), true (always) or false (never).
  const indOpt = opts.axisNumericIndicators === undefined ? 'auto' : opts.axisNumericIndicators;
  const singleQuadrant = xMin >= 0 && yMin >= 0;
  const withIndicator = indOpt === 'auto' ? singleQuadrant : !!indOpt;
  const numBraille = (v) => { const b = tr(fmtNum(v)); return withIndicator ? b : b.replace('⠼', ''); };

  // Dimensions tailored to device physical page/cell geometry
  let width = opts.width;
  let baseHeight = opts.height;
  let margin = opts.margin;

  if (!width) {
    // R25: the SVG is drawn in millimetres on the page (viewBox in mm); every size here is at most 40 cells (248 mm) wide, 3.4.2.1
    if (isMonarch) width = 220;
    else if (isDotpad) width = 210;
    else if (isTiger) width = 230;
    else if (isIndex) width = 225;
    else width = 210;
  }
  if (!baseHeight) {
    if (isDisplay) baseHeight = 140;
    else if (isTiger) baseHeight = 160;
    else baseHeight = 150;
  }
  if (typeof margin !== 'number') {
    if (isSwell) margin = MM.bindingMargin; // binding clearance (not a BANA or UKAAF figure)
    else if (isDisplay) margin = 14;
    else margin = 18;
  }

  // 6.6.4.3: the key to the line textures goes BEFORE the graph: a block above the plot, not inside it.
  const KEY_PAD = 3, KEY_ROW = 11;
  const keyHeight = showKey ? (KEY_PAD + CELL_H + 4 + eqList.length * KEY_ROW + KEY_PAD) : 0;
  const height = baseHeight + keyHeight;

  const xRange = xMax - xMin;
  const yRange = yMax - yMin;
  const xLabelB = tr('x'), yLabelB = tr('y');
  const xLabelW = brlWidth(xLabelB), yLabelW = brlWidth(yLabelB);

  // The step between ticks and grid lines (the same on both axes): the smallest round number that keeps grid lines no closer than 1 cm (6.6.1.1, 3.4.3.9) and the number
  // labels clear of each other (3.4.3.12); the margins for the labels beside the grid are worked out for that step, so the two are settled together.
  const rangeMax = Math.max(xRange, yRange);
  let lay = null;
  for (const step of niceSteps(rangeMax / 40, rangeMax)) {
    const xs = tickValues(xMin, xMax, step), ys = tickValues(yMin, yMax, step);
    const allX = showNumbers ? xs.map((v) => ({ v, b: numBraille(v) })) : [];
    const yLabs = showNumbers ? ys.map((v) => ({ v, b: numBraille(v) })) : [];
    const wX = Math.max(0, ...allX.map((l) => brlWidth(l.b)));
    const wY = Math.max(0, ...yLabs.map((l) => brlWidth(l.b)));
    const mL = Math.max(margin, showNumbers && xMin >= 0 ? wY + MM.tick + MM.labelGap + PLATE + 1 : 0);   // y numbers beside a y-axis on the left edge
    const mR = Math.max(margin, MM.arrowLen + MM.labelGap + xLabelW + PLATE + 1);                          // arrowhead, then the x label (6.6.2.3)
    const mT = Math.max(margin, MM.arrowLen + MM.labelGap + CELL_H + PLATE + 1);                            // arrowhead, then the y label (6.6.2.3)
    const mB = Math.max(margin, showNumbers && yMin >= 0 ? MM.tick + MM.labelGap + CELL_H + PLATE + 1 : 0);   // x numbers below an x-axis on the bottom edge
    const boxW = width - mL - mR, boxH = baseHeight - mT - mB;
    const scale = Math.min(boxW / xRange, boxH / yRange);   // STRICT 1:1 ISOTROPIC ASPECT RATIO
    const minGap = Math.max(MM.gridMin, showNumbers ? CELL_H + 2 * MM.labelGap : 0);
    // numbers too wide for their ticks: every second (third ...) one is shown (6.6.1.3, 6.6.2.3: "only the even numbers or only the odd numbers")
    const every = Math.max(1, Math.ceil((wX + MM.labelGap) / (step * scale)));
    const xLabs = allX.filter((l) => Math.round(l.v / step) % every === 0);
    lay = { step, xs, ys, xLabs, yLabs, mL, mR, mT, mB, boxW, boxH, scale };
    if (step * scale >= minGap - 1e-6) break;
  }
  let { xs, ys, xLabs, yLabs } = lay;
  const { mL, mT, boxW, boxH } = lay;
  const unitScale = lay.scale;
  const actualPlotW = xRange * unitScale;
  const actualPlotH = yRange * unitScale;
  const offsetX = mL + (boxW - actualPlotW) / 2;
  const offsetY = keyHeight + mT + (boxH - actualPlotH) / 2;
  const gridR = offsetX + actualPlotW, gridB = offsetY + actualPlotH;

  const toScreenX = (x) => offsetX + (x - xMin) * unitScale;
  const toScreenY = (y) => offsetY + (yMax - y) * unitScale;

  const originX = Math.max(offsetX, Math.min(gridR, toScreenX(0)));
  const originY = Math.max(offsetY, Math.min(gridB, toScreenY(0)));
  // R26a, 6.6.1.1 / 3.4.3.9 ("squares of a grid no smaller than 1 cm", "some grid lines may be omitted"): when the axes lie on the edge of the grid (the range has no
  // negative side) the axis is not at a round value, so the first tick could stand a few millimetres from it. A grid line, tick and number that would be within 1 cm of
  // an axis are left out; with the axes inside the grid every tick is a whole step from them and nothing changes.
  const farFromAxis = (pos, axis) => Math.abs(pos - axis) >= MM.gridMin - 1e-6;
  const keepX = (v) => farFromAxis(toScreenX(v), originX), keepY = (v) => farFromAxis(toScreenY(v), originY);
  xs = xs.filter(keepX); xLabs = xLabs.filter((l) => keepX(l.v));
  ys = ys.filter(keepY); yLabs = yLabs.filter((l) => keepY(l.v));

  // Device-specific curve styles
  let CURVE_STYLES = [];
  if (isTiger) {
    // ViewPlus Tiger 8-Height 3D Topography Palette (distinct tactile heights)
    CURVE_STYLES = [
      { stroke: '#000000', strokeWidth: '1.8', dash: '', linecap: 'round', name: 'Height 7 (Solid Black)' },
      { stroke: '#2563eb', strokeWidth: '1.7', dash: '', linecap: 'round', name: 'Height 5 (Royal Blue)' },
      { stroke: '#16a34a', strokeWidth: '1.6', dash: '', linecap: 'round', name: 'Height 3 (Green)' },
      { stroke: '#dc2626', strokeWidth: '1.7', dash: '', linecap: 'round', name: 'Height 6 (Crimson)' },
      { stroke: '#0d9488', strokeWidth: '1.6', dash: '', linecap: 'round', name: 'Height 4 (Teal)' },
    ];
  } else {
    // Standard BANA tactile line styles for 1-bit embossers & displays
    CURVE_STYLES = [
      { stroke: '#000000', strokeWidth: String(MM.plotStroke), dash: '', linecap: 'round', name: 'Solid' },
      { stroke: '#000000', strokeWidth: String(MM.plotStroke), dash: LINE_DASHES.dashed, linecap: 'butt', name: 'Dashed' },
      { stroke: '#000000', strokeWidth: String(MM.plotStroke), dash: LINE_DASHES.dotted, linecap: 'round', name: 'Dotted' },
      { stroke: '#000000', strokeWidth: String(MM.plotStroke), dash: LINE_DASHES['dash-dot'], linecap: 'butt', name: 'Dash-Dot' },
    ];
  }

  // 1. The plotted curves, clipped to the grid (the arrowheads and labels lie outside it), and the points to keep labels away from.
  const clipBox = { l: offsetX, t: offsetY, r: gridR, b: gridB };
  let curvesSvg = '';
  const numSamples = 480;
  const sampleStep = xRange / numSamples;
  const curvesMeta = [];
  const solid = [];   // every point of every plotted line, 0.5 mm apart or closer: what the labels must keep clear of
  eqList.forEach((eqStr, curveIdx) => {
    const expr = latexToMathJs(eqStr);
    const style = CURVE_STYLES[curveIdx % CURVE_STYLES.length];
    curvesMeta.push({ raw: eqStr, style: style.name });
    const polys = [];
    let cur = null, prev = null;
    for (let i = 0; i <= numSamples; i++) {
      const x = xMin + i * sampleStep;
      const y = evaluateFunction(expr, x);
      if (y === null || !isFinite(y)) { prev = null; cur = null; continue; }
      const p = [toScreenX(x), toScreenY(y)];
      // a jump from far above the grid to far below it (an asymptote) is not joined
      const jump = prev && ((prev.y > yMax && y < yMin) || (prev.y < yMin && y > yMax));
      if (prev && !jump) {
        const seg = clipSegment(prev.p, p, clipBox);
        if (seg) {
          if (cur && Math.hypot(cur[cur.length - 1][0] - seg[0][0], cur[cur.length - 1][1] - seg[0][1]) < 1e-6) cur.push(seg[1]);
          else { cur = [seg[0], seg[1]]; polys.push(cur); }
        }
      }
      prev = { p, y };
    }
    let d = '';
    for (const poly of polys) {
      d += poly.map((q, k) => `${k ? 'L' : 'M'} ${q[0].toFixed(2)} ${q[1].toFixed(2)}`).join(' ') + ' ';
      for (let k = 1; k < poly.length; k++) solid.push(...densify(poly[k - 1], poly[k], 0.5));
    }
    const dashAttr = style.dash ? `stroke-dasharray="${style.dash}"` : '';
    curvesSvg += `<path d="${d.trim()}" fill="none" stroke="${style.stroke}" stroke-width="${style.strokeWidth}" stroke-linecap="${style.linecap}" stroke-linejoin="round" ${dashAttr} />`;
  });

  let poiSvg = '';
  const poiPts = [];
  if (showPoints) {
    pinPlot.pointsOfInterest.forEach((poi) => {
      if (poi.x >= xMin && poi.x <= xMax && poi.y >= yMin && poi.y <= yMax) {
        const sx = toScreenX(poi.x), sy = toScreenY(poi.y);
        const px = sx.toFixed(2), py = sy.toFixed(2);
        poiPts.push([sx, sy]);
        if (poi.type === 'root') {
          poiSvg += `<circle cx="${px}" cy="${py}" r="${MM.poiR}" fill="#000000" stroke="#000000" stroke-width="${MM.poiStroke}" />`;   // outlined too: a swell-paper preview turns every fill white, and the point must stay
        } else {
          poiSvg += `<circle cx="${px}" cy="${py}" r="${MM.poiR}" fill="#ffffff" stroke="#000000" stroke-width="${MM.poiStroke}" />`;
        }
      }
    });
  }

  // 2. Labels. A label's cells sit at least 3 mm from the plotted line and its points (3.4.3.12, 3.4.3.13), so no white plate ever cuts the curve. A number that
  // would break that is tried on the other side of its axis, and if it still does, left out (6.6.1.3 and 6.6.2.3 allow some numbers to be omitted).
  const textEl = (role, print, brl, left, cy) =>
    `<text data-braille="1" data-label="${role}" data-print="${esc(print)}" x="${left.toFixed(2)}" y="${cy.toFixed(2)}" font-size="5.5" fill="#000000">${esc(brl)}</text>`;
  const boxOf = (left, cy, brl) => ({ x: left, y: cy - CELL_H / 2, r: left + brlWidth(brl), b: cy + CELL_H / 2 });
  const inside = (bx) => bx.x - PLATE >= 0 && bx.y - PLATE >= 0 && bx.r + PLATE <= width && bx.b + PLATE <= height;
  const clear = (bx) => inside(bx)
    && !solid.some((p) => ptBoxDist(p, bx) < MM.labelGap)
    && !poiPts.some((p) => ptBoxDist(p, bx) - MM.poiR < MM.labelGap);
  const omitted = [];
  let labelsSvg = '';
  const place = (role, print, brl, cands) => {
    for (const [left, cy] of cands) {
      if (clear(boxOf(left, cy, brl))) { labelsSvg += textEl(role, print, brl, left, cy); return true; }
    }
    omitted.push(print);
    return false;
  };

  let gridSvg = '';
  let ticksSvg = '';
  const gridStroke = isTiger ? '#e2e8f0' : '#cccccc';
  const gridDash = isIndex ? LINE_DASHES.dotted : '1.5 1.5';
  const xBelow = originY + MM.tick + MM.labelGap + CELL_H / 2, xAbove = originY - MM.tick - MM.labelGap - CELL_H / 2;
  const firstDigit = (brl) => Math.max(0, Array.from(brl).findIndex((c) => DIGIT_CELL.test(c)));
  xs.forEach((x) => {
    const sx = toScreenX(x);
    if (showGrid) gridSvg += `<line class="grid-x" x1="${sx.toFixed(2)}" y1="${offsetY.toFixed(2)}" x2="${sx.toFixed(2)}" y2="${gridB.toFixed(2)}" stroke="${gridStroke}" stroke-width="${MM.gridStroke}" stroke-dasharray="${gridDash}" />`;
    ticksSvg += `<line class="tick-x" x1="${sx.toFixed(2)}" y1="${(originY - MM.tick).toFixed(2)}" x2="${sx.toFixed(2)}" y2="${(originY + MM.tick).toFixed(2)}" stroke="#000000" stroke-width="${MM.tickStroke}" />`;
  });
  ys.forEach((y) => {
    const sy = toScreenY(y);
    if (showGrid) gridSvg += `<line class="grid-y" x1="${offsetX.toFixed(2)}" y1="${sy.toFixed(2)}" x2="${gridR.toFixed(2)}" y2="${sy.toFixed(2)}" stroke="${gridStroke}" stroke-width="${MM.gridStroke}" stroke-dasharray="${gridDash}" />`;
    ticksSvg += `<line class="tick-y" x1="${(originX - MM.tick).toFixed(2)}" y1="${sy.toFixed(2)}" x2="${(originX + MM.tick).toFixed(2)}" y2="${sy.toFixed(2)}" stroke="#000000" stroke-width="${MM.tickStroke}" />`;
  });
  // 6.6.2.3: on the x-axis, dots 1-2-3 of the first digit are on the tick (a minus sign and a numeric indicator stand to its left); on the y-axis dots 2-5 are on the tick
  xLabs.forEach(({ v, b }) => {
    const left = toScreenX(v) - MM.dotR - firstDigit(b) * MM.cell;
    place('num-x', fmtNum(v), b, [[left, xBelow], [left, xAbove], [left, gridB + MM.labelGap + CELL_H / 2]]);   // below the axis, above it, else below the grid (the grid line leads to it)
  });
  yLabs.forEach(({ v, b }) => {
    const sy = toScreenY(v), w = brlWidth(b);
    place('num-y', fmtNum(v), b, [[originX - MM.tick - MM.labelGap - w, sy], [originX + MM.tick + MM.labelGap, sy], [offsetX - MM.labelGap - w, sy]]);   // left of the axis, right of it, else left of the grid
  });
  // 6.6.2.3: the origin ("0" when the axes carry numbers) below the x-axis and left of the y-axis
  if (showNumbers && xMin <= 0 && xMax >= 0 && yMin <= 0 && yMax >= 0) {
    const o = numBraille(0), ow = brlWidth(o);
    place('origin', '0', o, [[originX - MM.labelGap - ow, originY + MM.labelGap + CELL_H / 2]]);
  }
  // 6.6.2.3: the x label at the right end of the x-axis (beyond the arrowhead, 3 mm clear), the y label at the top of the y-axis
  labelsSvg += textEl('axis-x', 'x', xLabelB, gridR + MM.arrowLen + MM.labelGap, originY);
  labelsSvg += textEl('axis-y', 'y', yLabelB, originX - yLabelW / 2, offsetY - MM.arrowLen - MM.labelGap - CELL_H / 2);

  // 3. Axes with arrowheads that lie outside the grid (6.6.2.2); the axis is stronger than the grid, the plotted line stronger than the axis.
  const aw = MM.arrowHalf;
  const axesSvg = `
    <!-- X-Axis -->
    <line class="axis-x" x1="${offsetX.toFixed(2)}" y1="${originY.toFixed(2)}" x2="${(gridR + MM.arrowLen * 0.8).toFixed(2)}" y2="${originY.toFixed(2)}" stroke="#000000" stroke-width="${MM.axisStroke}" stroke-linecap="butt" />
    <polygon class="arrow-x" points="${(gridR + MM.arrowLen).toFixed(2)},${originY.toFixed(2)} ${gridR.toFixed(2)},${(originY - aw).toFixed(2)} ${gridR.toFixed(2)},${(originY + aw).toFixed(2)}" fill="#000000" stroke="#000000" stroke-width="${MM.tickStroke / 2}" stroke-linejoin="miter" />
    <!-- Y-Axis -->
    <line class="axis-y" x1="${originX.toFixed(2)}" y1="${gridB.toFixed(2)}" x2="${originX.toFixed(2)}" y2="${(offsetY - MM.arrowLen * 0.8).toFixed(2)}" stroke="#000000" stroke-width="${MM.axisStroke}" stroke-linecap="butt" />
    <polygon class="arrow-y" points="${originX.toFixed(2)},${(offsetY - MM.arrowLen).toFixed(2)} ${(originX - aw).toFixed(2)},${offsetY.toFixed(2)} ${(originX + aw).toFixed(2)},${offsetY.toFixed(2)}" fill="#000000" stroke="#000000" stroke-width="${MM.tickStroke / 2}" stroke-linejoin="miter" />
  `;

  // 4. The key (6.6.4.3): above the graph, one line sample (1 inch, 5.9.2) and its text for each plotted line, in the order of the curves; its data goes on the SVG for the BRF.
  let keySvg = '';
  const keyData = [];
  if (showKey) {
    let items = textEl('key-title', 'Key:', tr('Key:'), margin, KEY_PAD + CELL_H / 2);
    curvesMeta.forEach((curve, ki) => {
      const itemY = KEY_PAD + CELL_H + 4 + ki * KEY_ROW + CELL_H / 2;
      const style = CURVE_STYLES[ki % CURVE_STYLES.length];
      const dashAttr = style.dash ? `stroke-dasharray="${style.dash}"` : '';
      const cleanEq = curve.raw.replace(/^(y\s*=|f\(x\)\s*=)\s*/i, '');
      const text = `y = ${cleanEq}`;
      items += `<line class="key-sample" x1="${margin}" y1="${itemY.toFixed(2)}" x2="${(margin + MM.keyLine).toFixed(2)}" y2="${itemY.toFixed(2)}" stroke="${style.stroke}" stroke-width="${style.strokeWidth}" stroke-linecap="${style.linecap}" ${dashAttr} />`;
      items += textEl('key-text', text, tr(text), margin + MM.keyLine + 4, itemY);
      // R30/R21a: the equation goes into the key as maths (`math`, LaTeX) after the words `text`, so the BRF brailles it in the document's maths code, not as the typed caret.
      const mathPart = plainToLatex(cleanEq);
      keyData.push(mathPart ? { kind: 'line', sample: KEY_SAMPLES[ki % KEY_SAMPLES.length], text: 'y = ', math: mathPart } : { kind: 'line', sample: KEY_SAMPLES[ki % KEY_SAMPLES.length], text });
    });
    keySvg = `<g class="tactile-key" role="region" aria-label="Tactile Key">${items}</g>`;
  }

  // Transcriber's notes the graph calls for (the BRF's own note comes from the description; these are for the transcriber's notes page)
  const notes = [];
  if (showNumbers && !withIndicator && (xLabs.length || yLabs.length)) {
    notes.push(indOpt === 'auto'
      ? 'The numeric indicator is omitted from the numbers on the axes of this multiple-quadrant graph (BANA Tactile Graphics 6.6.2, 6.6.3.1).'
      : 'The numeric indicator is omitted from the numbers on the axes of this graph (BANA Tactile Graphics 6.6.2.1 asks for a transcriber\'s note).');
  }
  // The same note as the BRF's own words (cleanup batch item 1, 6.6.2.1): the reader's note, no section numbers. It goes on the SVG as `data-note` (like `data-key`)
  // and the formatter puts it into the graphic's transcriber's note.
  const brfNotes = notes.length ? ['Numeric indicators are omitted from the numbers on the axes of this graph.'] : [];


  // Pack precomputed DotPad (60x40 pins / 300 bytes) and Monarch (96x40 pins / 480 bytes) matrices
  const dotpadPinPlot = isDotpad ? pinPlot : plotFunctionToPinGrid(latexOrExpr, {
    widthPins: DOTPAD_GRID.across,
    heightPins: DOTPAD_GRID.down,
    xMin: opts.xMin,
    xMax: opts.xMax,
    yMin: opts.yMin,
    yMax: opts.yMax,
    autoScaleY: opts.autoScaleY !== false,
    showPoints: opts.showPoints !== false,
    showBrailleLabels: true,
  });
  const monarchPinPlot = isMonarch ? pinPlot : plotFunctionToPinGrid(latexOrExpr, {
    widthPins: MONARCH_GRID.across,
    heightPins: MONARCH_GRID.down,
    xMin: opts.xMin,
    xMax: opts.xMax,
    yMin: opts.yMin,
    yMax: opts.yMax,
    autoScaleY: opts.autoScaleY !== false,
    showPoints: opts.showPoints !== false,
    showBrailleLabels: true,
  });

  const dotpadMatrixHex = Array.from(dotpadPinPlot.matrix, (b) => b.toString(16).padStart(2, '0')).join('');
  const monarchMatrixHex = Array.from(monarchPinPlot.matrix, (b) => b.toString(16).padStart(2, '0')).join('');

  // 5. Assemble Full Raw SVG. Order: grid, labels, axes and ticks, plotted lines, points; the key is a group of its own above the plot (6.6.4.3).
  // The labels stand 3 mm clear of the plotted line, and the line is drawn after them as well, so a plate can never cut it.
  const rawSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${Math.round(width * SCREEN_PX_PER_MM)}" height="${Math.round(height * SCREEN_PX_PER_MM)}" data-units="mm" data-plot-box="${[offsetX, offsetY, gridR, gridB].map((n) => n.toFixed(2)).join(' ')}" data-origin="${originX.toFixed(2)} ${originY.toFixed(2)}"${keyData.length ? ` data-key="${esc(JSON.stringify(keyData))}"` : ''}${brfNotes.length ? ` data-note="${esc(JSON.stringify(brfNotes))}"` : ''} data-dotpad-matrix="${dotpadMatrixHex}" data-monarch-matrix="${monarchMatrixHex}" data-braille-line="${pinPlot.brailleLine}">
      <!-- Key (before the graph) -->
      ${keySvg}
      <!-- Grid -->
      <g class="tactile-grid">${gridSvg}</g>
      <!-- Labels -->
      <g class="tactile-labels">${labelsSvg}</g>
      <!-- Axes & Ticks -->
      <g class="tactile-axes">${axesSvg}${ticksSvg}</g>
      <!-- Function Curves -->
      <g class="tactile-curves">${curvesSvg}</g>
      <!-- Points of Interest -->
      <g class="tactile-poi">${poiSvg}</g>
    </svg>
  `.trim();

  const transpiled = transpileTactileSvg(rawSvg, {
    brailleCode: opts.brailleCode || 'en-ueb-g2',
    applyTextures: true,
    translateLabels: true,
    translator: opts.translator,
  });

  // 6. Generate Complete Text Summary for Transcriber's Note Mode
  const rootStr = pinPlot.pointsOfInterest.filter((p) => p.type === 'root').map((p) => `x = ${p.x.toFixed(2)}`).join(', ') || 'None';
  const vertexStr = pinPlot.pointsOfInterest.filter((p) => p.type === 'extrema').map((p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)})`).join(', ') || 'None';
  const textSummary = `[Graph of ${eqList.join(', ')}. Domain: [${xMin}, ${xMax}], Range: [${yMin}, ${yMax}]. Roots: ${rootStr}. Vertex/Extrema: ${vertexStr}.]`;

  const displayTitle = `Graph of ${eqList.map((e) => `y = ${e.replace(/^(y\s*=|f\(x\)\s*=)\s*/i, '')}`).join(' and ')}`;

  return {
    svg: transpiled.svg,
    title: displayTitle,
    brfNotes,                 // the same, as the words the BRF holds (also carried on the SVG as data-note)
    notes,                    // transcriber's notes this graph calls for (e.g. numeric indicators left off the axis numbers)
    omittedNumbers: omitted,  // axis numbers left out to keep them clear of the plotted line (6.6.2.3 allows it)
    keyData,                  // the key's entries for the BRF (also carried on the SVG as data-key)
    xDomain: [xMin, xMax],
    yDomain: [yMin, yMax],
    curves: curvesMeta,
    matrix: pinPlot.matrix,
    brailleLine: pinPlot.brailleLine,
    textSummary,
    warnings: transpiled.warnings || [],
  };
}
