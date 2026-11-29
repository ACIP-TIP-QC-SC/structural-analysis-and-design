// Detailing view: monochrome construction details (sections, elevations and plans with bar marks, leaders and
// dimensions) drawn to scale from the inputs and the result of the calculation, in the style of a structural
// drawing sheet. Bar counts, sizes and spacings are the calculated ones; anything the module does not design
// (for example stirrups in the flexure module) is labelled as such.
import { s } from './dom.js';
import { fit, rect, line, circle, pline, path, poly, text, g, hatch } from './drawing.js';
import { perimBars, tiedBars } from './viz/models.js';

const PI = Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pos = (v, d) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : d);
const Ab = (db) => (PI * db * db) / 4;
const rv = (R, re, d) => { const x = (R.results || []).find((v) => re.test(v.symbol || '') || re.test(v.label || '')); return x && typeof x.value === 'number' && isFinite(x.value) ? x.value : d; };
const rtext = (R, re) => { const x = (R.results || []).find((v) => re.test(v.label || '')); return x ? String(x.value) : ''; };
const nOf = (str, d) => { const m = /^(\d+)/.exec(str || ''); return m ? Number(m[1]) : d; };
let uid = 0;

// ---- sheet primitives
function sheet(w, hgt, label) {
  const id = 'dtc' + ++uid;
  const el = s('svg', { class: 'dg dtl', viewBox: `0 0 ${w} ${hgt}`, role: 'img', 'aria-label': label });
  // Concrete stipple (dots and small triangles), as on drawings.
  const pat = s('pattern', { id, width: 26, height: 22, patternUnits: 'userSpaceOnUse' },
    [s('circle', { cx: 4, cy: 5, r: 0.7, class: 'dt-st' }), s('circle', { cx: 17, cy: 15, r: 0.6, class: 'dt-st' }), s('circle', { cx: 21, cy: 4, r: 0.5, class: 'dt-st' }),
      s('path', { d: 'M9 14 l3 -0.6 l-1.4 2.6 z', class: 'dt-stt' }), s('path', { d: 'M20 9 l2.4 0.8 l-2 1.6 z', class: 'dt-stt' })]);
  el.appendChild(s('defs', {}, [pat]));
  el.fillId = 'url(#' + id + ')';
  el.add = (...kids) => { kids.flat().forEach((k) => { if (k) el.appendChild(k); }); return el; };
  return el;
}
const T = (x, y, str, anchor, cls) => {
  const lines = String(str).toUpperCase().split('\n');
  return g(null, lines.map((t, i) => text(x, y + i * 11, t, anchor || 'start', cls || 'dt-t')));
};
// Leader from a point on the drawing to a note: dot, sloped line, shoulder and text.
function leader(px, py, tx, ty, str, side = 'right') {
  const sx = side === 'right' ? tx + 10 : tx - 10;
  return g('dt-ld', circle(px, py, 1.7, 'dt-dot'), pline([[px, py], [tx, ty], [sx, ty]], 'dt-l'), T(side === 'right' ? sx + 3 : sx - 3, ty + 3.5, str, side === 'right' ? 'start' : 'end'));
}
function title(x, y, str, sub) {
  return g(null, T(x, y, str, 'middle', 'dt-ti'), line(x - Math.max(40, str.length * 3.6), y + 4, x + Math.max(40, str.length * 3.6), y + 4, 'dt-u'), sub ? T(x, y + 15, sub, 'middle', 'dt-s') : null);
}
function dimH(x1, x2, y, label, below) {
  return g('dimg', line(x1, y, x2, y, 'dt-dim'), line(x1 - 3, y + 3, x1 + 3, y - 3, 'dt-dimt'), line(x2 - 3, y + 3, x2 + 3, y - 3, 'dt-dimt'),
    line(x1, y - 5, x1, y + 5, 'dt-dim'), line(x2, y - 5, x2, y + 5, 'dt-dim'), text((x1 + x2) / 2, below ? y + 12 : y - 4, label, 'middle', 'dt-d'));
}
function dimV(x, y1, y2, label, right) {
  return g('dimg', line(x, y1, x, y2, 'dt-dim'), line(x - 3, y1 + 3, x + 3, y1 - 3, 'dt-dimt'), line(x - 3, y2 + 3, x + 3, y2 - 3, 'dt-dimt'),
    line(x - 5, y1, x + 5, y1, 'dt-dim'), line(x - 5, y2, x + 5, y2, 'dt-dim'), text(right ? x + 5 : x - 5, (y1 + y2) / 2 + 3.5, label, right ? 'start' : 'end', 'dt-d'));
}
// Level marker: a filled triangle on a line with a label.
function level(x, y, w, str) {
  return g(null, line(x, y, x + w, y, 'dt-l'), poly([[x + 8, y], [x + 20, y], [x + 14, y + 9]].map(([a, b]) => [a, b - 9]), 'dt-fill'), T(x + 24, y - 3, str));
}
function ground(x1, x2, y) { return g(null, line(x1, y, x2, y, 'dt-l'), hatch(x1 + 6, x2, y, 6, 7).map((h) => { h.setAttribute('class', 'dt-h'); return h; })); }
const bar = (x, y, r) => circle(x, y, Math.max(r, 2.1), 'dt-bar');
// Closed stirrup or tie: rounded rectangle with a 135 degree hook at the top-left corner.
function hoopPath(x0, y0, x1, y1, r, ext) {
  r = Math.max(2, Math.min(r, (x1 - x0) / 3, (y1 - y0) / 3));
  const k = ext / Math.SQRT2;
  return g(null, path(`M${x0 + r},${y0} H${x1 - r} A${r},${r} 0 0 1 ${x1},${y0 + r} V${y1 - r} A${r},${r} 0 0 1 ${x1 - r},${y1} H${x0 + r} A${r},${r} 0 0 1 ${x0},${y1 - r} V${y0 + r} A${r},${r} 0 0 1 ${x0 + r},${y0}`, 'dt-hoop'),
    line(x0 + r * 0.3, y0 + r * 0.3, x0 + r * 0.3 + k, y0 + r * 0.3 + k, 'dt-hoop'), line(x0 + r * 0.6 + 2, y0 + r * 0.1, x0 + r * 0.6 + 2 + k, y0 + r * 0.1 + k, 'dt-hoop'));
}
const concRect = (sh, x, y, w, hh) => { const r = rect(x, y, w, hh, 'dt-conc'); r.setAttribute('fill', sh.fillId); return r; };
const concPoly = (sh, pts) => { const p = poly(pts, 'dt-conc'); p.setAttribute('fill', sh.fillId); return p; };
// Bars in rows across a width that fit with 25 mm clear: returns [{x, y}] in mm from the bottom-left of the section.
function rowsOf(n, db, b, y0, cover, ds, up = 1) {
  const per = Math.max(2, Math.floor((b - 2 * cover - 2 * ds + 25) / (db + 25))), out = [];
  let left = Math.round(n), layer = 0;
  while (left > 0 && layer < 6) {
    const k = Math.min(per, left), z0 = cover + ds + db / 2, z1 = b - cover - ds - db / 2;
    for (let i = 0; i < k; i++) out.push({ x: k === 1 ? b / 2 : z0 + ((z1 - z0) * i) / (k - 1), y: y0 + up * layer * (db + 25) });
    left -= k; layer++;
  }
  return out;
}
const mmTxt = (o, v) => (o && o.fq ? o.fq(v, 'length_mm') : Math.round(v) + ' mm');

