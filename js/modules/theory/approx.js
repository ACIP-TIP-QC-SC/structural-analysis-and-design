// Structural Theory engine: approximate analysis of building frames (hand-off THEORY 4.12). Pure.
// Kassimali 12.2 (vertical loads: inflection points at 0.1 L), 12.3 (portal method), 12.4 (cantilever method).
// The frame gets hinges at its assumed inflection points (members split there); the equilibrium matrix of 4.5 is
// completed with the method's assumption rows (shear ratios, or axial forces in proportion to the distance from the
// centroid of the column areas) and solved by least squares (the system is consistent); the residual is checked.
import { buildModel } from './model.js';
import { equilibriumMatrix, rankOf } from './statics.js';
import { simpleBeam } from './loads.js';
import { internal } from './sections.js';

const num = (v, d = 0) => (v === '' || v == null || !isFinite(Number(v)) ? d : Number(v));

// Split each member at the fractions ts (sorted, inside 0..1): new free joints with a hinge; member loads split.
export function splitInput(input, fracOf) {
  const joints = input.joints.map((j) => Object.assign({}, j));
  const byId = new Map(joints.map((j) => [String(j.id), j]));
  const members = [], loads = [], parts = {};
  (input.members || []).forEach((m) => {
    const id = String(m.id || m.i + m.j), A = byId.get(String(m.i)), B = byId.get(String(m.j));
    const ts = fracOf(m, A, B);
    if (!ts.length) { members.push(Object.assign({}, m, { id })); parts[id] = [{ id, t0: 0, t1: 1 }]; return; }
    const L = Math.hypot(num(B.x) - num(A.x), num(B.y) - num(A.y));
    const pts = [String(m.i)].concat(ts.map((t, n) => { const jid = id + 'h' + (n + 1); joints.push({ id: jid, x: num(A.x) + (num(B.x) - num(A.x)) * t, y: num(A.y) + (num(B.y) - num(A.y)) * t, support: 'free', hinge: true }); return jid; })).concat([String(m.j)]);
    const tt = [0].concat(ts, [1]);
    parts[id] = [];
    for (let k = 0; k + 1 < pts.length; k++) { const sid = id + '·' + (k + 1); members.push(Object.assign({}, m, { id: sid, i: pts[k], j: pts[k + 1] })); parts[id].push({ id: sid, t0: tt[k], t1: tt[k + 1], L }); }
  });
  // member loads onto the pieces (a and b from joint i of the original member)
  (input.loads || []).forEach((ld) => {
    const id = String(ld.member), ps = parts[id];
    if (!ps) { loads.push(ld); return; }
    if (ps.length === 1) { loads.push(Object.assign({}, ld, { member: ps[0].id })); return; }
    const L = ps[0].L;
    if (ld.type === 'dist') {
      const a = num(ld.a), b = ld.b === '' || ld.b == null ? L : num(ld.b), w1 = num(ld.w1), w2 = ld.w2 === '' || ld.w2 == null ? w1 : num(ld.w2);
      const w = (x) => w1 + ((w2 - w1) * (x - a)) / (b - a || 1);
      ps.forEach((p) => { const x0 = p.t0 * L, x1 = p.t1 * L, lo = Math.max(a, x0), hi = Math.min(b, x1); if (hi - lo > 1e-12) loads.push(Object.assign({}, ld, { member: p.id, a: lo - x0, b: hi - x0, w1: w(lo), w2: w(hi) })); });
    } else {
      const a = num(ld.a), p = ps.find((q) => a >= q.t0 * L - 1e-9 && a <= q.t1 * L + 1e-9) || ps[ps.length - 1];
      loads.push(Object.assign({}, ld, { member: p.id, a: a - p.t0 * L }));
    }
  });
  return { input: Object.assign({}, input, { joints, members, loads }), parts };
}

