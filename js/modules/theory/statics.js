// Structural Theory engine: determinacy, stability and the determinate solve (hand-off THEORY 4.5, 4.6).
// Pure, no rounding. Follows tools/theory/theory_reference.py (determinacy, solve_statics) column for column.
import { restraintOf } from './model.js';
import { simpleBeam } from './loads.js';

const DEG = Math.PI / 180;

// Kassimali's counts: beams and frames 3m + r vs 3j + ec; trusses m + r vs 2j.
export function counts(md) {
  const nj = md.joints.length, m = md.members.length;
  let r = 0;
  md.joints.forEach((j) => { const rs = restraintOf(j); r += rs === 'incl' ? 1 : rs[0] + rs[1] + rs[2]; });
  const out = { m, j: nj, r };
  if (md.truss) { out.lhs = m + r; out.rhs = 2 * nj; out.form = 'truss'; return out; }
  let ec = 0;
  const ecAt = [];
  md.joints.forEach((jt, n) => {
    const fr = [];
    md.members.forEach((mm) => { if (mm.type !== 'frame') return; if (mm.i === n) fr.push(mm.ri); if (mm.j === n) fr.push(mm.rj); });
    if (!fr.length) return;
    const rel = fr.filter(Boolean).length, rs = restraintOf(jt), rot = rs !== 'incl' && rs[2] === 1;
    const add = rel === fr.length && !rot ? fr.length - 1 : rel;
    if (add) ecAt.push({ joint: jt.id, ec: add, ends: fr.length, released: rel });
    ec += add;
  });
  Object.assign(out, { ec, ecAt, lhs: 3 * m + r, rhs: 3 * nj + ec, form: md.members.some((mm) => mm.type === 'truss') ? 'mixed' : md.beam ? 'beam' : 'frame' });
  return out;
}

// Columns of the equilibrium matrix with their meaning, and the full matrix (rows: Fx, Fy, M of each joint).
export function equilibriumMatrix(md) {
  const nj = md.joints.length, cols = [], meta = [];
  const col = () => new Float64Array(3 * nj);
  md.joints.forEach((jt, n) => {
    const rs = restraintOf(jt);
    if (rs === 'incl') {
      const a = jt.angle * DEG, v = col(); v[3 * n] = -Math.sin(a); v[3 * n + 1] = Math.cos(a);
      cols.push(v); meta.push({ kind: 'R', joint: n, dir: 'R', angle: jt.angle });
    } else ['Rx', 'Ry', 'M'].forEach((nm, d) => { if (rs[d]) { const v = col(); v[3 * n + d] = 1; cols.push(v); meta.push({ kind: 'R', joint: n, dir: nm }); } });
  });
  md.members.forEach((mm, k) => {
    const { i, j, L, c, s } = mm, v = col();
    v[3 * i] += c; v[3 * i + 1] += s; v[3 * j] -= c; v[3 * j + 1] -= s;      // axial tension N pulls the joints together
    cols.push(v); meta.push({ kind: 'N', member: k });
    if (mm.type !== 'frame') return;
    [['i', mm.ri], ['j', mm.rj]].forEach(([end, rel]) => {
      if (rel) return;
      const w = col(), n = end === 'i' ? i : j;
      w[3 * n + 2] -= 1;                                                     // the joint receives the opposite moment
      w[3 * i] -= -s / L; w[3 * i + 1] -= c / L; w[3 * j] += -s / L; w[3 * j + 1] += c / L;
      cols.push(w); meta.push({ kind: end === 'i' ? 'Mi' : 'Mj', member: k });
    });
  });
  const B = Array.from({ length: 3 * nj }, (_, r) => Float64Array.from(cols, (v) => v[r]));
  // Moment rows that involve nothing (equations of condition) are dropped; force rows never are.
  const rows = [];
  for (let r = 0; r < 3 * nj; r++) if (r % 3 !== 2 || B[r].some((x) => Math.abs(x) > 1e-12)) rows.push(r);
  return { B, rows, meta, nu: cols.length };
}