// ================================================================== RC beams
function beamDetail(I, R, mode, o, st) {
  const D = R.diagram || {};
  const flanged = mode === 'flanged' || D.flangedMode;
  const b = pos(D.b, pos(I.b, pos(I.bw, 300))), h = pos(D.h, pos(I.h, 500)), d = pos(D.d, pos(I.d, h - 60));
  const bf = flanged ? pos(D.bf, pos(I.bf, 3 * b)) : b, hf = flanged ? pos(D.hf, pos(I.hf, 100)) : 0;
  const n = st ? 0 : pos(D.n, pos(I.n, 3)), db = pos(D.db, pos(I.db, 25)), np = mode === 'doubly' ? pos(D.np, pos(I.np, 0)) : 0, dbp = pos(D.dbp, pos(I.dbp, 20)), dp = pos(D.dp, pos(I.dp, 60));
  const ds = st ? st.dbs : 10, cover = st ? st.cover : 40, sSt = st ? st.s : Math.min(d / 2, 600), legs = st ? st.legs : 2;
  const sh = sheet(780, 380, 'Beam detail: cross-section and elevation');
  // Section
  const W = flanged ? Math.max(bf, b) : b, F = flanged ? fit(W, h, 40, 50, 250, 240) : fit(W, h, 90, 50, 170, 240), k = F.k, x0 = F.x((W - b) / 2), yt = F.y(0), yb = F.y(h);
  if (flanged) {
    const xf = F.x(I.flangeType === 'L' ? (W - b) / 2 : 0);
    sh.add(concPoly(sh, [[xf, yt], [xf + bf * k, yt], [xf + bf * k, yt + hf * k], [x0 + b * k, yt + hf * k], [x0 + b * k, yb], [x0, yb], [x0, yt + hf * k], [xf, yt + hf * k]]));
  } else sh.add(concRect(sh, x0, yt, b * k, h * k));
  const c = (cover + ds / 2) * k;
  sh.add(hoopPath(x0 + c, yt + c, x0 + b * k - c, yb - c, 2.5 * ds * k, Math.max(6 * ds, 75) * k));
  for (let i = 1; i < legs - 1; i++) { const xx = x0 + c + ((b * k - 2 * c) * i) / (legs - 1); sh.add(line(xx, yt + c, xx, yb - c, 'dt-hoop')); }
  const bot = st ? [] : rowsOf(n, db, b, h - d, cover, ds, 1).map((p) => ({ x: p.x, y: p.y, db }));
  const top = np ? rowsOf(np, dbp, b, dp, cover, ds, 1).map((p) => ({ x: p.x, y: h - p.y, db: dbp })) : [];
  const all = st ? st.bars : bot.concat(top);
  all.forEach((p) => sh.add(bar(x0 + p.x * k, yb - p.y * k, ((p.db || db) / 2) * k)));
  const lx = x0 + b * k + (flanged ? Math.max(0, (bf - b) / 2) * k : 0) + 56;
  if (!st) {
    const pb = bot[bot.length - 1] || { x: b / 2, y: h - d };
    sh.add(leader(x0 + pb.x * k, yb - pb.y * k, lx, yb - 6, n + '-Ø' + db + ' BOTTOM BARS'));
    if (top.length) { const p = top[top.length - 1]; sh.add(leader(x0 + p.x * k, yb - p.y * k, lx, yt + 10, np + '-Ø' + dbp + ' TOP BARS')); }
    else sh.add(T(x0 + (b * k) / 2, yt - 8, 'NO COMPRESSION BARS REQUIRED', 'middle', 'dt-s'));
  } else sh.add(leader(x0 + st.bars[0].x * k, yb - st.bars[0].y * k, lx, yb - 6, st.barText));
  sh.add(leader(x0 + b * k - c, yt + (h * k) / 2, lx, yt + (h * k) / 2, (legs > 2 ? legs + '-LEG ' : '') + 'Ø' + ds + (st ? ' CLOSED' : '') + ' STIRRUPS\n' + (st ? '@ ' + Math.round(sSt) + ' O.C.' : '(SEE SHEAR DESIGN)')));
  sh.add(leader(x0 + 2, yb - c / 2, lx, yb + 16, Math.round(cover) + ' CLEAR COVER'));
  sh.add(dimH(x0, x0 + b * k, yb + 26, mmTxt(o, b), true), dimV(x0 - 14, yt, yb, mmTxt(o, h)), dimV(x0 + b * k + 12, yt, yt + d * k, 'd', true));
  if (flanged) sh.add(dimH(F.x(I.flangeType === 'L' ? (W - b) / 2 : 0), F.x(I.flangeType === 'L' ? (W - b) / 2 : 0) + bf * k, yt - 14, 'bf = ' + mmTxt(o, bf)));
  sh.add(title(x0 + (b * k) / 2, 352, 'SECTION A-A', 'BEAM CROSS-SECTION'));
  // Elevation
  const L = pos(I.ln, 0) || clamp(12 * h, 2500, 9000), ex0 = 470, ew = 290, Fe = fit(L + 2 * 400, h * 3.2, ex0, 70, ew, 210), ke = Fe.k;
  const ey = 150, eh = Math.max(h * ke, 24), xs = ex0 + 400 * ke, xe = xs + L * ke, colW = 400 * ke;
  sh.add(concRect(sh, xs, ey, L * ke, eh));
  [xs - colW, xe].forEach((xx) => { sh.add(concRect(sh, xx, ey - 30, colW, eh + 60)); sh.add(line(xx, ey - 30, xx + colW, ey - 30, 'dt-brk')); });
  const cb = Math.max(3, (cover + ds) * ke), hook = Math.min(eh - 2 * cb, 12 * db * ke);
  sh.add(pline([[xs - colW + 6, ey + eh - cb - hook], [xs - colW + 6, ey + eh - cb], [xe + colW - 6, ey + eh - cb], [xe + colW - 6, ey + eh - cb - hook]], 'dt-barl'));
  if (top.length || st) sh.add(pline([[xs - colW + 9, ey + cb + hook], [xs - colW + 9, ey + cb], [xe + colW - 9, ey + cb], [xe + colW - 9, ey + cb + hook]], 'dt-barl'));
  const sp = sSt * ke, nS = Math.floor((L - 100) / sSt) + 1;
  for (let i = 0; i < Math.min(nS, 120); i++) { const xx = xs + 50 * ke + i * sp; if (xx > xe - 4) break; sh.add(line(xx, ey + 3, xx, ey + eh - 3, 'dt-thin')); }
  sh.add(leader(xs + 50 * ke + 3 * sp, ey + 4, xs + 50 * ke + 3 * sp + 30, ey - 40, (st ? 'Ø' + ds + ' STIRRUPS: 1 @ 50, REST @ ' + Math.round(sSt) : 'Ø' + ds + ' STIRRUPS @ ' + Math.round(sSt) + ' (TYP.)')));
  sh.add(leader(xe - 40, ey + eh - cb, xe - 10, ey + eh + 40, st ? st.barText : n + '-Ø' + db + ' CONT. BOTTOM BARS', 'left'));
  sh.add(T(xs + (L * ke) / 2, ey + eh / 2 + 3, 'A', 'middle', 'dt-s'));
  sh.add(dimH(xs, xe, ey + eh + 62, 'CLEAR SPAN ' + (o && o.fq ? o.fq(L / 1000, 'length_m') : (L / 1000).toFixed(2) + ' m'), true));
  sh.add(title(ex0 + ew / 2, 352, 'BEAM ELEVATION', 'STANDARD 90° HOOKS INTO SUPPORTS'));
  return sh;
}
function shearTorsionDetail(I, R, mode, o) {
  const D = R.diagram || {};
  if (mode === 'torsion') {
    const b = pos(I.b, 350), h = pos(D.h, pos(I.h, 600)), ds = pos(I.dbs, 10), cover = pos(D.cover, 45), s0 = pos(D.s, rv(R, /^s to use$/i, 150));
    const Al = rv(R, /^Aℓ$/, 0), sizes = [10, 12, 16, 20, 25, 28, 32], dbl = sizes.find((x) => x >= Math.max(10, s0 / 24)) || 32;
    const Wc = b - 2 * cover - ds - dbl, Hc = h - 2 * cover - ds - dbl;
    const nMin = 4 + 2 * Math.max(0, Math.ceil(Wc / 300) - 1) + 2 * Math.max(0, Math.ceil(Hc / 300) - 1), nB = Math.max(nMin, Al > 0 ? Math.ceil(Al / Ab(dbl)) : 0);
    const lay = perimBars(nB, Wc, Hc);
    const bars = lay.pts.map(([p, q]) => ({ x: b / 2 + p, y: h / 2 + q, db: dbl }));
    return beamDetail({ b, h, d: pos(D.d, h - 60) }, { diagram: { b, h, d: pos(D.d, h - 60) } }, 'singly', o, { dbs: ds, cover: cover - ds / 2, s: s0, legs: 2, bars, barText: nB + '-Ø' + dbl + ' LONG. TORSION BARS (Aℓ)' });
  }
  const bw = pos(I.bw, 300), d = pos(I.d, 440), h = d + 60, s0 = pos(D.s, pos(I.s, rv(R, /^s to use$/i, d / 2))), dbs = pos(I.dbs, 10), legs = pos(I.legs, 2);
  const bars = rowsOf(3, 25, bw, 60, 40, dbs, 1).map((p) => ({ x: p.x, y: p.y, db: 25 }));
  return beamDetail({ b: bw, h, d }, { diagram: { b: bw, h, d } }, 'singly', o, { dbs, cover: 40, s: s0, legs, bars, barText: 'FLEXURAL BARS (SEE FLEXURE DESIGN)' });
}

