// Indeterminate structures (Structural Theory, hand-off THEORY 6.9). Pure calculation.
// Kassimali 13 (force method), App. D (three-moment equation), 15 (slope-deflection), 16 (moment distribution);
// Hibbeler 10 to 12. The answers come from the stiffness solve (elastic.js); the chosen method writes its own worked
// solution, reaches its numbers by its own route and is checked against the stiffness solve.
import { theoryVerdict, structureLinks } from './common.js';
import { S, v, u, recorder, check, verdictOf, blank, fail } from '../../core/steps.js';
import { buildModel } from './model.js';
import { determinacy } from './statics.js';
import { structureDiagram } from './determinacy.calc.js';
import { loadDrawItems } from './draw.js';
import { elasticSolve, memberCurve, stationsOf } from './elastic.js';
import { fixedEnd } from './loads.js';
import { internal, keyPoints, extremes, inflections } from './sections.js';
import { stations } from './shear-moment.calc.js';
import { arrowOf, reactionUnknowns } from './equations.js';
import { forceMethod, threeMoment, slopeDeflection, momentDistribution, endStiffness } from './indmethods.js';

export const METHODS = {
  beam: [['force', 'Force method'], ['three-moment', 'Three-moment equation'], ['slope-deflection', 'Slope-deflection'], ['moment-distribution', 'Moment distribution']],
  frame: [['force', 'Force method'], ['slope-deflection', 'Slope-deflection'], ['moment-distribution', 'Moment distribution']],
  truss: [['force', 'Force method']]
};
const RUN = { force: forceMethod, 'three-moment': threeMoment, 'slope-deflection': slopeDeflection, 'moment-distribution': momentDistribution };

export function compute(input) { return run(input).vals; }
export function solve(input) { return run(input).result; }

// Fixed-end moments (counterclockwise on the member +), loads and support settlements, both ends clamped.
export function femOf(md, el, k) {
  const m = md.members[k];
  if (m.type === 'truss') return [0, 0];
  const f = fixedEnd(m.L, m.items), EI = el.P[k].EI, L = m.L;
  const J = (n) => md.joints[n], vloc = (n) => { const j = J(n); return j.support === 'free' ? 0 : -m.s * (j.dx || 0) + m.c * (j.dy || 0); };
  const rot = (n) => (J(n).support === 'fixed' || J(n).support === 'guidedX' || J(n).support === 'guidedY' ? J(n).rot || 0 : 0);
  const vi = vloc(m.i), vj = vloc(m.j), ti = rot(m.i), tj = rot(m.j);
  const c6 = (6 * EI) / (L * L);
  return [f[2] + c6 * (vi - vj) + (4 * EI / L) * ti + (2 * EI / L) * tj, f[5] + c6 * (vi - vj) + (2 * EI / L) * ti + (4 * EI / L) * tj];
}

