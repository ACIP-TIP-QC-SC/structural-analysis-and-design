// Deflections (Structural Theory, hand-off THEORY 6.6). Pure calculation.
// Kassimali 6.3 (double integration), 6.4 (moment-area), 6.6 (conjugate beam), 7.3 to 7.5 (virtual work),
// 7.7 (Castigliano); Hibbeler 8.3 to 8.5, 9.3 to 9.10. Every method reaches the numbers of the stiffness solve
// (elastic.js); the check row says so. A blank E, I or A counts as 1 and the answers are coefficients of 1/EI.
import { theoryVerdict, structureLinks } from './common.js';
import { S, v, u, recorder, check, verdictOf, blank, fail } from '../../core/steps.js';
import { buildModel } from './model.js';
import { determinacy } from './statics.js';
import { structureDiagram } from './determinacy.calc.js';
import { loadDrawItems } from './draw.js';
import { elasticSolve, memberCurve, stationsOf, maxDeflection, pointDisp } from './elastic.js';
import { doubleIntegration, momentArea, conjugateBeam, virtualWork, castigliano } from './deflmethods.js';
import { arrowOf, reactionUnknowns } from './equations.js';
import { segmentPoly, keyPoints, polyAt } from './sections.js';

export const METHODS = {
  beam: [['double-integration', 'Double integration'], ['moment-area', 'Moment-area'], ['conjugate-beam', 'Conjugate beam'], ['virtual-work', 'Virtual work'], ['castigliano', 'Castigliano']],
  frame: [['virtual-work', 'Virtual work'], ['castigliano', 'Castigliano']],
  truss: [['virtual-work', 'Virtual work'], ['castigliano', 'Castigliano']]
};
const RUN = { 'double-integration': doubleIntegration, 'moment-area': momentArea, 'conjugate-beam': conjugateBeam, 'virtual-work': virtualWork, castigliano };

export function compute(input) { return run(input).vals; }
export function solve(input) { return run(input).result; }

const isBlank = (x) => x === '' || x == null || (typeof x === 'number' && !isFinite(x));

// Beam points at an x that is not a joint become free joints (the member they cut keeps its properties).
function preparePoints(input) {
  const mode = input.mode;
  const inp = Object.assign({}, input, { joints: (input.joints || []).map((j) => Object.assign({}, j)) });
  const pts = (input.points || []).filter((p) => p && (p.label || p.joint));
  const notes = [];
  if (mode === 'beam') {
    pts.forEach((p, n) => {
      if (isBlank(p.x) && p.joint) return;
      const x = Number(p.x);
      if (!isFinite(x)) return;
      if (inp.joints.some((j) => Math.abs(Number(j.x) - x) < 1e-9)) return;
      const used = new Set(inp.joints.map((j) => String(j.id)));
      let id = String(p.label || 'P' + (n + 1)); if (used.has(id)) id = id + "'";
      inp.joints.push({ id, x, support: 'free' });
      if (Array.isArray(inp.members) && inp.members.length) {
        const byId = new Map(inp.joints.map((j) => [String(j.id), Number(j.x)]));
        const k = inp.members.findIndex((m) => { const a = byId.get(String(m.i)), b = byId.get(String(m.j)); return Math.min(a, b) < x - 1e-9 && Math.max(a, b) > x + 1e-9; });
        if (k >= 0) { const m = inp.members[k]; inp.members.splice(k, 1, Object.assign({}, m, { id: (m.id || m.i + m.j) + '1', j: id }), Object.assign({}, m, { id: (m.id || m.i + m.j) + '2', i: id })); }
      }
    });
  }
  return { inp, pts, notes };
}