// ================================================================== RC columns
function columnDetail(I, R, mode, o) {
  const D = R.diagram || {};
  const shape = I.shape || D.shape, spiral = D.kind === 'spiral' || I.detail === 'spiral' || I.confinement === 'spiral' || (mode === 'axial' && shape === 'circular');
  const circ = shape === 'circular' || (mode === 'ties' && I.detail === 'spiral');
  let b = pos(D.b, pos(I.b, 400)), hh = pos(D.h, pos(I.h, b));
  if (mode === 'ties' && !circ) b = hh = pos(I.least, 400);
  const Dm = pos(D.D, pos(I.D, 500)), n = pos(D.n, pos(I.n, mode === 'ties' ? 8 : 6)), db = pos(D.db, pos(I.db, 25)), cover = pos(I.cover, 40), dt = pos(D.dsp, pos(I.dt, pos(I.dsp, 10)));
  const sTie = pos(I.sProv, pos(D.s, rv(R, /^Maximum spacing$/i, Math.min(16 * db, 48 * dt, Math.min(b, hh))))), pitch = pos(D.pitch, pos(I.pitch, 60));
  const sh = sheet(780, 380, 'Column detail: cross-section and elevation');
  const W = circ ? Dm : b, H = circ ? Dm : hh, F = fit(W, H, 60, 50, 220, 230), k = F.k, x0 = F.x(0), y0 = F.y(0);
  const c = cover + dt + db / 2, lx = x0 + W * k + 26;
  let barTxt = n + '-Ø' + db + ' VERT. BARS', tieTxt;
  if (circ) {
    sh.add(s('circle', { cx: x0 + (W * k) / 2, cy: y0 + (H * k) / 2, r: (Dm / 2) * k, class: 'dt-conc', fill: sh.fillId }));
    sh.add(s('circle', { cx: x0 + (W * k) / 2, cy: y0 + (H * k) / 2, r: (Dm / 2 - cover - dt / 2) * k, class: 'dt-hoop' }));
    for (let i = 0; i < n; i++) { const a = (2 * PI * i) / n - PI / 2, r = (Dm / 2 - c) * k; sh.add(bar(x0 + (W * k) / 2 + r * Math.cos(a), y0 + (H * k) / 2 + r * Math.sin(a), (db / 2) * k)); }
    tieTxt = spiral ? 'Ø' + dt + ' SPIRAL @ ' + Math.round(pitch) + ' PITCH' : 'Ø' + dt + ' CIRCULAR TIES @ ' + Math.round(sTie);
    sh.add(leader(x0 + (W * k) / 2, y0 + (H * k) / 2 - (Dm / 2 - c) * k, lx, y0 + 8, barTxt), leader(x0 + (W * k) / 2 + (Dm / 2 - cover - dt / 2) * k, y0 + (H * k) / 2, lx, y0 + (H * k) / 2, tieTxt));
    sh.add(dimH(x0, x0 + W * k, y0 + H * k + 22, 'Ø ' + mmTxt(o, Dm), true));
  } else {
    sh.add(concRect(sh, x0, y0, b * k, hh * k));
    const ci = (cover + dt / 2) * k;
    sh.add(hoopPath(x0 + ci, y0 + ci, x0 + b * k - ci, y0 + hh * k - ci, 2.5 * dt * k, Math.max(6 * dt, 75) * k));
    const lay = perimBars(n, b - 2 * c, hh - 2 * c), cx = x0 + (b * k) / 2, cy = y0 + (hh * k) / 2;
    lay.pts.forEach(([p, q]) => sh.add(bar(cx + p * k, cy - q * k, (db / 2) * k)));
    // crossties: vertical ones at tied x positions, horizontal at tied z positions (135 hook one end, 90 the other)
    const xt = tiedBars(lay.xs.map((v) => v / 1000), db / 1000).map((v) => v * 1000), zt = tiedBars(lay.zs.map((v) => v / 1000), db / 1000).map((v) => v * 1000);
    xt.forEach((p) => sh.add(line(cx + p * k, y0 + ci, cx + p * k, y0 + hh * k - ci, 'dt-hoop'), line(cx + p * k, y0 + ci, cx + p * k + 5, y0 + ci + 5, 'dt-hoop')));
    zt.forEach((q) => sh.add(line(x0 + ci, cy - q * k, x0 + b * k - ci, cy - q * k, 'dt-hoop'), line(x0 + ci, cy - q * k, x0 + ci + 5, cy - q * k + 5, 'dt-hoop')));
    tieTxt = 'Ø' + dt + ' TIES @ ' + Math.round(sTie) + (xt.length + zt.length ? '\n+ ' + (xt.length + zt.length) + ' CROSSTIE' + (xt.length + zt.length > 1 ? 'S' : '') + ' PER SET' : '');
    const p0 = lay.pts[0];
    sh.add(leader(cx + p0[0] * k, cy - p0[1] * k, lx, y0 + hh * k - 4, barTxt), leader(x0 + b * k - ci, cy - 10, lx, cy - 10, tieTxt), leader(x0 + 2, y0 + 3, lx, y0 + 6, Math.round(cover) + ' CLEAR COVER'));
    sh.add(dimH(x0, x0 + b * k, y0 + hh * k + 22, mmTxt(o, b), true), dimV(x0 - 14, y0, y0 + hh * k, mmTxt(o, hh)));
  }
  sh.add(title(x0 + (W * k) / 2, 352, 'COLUMN SECTION', 'BARS AND TIES AS CALCULATED'));
  // Elevation between two floors: tie spacing, first tie at s/2, lap splice above the slab.
  const Hc = 3000, ex = 560, Fe = fit(W + 1600, Hc + 600, ex - 130, 40, 300, 290), ke = Fe.k, ew = W * ke, top = 60, bottom = top + Hc * ke;
  sh.add(concRect(sh, ex - ew / 2, top, ew, Hc * ke));
  [top - 12, bottom].forEach((yy) => sh.add(concRect(sh, ex - ew / 2 - 70, yy, ew + 140, 12)));
  const cbx = Math.max(2.5, c * ke);
  [ex - ew / 2 + cbx, ex + ew / 2 - cbx].forEach((xx) => sh.add(line(xx, top - 12, xx, bottom + 12, 'dt-barl')));
  sh.add(line(ex + ew / 2 - cbx - 3, bottom - 40 * 1.0, ex + ew / 2 - cbx - 3, bottom + 12, 'dt-barl'));
  if (spiral && circ) { const p = pitch * ke; for (let y = top + 2; y < bottom - 2; y += Math.max(p, 2.5)) sh.add(line(ex - ew / 2 + 2, y, ex + ew / 2 - 2, y + Math.max(p, 2.5) / 2, 'dt-thin')); }
  else { const sp = sTie * ke, first = Math.max(2, (sTie / 2) * ke); for (let y = top + first; y < bottom - 1; y += Math.max(sp, 2.5)) sh.add(line(ex - ew / 2 + 2, y, ex + ew / 2 - 2, y, 'dt-thin')); }
  sh.add(leader(ex + ew / 2 - 2, top + (Hc * ke) / 2, ex + ew / 2 + 30, top + (Hc * ke) / 2 - 20, spiral && circ ? 'Ø' + dt + ' SPIRAL\n@ ' + Math.round(pitch) + ' PITCH' : 'Ø' + dt + ' TIES @ ' + Math.round(sTie) + '\nFIRST TIE @ ' + Math.round(sTie / 2) + '\nFROM SLAB'));
  sh.add(leader(ex + ew / 2 - cbx - 3, bottom - 20, ex + ew / 2 + 30, bottom - 30, 'LAP SPLICE\n(SEE DEV. LENGTH)'));
  sh.add(leader(ex - ew / 2 + cbx, top + 40, ex - ew / 2 - 30, top + 30, barTxt, 'left'));
  sh.add(T(ex - ew / 2 - 74, top - 16, 'SLAB', 'start', 'dt-s'), T(ex - ew / 2 - 74, bottom + 24, 'SLAB / FOOTING', 'start', 'dt-s'));
  sh.add(title(ex, 352, 'COLUMN ELEVATION'));
  return sh;
}