export function run(input) {
  const mode = input.mode === 'truss' ? 'truss' : input.mode === 'frame' ? 'frame' : 'beam';
  const md = buildModel(Object.assign({}, input, { mode })), vals = {};
  const dia = () => Object.assign(structureDiagram(md), { loadDraw: md.errors.length ? [] : loadDrawItems(md) });
  if (md.errors.length) return { vals: { error: md.errors[0] }, result: fail(md.errors, dia()) };
  const det = determinacy(md);
  vals.det = { status: det.status, degree: det.status === 'unstable' ? 0 : det.degree };
  if (det.status === 'unstable') { const r = fail(['The structure is unstable: ' + det.reason], Object.assign(dia(), { mechanism: det.mechanism })); r.send = structureLinks(input, mode, ['determinacy']); r.stopTitle = 'Unstable. '; return { vals: vals, result: r }; }
  const opts = { alpha: input.alpha === '' || input.alpha == null ? 0 : Number(input.alpha) };
  // E, I and A: all given or all blank (a blank counts as 1 and would sit beside real values)
  const fr = md.members.filter((m) => m.type !== 'truss'), br = md.members.filter((m) => m.type === 'truss');
  const mixed = (list, key) => list.length > 1 && list.some((m) => m[key] == null) && list.some((m) => m[key] != null);
  const mixErr = [['E', md.members], ['I', fr], ['A', br]].filter(([k, list]) => mixed(list, k)).map(([k]) => k + ' is given for some members and left blank for others: give it for every member (any consistent value: forces under loads depend only on the ratios), or leave it blank everywhere.');
  if (mixErr.length) return { vals: { error: mixErr[0] }, result: fail(mixErr, dia()) };
  const el = elasticSolve(md, opts);
  if (!el.ok) return { vals: { error: el.error }, result: fail([el.error], dia()) };

  // values
  vals.R = {}; Object.entries(el.reac).forEach(([id, r]) => { vals.R[id] = { Rx: r.Rx, Ry: r.Ry, M: r.M }; if (r.R != null) vals.R[id].R = r.R; });
  vals.N = {}; vals.Mend = {}; vals.FEM = {}; vals.end = {}; vals.mem = {}; vals.DF = {}; vals.Msup = {};
  const J = (n) => md.joints[n].id;
  const memData = md.members.map((m, k) => {
    const q = el.q[k];
    vals.N[m.id] = el.N[k];
    if (m.type === 'truss') return null;
    vals.Mend[J(m.i) + J(m.j)] = q[2]; vals.Mend[J(m.j) + J(m.i)] = q[5];
    const fem = femOf(md, el, k);
    vals.FEM[J(m.i) + J(m.j)] = fem[0]; vals.FEM[J(m.j) + J(m.i)] = fem[1];
    const a = internal(m, q, 0, 'right'), b = internal(m, q, m.L, 'left');
    vals.end[m.id] = { Ni: a.N, Vi: a.V, Mi: a.M, Nj: b.N, Vj: b.V, Mj: b.M };
    const ex = extremes(m, q);
    vals.mem[m.id] = { Mmax: ex.Mmax, Mmin: ex.Mmin };
    return { mm: m, k, q, ex, infl: inflections(m, q), kp: keyPoints(m) };
  });
  // distribution factors (relative stiffness 4EI/L; modified 3EI/L when asked)
  const ks = endStiffness(md, el, !!input.modified);
  md.joints.forEach((jt, n) => {
    const ends = ks.filter((e) => e.near === n);
    const tot = ends.reduce((a, e) => a + e.k, 0);
    if (jt.support === 'fixed' || !(tot > 0)) return;
    ends.forEach((e) => { vals.DF[J(e.near) + J(e.far)] = e.k / tot; });
  });
  if (md.beam) md.joints.forEach((jt, n) => {
    if (jt.support === 'free') return;
    const right = md.members.findIndex((m) => m.i === n), left = md.members.findIndex((m) => m.j === n);
    vals.Msup[jt.id] = right >= 0 ? internal(md.members[right], el.q[right], 0, 'right').M : internal(md.members[left], el.q[left], md.members[left].L, 'left').M;
  });

  const out = blank(), rec = recorder();
  out.warnings.push(...md.warnings);
  const blankEI = md.members.some((m) => m.E == null || (m.type !== 'truss' && m.I == null) || (m.type === 'truss' && m.A == null));
  if (blankEI && md.joints.some((j) => j.settled)) out.warnings.push('Support settlements need the real E and I: with E or I blank (taken as 1) the forces they cause are not meaningful.');
  rec.add('Degree of indeterminacy', [md.truss ? 'compare m + r with 2j' : 'compare 3m + r with 3j + ec'],
    [md.truss ? det.m + ' + ' + det.r + ' = ' + det.lhs + ' vs 2(' + det.j + ') = ' + det.rhs : '3(' + det.m + ') + ' + det.r + ' = ' + det.lhs + ' vs 3(' + det.j + ') + ' + det.ec + ' = ' + det.rhs],
    [det.status === 'determinate' ? 'statically determinate (the methods still apply; the equations of equilibrium alone would do)' : 'statically indeterminate to degree ' + det.degree], 'theory.st.determinacy');
  const list = METHODS[mode], method = list.some(([id]) => id === input.method) ? input.method : list[0][0];
  // displacements in the worked solution: multiples of 1/EI (1/EA) when E or I (A) is blank
  const symD = md.truss ? (blankEI ? 'EA' : '') : blankEI ? 'EI' : '';
  const ctx = { input, el, vals, det, tables: [], opts, modified: !!input.modified, redundants: input.redundants, femOf: (k) => femOf(md, el, k), symD };
  let got = null;
  try { got = RUN[method](rec, md, ctx); } catch (e) { got = { error: 'The ' + method + ' solution could not be written: ' + e.message }; }
  if (got && got.error) out.warnings.push(got.error);
  else if (got) {
    // agreement: the method's end moments (or reactions, member forces) against the stiffness solve
    let big = 1e-12, diff = 0;
    const cmp = (a, b) => { big = Math.max(big, Math.abs(b)); diff = Math.max(diff, Math.abs(a - b)); };
    Object.entries(got.Mend || {}).forEach(([key, x]) => { if (vals.Mend[key] != null) cmp(x, vals.Mend[key]); });
    Object.entries(got.R || {}).forEach(([key, x]) => { const [id, d] = key.split('.'); if (vals.R[id]) cmp(x, vals.R[id][d] || 0); });
    Object.entries(got.N || {}).forEach(([key, x]) => cmp(x, vals.N[key]));
    Object.entries(got.Msup || {}).forEach(([key, x]) => { if (vals.Msup[key] != null) cmp(x, vals.Msup[key]); });
    const rel = diff / big, tol = got.tol || 1e-4;
    const name = list.find(([id]) => id === method)[1];
    out.checks.push(check('The ' + name.toLowerCase().replace('castigliano', 'Castigliano') + ' answer agrees with the stiffness method', ['largest difference, relative', rel, 'ratio'], ['allowed', tol, 'ratio'], rel / tol, 'theory.st.stiffness'));
  }
  // final values
  const endRows = md.members.filter((m) => m.type !== 'truss').map((m) => ({ cells: [m.id, J(m.i) + J(m.j) + ': ' + fmt(vals.Mend[J(m.i) + J(m.j)]), J(m.j) + J(m.i) + ': ' + fmt(vals.Mend[J(m.j) + J(m.i)]), u(vals.end[m.id].Vi, 'force'), u(vals.end[m.id].Vj, 'force')] }));
  if (endRows.length) ctx.tables.unshift({ title: 'Member end moments and shears', head: ['Member', 'M near-far (kN·m)', 'M far-near (kN·m)', 'V at i', 'V at j'], rows: endRows, note: 'End moments counterclockwise on the member +; shears with the beam convention (local +y on the part from end i).' });
  if (endRows.length) {
    const keys = Object.keys(vals.Mend);
    ctx.tables.push({ title: 'Fixed-end moments, distribution factors and final end moments', head: ['End', 'FEM (kN·m)', 'DF', 'M (kN·m)'],
      rows: keys.map((k) => ({ cells: [k, fmt(vals.FEM[k] || 0), vals.DF[k] != null ? fmt(vals.DF[k]) : '–', fmt(vals.Mend[k])] })), note: 'FEM with both ends clamped (loads and support settlements); DF from 4EI/L' + (input.modified ? ' (3EI/L toward a hinged end)' : '') + ' at the joints free to rotate.' });
  }
  if (got && got.table) got.table.runs.forEach((run) => ctx.tables.push({ title: 'Moment distribution: ' + run.title, head: ['Row'].concat(got.table.keys),
    rows: [{ cells: ['DF'].concat(got.table.DF.map((x) => (x == null ? '–' : fmt(x)))) }].concat(run.rows.map((r) => ({ cells: [r.label].concat(r.vals.map((x) => (x == null || Math.abs(x) < 1e-12 ? '' : fmt(x)))) }))),
    note: 'Counterclockwise on the member +. Balance: −(unbalanced moment) × DF; carry-over: ½ of the balance to the far end.' }));
  if (md.truss || md.members.some((m) => m.type === 'truss')) ctx.tables.push({ title: 'Member forces', head: ['Member', 'Force', ''], rows: md.members.map((m, k) => ({ cells: [m.id, u(Math.abs(el.N[k]), 'force'), Math.abs(el.N[k]) < 1e-9 ? 'Zero force' : el.N[k] > 0 ? 'Tension' : 'Compression'] })) });
  reactionUnknowns(md).forEach((r) => { const val = (el.reac[md.joints[r.joint].id] || {})[r.dir] || 0; out.results.push({ label: r.name + ' ' + arrowOf(r, val), symbol: '', value: Math.abs(val), q: r.dir === 'M' ? 'moment' : 'force' }); });
  out.verdict = theoryVerdict(out.checks);
  out.steps = rec.steps;
  // drawings: the shear-moment panels, the deflected shape, the method's own data (distribution table)
  const curves = md.members.map((m, k) => memberCurve(md, el, k));
  const shape = stationsOf(md, el, curves, 30);
  let bigD = 0; shape.forEach((s) => s.dx.forEach((d, n) => { bigD = Math.max(bigD, Math.hypot(d, s.dy[n])); }));
  const xs = md.joints.map((j) => j.x), ys = md.joints.map((j) => j.y), span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-9);
  const f8 = bigD > 0 ? (0.08 * span) / bigD : 0;
  out.diagram = Object.assign(dia(), {
    reac: el.reac, solved: true, N: el.N, method,
    mem: md.truss ? null : memData.map((d, k) => (d ? { id: d.mm.id, L: d.mm.L, kp: d.kp, st: stations(d), ex: d.ex, infl: d.infl, zeroV: d.ex.zeroV } : { id: md.members[k].id, L: md.members[k].L, kp: [0, md.members[k].L], st: [[0, el.N[k], 0, 0], [md.members[k].L, el.N[k], 0, 0]], ex: {}, infl: [], zeroV: [] })),
    curves: shape.map((s, k) => { const m = md.members[k], A = md.joints[m.i]; return s.x.map((x, n) => [A.x + m.c * x + f8 * s.dx[n], A.y + m.s * x + f8 * s.dy[n]]); }),
    shape: bigD > 0 ? shape.map((s) => ({ x: s.x, dx: s.dx.map((d) => d / bigD), dy: s.dy.map((d) => d / bigD) })) : null,
    md: got && got.table ? got.table : null, sway: got && got.sway ? got.sway : null,
    tables: ctx.tables, chips: [[mode === 'beam' ? 'Beam' : mode === 'frame' ? 'Frame' : 'Truss'], [list.find(([id]) => id === method)[1]], [det.status === 'indeterminate' ? 'indeterminate, degree ' + det.degree : 'determinate']]
  });
  return { vals, result: out };
}
const fmt = (x) => String(Number((Math.abs(x) < 1e-9 ? 0 : x).toPrecision(5)));
export { S, v };
