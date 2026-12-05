// Reactions, shear and moment (Structural Theory, hand-off THEORY 6.3). Pure calculation.
// Kassimali 3.5 (reactions), 5.1 to 5.6 (shear and moment by sections and by the area method; frames).
import { S, v, u, recorder, verdictOf } from '../../core/steps.js';
import { determinateRun, determinacyStep, staticsChecks, qualitativeShape, theoryVerdict } from './common.js';
import { shapeData } from './common.js';
import { writeReactions, arrowOf, reactionUnknowns } from './equations.js';
import { internal, keyPoints, extremes, inflections, segmentPoly } from './sections.js';
import { num } from './loads.js';

export function compute(input) { return run(input).vals; }
export function solve(input) { return run(input).result; }

// Polynomial in x written as tokens: c0 + c1 x + c2 x² + c3 x³ (q: the quantity of the whole value).
function polyTokens(c, xs = 'x') {
  const out = [];
  let first = true;
  const pw = ['', xs, xs + '²', xs + '³'];
  const big = Math.max(1e-30, ...c.map(Math.abs));
  c.forEach((ck, k) => {
    if (Math.abs(ck) < 1e-8 || Math.abs(ck) < 1e-6 * big) return;      // rounding noise
    out.push(ck < 0 ? (first ? '−' : ' − ') : first ? '' : ' + ');
    first = false;
    if (k === 0 || Math.abs(Math.abs(ck) - 1) > 1e-6) out.push(v(Math.abs(ck), 'ratio'));
    out.push(pw[k]);
  });
  if (first) out.push('0');
  return out;
}
// p(x) with x = X − x0 written in X: coefficients of the shifted polynomial.
function shift(c, x0) {
  const out = [0, 0, 0, 0], binom = [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1]];
  c.forEach((ck, k) => { for (let i = 0; i <= k; i++) out[i] += ck * binom[k][i] * (-x0) ** (k - i); });
  return out;
}

