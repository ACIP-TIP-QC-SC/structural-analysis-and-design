// Detailing export: the construction detail only (no solution) as a vector PDF or a DXF, framed with
// "ACIP T.I.P. QC SC" running round the border outside the drawing. Both writers are self-contained (no
// library): the detail SVG, which must be on the page, is read into simple primitives (lines, polylines,
// circles, filled shapes, text) in its own coordinates, and each writer draws those primitives.
// DWG is a closed AutoCAD format with no dependable browser writer; the DXF opens in AutoCAD, which can
// save it as DWG.

export const BORDER_TEXT = 'ACIP T.I.P. QC SC';

// ------------------------------------------------------------------ reading the SVG
const SKIP = new Set(['defs', 'pattern', 'title', 'desc', 'style', 'clipPath', 'mask', 'marker']);
const num = (v) => { const x = parseFloat(v); return isFinite(x) ? x : 0; };
const gray = (c) => {
  const m = /rgba?\(([^)]+)\)/.exec(c || '');
  if (!m) return c === 'white' || c === '#fff' || c === '#ffffff' ? 1 : 0;
  const p = m[1].split(',').map((x) => parseFloat(x));
  if (p.length > 3 && p[3] === 0) return null;
  return (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / 255;
};
function layerOf(el) {
  const c = ' ' + (el.getAttribute('class') || '') + ' ' + ((el.parentNode && el.parentNode.getAttribute && el.parentNode.getAttribute('class')) || '') + ' ';
  if (el.tagName === 'text') return /dt-d |dimg/.test(c) ? 'DIMENSIONS' : 'TEXT';
  if (/dt-bar|dt-hoop|dt-barl/.test(c)) return 'REBAR';
  if (/dt-dim|dimg/.test(c)) return 'DIMENSIONS';
  if (/dt-conc|dt-col/.test(c)) return 'CONCRETE';
  if (/dt-st/.test(c)) return 'CONCRETE-HATCH';
  if (/dt-cl/.test(c)) return 'CENTERLINES';
  if (/dt-h /.test(c)) return 'GROUND';
  if (/dt-ld|dt-dot/.test(c)) return 'LEADERS';
  return 'LINES';
}
function pointIn(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Returns { w, h, items } in the SVG's viewBox units (y down).
export function readSvg(svg) {
  const vb = svg.viewBox.baseVal, W = vb.width, H = vb.height;
  const inv = svg.getScreenCTM().inverse();
  const items = [];
  const xf = (M, x, y) => [M.a * x + M.c * y + M.e - vb.x, M.b * x + M.d * y + M.f - vb.y];
  const scaleOf = (M) => Math.sqrt(Math.abs(M.a * M.d - M.b * M.c)) || 1;

  function style(el, M) {
    const cs = getComputedStyle(el), k = scaleOf(M);
    const op = num(cs.opacity === '' ? 1 : cs.opacity);
    const sCol = cs.stroke && cs.stroke !== 'none' ? gray(cs.stroke) : null;
    const sw = num(cs.strokeWidth) * k;
    let fill = null, pattern = null;
    if (cs.fill && cs.fill !== 'none') {
      const u = /url\(["']?#([^"')]+)/.exec(cs.fill);
      if (u) pattern = svg.querySelector('#' + CSS.escape(u[1]));
      else if (num(cs.fillOpacity === '' ? 1 : cs.fillOpacity) > 0.2) fill = gray(cs.fill);
    }
    const dash = cs.strokeDasharray && cs.strokeDasharray !== 'none' ? cs.strokeDasharray.split(/[\s,]+/).map(num).filter((x) => x > 0).map((x) => x * k) : null;
    return { stroke: sCol != null && sw > 0 && op > 0.05 ? sCol : null, w: sw, fill: op > 0.05 && fill != null && fill < 0.5 ? fill : null, pattern, dash: dash && dash.length ? dash : null, layer: layerOf(el), cs, k };
  }
  function stipple(pts, pat, M) {
    // Concrete stipple of a pattern fill, repeated over the shape: dots and small triangles inside it.
    const tw = num(pat.getAttribute('width')), th = num(pat.getAttribute('height'));
    if (!(tw > 0 && th > 0)) return;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    // pts are already in sheet units; the tile is in the element's user units (userSpaceOnUse)
    const k = scaleOf(M), sx = tw * k, sy = th * k;
    const kids = [...pat.children];
    for (let ty = Math.floor(Math.min(...ys) / sy) * sy; ty < Math.max(...ys); ty += sy) {
      for (let tx = Math.floor(Math.min(...xs) / sx) * sx; tx < Math.max(...xs); tx += sx) {
        kids.forEach((c) => {
          if (c.tagName === 'circle') {
            const cx = tx + num(c.getAttribute('cx')) * k, cy = ty + num(c.getAttribute('cy')) * k;
            if (pointIn(pts, cx, cy)) items.push({ t: 'circle', c: [cx, cy], r: Math.max(num(c.getAttribute('r')) * k, 0.3), fill: 0, stroke: null, layer: 'CONCRETE-HATCH' });
          } else if (c.tagName === 'path') {
            const m = /M\s*([-\d.]+)[ ,]+([-\d.]+)\s*l\s*([-\d.]+)[ ,]+([-\d.]+)\s*l\s*([-\d.]+)[ ,]+([-\d.]+)/i.exec(c.getAttribute('d') || '');
            if (!m) return;
            const v = m.slice(1).map(Number), p0 = [v[0], v[1]], p1 = [p0[0] + v[2], p0[1] + v[3]], p2 = [p1[0] + v[4], p1[1] + v[5]];
            const tri = [p0, p1, p2].map(([x, y]) => [tx + x * k, ty + y * k]);
            if (tri.every(([x, y]) => pointIn(pts, x, y))) items.push({ t: 'poly', pts: tri, closed: true, stroke: 0, w: 0.5 * k, layer: 'CONCRETE-HATCH' });
          }
        });
      }
    }
  }
  function shape(el, M, pts, closed) {
    const s = style(el, M);
    if (closed && s.pattern) stipple(pts, s.pattern, M);
    if (s.stroke == null && s.fill == null) return;
    items.push({ t: 'poly', pts, closed, stroke: s.stroke, fill: closed ? s.fill : null, w: s.w, dash: s.dash, layer: s.layer });
  }
  function pathPts(el, M) {
    // Flatten a path (arcs and curves included) by sampling it; each subpath separately.
    const d = el.getAttribute('d') || '';
    const subs = /^\s*M/.test(d) && !/[^\s]\s*m/.test(d.slice(1)) ? d.split(/(?=M)/).filter((x) => x.trim()) : [d];
    const out = [];
    subs.forEach((sd) => {
      const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      tmp.setAttribute('d', sd);
      el.parentNode.appendChild(tmp);
      let len = 0;
      try { len = tmp.getTotalLength(); } catch (e) { len = 0; }
      const n = Math.max(2, Math.min(400, Math.ceil(len / 1.2)));
      const pts = [];
      for (let i = 0; i <= n; i++) { const p = tmp.getPointAtLength((len * i) / n); pts.push(xf(M, p.x, p.y)); }
      tmp.remove();
      out.push({ pts, closed: /z\s*$/i.test(sd.trim()) });
    });
    return out;
  }
  function walk(node) {
    for (const el of node.children) {
      const tag = el.tagName;
      if (SKIP.has(tag)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (tag === 'g' || tag === 'a' || tag === 'svg') { walk(el); continue; }
      const M = inv.multiply(el.getScreenCTM());
      const A = (n) => num(el.getAttribute(n));
      if (tag === 'line') shape(el, M, [xf(M, A('x1'), A('y1')), xf(M, A('x2'), A('y2'))], false);
      else if (tag === 'rect') { const x = A('x'), y = A('y'), w = A('width'), hh = A('height'); shape(el, M, [[x, y], [x + w, y], [x + w, y + hh], [x, y + hh]].map(([a, b]) => xf(M, a, b)), true); }
      else if (tag === 'polyline' || tag === 'polygon') {
        const v = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number), pts = [];
        for (let i = 0; i + 1 < v.length; i += 2) pts.push(xf(M, v[i], v[i + 1]));
        if (pts.length > 1) shape(el, M, pts, tag === 'polygon');
      } else if (tag === 'circle' || tag === 'ellipse') {
        const s = style(el, M), r = (tag === 'circle' ? A('r') : (A('rx') + A('ry')) / 2) * s.k;
        if (r > 0 && (s.stroke != null || s.fill != null)) items.push({ t: 'circle', c: xf(M, A('cx'), A('cy')), r, stroke: s.stroke, fill: s.fill, w: s.w, dash: s.dash, layer: s.layer });
      } else if (tag === 'path') {
        pathPts(el, M).forEach((p) => shape(el, M, p.pts, p.closed));
      } else if (tag === 'text') {
        const str = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!str) continue;
        const x = el.x.baseVal.length ? el.x.baseVal[0].value : 0, y = el.y.baseVal.length ? el.y.baseVal[0].value : 0;
        const k = scaleOf(M), ang = (Math.atan2(M.b, M.a) * 180) / Math.PI;
        const col = gray(cs.fill);
        items.push({ t: 'text', p: xf(M, x, y), str, size: num(cs.fontSize) * k, bold: num(cs.fontWeight) >= 600 || cs.fontWeight === 'bold', anchor: cs.textAnchor || 'start', ang, fill: col == null ? 0 : col, layer: layerOf(el) });
      }
    }
  }
  walk(svg);
  // Sheet extents: the viewBox, widened to take in anything drawn past it (a long note at the edge), so the
  // export never cuts a word that the screen clips.
  let x0 = 0, y0 = 0, x1 = W, y1 = H;
  const grow = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  items.forEach((it) => {
    if (it.t === 'text') {
      const wd = textWidth(winAnsi(it.str), it.size, it.bold), a = (it.ang * Math.PI) / 180;
      const s0 = it.anchor === 'middle' ? -wd / 2 : it.anchor === 'end' ? -wd : 0;
      [s0, s0 + wd].forEach((d) => grow(it.p[0] + d * Math.cos(a), it.p[1] + d * Math.sin(a)));
      grow(it.p[0] + it.size * Math.sin(a), it.p[1] - it.size * Math.cos(a));
    } else if (it.t === 'circle') { grow(it.c[0] - it.r, it.c[1] - it.r); grow(it.c[0] + it.r, it.c[1] + it.r); }
    else it.pts.forEach((p) => grow(p[0], p[1]));
  });
  const pad = x0 < 0 || y0 < 0 || x1 > W || y1 > H ? 4 : 0;
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  if (x0 || y0) items.forEach((it) => {
    if (it.t === 'text') it.p = [it.p[0] - x0, it.p[1] - y0];
    else if (it.t === 'circle') it.c = [it.c[0] - x0, it.c[1] - y0];
    else it.pts = it.pts.map((p) => [p[0] - x0, p[1] - y0]);
  });
  return { w: x1 - x0, h: y1 - y0, items };
}

// ------------------------------------------------------------------ text helpers
// Helvetica widths (1/1000 em) for codes 32 to 126, for placing centred and right-aligned text in the PDF.
const HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
// Characters outside WinAnsi, spelt out so every viewer shows them.
const SPELL = { 'φ': 'phi', 'Φ': 'PHI', '≥': '>=', '≤': '<=', '≈': '~', '√': 'sqrt', '′': "'", '″': '"', '−': '-', 'ℓ': 'l', '⌀': 'Ø', '∅': 'Ø', '→': '->', 'Δ': 'DELTA', 'δ': 'delta', 'α': 'alpha', 'β': 'beta', 'ρ': 'rho', 'Ω': 'OMEGA', '₁': '1', '₂': '2', '⁻': '-', '¹': '1' };
const WIN = { '–': 0x96, '—': 0x97, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '…': 0x85 };
function winAnsi(str) {
  let out = '';
  for (const ch of String(str)) {
    const t = SPELL[ch] != null ? SPELL[ch] : ch;
    for (const c of t) {
      const code = c.codePointAt(0);
      if (code < 128 || (code >= 0xa0 && code <= 0xff)) out += String.fromCharCode(code);
      else if (WIN[c]) out += String.fromCharCode(WIN[c]);
      else out += '?';
    }
  }
  return out;
}
const textWidth = (str, size, bold) => {
  let w = 0;
  for (const c of str) { const code = c.charCodeAt(0); w += code >= 32 && code <= 126 ? HW[code - 32] : 556; }
  return (w / 1000) * size * (bold ? 1.08 : 1);
};

// ------------------------------------------------------------------ PDF
const f2 = (v) => (Math.round(v * 100) / 100).toString();
const pdfStr = (s) => '(' + s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)') + ')';