// Least-squares solve of the equilibrium equations plus extra rows (each { coef: Map(col -> c), rhs }).
// Returns { reac, ends (local end forces per member of md), residual } or { error }.
export function solveRows(md, extra) {
  const E = equilibriumMatrix(md), nj = md.joints.length, P = new Float64Array(3 * nj);
  md.joints.forEach((jt, n) => { P[3 * n] += jt.FX; P[3 * n + 1] += jt.FY; P[3 * n + 2] += jt.M; });
  const R0 = md.members.map((mm) => {
    const r = simpleBeam(mm), { c, s } = mm;
    [[mm.i, 0], [mm.j, 3]].forEach(([n, o]) => { P[3 * n] -= r[o] * c - r[o + 1] * s; P[3 * n + 1] -= r[o] * s + r[o + 1] * c; });
    return r;
  });
  const A = E.rows.map((r) => Array.from(E.B[r])), b = E.rows.map((r) => -P[r]);
  const nu = E.nu;
  const scale = Math.max(1, ...A.flat().map(Math.abs));
  extra.forEach((row) => { const a = new Array(nu).fill(0); row.coef.forEach((c, k) => { a[k] += c; }); A.push(a); b.push(row.rhs || 0); });
  // the assumptions must fix every force: rank of the whole system = number of unknowns
  const rk = rankOf(A.map((row) => row.slice()));
  if (rk < nu) return { error: 'The method\'s assumptions leave ' + (nu - rk) + ' force' + (nu - rk > 1 ? 's' : '') + ' undetermined (for example redundant members in a roof truss): approximate analysis needs a frame that becomes statically determinate with the assumed hinges.' };
  // normal equations with a tiny regularisation (min-norm when a self-equilibrated set is left free)
  const n = nu, N = Array.from({ length: n }, () => new Array(n).fill(0)), y = new Array(n).fill(0);
  A.forEach((row, r) => { for (let i = 0; i < n; i++) { if (!row[i]) continue; y[i] += row[i] * b[r]; for (let j = 0; j < n; j++) N[i][j] += row[i] * row[j]; } });
  const big = Math.max(1, ...N.map((r, i) => Math.abs(r[i])));
  for (let i = 0; i < n; i++) N[i][i] += 1e-13 * big;
  const s = gaussSolve(N, y);
  if (!s) return { error: 'The equations could not be solved: check that the frame is a regular building frame.' };
  // residual of every equation, relative to the loads
  let res = 0; const ref = Math.max(1e-12, ...b.map(Math.abs), ...Array.from(P).map(Math.abs));
  A.forEach((row, r) => { const v = row.reduce((acc, x, i) => acc + x * s[i], 0) - b[r]; res = Math.max(res, Math.abs(v)); });
  const reac = {}, basic = [];
  E.meta.forEach((mt, k) => {
    if (mt.kind !== 'R') { basic.push({ mt, v: s[k] }); return; }
    const jt = md.joints[mt.joint], o = reac[jt.id] = reac[jt.id] || {};
    if (mt.dir === 'R') { const a = (jt.angle * Math.PI) / 180; o.R = s[k]; o.Rx = -Math.sin(a) * s[k]; o.Ry = Math.cos(a) * s[k]; } else o[mt.dir] = s[k];
  });
  const ends = md.members.map((mm, k) => {
    let Nf = 0, Mi = 0, Mj = 0;
    basic.forEach(({ mt, v }) => { if (mt.member !== k) return; if (mt.kind === 'N') Nf = v; else if (mt.kind === 'Mi') Mi = v; else Mj = v; });
    const V = (Mi + Mj) / mm.L, r = R0[k];
    return [-Nf + r[0], V + r[1], Mi + r[2], Nf + r[3], -V + r[4], Mj + r[5]];
  });
  void scale;
  return { reac, ends, residual: res / ref, meta: E.meta, sol: s };
}
function gaussSolve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (!(Math.abs(M[p][c]) > 1e-300)) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}