// ================================================================== one-way slab
function slabDetail(I, R, mode, o) {
  const D = R.diagram || {};
  const h = pos(D.h, pos(I.h, 150)), d = pos(D.d, h - 30), dbm = pos(D.dbm, pos(I.dbm, 12)), dbt = pos(D.dbt, pos(I.dbt, 10)), s0 = pos(D.s, 200), sT = pos(D.sT, 250);
  const cant = I.support === 'cantilever', W = 1000;
  const sh = sheet(780, 300, 'Slab detail: one metre strip');
  const F = fit(W + 300, h * 3, 60, 40, 660, 180), k = Math.min(F.k, 0.55), x0 = 90, y0 = 90, hh = h * k * 1.0;
  const kk = Math.max(k, 0.5);
  sh.add(concRect(sh, x0, y0, W * k, Math.max(h * kk, 40)));
  const H = Math.max(h * kk, 40), sc = H / h, ym = cant ? y0 + (h - d) * sc : y0 + H - (h - d) * sc, yt = cant ? ym + (dbm / 2 + dbt / 2) * sc : ym - (dbm / 2 + dbt / 2) * sc;
  sh.add(line(x0 + 6, yt, x0 + W * k - 6, yt, 'dt-barl'));
  for (let x = s0 / 2; x < W; x += s0) sh.add(bar(x0 + x * k, ym, (dbm / 2) * sc));
  sh.add(leader(x0 + (s0 / 2 + s0) * k, ym, x0 + W * k + 26, ym + (cant ? -14 : 14), 'Ø' + dbm + ' MAIN BARS @ ' + Math.round(s0) + ' O.C.\n(' + (cant ? 'TOP' : 'BOTTOM') + ', ALONG THE SPAN)'));
  sh.add(leader(x0 + W * k - 30, yt, x0 + W * k + 26, yt + (cant ? 20 : -22), 'Ø' + dbt + ' TEMPERATURE BARS @ ' + Math.round(sT) + ' O.C.'));
  sh.add(dimH(x0, x0 + W * k, y0 + H + 22, '1000 STRIP', true), dimV(x0 - 12, y0, y0 + H, mmTxt(o, h)));
  void hh; void F;
  sh.add(title(x0 + (W * k) / 2, 272, 'SLAB SECTION', 'SECTION ACROSS THE MAIN BARS'));
  return sh;
}