export function run(input) {
  const mode = input.mode === 'truss' ? 'truss' : input.mode === 'frame' ? 'frame' : 'beam';
  const { inp, pts } = preparePoints(Object.assign({}, input, { mode }));
  const md = buildModel(inp), vals = {};
  const dia = () => Object.assign(structureDiagram(md), { loadDraw: md.errors.length ? [] : loadDrawItems(md) });
  if (md.errors.length) return { vals: { error: md.errors[0] }, result: fail(md.errors, dia()) };
  const det = determinacy(md);
  if (det.status === 'unstable') { const r = fail(['The structure is unstable: ' + det.reason], Object.assign(dia(), { mechanism: det.mechanism })); r.send = structureLinks(input, mode, ['determinacy']); r.stopTitle = 'Unstable. '; return { vals: { error: 'unstable' }, result: r }; }
  const opts = { axial: !!inp.axial && mode === 'frame', alpha: isBlank(inp.alpha) ? 0 : Number(inp.alpha) };
  // blanks must be all-or-none for each property, or the blank members (taken as 1) sit beside real values
  const mixed = (list, key) => list.length > 1 && list.some((m) => m[key] == null) && list.some((m) => m[key] != null);
  const frames0 = md.members.filter((m) => m.type !== 'truss'), bars0 = md.members.filter((m) => m.type === 'truss');
  const ePairs = [['E', md.members, 'E'], ['I', frames0, 'I'], ['A', bars0.concat(opts.axial ? frames0 : []), 'A']];
  const mixErr = ePairs.filter(([, list, key]) => mixed(list, key)).map(([nm]) => nm + ' is given for some members and left blank for others: give it for every member, or leave it blank everywhere for answers in multiples of 1/' + nm + '.');
  if (mixErr.length) return { vals: { error: mixErr[0] }, result: fail(mixErr, dia()) };
  const el = elasticSolve(md, opts);
  if (!el.ok) return { vals: { error: el.error }, result: fail([el.error], dia()) };
  const curves = md.members.map((m, k) => memberCurve(md, el, k));
  // the points asked, as joints
  const P = [];
  const errs = [];
  pts.forEach((p) => {
    let n = -1;
    if (!isBlank(p.joint)) n = md.jidx.has(String(p.joint)) ? md.jidx.get(String(p.joint)) : -1;
    else if (mode === 'beam') n = md.joints.findIndex((j) => Math.abs(j.x - Number(p.x)) < 1e-9);
    if (n < 0) errs.push('Point ' + (p.label || '') + ' is not on the structure' + (mode === 'beam' ? '.' : ': give one of the joints.'));
    else P.push({ label: String(p.label || md.joints[n].id), joint: n });
  });
  if (errs.length) return { vals: { error: errs[0] }, result: fail(errs, dia()) };

  // the 1/EI rule
  const frames = md.members.filter((m) => m.type !== 'truss'), bars = md.members.filter((m) => m.type === 'truss');
  const bE = md.members.some((m) => m.E == null), bI = frames.some((m) => m.I == null), bA = bars.some((m) => m.A == null) || (opts.axial && frames.some((m) => m.A == null));
  // with no loads (only temperature, fabrication errors or settlements) the movements do not depend on a uniform E,
  // I or A (determinate or not): then the answers are real lengths, not multiples of 1/EI
  const loaded = md.joints.some((j) => j.FX || j.FY || j.M) || md.members.some((m) => m.items.length);
  const symRaw = md.truss ? (bE && bA ? 'EA' : bE ? 'E' : bA ? 'A' : '') : bE && bI ? 'EI' : bE ? 'E' : bI ? 'I' : '';
  const sym = loaded ? symRaw : '';
  const errs2 = [];
  if (sym && (md.joints.some((j) => j.settled) || md.members.some((m) => (opts.alpha && m.dT) || m.dL))) errs2.push('With E, I or A blank the load answers are multiples of 1/' + sym + ', but settlements, temperature changes and fabrication errors give real lengths: give E and I (A for truss members) to combine them.');
  if (sym && !md.truss && (opts.axial || bars.length) && (bI || bA)) errs2.push('With axial deformation (or truss members in a frame), leave only E blank, or give E, I and A: otherwise the answer mixes 1/I and 1/A terms.');
  if (errs2.length) return { vals: { error: errs2[0] }, result: fail(errs2, dia()) };
  // units of a coefficient: Δ × (the blank symbols)
  const RAW = { I: { dy: 'm⁵', rot: 'm⁴' }, A: { dy: 'm³', rot: 'm²' } };
  const coefQ = (comp) => {
    const c = comp === 'rot' ? 'rot' : 'dy';
    if (md.truss) return sym === 'EA' ? 'coef_m' : sym === 'E' ? 'lineload' : null;
    return sym === 'EI' ? (c === 'rot' ? 'coef_m2' : 'coef_m3') : sym === 'E' ? (c === 'rot' ? 'pressure' : 'lineload') : null;
  };
  const coefTok = (x, comp) => { const q = coefQ(comp); return q ? [u(x, q)] : [v(x, 'ratio'), ' ' + RAW[sym][comp === 'rot' ? 'rot' : 'dy']]; };
  const dispTok = (x, comp) => {
    if (x == null) return ['–'];
    if (sym) return coefTok(x, comp).concat(['/' + sym]);
    return comp === 'rot' ? [u(x, 'rotation')] : [u(x * 1000, 'disp')];
  };
  const tables = [];
  const ctx = { opts, tables, dispTok, coefCell: (x) => (sym ? (coefQ('dy') ? u(x, coefQ('dy')) : Number(x.toPrecision(4)) + ' ' + RAW[sym].dy) : u(x * 1000, 'disp')) };

  // values from the stiffness solve
  vals.d = {};
  P.forEach((p) => { const n = p.joint; vals.d[p.label] = { dx: el.u[3 * n], dy: el.u[3 * n + 1], rot: el.u[3 * n + 2] }; });
  let mx = null;
  if (mode === 'beam' && inp.max) { mx = maxDeflection(md, el, curves); vals.d.max = { dy: mx.dy, x: mx.x }; }
  vals.R = {}; Object.entries(el.reac).forEach(([id, r]) => { vals.R[id] = { Rx: r.Rx, Ry: r.Ry, M: r.M }; if (r.R != null) vals.R[id].R = r.R; });
  vals.N = {}; md.members.forEach((m, k) => { vals.N[m.id] = el.N[k]; });
  vals.det = { status: det.status, degree: det.status === 'indeterminate' ? det.degree : 0 };

  // method
  const list = METHODS[mode], method = list.some(([id]) => id === inp.method) ? inp.method : list[0][0];
  const rec = recorder(), out = blank();
  out.warnings.push(...md.warnings);
  const unitWords = sym === 'EI' ? 'kN·m²/EI for rotations, kN·m³/EI for deflections' : sym === 'EA' ? 'kN·m/EA' : sym === 'E' ? (md.truss ? 'kN/m divided by E' : 'kN/m² divided by E for rotations, kN/m for deflections') : sym === 'I' ? 'm⁴/I for rotations, m⁵/I for deflections' : 'm³/A';
  if (sym && !inp.unitProps) out.warnings.push((sym.length > 1 ? sym.split('').join(' and ') : sym) + ' left blank: the answers are multiples of 1/' + sym + ' (' + unitWords + ').');
  if (inp.unitProps) out.notes.push((md.truss ? 'E = 1 and A = 1' : 'E = 1 and I = 1') + ': E and ' + (md.truss ? 'A' : 'I') + ' are treated as constants, so the answers are multiples of 1/' + (md.truss ? 'EA' : 'EI') + '.');
  else if (!md.truss && md.members.every((m) => m.E === 1 && (m.type === 'truss' || m.I === 1))) out.warnings.push('E = 1 and I = 1: the answers are multiples of 1/EI.');
  rec.add('Structure', [det.status === 'determinate' ? 'statically determinate' : 'statically indeterminate to degree ' + det.degree + ' (the real forces come from the stiffness solve)'],
    [md.members.length + ' members, ' + md.joints.length + ' joints'], [], 'theory.st.determinacy');
  if (det.status === 'determinate') writeRealForces(rec, md, el);
  const got = RUN[method](rec, md, el, P, ctx);
  // agreement with the stiffness solve
  if (got.error) out.warnings.push(got.error);
  else {
    let big = 1e-30, diff = 0;
    P.forEach((p) => {
      const g = got.values[p.label] || {}, e = vals.d[p.label];
      ['dx', 'dy', 'rot'].forEach((c) => { if (g[c] == null) return; big = Math.max(big, Math.abs(e[c])); });
    });
    P.forEach((p) => {
      const g = got.values[p.label] || {}, e = vals.d[p.label];
      ['dx', 'dy', 'rot'].forEach((c) => { if (g[c] == null) return; diff = Math.max(diff, Math.abs(g[c] - e[c]) / big); });
    });
    const name = list.find(([id]) => id === method)[1];
    out.checks.push(check('The ' + name.toLowerCase().replace('castigliano', 'Castigliano') + ' answer agrees with the stiffness method', ['largest difference, relative', diff, 'ratio'], ['allowed', 1e-4, 'ratio'], diff / 1e-4, 'theory.st.stiffness'));
  }
  // equilibrium of the stiffness solve
  if (mx) rec.add('Maximum deflection', ['where the slope of the elastic curve is zero (exact roots of θ(x) = 0)'], [], S`y_max = ${dispTok(mx.dy, 'dy')} at x = ${u(mx.x, 'length_m')}`, 'theory.st.deflection');
  out.verdict = theoryVerdict(out.checks);
  out.steps = rec.steps;
  // results
  // a movement below a millionth of the largest one is rounding (or the tiny axial stretch of a member taken as very
  // stiff axially): shown as 0
  const bigD = Math.max(1e-300, ...P.flatMap((p) => ['dx', 'dy'].map((c) => Math.abs(vals.d[p.label][c]))));
  const bigR = Math.max(1e-300, ...P.map((p) => Math.abs(vals.d[p.label].rot)));
  const snap = (c, x) => (Math.abs(x) < 1e-6 * (c === 'rot' ? bigR : bigD) ? 0 : x);
  const arrow = (c, x) => (Math.abs(x) < 1e-15 ? '' : c === 'dx' ? (x > 0 ? ' →' : ' ←') : c === 'dy' ? (x > 0 ? ' ↑' : ' ↓') : x > 0 ? ' ↺' : ' ↻');
  const resQ = (c) => (sym ? coefQ(c) || 'ratio' : c === 'rot' ? 'rotation' : 'disp');
  const rawU = (c) => (sym && !coefQ(c) ? ' (' + RAW[sym][c === 'rot' ? 'rot' : 'dy'] + ')' : '');
  const resV = (c, x) => (sym ? Math.abs(x) : c === 'rot' ? Math.abs(x) : Math.abs(x) * 1000);
  const comps = mode === 'truss' ? ['dx', 'dy'] : mode === 'beam' ? ['dy', 'rot'] : ['dx', 'dy', 'rot'];
  const nameOf = { dx: 'Δx', dy: 'Δy', rot: 'θ' };
  P.forEach((p) => comps.forEach((c) => {
    const x = snap(c, vals.d[p.label][c]);
    if (c === 'rot' && md.joints[p.joint].hinge) return;
    out.results.push({ label: nameOf[c] + '_' + p.label + arrow(c, x) + (sym ? ' (/' + sym + ')' : '') + rawU(c), symbol: '', value: resV(c, x), q: resQ(c) });
  }));
  if (mx) out.results.push({ label: 'y_max' + arrow('dy', mx.dy) + (sym ? ' (/' + sym + ')' : '') + ' at x = ' + Number(mx.x.toPrecision(4)) + ' m', symbol: '', value: resV('dy', mx.dy), q: resQ('dy') });
  reactionUnknowns(md).forEach((r) => { const val = (el.reac[md.joints[r.joint].id] || {})[r.dir] || 0; out.results.push({ label: r.name + ' ' + arrowOf(r, val), symbol: '', value: Math.abs(val), q: 'force' }); });
  {
    const cols = md.truss ? ['dx', 'dy'] : ['dx', 'dy', 'rot'];     // a truss joint has no rotation to report
    const fmtCell = (c, x) => (sym ? (coefQ(c) ? u(x, coefQ(c)) : Number(x.toPrecision(4)) + ' ' + RAW[sym][c === 'rot' ? 'rot' : 'dy']) : c === 'rot' ? u(x, 'rotation') : u(x * 1000, 'disp'));
    tables.unshift({ title: 'Slopes and deflections', head: ['Point', 'Δx', 'Δy'].concat(md.truss ? [] : ['θ']),
      rows: P.map((p) => ({ cells: [p.label].concat(cols.map((c) => (c === 'rot' && md.joints[p.joint].hinge ? '–' : fmtCell(c, snap(c, vals.d[p.label][c]))))) })),
      note: (sym ? 'Coefficients of 1/' + sym + '. ' : '') + 'Δx + right, Δy + up' + (md.truss ? '.' : ', θ + counterclockwise.') });
  }
  if (md.truss || bars.length) tables.push({ title: 'Member forces', head: ['Member', 'Force', ''], rows: md.members.map((m, k) => ({ cells: [m.id, u(Math.abs(el.N[k]), 'force'), Math.abs(el.N[k]) < 1e-9 ? 'Zero force' : el.N[k] > 0 ? 'Tension' : 'Compression'] })) });
  const shape = stationsOf(md, el, curves);
  let big = 0; shape.forEach((s) => s.dx.forEach((d, n) => { big = Math.max(big, Math.hypot(d, s.dy[n])); }));
  out.diagram = Object.assign(dia(), {
    reac: el.reac, solved: true, N: el.N, method, sym, P: P.map((p) => Object.assign({ d: vals.d[p.label] }, p)), max: mx,
    shape: big > 0 ? shape.map((s) => ({ x: s.x, dx: s.dx.map((d) => d / big), dy: s.dy.map((d) => d / big) })) : null, big,
    mem: md.members.map((m, k) => ({ st: memStations(m, el.q[k]), kp: keyPoints(m) })), EI: el.P.map((p) => p.EI),
    tables, chips: [[mode === 'beam' ? 'Beam' : mode === 'frame' ? 'Frame' : 'Truss'], [list.find(([id]) => id === method)[1]], [det.status === 'determinate' ? 'determinate' : 'indeterminate, degree ' + det.degree]]
  });
  return { vals, result: out };
}