export function run(input) {
  const R0 = determinateRun(input);
  if (R0.stop) return { vals: R0.vals, result: R0.stop };
  const { md, det, st, cc, out, vals, dia } = R0;
  const rec = recorder();
  determinacyStep(rec, md, det);
  writeReactions(rec, md, st.reac);

  // values: reactions
  vals.R = {};
  Object.entries(st.reac).forEach(([id, r]) => { vals.R[id] = Object.assign({}, r); });
  // member end values and extremes
  vals.end = {}; vals.mem = {};
  const memData = md.members.map((mm, k) => {
    const q = st.ends[k];
    const a = internal(mm, q, 0, 'right'), b = internal(mm, q, mm.L, 'left');
    vals.end[mm.id] = { Ni: a.N, Vi: a.V, Mi: a.M, Nj: b.N, Vj: b.V, Mj: b.M };
    const ex = extremes(mm, q);
    vals.mem[mm.id] = { Mmax: ex.Mmax, Mmin: ex.Mmin, xMmax: ex.xMmax, xMmin: ex.xMmin, Vmax: ex.Vmax, Vmin: ex.Vmin, xVmax: ex.xVmax, xVmin: ex.xVmin };
    return { mm, k, q, ex, infl: inflections(mm, q), kp: keyPoints(mm) };
  });
  const X0 = (d) => md.joints[d.mm.i].x;

  // beam: one x scale from the left end
  if (md.beam) {
    const order = memData.slice().sort((a, b) => X0(a) - X0(b));
    const best = { Mmax: [-Infinity, 0], Mmin: [Infinity, 0], Vmax: [-Infinity, 0], Vmin: [Infinity, 0] };
    order.forEach((d) => {
      [['Mmax', (a, b) => a > b + 1e-12], ['Mmin', (a, b) => a < b - 1e-12], ['Vmax', (a, b) => a > b + 1e-12], ['Vmin', (a, b) => a < b - 1e-12]].forEach(([key, better]) => {
        if (better(d.ex[key], best[key][0])) best[key] = [d.ex[key], d.ex['x' + key] + X0(d)];
      });
    });
    vals.beam = { Mmax: best.Mmax[0], xMmax: best.Mmax[1], Mmin: best.Mmin[0], xMmin: best.Mmin[1], Vmax: best.Vmax[0], xVmax: best.Vmax[1], Vmin: best.Vmin[0], xVmin: best.Vmin[1] };
    const zs = order.flatMap((d) => d.infl.map((x) => x + X0(d))).sort((a, b) => a - b);
    zs.forEach((z, n) => { vals.beam['x0'] = vals.beam['x0'] || {}; vals.beam.x0[String(n + 1)] = z; });
    writeBeamDiagrams(rec, md, order, X0);
  } else writeFrame(rec, md, memData, st);

  // sections asked
  vals.sec = {};
  (input.sections || []).forEach((sc, n) => {
    if (sc.cut) return;
    let d, x;
    if (sc.member != null && sc.member !== '') { d = memData[md.mid.get(String(sc.member))]; x = num(sc.a); }
    else {
      const X = num(sc.x);
      d = memData.find((dd) => X0(dd) - 1e-9 <= X && X <= md.joints[dd.mm.j].x + 1e-9 && md.beam);
      if (d) x = X - X0(d);
    }
    const lab = sc.label != null && sc.label !== '' ? String(sc.label) : String(n + 1);
    if (!d) { out.warnings.push('Section ' + lab + ' is not on the structure.'); return; }
    const side = sc.side === 'left' ? 'left' : 'right', f = internal(d.mm, d.q, x, side);
    vals.sec[lab] = { N: f.N, V: f.V, M: f.M };
    rec.add('Section ' + lab, ['Cut the ' + (md.beam ? 'beam' : 'member ' + d.mm.id) + ' at ' + (md.beam ? 'x = ' : 'a = ') + fmtx(md.beam ? x + X0(d) : x) + ' m' + (side === 'left' ? ', just left' : '') + ' and take the part on the ' + (md.beam ? 'left' : 'side of ' + md.joints[d.mm.i].id) + ': ΣFx = 0 gives N, ΣFy = 0 gives V, ΣM about the cut gives M'],
      S`N = ${u(f.N, 'force')},  V = ${u(f.V, 'force')},  M = ${u(f.M, 'moment')}`, null, 'theory.st.section', 'N tension +, V up on the left part +, M sagging +.');
  });

  staticsChecks(out, md, st, cc);
  out.verdict = theoryVerdict(out.checks);
  // key results
  const un = reactionUnknowns(md);
  out.results = un.map((r) => { const val = (st.reac[md.joints[r.joint].id] || {})[r.dir]; return { label: r.name + ' ' + arrowOf(r, val || 0), symbol: '', value: Math.abs(val || 0), q: r.dir === 'M' ? 'moment' : 'force' }; });
  if (md.beam) out.results.push({ label: 'Largest positive moment', symbol: 'M max', value: vals.beam.Mmax, q: 'moment' }, { label: 'at x', symbol: '', value: vals.beam.xMmax, q: 'length_m' },
    { label: 'Largest negative moment', symbol: 'M min', value: vals.beam.Mmin, q: 'moment' }, { label: 'Largest shear', symbol: '|V| max', value: Math.max(Math.abs(vals.beam.Vmax), Math.abs(vals.beam.Vmin)), q: 'force' });
  out.steps = rec.steps;
  out.notes.push('Distributed loads appear in the equations as their resultants at their centroids.');
  if (md.members.some((mm) => Math.abs(mm.s) > 1e-9 && Math.abs(mm.c) > 1e-9)) out.notes.push('Loads on sloping members: per member length unless marked per projected length.');
  // drawing data
  const curves = qualitativeShape(md, cc);
  out.diagram = Object.assign(dia(), {
    reac: st.reac, solved: true,
    mem: memData.map((d) => ({ id: d.mm.id, L: d.mm.L, kp: d.kp, st: stations(d), ex: d.ex, infl: d.infl, zeroV: d.ex.zeroV })),
    curves, shape: shapeData(md, cc), chips: [[md.beam ? 'Beam' : 'Frame', ', ' + md.members.length + ' member' + (md.members.length > 1 ? 's' : '')], ['statically determinate']]
  });
  return { vals, result: out };
}
const fmtx = (x) => String(Number(x.toPrecision(5)));

// Stations along a member for the diagrams: both sides of every key point plus 60 even points.
export function stations(d) {
  const L = d.mm.L, xs = [];
  for (let k = 0; k <= 60; k++) xs.push((L * k) / 60);
  d.kp.forEach((x) => xs.push(x));
  d.ex.zeroV.forEach((x) => xs.push(x));
  const sorted = [...new Set(xs.map((x) => Number(x.toPrecision(12))))].sort((a, b) => a - b), out = [];
  sorted.forEach((x) => {
    const isKey = d.kp.some((p) => Math.abs(p - x) < 1e-9);
    if (isKey && x > 0) { const f = internal(d.mm, d.q, x, 'left'); out.push([x, f.N, f.V, f.M]); }
    if (!isKey || x < L) { const f = internal(d.mm, d.q, x, 'right'); out.push([x, f.N, f.V, f.M]); }
  });
  return out;
}