// ================================================================== footings
// Section through a footing with a column stub (as in a typical footing detail), and a plan.
function footSection(sh, o, p) {
  // p: { x, y, w (px), L, h, Df, c1, cover, dbBot, nPerp, label1, label2, hook, colBars, ties, kx, scale }
  const { x, w, L, h, c1 } = p, k = w / L, yTop = p.y, H = h * k, blind = 100 * k;
  const yBot = yTop + H, cx = x + w / 2;
  sh.add(concRect(sh, x, yTop, w, H));
  sh.add(concRect(sh, x - 14, yBot, w + 28, Math.max(blind, 6)));
  sh.add(ground(x - 60, x - 4, yBot + Math.max(blind, 6)), ground(x + w + 4, x + w + 60, yBot + Math.max(blind, 6)));
  // column stub and natural ground line
  const yNgl = yBot - Math.max(p.Df, h + 150) * k, ch = Math.max(yTop - yNgl + 36, 60), cw = c1 * k;
  sh.add(concRect(sh, cx - cw / 2, yTop - ch, cw, ch));
  sh.add(line(cx - cw / 2 - 6, yTop - ch, cx + cw / 2 + 6, yTop - ch + 6, 'dt-brk'));
  sh.add(level(x - 60, yNgl, 50, 'NGL'), ground(x - 10, cx - cw / 2 - 8, yNgl), ground(cx + cw / 2 + 8, x + w + 10, yNgl));
  // bottom bars: the bars of this direction as a line with hooks; the other direction as dots
  const cv = p.cover * k, rb = Math.max(2.1, (p.dbBot / 2) * k), yb = yBot - cv - rb;
  sh.add(pline([[x + cv, yTop + cv + 4], [x + cv, yb - rb * 2 - 1], [x + w - cv, yb - rb * 2 - 1], [x + w - cv, yTop + cv + 4]], 'dt-barl'));
  for (let i = 0; i < p.nPerp; i++) sh.add(bar(x + cv + 3 + ((w - 2 * cv - 6) * i) / Math.max(1, p.nPerp - 1), yb, rb));
  // dowels and ties in the stub
  const dx = cw / 2 - Math.max(4, 50 * k);
  [cx - dx, cx + dx].forEach((xx, i) => sh.add(pline([[xx, yTop - ch + 4], [xx, yb - rb * 2 - 4], [xx + (i ? 1 : -1) * Math.min(14, 12 * p.dbBot * k), yb - rb * 2 - 4]], 'dt-barl')));
  for (let yy = yTop - ch + 16; yy < yTop - 2; yy += 12) sh.add(line(cx - cw / 2 + 3, yy, cx + cw / 2 - 3, yy, 'dt-thin'));
  sh.add(line(cx - cw / 2, yTop, cx + cw / 2, yTop, 'dt-thin'), T(cx - cw / 2 - 4, yTop - 3, 'CJ', 'end', 'dt-s'));
  const rx = x + w + 30;
  sh.add(leader(x + w * 0.3, yb - rb * 2 - 1, rx, yTop + 6, p.label1));
  sh.add(leader(x + cv + 3 + (w - 2 * cv - 6) * 0.75, yb, rx, yBot - 4, p.label2));
  sh.add(leader(cx + dx, yTop - ch / 2, rx, yTop - ch / 2 - 10, 'DOWELS TO MATCH\nCOLUMN VERT. BARS'));
  sh.add(leader(cx - cw / 2 + 3, yTop - ch + 28, x - 40, yTop - ch + 10, 'TIES (SEE COLUMN DETAIL)', 'left'));
  sh.add(leader(x + w * 0.6, yBot + blind / 2 + 2, rx, yBot + blind + 18, '100 MM BLINDING CONCRETE'));
  sh.add(level(x + w + 30, yBot + Math.max(blind, 6) + 50, 60, 'BOTTOM OF FOOTING'));
  sh.add(dimH(x, x + w, yBot + Math.max(blind, 6) + 32, mmTxt(o, L), true), dimV(x - 10, yTop, yBot, mmTxt(o, h)));
}
function footPlan(sh, o, p) {
  // p: { x, y, w, L, B, c1, c2, nL (bars along L, spaced across B), nB (bars along B), band, cols, piles }
  const k = p.w / p.L, x = p.x, y = p.y, wB = p.B * k, cv = 75 * k;
  sh.add(rect(x, y, p.w, wB, 'dt-l'));
  (p.cols || [{ x: p.L / 2, z: p.B / 2, c1: p.c1, c2: p.c2 }]).forEach((c) => { const r = rect(x + (c.x - c.c1 / 2) * k, y + (c.z - c.c2 / 2) * k, c.c1 * k, c.c2 * k, 'dt-col'); sh.add(r); });
  (p.piles || []).forEach((q) => sh.add(s('circle', { cx: x + q.x * k, cy: y + q.z * k, r: (p.dp / 2) * k, class: 'dt-dash' })));
  // bars along L (horizontal lines), spaced across B
  const nL = Math.min(p.nL, 60), nB = Math.min(p.nB, 60);
  for (let i = 0; i < nL; i++) { const yy = y + cv + ((wB - 2 * cv) * i) / Math.max(1, nL - 1); sh.add(line(x + cv, yy, x + p.w - cv, yy, 'dt-thin')); }
  // bars along B (vertical), spaced along L; with a centre band when gs < 1
  const xsB = [];
  if (p.band && p.band.gs < 1 && nB > 2) {
    const nIn = Math.round(p.band.gs * nB), nOut = nB - nIn, bw = Math.min(p.band.w, p.L), a = (p.L - bw) / 2;
    for (let i = 0; i < nIn; i++) xsB.push(a + (bw * (i + 0.5)) / nIn);
    for (let i = 0; i < nOut; i++) { const left = i % 2 === 0, j = Math.floor(i / 2), m2 = Math.ceil(nOut / 2); xsB.push(left ? 75 + ((a - 75) * (j + 0.5)) / m2 : p.L - 75 - ((a - 75) * (j + 0.5)) / m2); }
    sh.add(line(x + a * k, y - 4, x + a * k, y + wB + 4, 'dt-dash'), line(x + (a + bw) * k, y - 4, x + (a + bw) * k, y + wB + 4, 'dt-dash'), T(x + p.w / 2, y - 6, 'CENTRE BAND', 'middle', 'dt-s'));
  } else for (let i = 0; i < nB; i++) xsB.push(75 + ((p.L - 150) * i) / Math.max(1, nB - 1));
  xsB.forEach((xx) => sh.add(line(x + xx * k, y + cv, x + xx * k, y + wB - cv, 'dt-thin')));
  sh.add(T(x + p.w + 8, y + wB * 0.3, p.textL), T(x + p.w + 8, y + wB * 0.7, p.textB));
  sh.add(dimH(x, x + p.w, y + wB + 20, mmTxt(o, p.L), true), dimV(x - 10, y, y + wB, mmTxt(o, p.B)));
  sh.add(line(x + p.w / 2, y - 14, x + p.w / 2, y + wB + 8, 'dt-cl'));
}
function isolatedDetail(I, R, mode, o) {
  const D = R.diagram || {};
  const Lm = pos(D.L, pos(I.L, 2)) * 1000, Bm = pos(D.B, pos(I.B, Lm / 1000)) * 1000, h = pos(D.h, pos(I.h, 500)), c1 = pos(D.c1, pos(I.c1, 400)), c2 = pos(D.c2, pos(I.c2, 400)), db = pos(I.db, 20);
  const nL = pos(D.nL, Math.round(Bm / 200)), nB = pos(D.nB, Math.round(Lm / 200)), Df = pos(I.Df, 1.5) * 1000;
  const gs = rv(R, /Band fraction/i, 1);
  const sh = sheet(780, 400, 'Footing detail: section and plan');
  footSection(sh, o, { x: 70, y: 150, w: 250, L: Lm, h, Df, c1, cover: 75, dbBot: db, nPerp: nB,
    label1: nL + '-Ø' + db + ' "A" BARS\n(PARALLEL TO L)', label2: nB + '-Ø' + db + ' "B" BARS\n(PARALLEL TO B)' });
  sh.add(title(195, 380, 'SECTION', 'TYPICAL FOOTING DETAIL'));
  footPlan(sh, o, { x: 520, y: 70, w: 190, L: Lm, B: Bm, c1, c2, nL, nB, band: gs < 1 ? { gs, w: Math.min(Lm, Bm) } : null,
    textL: '"A" ' + nL + '-Ø' + db, textB: '"B" ' + nB + '-Ø' + db + (gs < 1 ? '\n' + Math.round(gs * nB) + ' IN BAND' : '') });
  sh.add(title(615, 380, 'FOOTING PLAN', '75 CLEAR COVER, 90° HOOKS'));
  return sh;
}
function wallFootingDetail(I, R, mode, o) {
  const D = R.diagram || {};
  const B = pos(D.B, 1.5) * 1000, h = pos(D.h, pos(I.h, 350)), t = pos(D.t, pos(I.t, 300)), db = pos(I.db, 16), s0 = pos(D.s, 250), nLong = pos(D.nLong, 4), dbl = pos(I.dbl, 12);
  const sh = sheet(780, 380, 'Wall footing detail');
  footSection(sh, o, { x: 120, y: 150, w: 300, L: B, h, Df: pos(I.Df, 1) * 1000, c1: t, cover: 75, dbBot: db, nPerp: nLong,
    label1: 'Ø' + db + ' MAIN BARS @ ' + Math.round(s0) + ' O.C.\n(ACROSS THE FOOTING)', label2: nLong + '-Ø' + dbl + ' LONGITUDINAL BARS' });
  sh.add(title(270, 360, 'SECTION THROUGH WALL FOOTING', D.masonry ? 'MASONRY WALL' : 'CONCRETE WALL'));
  return sh;
}
function combinedDetail(I, R, mode, o) {
  const D = R.diagram || {};
  if (D.kind === 'strap') return null;
  const L = pos(D.L, 6) * 1000, B = Math.max(pos(D.widthA, 2), pos(D.widthB, 2)) * 1000, h = pos(D.h, 800), db = pos(I.db, 25);
  const xA = pos(D.xA, 0.2) * 1000, xB = pos(D.xB, L / 1000 - 0.3) * 1000, cA = pos(D.cA, 400), cB = pos(D.cB, 500);
  const nTop = Math.max(2, Math.ceil(rv(R, /^Top steel$/i, 0) / Ab(db))), nBot = Math.max(2, Math.ceil(rv(R, /^Bottom steel at B$/i, 0) / Ab(db)));
  const sh = sheet(780, 400, 'Combined footing detail');
  const x = 60, w = 660, k = w / L, yT = 130, H = Math.max(h * k, 34), sc = H / h, cv = 75 * sc;
  sh.add(concRect(sh, x, yT, w, H), concRect(sh, x - 10, yT + H, w + 20, 8));
  [[xA, cA, 'A'], [xB, cB, 'B']].forEach(([xc, c, lab]) => { sh.add(concRect(sh, x + (xc - c / 2) * k, yT - 70, c * k, 70)); sh.add(T(x + xc * k, yT - 76, 'COLUMN ' + lab, 'middle', 'dt-s')); });
  sh.add(pline([[x + 6, yT + cv + 10], [x + 6, yT + cv], [x + w - 6, yT + cv], [x + w - 6, yT + cv + 10]], 'dt-barl'));
  sh.add(pline([[x + 6, yT + H - cv - 10], [x + 6, yT + H - cv], [x + w - 6, yT + H - cv], [x + w - 6, yT + H - cv - 10]], 'dt-barl'));
  sh.add(leader(x + w * 0.45, yT + cv, x + w * 0.5, yT - 30, nTop + '-Ø' + db + ' TOP BARS (CONT.)'));
  sh.add(leader(x + w * 0.85, yT + H - cv, x + w * 0.72, yT + H + 40, nBot + '-Ø' + db + ' BOTTOM BARS AT B'));
  sh.add(ground(x - 40, x - 2, yT + H + 8), ground(x + w + 2, x + w + 40, yT + H + 8));
  sh.add(dimH(x, x + w, yT + H + 64, mmTxt(o, L), true), dimV(x - 10, yT, yT + H, mmTxt(o, h)));
  sh.add(title(390, 330, 'LONGITUDINAL SECTION', 'TRANSVERSE BARS UNDER EACH COLUMN PER DESIGN'));
  void B;
  return sh;
}
function pileCapDetail(I, R, mode, o) {
  const D = R.diagram || {};
  const pts = (D.pts || []).map((p) => ({ x: p.x * 1000, z: p.y * 1000 }));
  const Lc = pos(D.Lc, 2) * 1000, B = pos(D.B, 2) * 1000, dp = pos(D.dp, 0.4) * 1000, c1 = pos(D.c1, 500), c2 = pos(D.c2, 500), h = pos(I.h, pos(I.d, 550) + 100), db = pos(I.db, 25);
  const nx = nOf(rtext(R, /^Bars along x$/i), Math.round(B / 200)), ny = nOf(rtext(R, /^Bars along y$/i), Math.round(Lc / 200));
  const sh = sheet(780, 400, 'Pile cap detail: section and plan');
  const x = 60, w = 300, k = w / Lc, yT = 120, H = h * k;
  sh.add(concRect(sh, x, yT, w, H));
  const xsP = [...new Set(pts.map((p) => Math.round(p.x)))];
  xsP.forEach((px) => { const xx = x + (px + Lc / 2) * k; sh.add(rect(xx - (dp / 2) * k, yT + H - 75 * k, dp * k, 75 * k + 70, 'dt-l')); sh.add(line(xx - (dp / 2) * k, yT + H + 70, xx + (dp / 2) * k, yT + H + 70, 'dt-brk')); });
  sh.add(concRect(sh, x + w / 2 - (c1 / 2) * k, yT - 60, c1 * k, 60));
  const yb = yT + H - 75 * k - 150 * k;
  sh.add(pline([[x + 8, yb - 14], [x + 8, yb], [x + w - 8, yb], [x + w - 8, yb - 14]], 'dt-barl'));
  for (let i = 0; i < Math.min(ny, 50); i++) sh.add(bar(x + 10 + ((w - 20) * i) / Math.max(1, ny - 1), yb + 4, (db / 2) * k));
  sh.add(leader(x + w * 0.3, yb, x + w + 30, yT + 10, nx + '-Ø' + db + ' BARS ALONG X'), leader(x + w * 0.7, yb + 4, x + w + 30, yT + H - 6, ny + '-Ø' + db + ' BARS ALONG Y'));
  sh.add(leader(x + w * 0.2, yT + H + 40, x + w + 30, yT + H + 50, 'PILES Ø' + Math.round(dp) + ', EMBEDDED 75 MIN.'));
  sh.add(dimH(x, x + w, yT + H + 90, mmTxt(o, Lc), true), dimV(x - 10, yT, yT + H, mmTxt(o, h)));
  sh.add(title(x + w / 2, 380, 'SECTION'));
  footPlan(sh, o, { x: 560, y: 80, w: 170, L: Lc, B, c1, c2, nL: nx, nB: ny, dp, cols: [{ x: Lc / 2, z: B / 2, c1, c2 }], piles: pts.map((p) => ({ x: p.x + Lc / 2, z: p.z + B / 2 })), textL: nx + '-Ø' + db, textB: ny + '-Ø' + db });
  sh.add(title(645, 380, 'PILE CAP PLAN', pts.length + ' PILES'));
  return sh;
}
function dowelDetail(I, R, mode, o) {
  const D = R.diagram || {};
  if (!D.dowel) return null;
  const h = pos(D.h, pos(I.h, 600)), c1 = pos(D.c1, 400), n = pos(D.n, 4), dbD = pos(D.db, pos(I.dbDowel, 16)), ldc = pos(D.ldc, 350), lap = pos(D.lap, 480), Lf = pos(I.L, 2.5) * 1000;
  const sh = sheet(780, 400, 'Dowel detail');
  const x = 120, w = 340, k = w / Lf, yT = 230, H = h * k, cx = x + w / 2, cw = c1 * k;
  sh.add(concRect(sh, x, yT, w, H), concRect(sh, cx - cw / 2, yT - 190, cw, 190));
  const yd = yT + H - 75 * k - 10;
  [cx - cw / 2 + 10, cx + cw / 2 - 10].forEach((xx, i) => sh.add(pline([[xx, yT - lap * k], [xx, yT + Math.min(ldc * k, H - 14)], [xx + (i ? 14 : -14), yT + Math.min(ldc * k, H - 14)]], 'dt-barl')));
  sh.add(line(x + 8, yd, x + w - 8, yd, 'dt-barl'));
  sh.add(leader(cx + cw / 2 - 10, yT - 60, x + w + 40, yT - 90, n + '-Ø' + dbD + ' DOWELS'), dimV(cx + cw / 2 + 20, yT - lap * k, yT, 'LAP ' + Math.round(lap), true), dimV(cx - cw / 2 - 20, yT, yT + Math.min(ldc * k, H - 14), 'ℓdc ' + Math.round(ldc)));
  sh.add(dimV(x - 10, yT, yT + H, mmTxt(o, h)), title(cx, 380, 'DOWELS AT THE COLUMN BASE'));
  return sh;
}
function retainingDetail(I, R, mode, o) {
  const D = R.diagram || {};
  const hs = pos(D.hs, 4) * 1000, hb = pos(D.hb, 0.5) * 1000, toe = pos(D.toe, 0.8) * 1000, heel = pos(D.heel, 1.8) * 1000, tT = pos(I.tTop, pos(D.tTop, 0.3) * 1000), tB = pos(I.tBot, pos(D.tBot, 0.4) * 1000);
  const Bw = toe + tB + heel, H = hs + hb, dbS = pos(I.dbStem, 16), dbB = pos(I.dbBase, 16);
  const spc = (As, db) => (As > 0 ? clamp(Math.floor((Ab(db) * 1000) / As / 25) * 25, 75, 450) : 200);
  const sS = spc(rv(R, /^Stem As$/, 0), dbS), sH = spc(rv(R, /^Heel As/, 0), dbB), sT = spc(rv(R, /^Toe As/, 0), dbB);
  const sh = sheet(780, 420, 'Retaining wall detail');
  const F = fit(Bw + 1500, H, 120, 30, 420, 310), k = F.k, x = F.x(0), yB = F.y(H);
  const X = (v) => x + v * k, Y = (v) => yB - v * k;
  sh.add(concPoly(sh, [[X(0), Y(0)], [X(Bw), Y(0)], [X(Bw), Y(hb)], [X(toe + tB), Y(hb)], [X(toe + tB), Y(H)], [X(toe + tB - tT), Y(H)], [X(toe), Y(hb)], [X(0), Y(hb)]]));
  sh.add(ground(X(Bw) + 2, X(Bw + 1400), Y(H)), ground(X(-500), X(0) - 2, Y(hb + 300)), line(X(toe + tB), Y(H), X(Bw + 1400), Y(H), 'dt-l'));
  const cv = 50;
  sh.add(pline([[X(toe + tB - cv), Y(H - cv)], [X(toe + tB - cv), Y(cv + 30)], [X(toe + tB - cv - 300), Y(cv + 30)]], 'dt-barl'));
  sh.add(line(X(cv), Y(hb - cv), X(Bw - cv), Y(hb - cv), 'dt-barl'), line(X(cv), Y(75), X(Bw - cv), Y(75), 'dt-barl'));
  for (let yy = hb + 150; yy < H - 50; yy += 300) sh.add(bar(X(toe + tB - cv) - 5, Y(yy), 2.1));
  sh.add(leader(X(toe + tB - cv), Y(hb + hs * 0.5), X(Bw + 200), Y(hb + hs * 0.62), 'Ø' + dbS + ' STEM BARS @ ' + sS + ' O.C.\n(SOIL FACE)'));
  sh.add(leader(X(toe + tB + heel * 0.6), Y(hb - cv), X(Bw + 200), Y(hb + 200), 'Ø' + dbB + ' HEEL TOP BARS @ ' + sH));
  sh.add(leader(X(toe * 0.5), Y(75), X(-200), Y(-250), 'Ø' + dbB + ' TOE BOTTOM BARS @ ' + sT, 'left'));
  sh.add(leader(X(toe + tB - cv) - 5, Y(hb + 450), X(-200), Y(hb + hs * 0.4), 'SHRINKAGE BARS (HORIZ.)', 'left'));
  sh.add(leader(X(toe + tB - tT / 2), Y(hb + 300), X(-200), Y(hb + 700), 'Ø100 WEEP HOLES @ 1.5 M', 'left'));
  sh.add(dimH(X(0), X(Bw), Y(0) + 24, mmTxt(o, Bw), true), dimV(X(-60), Y(0), Y(H), mmTxt(o, H)));
  sh.add(title(x + (Bw * k) / 2, 405, 'RETAINING WALL SECTION', 'BACKFILL TO THE RIGHT'));
  return sh;
}

const BUILD = {
  'rc/beam-flexure': (I, R, mode, o) => beamDetail(I, R, mode, o, null),
  'rc/shear-torsion': shearTorsionDetail,
  'rc/columns': (I, R, mode, o) => (mode === 'interaction' && Array.isArray(I.layers) ? null : columnDetail(I, R, mode, o)),
  'rc/one-way-slab': slabDetail,
  'found/isolated': isolatedDetail,
  'found/wall': wallFootingDetail,
  'found/combined': combinedDetail,
  'found/pile-caps': pileCapDetail,
  'found/dowels': dowelDetail,
  'found/retaining': retainingDetail
};
export const hasDetail = (id) => !!BUILD[id];
export function detailSvg(id, mode, input, result, o) {
  const fn = BUILD[id];
  if (!fn || !result || !result.ok) return null;
  const inp = result.diagram && result.diagram.designInput ? Object.assign({}, input || {}, result.diagram.designInput) : input || {};
  try { return fn(inp, result, mode, o || {}); } catch (e) { console.error(e); return null; }
}