// Storeys of a building frame: columns (vertical members) grouped by their bottom and top levels.
export function storeys(md) {
  const cols = md.members.map((m, k) => ({ m, k })).filter(({ m }) => Math.abs(m.c) < 1e-9);
  const key = ({ m }) => { const a = md.joints[m.i].y, b = md.joints[m.j].y; return Math.min(a, b).toFixed(6) + '|' + Math.max(a, b).toFixed(6); };
  const map = new Map();
  cols.forEach((c) => { const kk = key(c); if (!map.has(kk)) map.set(kk, []); map.get(kk).push(c); });
  return [...map.entries()].map(([kk, list]) => { const [y0, y1] = kk.split('|').map(Number); return { y0, y1, cols: list.sort((a, b) => md.joints[a.m.i].x - md.joints[b.m.i].x) }; }).sort((a, b) => b.y0 - a.y0);
}

// Run a method on the original input. method: 'vertical' | 'portal' | 'cantilever'.
export function approximate(input, method) {
  const md0 = buildModel(Object.assign({}, input, { mode: 'frame' }));
  if (md0.errors.length) return { error: md0.errors[0] };
  const girders = new Set((input.girders && input.girders.length ? input.girders : md0.members.filter((m) => Math.abs(m.s) < 1e-9).map((m) => m.id)).map(String));
  if (method === 'vertical') {
    // each girder alone: hinges at 0.1 L and 0.9 L, fixed at its left end and held against rotation and vertical
    // movement at its right end (the end parts are cantilevers, the middle 0.8 L a simple beam)
    const out = {};
    for (const m of md0.members) {
      if (!girders.has(m.id)) continue;
      const A = md0.joints[m.i], B = md0.joints[m.j];
      const sub = { mode: 'frame', joints: [{ id: 'Pi', x: A.x, y: A.y, support: 'fixed' }, { id: 'Pj', x: B.x, y: B.y, support: 'guidedX' }],
        members: [{ id: m.id, i: 'Pi', j: 'Pj' }], loads: (input.loads || []).filter((ld) => String(ld.member) === m.id).map((ld) => Object.assign({}, ld, { member: m.id })) };
      const sp = splitInput(sub, () => [0.1, 0.9]);
      const md = buildModel(sp.input);
      if (md.errors.length) return { error: md.errors[0] };
      const r = solveRows(md, []);
      if (r.error) return r;
      out[m.id] = { md, r, parts: sp.parts[m.id] };
    }
    return { md0, girders: out, method };
  }
  // Trussed portal (K 12.3): hinges only at mid-height of each column's part below the knee (the column member that
  // starts at a support); the knee braces and the truss above carry the rest as a truss
  const trussed = method === 'portal' && !!input.trussed;
  const supportIds = new Set(md0.joints.filter((j) => j.support !== 'free').map((j) => j.id));
  const sp = splitInput(Object.assign({}, input, { mode: 'frame' }), (m, A, B) => {
    if (!trussed) return [0.5];
    const vertical = Math.abs(num(A.x) - num(B.x)) < 1e-9;
    return vertical && (supportIds.has(String(A.id)) || supportIds.has(String(B.id))) && m.type !== 'truss' ? [0.5] : [];
  });
  const md = buildModel(sp.input);
  if (md.errors.length) return { error: md.errors[0] };
  // assumption rows per storey on the lower halves of its columns
  const st0 = storeys(md0), rows = [], E = equilibriumMatrix(md);
  // trussed portal: one 'storey', the column parts at the supports
  const st = trussed ? [{ y0: 0, y1: 0, cols: st0.flatMap((s2) => s2.cols).filter(({ m }) => supportIds.has(md0.joints[m.i].id) || supportIds.has(md0.joints[m.j].id)).sort((a, b) => md0.joints[a.m.i].x - md0.joints[b.m.i].x) }].map((s2) => { const ys = s2.cols.map(({ m }) => [md0.joints[m.i].y, md0.joints[m.j].y]).flat(); return Object.assign(s2, { y0: Math.min(...ys), y1: Math.max(...ys) }); }) : st0;
  const colOf = (k, kind) => E.meta.findIndex((mt) => mt.kind === kind && mt.member === k);
  const half = (orig) => { const p = sp.parts[orig.id]; const lower = md0.joints[orig.i].y <= md0.joints[orig.j].y ? p[0] : p[p.length - 1]; return { k: md.mid.get(lower.id), up: md0.joints[orig.i].y <= md0.joints[orig.j].y }; };
  const words = [];
  st.forEach((s) => {
    const cols = s.cols.map(({ m }) => Object.assign({ m }, half(m)));
    if (cols.length < 2) return;
    if (method === 'portal') {
      // horizontal shear of a column (its lower half): (Mi + Mj)/L, sign by the member's direction
      const V = (c) => { const coef = new Map(), mm = md.members[c.k], sg = c.up ? 1 : -1; const a = colOf(c.k, 'Mi'), b = colOf(c.k, 'Mj'); if (a >= 0) coef.set(a, sg / mm.L); if (b >= 0) coef.set(b, (coef.get(b) || 0) + sg / mm.L); return coef; };
      const ext = cols[0], wt = (c, n) => (n === 0 || n === cols.length - 1 ? 1 : 2);
      cols.forEach((c, n) => { if (n === 0) return; const row = new Map(); V(c).forEach((x, k) => row.set(k, (row.get(k) || 0) + x)); V(ext).forEach((x, k) => row.set(k, (row.get(k) || 0) - x * wt(c, n))); rows.push({ coef: row, rhs: 0 }); });
      words.push(trussed ? 'column parts below the knee braces: hinges at their mid-height; interior columns take twice the shear of the exterior ones' : 'storey ' + s.y0 + ' to ' + s.y1 + ': interior columns take twice the shear of the exterior ones');
    } else {
      // axial forces in proportion to (x − x̄) A
      const Aof = (c) => num(c.m.raw && c.m.raw.A, 1) || 1;
      const xs = cols.map((c) => md0.joints[c.m.i].x), As = cols.map(Aof);
      const xbar = xs.reduce((a, x, n) => a + x * As[n], 0) / As.reduce((a, b) => a + b, 0);
      const ref = cols.findIndex((c, n) => Math.abs(xs[n] - xbar) > 1e-9);
      cols.forEach((c, n) => {
        const kc = colOf(c.k, 'N');
        if (n === ref) return;
        const row = new Map();
        if (Math.abs(xs[n] - xbar) < 1e-9) { row.set(kc, 1); rows.push({ coef: row, rhs: 0 }); return; }
        const kr = colOf(cols[ref].k, 'N');
        row.set(kc, As[ref] * (xs[ref] - xbar)); row.set(kr, -(As[n] * (xs[n] - xbar)));
        rows.push({ coef: row, rhs: 0 });
      });
      words.push('storey ' + s.y0 + ' to ' + s.y1 + ': column axial forces in proportion to their distance from x̄ = ' + Number(xbar.toPrecision(5)));
    }
  });
  const r = solveRows(md, rows);
  if (r.error) return r;
  if (r.residual > 1e-8) return { error: 'The assumptions are not consistent with equilibrium for this frame (residual ' + r.residual.toExponential(2) + '): the method needs a regular building frame.' };
  return { md0, md, r, parts: sp.parts, storeys: st, words, method, trussed };
}

// End forces (N, V, M at both ends, beam convention) of an original member from its pieces.
export function originalEnds(res, md, r, parts, id) {
  const ps = parts[id]; if (!ps) return null;
  const first = md.mid.get(ps[0].id), last = md.mid.get(ps[ps.length - 1].id);
  const a = internal(md.members[first], r.ends[first], 0, 'right'), b = internal(md.members[last], r.ends[last], md.members[last].L, 'left');
  return { Ni: a.N, Vi: a.V, Mi: a.M, Nj: b.N, Vj: b.V, Mj: b.M };
}