// Beam: shear and moment at the key points on one x scale (area method), zero shear, and the segment equations.
function writeBeamDiagrams(rec, md, order, X0) {
  // key points on one x scale: each with the values just left and just right (a joint between spans is one point)
  const pts = [];
  order.forEach((d) => {
    const x0 = X0(d), L = d.mm.L;
    d.kp.forEach((x) => {
      const X = x + x0, left = x > 0 ? internal(d.mm, d.q, x, 'left') : null, right = x < L ? internal(d.mm, d.q, x, 'right') : null;
      const prev = pts.length && Math.abs(pts[pts.length - 1].X - X) < 1e-9 ? pts[pts.length - 1] : null;
      if (prev) { if (right) prev.right = right; if (left && !prev.left) prev.left = left; }
      else pts.push({ X, left, right });
    });
  });
  const vt = [], mt = [];
  let Mprev = null;
  pts.forEach((p) => {
    const pt = 'x = ' + fmtx(p.X);
    if (p.left && p.right && Math.abs(p.left.V - p.right.V) > 1e-9) vt.push(...S`${pt}:  V = ${v(p.left.V, 'force')} (left), ${v(p.right.V, 'force')} (right);  `);
    else vt.push(...S`${pt}:  V = ${v((p.right || p.left).V, 'force')};  `);
    const at = p.left || p.right;
    if (Mprev != null) mt.push(...S`M at ${pt} = ${v(Mprev, 'moment')} + (${v(at.M - Mprev, 'moment')}) = ${v(at.M, 'moment')};  `);
    else mt.push(...S`M at ${pt} = ${v(at.M, 'moment')};  `);
    if (p.left && p.right && Math.abs(p.left.M - p.right.M) > 1e-9) mt.push(...S`just right: ${v(p.right.M, 'moment')} (couple);  `);
    Mprev = (p.right || p.left).M;
  });
  rec.add('Shear diagram', ['V at each key point from the left: V jumps by a point load and changes by the area under the load diagram (dV/dx = w)'], vt, null, 'theory.st.areas');
  rec.add('Bending moment diagram', ['M at each key point: M changes by the area under the shear diagram (dM/dx = V), shown in parentheses; a couple makes M jump'], mt, null, 'theory.st.areas');
  order.forEach((d) => d.ex.zeroV.forEach((x) => {
    const f = internal(d.mm, d.q, x, 'right');
    rec.add('Zero shear', ['V = 0 where the shear diagram crosses the axis: the moment has a local maximum or minimum there'], S`x = ${u(x + X0(d), 'length_m')}`, S`M = ${u(f.M, 'moment')}`, 'theory.st.areas');
  }));
  // segment equations
  const segs = [];
  order.forEach((d) => { for (let n = 0; n + 1 < d.kp.length; n++) { const a = d.kp[n], b = d.kp[n + 1]; if (b - a > 1e-9) segs.push({ d, a, b }); } });
  segs.forEach(({ d, a, b }) => {
    const x0 = X0(d), p = segmentPoly(d.mm, d.q, a, b);
    rec.add('Equations, ' + fmtx(a + x0) + ' < x < ' + fmtx(b + x0), ['Section at x (from the left end), the part on the left'],
      ['V = '].concat(polyTokens(shift(p.V, x0)), ['   M = '], polyTokens(shift(p.M, x0))), null, 'theory.st.section', 'x in m; V in kN, M in kN·m (SI).');
  });
  const zs = order.flatMap((d) => d.infl.map((x) => x + X0(d)));
  if (zs.length) rec.add('Inflection points', ['M = 0 inside the beam where the moment changes sign'], [zs.map((z) => 'x = ' + fmtx(z)).join(', ')], null, 'theory.st.areas');
}

// Frame: member end forces from the joint and member free bodies (Kassimali 5.6), then each member's diagram.
function writeFrame(rec, md, memData) {
  memData.forEach((d) => {
    const mm = d.mm, a = md.joints[mm.i].id, b = md.joints[mm.j].id;
    const fa = internal(mm, d.q, 0, 'right'), fb = internal(mm, d.q, mm.L, 'left');
    rec.add('Member ' + mm.id + ' (' + a + ' to ' + b + ')', ['End forces from the free bodies of the joints and of the member (local x from ' + a + ' to ' + b + ')'],
      S`at ${a}: N = ${v(fa.N, 'force')}, V = ${v(fa.V, 'force')}, M = ${v(fa.M, 'moment')};  at ${b}: N = ${v(fb.N, 'force')}, V = ${v(fb.V, 'force')}, M = ${v(fb.M, 'moment')}`,
      S`M max = ${u(d.ex.Mmax, 'moment')} at ${v(d.ex.xMmax, 'length_m')} from ${a};  M min = ${u(d.ex.Mmin, 'moment')}`, 'theory.st.equilibrium', 'N tension +; V and M by the beam convention looking from ' + a + ' toward ' + b + '.');
  });
}