// Rank by Gaussian elimination with partial pivoting (tolerance 1e−9 × the largest entry).
export function rankOf(A) {
  const M = A.map((r) => Float64Array.from(r)), n = M.length, m = n ? M[0].length : 0;
  let big = 0; M.forEach((r) => r.forEach((x) => { big = Math.max(big, Math.abs(x)); }));
  const tol = 1e-9 * Math.max(1, big);
  let rank = 0;
  for (let c = 0; c < m && rank < n; c++) {
    let p = rank; for (let r = rank + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) <= tol) continue;
    [M[rank], M[p]] = [M[p], M[rank]];
    for (let r = rank + 1; r < n; r++) { const f = M[r][c] / M[rank][c]; if (f) for (let k = c; k < m; k++) M[r][k] -= f * M[rank][k]; }
    rank++;
  }
  return rank;
}
// A null vector of A (A x = 0, x ≠ 0) by reduced row echelon form, or null.
export function nullVector(A) {
  const n = A.length, m = n ? A[0].length : 0, M = A.map((r) => Float64Array.from(r));
  let big = 0; M.forEach((r) => r.forEach((x) => { big = Math.max(big, Math.abs(x)); }));
  const tol = 1e-9 * Math.max(1, big), piv = [];
  let row = 0;
  for (let c = 0; c < m && row < n; c++) {
    let p = row; for (let r = row + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) <= tol) continue;
    [M[row], M[p]] = [M[p], M[row]];
    const d = M[row][c]; for (let k = 0; k < m; k++) M[row][k] /= d;
    for (let r = 0; r < n; r++) if (r !== row && M[r][c]) { const f = M[r][c]; for (let k = 0; k < m; k++) M[r][k] -= f * M[row][k]; }
    piv.push(c); row++;
  }
  const free = []; for (let c = 0; c < m; c++) if (!piv.includes(c)) free.push(c);
  if (!free.length) return null;
  const x = new Float64Array(m), f = free[0];
  x[f] = 1;
  piv.forEach((c, r) => { x[c] = -M[r][f]; });
  return x;
}
// Solve A x = b (square) by Gaussian elimination with partial pivoting. Returns null when singular.
export function solveLinear(A, b) {
  const n = A.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}

// Determinacy and stability: counts, rank of the equilibrium matrix, classification, mechanism and reason.
export function determinacy(md) {
  const out = counts(md), E = equilibriumMatrix(md);
  const Bk = E.rows.map((r) => E.B[r]);
  const rank = rankOf(Bk), ne = E.rows.length, nu = E.nu;
  Object.assign(out, { equations: ne, unknowns: nu, rank, matrix: E });
  if (rank < ne) {
    out.status = 'unstable';
    out.geometric = out.lhs >= out.rhs;
    // A possible joint movement: a null vector of Bᵀ (no unknown resists it). Rows of Bᵀ are unknowns.
    const BT = Array.from({ length: nu }, (_, c) => Float64Array.from(Bk, (row) => row[c]));
    const u = nullVector(BT);
    if (u) {
      const mech = new Float64Array(3 * md.joints.length);
      E.rows.forEach((r, k) => { mech[r] = u[k]; });
      let big = 0; mech.forEach((x, k) => { if (k % 3 !== 2) big = Math.max(big, Math.abs(x)); });
      if (!big) mech.forEach((x) => { big = Math.max(big, Math.abs(x)); });
      out.mechanism = Array.from(mech, (x) => x / (big || 1));
    }
    out.reason = instabilityReason(md, out);
  } else {
    out.status = nu === ne ? 'determinate' : 'indeterminate';
    out.degree = nu - ne;
  }
  return out;
}

