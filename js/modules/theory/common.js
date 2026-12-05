// Structural Theory: the pipeline shared by the modules that need a statically determinate structure
// (hand-off THEORY 1, 5): normalise, classify, stop with the reason, solve, cross-check. Pure.
import { S, u, check, blank, fail, verdictOf } from '../../core/steps.js';
import { buildModel } from './model.js';
import { determinacy, solveStatics } from './statics.js';
import { crossCheck } from './crosscheck.js';
import { structureDiagram } from './determinacy.calc.js';
import { loadDrawItems } from './draw.js';
import { memberStations } from '../matrix/stations.js';
import { loadToRow } from './loadrows.js';

export const INDETERMINATE = (n) => 'Statically indeterminate to degree ' + n + ': use Indeterminate structures or Matrix Analysis.';

// Returns { md, det, st, cc, out, vals } or { stop: result object, vals }.
export function determinateRun(input) {
  const md = buildModel(input), vals = {};
  const dia = () => Object.assign(structureDiagram(md), { loadDraw: md.errors.length ? [] : loadDrawItems(md) });
  if (md.errors.length) return { stop: fail(md.errors, dia()), vals: { error: md.errors[0] } };
  const det = determinacy(md);
  vals.det = { m: det.m, j: det.j, r: det.r, status: det.status, rank: det.rank, equations: det.equations, unknowns: det.unknowns };
  if ('ec' in det) vals.det.ec = det.ec;
  if (det.status !== 'unstable') vals.det.degree = det.degree;
  if (det.status === 'unstable') {
    vals.det.geometric = !!det.geometric;
    const r = fail(['The structure is unstable: ' + det.reason], Object.assign(dia(), { mechanism: det.mechanism }));
    r.send = structureLinks(input, md.mode, ['determinacy']); r.stopTitle = 'Unstable. ';
    return { stop: r, vals };
  }
  if (det.status === 'indeterminate') {
    const r = fail([INDETERMINATE(det.degree)], dia());
    r.send = structureLinks(input, md.mode, ['indeterminate', 'matrix']); r.stopTitle = 'Another module solves this. ';
    return { stop: r, vals };
  }
  const st = solveStatics(md, det);
  if (!st) return { stop: fail(['The equations of equilibrium could not be solved.'], dia()), vals };
  const out = blank();
  out.warnings.push(...md.warnings);
  const cc = crossCheck(md, st.reac);
  return { md, det, st, cc, out, vals, dia };
}

// The determinacy step every statics worked solution starts with.
export function determinacyStep(rec, md, det) {
  const form = md.truss ? 'm + r = ' + det.m + ' + ' + det.r + ' = ' + det.lhs + ' = 2j = 2(' + det.j + ')'
    : '3m + r = 3(' + det.m + ') + ' + det.r + ' = ' + det.lhs + ' = 3j + ec = 3(' + det.j + ') + ' + det.ec;
  rec.add('Determinacy', [md.truss ? 'compare m + r with 2j' : 'compare 3m + r with 3j + ec'], [form], ['Stable and statically determinate (the equations of equilibrium are independent).'], 'theory.st.determinacy');
}

// Equilibrium of the whole structure with the solved reactions (largest residual, relative).
export function globalResidual(md, st) {
  let fx = 0, fy = 0, mz = 0, big = 1e-12;
  const add = (x, y, gx, gy, m) => { fx += gx; fy += gy; mz += (m || 0) + x * gy - y * gx; big = Math.max(big, Math.abs(gx), Math.abs(gy)); };
  md.joints.forEach((jt) => { add(jt.x, jt.y, jt.FX, jt.FY, jt.M); const r = st.reac[jt.id]; if (r) add(jt.x, jt.y, r.Rx || 0, r.Ry || 0, r.M || 0); });
  md.members.forEach((mm) => {
    const A = md.joints[mm.i];
    mm.items.forEach((it) => {
      const g = (px, py) => [px * mm.c - py * mm.s, px * mm.s + py * mm.c];
      if (it.k === 'm') { mz += it.C; return; }
      if (it.k === 'px' || it.k === 'py') { const [gx, gy] = g(it.k === 'px' ? it.P : 0, it.k === 'py' ? it.P : 0); add(A.x + mm.c * it.a, A.y + mm.s * it.a, gx, gy); return; }
      const W = ((it.w1 + it.w2) / 2) * (it.b - it.a), xc = W ? it.a + ((it.b - it.a) * (it.w1 + 2 * it.w2)) / (3 * (it.w1 + it.w2)) : it.a;
      const [gx, gy] = g(it.k === 'wx' ? W : 0, it.k === 'wy' ? W : 0);
      add(A.x + mm.c * xc, A.y + mm.s * xc, gx, gy);
    });
  });
  const span = Math.max(1, ...md.members.map((m) => m.L));
  return Math.max(Math.abs(fx), Math.abs(fy), Math.abs(mz) / span) / big;
}