function memStations(m, q) {
  const kp = keyPoints(m), st = [];
  for (let n = 0; n + 1 < kp.length; n++) {
    const a = kp[n], b = kp[n + 1]; if (b - a < 1e-12) continue;
    const p = segmentPoly(m, q, a, b);
    for (let t = 0; t <= 12; t++) { const x = a + ((b - a) * t) / 12; st.push([x, polyAt(p.N, x), polyAt(p.V, x), polyAt(p.M, x)]); }
  }
  return st;
}

// Real forces of a determinate structure: reactions (and, for a truss, member forces) in one step.
function writeRealForces(rec, md, el) {
  rec.add('Real system: reactions', ['equations of equilibrium (Reactions, shear and moment shows them one by one)'], [],
    reactionUnknowns(md).flatMap((r, i) => { const val = (el.reac[md.joints[r.joint].id] || {})[r.dir] || 0; return S`${i ? '; ' : ''}${r.name} = ${u(Math.abs(val), 'force')} ${arrowOf(r, val)}`; }), 'theory.st.equilibrium');
  if (md.truss) rec.add('Real system: member forces', ['method of joints (Trusses shows the joints one by one); tension +'], [],
    md.members.flatMap((m, k) => S`${k ? '; ' : ''}F_${m.id} = ${u(el.N[k], 'force')}`), 'theory.st.joints');
}
export { pointDisp, v };