export function toPdf(sheet, meta) {
  const land = sheet.w >= sheet.h;
  const PW = land ? 841.89 : 595.28, PH = land ? 595.28 : 841.89;
  const band = 20, frame = 22, pad = 14;                         // border text band, frame inset, drawing clearance
  const aw = PW - 2 * (frame + pad), ah = PH - 2 * (frame + pad);
  const k = Math.min(aw / sheet.w, ah / sheet.h);
  const ox = (PW - sheet.w * k) / 2, oy = (PH - sheet.h * k) / 2;
  const X = (x) => ox + x * k, Y = (y) => PH - (oy + y * k);
  const c = [];
  const g = (v) => f2(v) + ' g ' + f2(v) + ' G';
  const pathOf = (pts, closed) => pts.map((p, i) => f2(X(p[0])) + ' ' + f2(Y(p[1])) + (i ? ' l' : ' m')).join(' ') + (closed ? ' h' : '');
  const circ = (cx, cy, r) => {
    const q = 0.5523 * r;
    return f2(cx + r) + ' ' + f2(cy) + ' m ' +
      [[cx + r, cy + q, cx + q, cy + r, cx, cy + r], [cx - q, cy + r, cx - r, cy + q, cx - r, cy], [cx - r, cy - q, cx - q, cy - r, cx, cy - r], [cx + q, cy - r, cx + r, cy - q, cx + r, cy]]
        .map((a) => a.map(f2).join(' ') + ' c').join(' ') + ' h';
  };
  c.push('1 J 1 j');
  sheet.items.forEach((it) => {
    if (it.t === 'text') {
      const s = winAnsi(it.str), size = Math.max(it.size * k, 2), wd = textWidth(s, size, it.bold);
      const dx = it.anchor === 'middle' ? -wd / 2 : it.anchor === 'end' ? -wd : 0;
      const a = (-it.ang * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
      const x = X(it.p[0]) + dx * cs, y = Y(it.p[1]) + dx * sn;
      c.push('BT ' + f2(it.fill) + ' g /' + (it.bold ? 'F2' : 'F1') + ' ' + f2(size) + ' Tf ' + [cs, sn, -sn, cs].map((v) => f2(v)).join(' ') + ' ' + f2(x) + ' ' + f2(y) + ' Tm ' + pdfStr(s) + ' Tj ET');
      return;
    }
    const lw = Math.max((it.w || 0) * k, 0.2);
    const dash = it.dash ? '[' + it.dash.map((d) => f2(d * k)).join(' ') + '] 0 d' : '[] 0 d';
    const geo = it.t === 'circle' ? circ(X(it.c[0]), Y(it.c[1]), it.r * k) : pathOf(it.pts, it.closed);
    const op = it.fill != null && it.stroke != null ? 'B' : it.fill != null ? 'f' : 'S';
    const col = it.fill != null ? f2(it.fill) + ' g ' : '';
    c.push('q ' + col + (it.stroke != null ? f2(it.stroke) + ' G ' : '') + f2(lw) + ' w ' + dash + ' ' + geo + ' ' + op + ' Q');
  });
  // Frame and the border text: light grey, outside the drawing, running round all four sides.
  c.push('q 0.55 G 0.6 w [] 0 d ' + f2(frame) + ' ' + f2(frame) + ' ' + f2(PW - 2 * frame) + ' ' + f2(PH - 2 * frame) + ' re S Q');
  const fs = 7, word = BORDER_TEXT, ww = textWidth(word, fs, true), gap = 26, step = ww + gap;
  const run = (len) => { const n = Math.max(1, Math.floor((len + gap) / step)); return { n, start: (len - (n * step - gap)) / 2 }; };
  const put = (x, y, rot) => {
    const a = (rot * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
    c.push('BT ' + g(0.6) + ' /F2 ' + fs + ' Tf ' + [cs, sn, -sn, cs].map(f2).join(' ') + ' ' + f2(x) + ' ' + f2(y) + ' Tm ' + pdfStr(word) + ' Tj ET');
  };
  const base = (band - fs * 0.7) / 2 + 1;
  let r = run(PW - 2 * frame);
  for (let i = 0; i < r.n; i++) { const x = frame + r.start + i * step; put(x, base, 0); put(x, PH - band + base - 1, 0); }
  r = run(PH - 2 * frame);
  for (let i = 0; i < r.n; i++) { const y = frame + r.start + i * step; put(band - base + 1, y, 90); put(PW - band + base - 1, y + ww, -90); }

  const content = c.join('\n');
  const info = '<< /Title ' + pdfStr(winAnsi(meta.title || 'Detailing')) + ' /Author ' + pdfStr(BORDER_TEXT) + ' /Creator ' + pdfStr('Structural Analysis and Design Calculator') + ' >>';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + f2(PW) + ' ' + f2(PH) + '] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    info
  ];
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xref = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info 7 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}

// ------------------------------------------------------------------ DXF (AutoCAD R12, ASCII)
const LAYERS = { 'CONCRETE': 7, 'CONCRETE-HATCH': 8, 'REBAR': 1, 'DIMENSIONS': 3, 'TEXT': 7, 'LEADERS': 7, 'CENTERLINES': 4, 'GROUND': 8, 'LINES': 7, 'BORDER': 8 };
function dxfText(str) {
  let out = '';
  for (const ch of String(str)) {
    if (ch === 'Ø' || ch === 'ø' || ch === '⌀' || ch === '∅') out += '%%c';
    else if (ch === '°') out += '%%d';
    else if (ch === '±') out += '%%p';
    else if (SPELL[ch] != null) out += SPELL[ch] === 'Ø' ? '%%c' : SPELL[ch];
    else if (ch.codePointAt(0) < 128) out += ch;
    else out += '\\U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
  }
  return out;
}
function ltypeOf(dash) {
  if (!dash) return null;
  if (dash.length >= 4) return 'CENTER';
  if (dash.length >= 2 && dash[0] < dash[1] * 0.6) return 'DOT';
  return 'DASHED';
}

export function toDxf(sheet, meta) {
  const H = sheet.h, L = [];
  const P = (...pairs) => { for (let i = 0; i < pairs.length; i += 2) L.push(String(pairs[i]), typeof pairs[i + 1] === 'number' ? f4(pairs[i + 1]) : String(pairs[i + 1])); };
  const f4 = (v) => (Math.round(v * 1e4) / 1e4).toString();
  const X = (x) => x, Y = (y) => H - y;
  const m = 34;                                       // border margin round the sheet, in drawing units
  const ext = [-m, -m, sheet.w + m, sheet.h + m];
  P(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$EXTMIN', 10, ext[0], 20, ext[1], 30, 0, 9, '$EXTMAX', 10, ext[2], 20, ext[3], 30, 0,
    9, '$LIMMIN', 10, ext[0], 20, ext[1], 9, '$LIMMAX', 10, ext[2], 20, ext[3], 9, '$LTSCALE', 40, 1, 0, 'ENDSEC');
  P(0, 'SECTION', 2, 'TABLES');
  const LT = [['CONTINUOUS', 'Solid line', []], ['DASHED', 'Dashed __ __ __', [4, -3]], ['CENTER', 'Center ____ _ ____', [10, -3, 2, -3]], ['DOT', 'Dot . . . .', [1, -3]]];
  P(0, 'TABLE', 2, 'LTYPE', 70, LT.length);
  LT.forEach(([n, d, pat]) => { P(0, 'LTYPE', 2, n, 70, 0, 3, d, 72, 65, 73, pat.length, 40, pat.reduce((a, b) => a + Math.abs(b), 0)); pat.forEach((x) => P(49, x)); });
  P(0, 'ENDTAB');
  P(0, 'TABLE', 2, 'LAYER', 70, Object.keys(LAYERS).length + 1);
  P(0, 'LAYER', 2, '0', 70, 0, 62, 7, 6, 'CONTINUOUS');
  Object.keys(LAYERS).forEach((n) => P(0, 'LAYER', 2, n, 70, 0, 62, LAYERS[n], 6, n === 'CENTERLINES' ? 'CENTER' : 'CONTINUOUS'));
  P(0, 'ENDTAB');
  P(0, 'TABLE', 2, 'STYLE', 70, 1, 0, 'STYLE', 2, 'STANDARD', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, 2.5, 3, 'txt', 4, '', 0, 'ENDTAB');
  P(0, 'ENDSEC');
  P(0, 'SECTION', 2, 'ENTITIES');
  const lt = (it) => { const t = ltypeOf(it.dash); return t && !(it.layer === 'CENTERLINES' && t === 'CENTER') ? [6, t] : []; };
  const poly = (layer, pts, closed, extra, bulges, width) => {
    P(0, 'POLYLINE', 8, layer, ...(extra || []), 66, 1, 10, 0, 20, 0, 30, 0, 70, closed ? 1 : 0);
    if (width) P(40, width, 41, width);
    pts.forEach((p, i) => { P(0, 'VERTEX', 8, layer, 10, X(p[0]), 20, Y(p[1]), 30, 0); if (bulges) P(42, bulges[i]); });
    P(0, 'SEQEND', 8, layer);
  };
  const text = (layer, x, y, hgt, str, ang, align) => {
    P(0, 'TEXT', 8, layer, 10, x, 20, y, 30, 0, 40, hgt, 1, str, 50, ang);
    if (align) P(72, align, 11, x, 21, y, 31, 0);
  };
  sheet.items.forEach((it) => {
    if (it.t === 'text') {
      text(it.layer, X(it.p[0]), Y(it.p[1]), Math.max(it.size * 0.72, 0.5), dxfText(it.str), -it.ang, it.anchor === 'middle' ? 1 : it.anchor === 'end' ? 2 : 0);
    } else if (it.t === 'circle') {
      if (it.fill != null) {
        // Filled circle (a bar): a closed two-vertex polyline with bulge 1 and width r, as AutoCAD's DONUT.
        const r = it.r, cx = it.c[0], cy = it.c[1];
        poly(it.layer, [[cx - r / 2, cy], [cx + r / 2, cy]], true, null, [1, 1], r);
      } else P(0, 'CIRCLE', 8, it.layer, ...lt(it), 10, X(it.c[0]), 20, Y(it.c[1]), 30, 0, 40, it.r);
    } else if (it.pts.length === 2 && !it.closed) {
      P(0, 'LINE', 8, it.layer, ...lt(it), 10, X(it.pts[0][0]), 20, Y(it.pts[0][1]), 30, 0, 11, X(it.pts[1][0]), 21, Y(it.pts[1][1]), 31, 0);
    } else {
      if (it.fill != null && it.pts.length <= 4 && it.pts.length >= 3) {
        const q = it.pts.length === 3 ? [it.pts[0], it.pts[1], it.pts[2], it.pts[2]] : [it.pts[0], it.pts[1], it.pts[3], it.pts[2]];
        P(0, 'SOLID', 8, it.layer, ...q.flatMap((p, i) => [10 + i, X(p[0]), 20 + i, Y(p[1]), 30 + i, 0]));
      }
      if (it.stroke != null || it.fill == null || it.pts.length > 4) poly(it.layer, it.pts, it.closed, lt(it));
    }
  });
  // Frame and border text round the sheet, outside the drawing (DXF coordinates, y up).
  const fr = m - 14, fx0 = -fr, fy0 = -fr, fx1 = sheet.w + fr, fy1 = sheet.h + fr;
  poly('BORDER', [[fx0, fy0], [fx1, fy0], [fx1, fy1], [fx0, fy1]].map(([x, y]) => [x, H - y]), true);
  const th = 4.2, ww = BORDER_TEXT.length * th * 0.9, gap = 24, step = ww + gap;
  const run = (len) => { const n = Math.max(1, Math.floor((len + gap) / step)); return { n, start: (len - (n * step - gap)) / 2 }; };
  let r = run(fx1 - fx0);
  for (let i = 0; i < r.n; i++) {
    const x = fx0 + r.start + i * step + ww / 2;
    text('BORDER', x, fy0 - 9, th, BORDER_TEXT, 0, 1);
    text('BORDER', x, fy1 + 5, th, BORDER_TEXT, 0, 1);
  }
  r = run(fy1 - fy0);
  for (let i = 0; i < r.n; i++) {
    const y = fy0 + r.start + i * step + ww / 2;
    text('BORDER', fx0 - 5, y, th, BORDER_TEXT, 90, 1);
    text('BORDER', fx1 + 5, y, th, BORDER_TEXT, -90, 1);
  }
  P(0, 'ENDSEC', 0, 'EOF');
  if (meta && meta.title) L.unshift('999', winAnsi(meta.title).replace(/[^\x20-\x7e]/g, '?'));
  return L.join('\r\n') + '\r\n';
}

// ------------------------------------------------------------------ download
export function exportDetail(svg, fmt, fileBase, title) {
  if (!svg || !svg.isConnected) return false;
  const sheet = readSvg(svg);
  const meta = { title };
  const blob = fmt === 'pdf' ? new Blob([toPdf(sheet, meta)], { type: 'application/pdf' }) : new Blob([toDxf(sheet, meta)], { type: 'application/dxf' });
  const a = document.createElement('a');
  a.download = fileBase + '.' + fmt;
  a.href = URL.createObjectURL(blob);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}