// The reason a structure is unstable, where a simple one can be named (hand-off 4.5).
function instabilityReason(md, det) {
  if (det.lhs < det.rhs) return (md.truss ? 'm + r < 2j' : '3m + r < 3j + ec') + ': there are fewer unknowns than independent equations of equilibrium.';
  const lines = [];
  let moment = false;
  md.joints.forEach((jt) => {
    const rs = restraintOf(jt);
    if (rs === 'incl') { const a = jt.angle * DEG; lines.push({ p: [jt.x, jt.y], d: [-Math.sin(a), Math.cos(a)] }); return; }
    if (rs[0]) lines.push({ p: [jt.x, jt.y], d: [1, 0] });
    if (rs[1]) lines.push({ p: [jt.x, jt.y], d: [0, 1] });
    if (rs[2]) moment = true;
  });
  if (!moment && lines.length >= 1) {
    const d0 = lines[0].d, cross = (a, b) => a[0] * b[1] - a[1] * b[0];
    if (lines.every((l) => Math.abs(cross(l.d, d0)) < 1e-9)) return 'All the reactions are parallel: the structure can move at right angles to them.';
    // concurrent: every line passes through the intersection of the first two non-parallel lines
    const l2 = lines.find((l) => Math.abs(cross(l.d, d0)) > 1e-9);
    const t = cross([l2.p[0] - lines[0].p[0], l2.p[1] - lines[0].p[1]], l2.d) / cross(d0, l2.d);
    const P = [lines[0].p[0] + t * d0[0], lines[0].p[1] + t * d0[1]];
    if (lines.every((l) => Math.abs(cross([P[0] - l.p[0], P[1] - l.p[1]], l.d)) < 1e-9 * Math.max(1, Math.hypot(...P)))) {
      return 'All the reactions are concurrent: their lines of action meet at (' + fmt(P[0]) + ', ' + fmt(P[1]) + '), so the structure can turn about that point.';
    }
  }
  // three or more collinear hinges (released points) in a line on an unsupported part
  const hinges = md.joints.filter((jt, n) => jt.hinge || md.members.some((mm) => (mm.i === n && mm.ri) || (mm.j === n && mm.rj)) || jt.support === 'pin');
  for (let a = 0; a < hinges.length; a++) for (let b = a + 1; b < hinges.length; b++) for (let c = b + 1; c < hinges.length; c++) {
    const A = hinges[a], B = hinges[b], C = hinges[c];
    if (Math.abs((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x)) < 1e-9 * Math.max(1, Math.hypot(B.x - A.x, B.y - A.y) ** 2) && !md.beam) {
      return 'Hinges ' + A.id + ', ' + B.id + ' and ' + C.id + ' lie on one straight line: the parts between them can snap through.';
    }
  }
  return md.truss ? 'The members are improperly arranged: rigid parts are joined by parallel or concurrent members. The possible movement is drawn dashed.'
    : 'The arrangement of members and supports allows a movement without deforming any member. The possible movement is drawn dashed.';
}
const fmt = (x) => String(Number(x.toPrecision(4)));

// The determinate solve (hand-off 4.6): B s = −P with every member's simple-beam reactions added as joint loads.
// Returns reactions { <joint>: { Rx, Ry, M, R } }, basic forces, and member end forces on the member, local
// [fix, fiy, mi, fjx, fjy, mj].
export function solveStatics(md, det) {
  const nj = md.joints.length, P = new Float64Array(3 * nj), E = det.matrix;
  md.joints.forEach((jt, n) => { P[3 * n] += jt.FX; P[3 * n + 1] += jt.FY; P[3 * n + 2] += jt.M; });
  const R0 = md.members.map((mm) => {
    const r = simpleBeam(mm), { c, s } = mm;
    [[mm.i, 0], [mm.j, 3]].forEach(([n, o]) => { P[3 * n] -= r[o] * c - r[o + 1] * s; P[3 * n + 1] -= r[o] * s + r[o + 1] * c; });
    return r;
  });
  const A = E.rows.map((r) => Array.from(E.B[r])), b = E.rows.map((r) => -P[r]);
  const sol = solveLinear(A, b);
  if (!sol) return null;
  const reac = {}, basic = [];
  E.meta.forEach((mt, k) => {
    if (mt.kind !== 'R') { basic.push({ mt, v: sol[k] }); return; }
    const jt = md.joints[mt.joint], o = reac[jt.id] = reac[jt.id] || {};
    if (mt.dir === 'R') { const a = jt.angle * DEG; o.R = sol[k]; o.Rx = -Math.sin(a) * sol[k]; o.Ry = Math.cos(a) * sol[k]; }
    else o[mt.dir] = sol[k];
  });
  const ends = md.members.map((mm, k) => {
    let N = 0, Mi = 0, Mj = 0;
    basic.forEach(({ mt, v }) => { if (mt.member !== k) return; if (mt.kind === 'N') N = v; else if (mt.kind === 'Mi') Mi = v; else Mj = v; });
    const V = (Mi + Mj) / mm.L, r = R0[k];
    return [-N + r[0], V + r[1], Mi + r[2], N + r[3], -V + r[4], Mj + r[5]];
  });
  return { reac, ends, basic: sol, R0, P: Array.from(P) };
}