// The two check rows of a statics result: equilibrium and agreement with the stiffness method.
export function staticsChecks(out, md, st, cc) {
  const res = globalResidual(md, st);
  out.checks.push(check('Equilibrium of the whole structure (ΣFx, ΣFy, ΣM)', ['largest residual, relative', res, 'ratio'], ['allowed', 1e-6, 'ratio'], res / 1e-6, 'theory.st.equilibrium'));
  if (cc.ok) out.checks.push(check('Agrees with the stiffness method (Matrix Analysis)', ['largest difference of the reactions, relative', cc.rel, 'ratio'], ['allowed', 1e-6, 'ratio'], cc.rel / 1e-6, 'theory.st.stiffness'));
  else out.warnings.push('The stiffness-method cross-check could not run: ' + cc.error);
}

// Qualitative deflected shape (EI constant) from the cross-check's stiffness solve: per member [[x, y], ...] in
// world coordinates, scaled so the largest movement is 8% of the larger plan dimension.
// Displaced shape by the stiffness solve (EI and EA constant) at the stations of each member, scaled so the
// largest movement is 1: [{ x: [...], dx: [...], dy: [...] } | null] (dx, dy global). For the 3D Play views.
export function shapeData(md, cc) {
  if (!cc || !cc.ok || !cc.res || !cc.res.members) return null;
  let big = 0;
  const out = cc.res.members.map((mm) => {
    try { const st = memberStations('frame', mm); st.dx.forEach((d, n) => { big = Math.max(big, Math.hypot(d, st.dy[n])); }); return { x: st.x.slice(), dx: st.dx.slice(), dy: st.dy.slice() }; } catch (e) { return null; }
  });
  if (!(big > 0)) return null;
  out.forEach((c) => { if (c) { c.dx = c.dx.map((d) => d / big); c.dy = c.dy.map((d) => d / big); } });
  return out;
}

export function qualitativeShape(md, cc) {
  if (!cc || !cc.ok || !cc.res || !cc.res.members) return null;
  const curves = [];
  let big = 0;
  cc.res.members.forEach((mm, k) => {
    try {
      const st = memberStations('frame', mm), m0 = md.members[k], A = md.joints[m0.i];
      const pts = st.x.map((x, n) => ({ x: A.x + m0.c * x, y: A.y + m0.s * x, dx: st.dx[n], dy: st.dy[n] }));
      pts.forEach((p) => { big = Math.max(big, Math.hypot(p.dx, p.dy)); });
      curves.push(pts);
    } catch (e) { curves.push(null); }
  });
  if (!big) return null;
  const xs = md.joints.map((j) => j.x), ys = md.joints.map((j) => j.y);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-9), f = (0.08 * span) / big;
  return curves.map((c) => (c ? c.map((p) => [p.x + f * p.dx, p.y + f * p.dy]) : null));
}

export const fmt4 = (x) => String(Number((Math.abs(x) < 1e-12 ? 0 : x).toPrecision(4)));
export { S, u };

// The banner of an analysis (not a design check): SOLVED when every check row agrees, with the checks named;
// CHECK FAILED with the failing rows otherwise. words: the two banner words.
export function theoryVerdict(checks, words, line) {
  const v = verdictOf(checks);
  if (!v) return null;
  const failed = checks.filter((c) => c.status === 'NG').map((c) => c.name);
  return Object.assign(v, { word: words || ['SOLVED', 'CHECK FAILED'], line: line != null ? line : v.pass ? 'Checked: ' + checks.map((c) => c.name).join('; ') + '.' : 'Failed: ' + failed.join('; ') + '.' });
}

// Links of a stop message, carrying the user's structure (joints, members and loads, in the UI's rows and SI units)
// to the module that can take it. mode: 'beam' | 'frame' | 'truss'.
export function structureLinks(input, mode, kinds, opts = {}) {
  const beam = mode === 'beam';
  // geometry, supports and loads only: section properties and settlements are in calc units here (kN/m², m⁴, m),
  // which the receiving page's fields (GPa, 10⁶ mm⁴, mm) would misread
  const pick = (o, keys) => { const r = {}; keys.forEach((k) => { if (o[k] !== undefined) r[k] = o[k]; }); return r; };
  const values = { joints: (input.joints || []).map((j) => pick(j, ['id', 'x', 'y', 'support', 'angle', 'hinge', 'FX', 'FY', 'M'])) };
  if (Array.isArray(input.members) && input.members.length) values.members = input.members.map((m) => pick(m, ['id', 'i', 'j', 'type', 'release']));
  if (opts.loads !== false && mode !== 'truss') values.loads = (input.loads || []).map((ld) => loadToRow(ld, beam));
  const out = [];
  if (kinds.includes('indeterminate')) out.push({ to: 'theory/indeterminate', mode, label: 'Indeterminate structures (with this structure)', values });
  if (kinds.includes('matrix')) out.push({ to: mode === 'truss' ? 'matrix/truss' : mode === 'beam' ? 'matrix/beam' : 'matrix/frame', label: 'Matrix Analysis' });
  if (kinds.includes('determinacy')) out.push({ to: 'theory/determinacy', mode, label: 'Why it is unstable: Determinacy and stability', values: { joints: values.joints, members: values.members } });
  return out;
}
