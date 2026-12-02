// Structural Theory engine: the group's own plane-frame stiffness solve (hand-off THEORY 4.10). Pure.
// Used by Deflections (module 5), Indeterminate structures (module 8) and the Play views.
// Joints carry three degrees of freedom (u, v, θ; + right, + up, + counterclockwise). Frame members bend and,
// unless axial is asked, are nearly rigid axially (EA = 10³ × the largest EI per m² in beam mode, 10⁶ × in frame
// mode); truss members carry axial force only. A blank E, I or A counts as 1 (the 1/EI rule). Member-end releases
// are condensed out; a joint rotation no member holds is fixed at zero. Settlements are prescribed displacements,
// free elongations (α ΔT L + δ_fab) enter as nodal forces EA δ/L pushing the joints apart.
import { fixedEnd } from './loads.js';
import { restraintOf } from './model.js';
import { internal, keyPoints, segmentPoly, polyAt } from './sections.js';

const one = (v) => (v == null || !isFinite(v) ? 1 : v);

// Properties of the members: EI, EA and the free elongation.
export function memberProps(md, opts = {}) {
  const frames = md.members.filter((m) => m.type !== 'truss');
  const EImax = Math.max(1e-30, ...frames.map((m) => one(m.E) * one(m.I)));
  const alpha = opts.alpha == null || !isFinite(opts.alpha) ? 0 : opts.alpha;
  return md.members.map((m) => {
    const EI = one(m.E) * one(m.I);
    const EA = m.type === 'truss' || opts.axial ? one(m.E) * one(m.A) : (md.beam ? 1e3 : 1e6) * EImax;
    return { EI, EA, d0: alpha * (m.dT || 0) * m.L + (m.dL || 0) };
  });
}

// Local stiffness (6×6) of member m, before condensation.
function kLocal(m, p) {
  const L = m.L, a = p.EA / L, k = Array.from({ length: 6 }, () => new Array(6).fill(0));
  k[0][0] = k[3][3] = a; k[0][3] = k[3][0] = -a;
  if (m.type !== 'truss') {
    const EI = p.EI, b = (12 * EI) / L ** 3, c = (6 * EI) / L ** 2, d = (4 * EI) / L, e = (2 * EI) / L;
    [[1, 1, b], [1, 2, c], [1, 4, -b], [1, 5, c], [2, 2, d], [2, 4, -c], [2, 5, e], [4, 4, b], [4, 5, -c], [5, 5, d]].forEach(([i, j, v]) => { k[i][j] = v; k[j][i] = v; });
  }
  return k;
}
// Condense the released rotations (local dofs 2 and/or 5) out of k and the fixed-end forces f.
function condense(k, f, rel) {
  rel.forEach((r) => {
    const krr = k[r][r];
    if (!(Math.abs(krr) > 0)) return;
    const kr = k[r].slice(), kc = k.map((row) => row[r]), fr = f[r];
    for (let i = 0; i < 6; i++) {
      f[i] -= (kc[i] / krr) * fr;
      for (let j = 0; j < 6; j++) k[i][j] -= (kc[i] * kr[j]) / krr;
    }
    for (let i = 0; i < 6; i++) { k[r][i] = 0; k[i][r] = 0; }
    f[r] = 0;
  });
}
const rot = (m) => { const c = m.c, s = m.s; return [[c, s, 0, 0, 0, 0], [-s, c, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0], [0, 0, 0, c, s, 0], [0, 0, 0, -s, c, 0], [0, 0, 0, 0, 0, 1]]; };
const mulV = (A, x) => A.map((r) => r.reduce((s, v, j) => s + v * x[j], 0));
const mulTV = (A, x) => A[0].map((_, j) => A.reduce((s, r, i) => s + r[j] * x[i], 0));

// Element data: condensed local stiffness, local fixed-end forces (loads + elongation), dofs, transform.
function elements(md, P) {
  return md.members.map((m, k) => {
    const p = P[k], kl = kLocal(m, p);
    const f = m.type === 'truss' ? [0, 0, 0, 0, 0, 0] : fixedEnd(m.L, m.items);
    if (p.d0) { f[0] += (p.EA * p.d0) / m.L; f[3] -= (p.EA * p.d0) / m.L; }
    const rel = m.type === 'truss' ? [] : [m.ri ? 2 : -1, m.rj ? 5 : -1].filter((r) => r >= 0);
    if (m.type !== 'truss') condense(kl, f, rel);
    const T = rot(m);
    const dofs = [3 * m.i, 3 * m.i + 1, 3 * m.i + 2, 3 * m.j, 3 * m.j + 1, 3 * m.j + 2];
    // global stiffness Tᵀ k T
    const kTT = kl.map((_, i) => T[0].map((__, j) => kl[i].reduce((s, v, a) => s + v * T[a][j], 0)));
    const Kg = T[0].map((_, i) => T[0].map((__, j) => T.reduce((s, r, a) => s + r[i] * kTT[a][j], 0)));
    return { m, k: kl, f, T, dofs, Kg, rel };
  });
}

function gaussSolve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (!(Math.abs(M[p][c]) > 1e-12)) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}

// The solve. opts: { axial, alpha, extraLoads: [{ joint, FX, FY, M }], noJointLoads, noMemberLoads, noElong,
// noSettle }. Returns { ok, error, u (3 per joint), q (local end forces per member), reac {id: {Rx, Ry, M, R}},
// N (per member), P (properties) }.
export function elasticSolve(md, opts = {}) {
  const nj = md.joints.length, nd = 3 * nj;
  const P = memberProps(md, opts);
  const mdx = opts.noMemberLoads ? Object.assign({}, md, { members: md.members.map((m) => Object.assign({}, m, { items: [] })) }) : md;
  if (opts.noElong) P.forEach((p) => { p.d0 = 0; });
  const E = elements(mdx, P);
  const K = Array.from({ length: nd }, () => new Array(nd).fill(0)), F = new Array(nd).fill(0);
  E.forEach((e) => {
    const fg = mulTV(e.T, e.f);
    e.dofs.forEach((a, i) => { F[a] -= fg[i]; e.dofs.forEach((b, j) => { K[a][b] += e.Kg[i][j]; }); });
  });
  if (!opts.noJointLoads) md.joints.forEach((j, n) => { F[3 * n] += j.FX || 0; F[3 * n + 1] += j.FY || 0; F[3 * n + 2] += j.M || 0; });
  (opts.extraLoads || []).forEach((l) => { const n = l.joint; F[3 * n] += l.FX || 0; F[3 * n + 1] += l.FY || 0; F[3 * n + 2] += l.M || 0; });
  // restraints and prescribed displacements
  const fixed = new Array(nd).fill(false), up = new Array(nd).fill(0);
  const big = Math.max(1, ...K.map((r, i) => Math.abs(r[i])));
  const penal = [];
  md.joints.forEach((j, n) => {
    const r = restraintOf(j);
    if (r === 'incl') {
      const a = ((j.angle || 0) * Math.PI) / 180, nx = -Math.sin(a), ny = Math.cos(a), kp = big * 1e8;
      penal.push([n, nx, ny, kp]);
      K[3 * n][3 * n] += kp * nx * nx; K[3 * n][3 * n + 1] += kp * nx * ny; K[3 * n + 1][3 * n] += kp * nx * ny; K[3 * n + 1][3 * n + 1] += kp * ny * ny;
      return;
    }
    const pres = opts.noSettle ? [0, 0, 0] : [j.dx || 0, j.dy || 0, j.rot || 0];
    r.forEach((h, d) => { if (h) { fixed[3 * n + d] = true; up[3 * n + d] = pres[d]; } });
  });
  // rotations nothing holds (truss joints, fully released hinges): fixed at zero
  for (let d = 0; d < nd; d++) if (!fixed[d] && Math.abs(K[d][d]) <= 1e-12 * big) { fixed[d] = true; up[d] = 0; }
  const free = [], fx = [];
  for (let d = 0; d < nd; d++) (fixed[d] ? fx : free).push(d);
  // diagonal scaling before the solve
  const sc = free.map((d) => 1 / Math.sqrt(Math.abs(K[d][d]) || 1));
  const A = free.map((a, i) => free.map((b, j) => K[a][b] * sc[i] * sc[j]));
  const rhs = free.map((a, i) => (F[a] - fx.reduce((s, c) => s + K[a][c] * up[c], 0)) * sc[i]);
  const y = free.length ? gaussSolve(A, rhs) : [];
  if (!y) return { ok: false, error: 'The structure is unstable: the stiffness matrix is singular.' };
  const u = up.slice();
  free.forEach((d, i) => { u[d] = y[i] * sc[i]; });
  // member end forces (local) and reactions
  const q = E.map((e) => {
    const dl = mulV(e.T, e.dofs.map((d) => u[d]));
    return e.k.map((r, i) => r.reduce((s, v, j) => s + v * dl[j], 0) + e.f[i]);
  });
  const Ku = K.map((r) => r.reduce((s, v, j) => s + v * u[j], 0));
  // remove the penalty springs from Ku: their force is the inclined reaction
  const reac = {};
  md.joints.forEach((j, n) => {
    const r = restraintOf(j);
    if (r === 'incl') {
      const pen = penal.find((p) => p[0] === n), [, nx, ny, kp] = pen, dn = nx * u[3 * n] + ny * u[3 * n + 1], R = -kp * dn;
      reac[j.id] = { Rx: R * nx, Ry: R * ny, M: 0, R };
      return;
    }
    if (!r.some((h) => h)) return;
    const val = (d) => (r[d] ? Ku[3 * n + d] - F[3 * n + d] : 0);
    reac[j.id] = { Rx: val(0), Ry: val(1), M: val(2), R: null };
  });
  const N = q.map((qq) => -qq[0]);
  return { ok: true, u, q, reac, N, P, elems: E };
}

// ---- curves: slope and deflection inside each member (hand-off 4.10, curves) -------------------------------
// v''(x) = M(x)/EI (local, sagging +); per segment between key points v and θ are polynomials (degree ≤ 5),
// matched to the end displacements. Returns per member { segs: [{ a, b, th: [...], v: [...] }], ui, uj } with
// polynomial coefficients in x from end i (ascending powers), local transverse v and slope θ (rad).
const pint = (c) => [0, ...c.map((ck, k) => ck / (k + 1))];
const padd = (a, b) => { const n = Math.max(a.length, b.length), o = new Array(n).fill(0); a.forEach((v, k) => { o[k] += v; }); b.forEach((v, k) => { o[k] += v; }); return o; };
const pscale = (a, s) => a.map((v) => v * s);
export function memberCurve(md, el, k) {
  const m = md.members[k], p = el.P[k], e = el.elems[k];
  const dl = mulV(e.T, e.dofs.map((d) => el.u[d]));
  const ui = dl[0], vi = dl[1], uj = dl[3], vj = dl[4];
  if (m.type === 'truss') {
    return { segs: [{ a: 0, b: m.L, th: [(vj - vi) / m.L], v: [vi, (vj - vi) / m.L] }], ui, uj, truss: true };
  }
  const kp = keyPoints(m);
  const segs = [];
  let th0 = [0], v0 = [0], thEnd = 0, vEnd = 0;
  // integrate with θ(0) = 0 and v(0) = 0 first; the rigid rotation is added after
  for (let n = 0; n + 1 < kp.length; n++) {
    const a = kp[n], b = kp[n + 1];
    if (b - a < 1e-12) continue;
    const Mc = segmentPoly(m, el.q[k], a, b).M;
    // θ(x) = θa + ∫_a^x M/EI ; v(x) = va + ∫_a^x θ
    let th = pint(pscale(Mc, 1 / p.EI));
    th = padd(th, [thEnd - polyAt(th, a)]);
    let v = pint(th);
    v = padd(v, [vEnd - polyAt(v, a)]);
    segs.push({ a, b, th, v });
    thEnd = polyAt(th, b); vEnd = polyAt(v, b);
    th0 = th; v0 = v;
  }
  void th0; void v0;
  // add the rigid-body part: v = vi + c x so that v(L) = vj
  const c = (vj - vi - vEnd) / m.L;
  segs.forEach((s) => { s.th = padd(s.th, [c]); s.v = padd(s.v, [vi, c]); });
  return { segs, ui, uj };
}
export function curveAt(cv, x) {
  const s = cv.segs.find((q) => x <= q.b + 1e-12) || cv.segs[cv.segs.length - 1];
  return { v: polyAt(s.v, x), th: polyAt(s.th, x) };
}
// Global displacement of the point at distance x on member k: [dx, dy] and the slope θ.
export function pointDisp(md, el, cv, k, x) {
  const m = md.members[k], { v, th } = curveAt(cv, x), ua = cv.ui + ((cv.uj - cv.ui) * x) / m.L;
  return { dx: ua * m.c - v * m.s, dy: ua * m.s + v * m.c, rot: th };
}
// Stations along every member for drawings and Play: [{ x: [...], dx: [...], dy: [...] }].
export function stationsOf(md, el, curves, n = 40) {
  return md.members.map((m, k) => {
    const kp = keyPoints(m), xs = new Set(kp);
    for (let q = 0; q <= n; q++) xs.add((m.L * q) / n);
    const X = [...xs].sort((a, b) => a - b), dx = [], dy = [];
    X.forEach((x) => { const d = pointDisp(md, el, curves[k], k, x); dx.push(d.dx); dy.push(d.dy); });
    return { x: X, dx, dy };
  });
}
// Exact extremes of the transverse deflection over all members (beam mode: the maximum deflection).
export function maxDeflection(md, el, curves) {
  let best = { dy: 0, x: 0, member: 0, at: 0 };
  md.members.forEach((m, k) => {
    const cv = curves[k], cand = [0, m.L];
    cv.segs.forEach((s) => {
      // zero slope inside the segment: sampling and bisection on θ
      const f = (x) => polyAt(s.th, x), N = 48;
      let x0 = s.a, f0 = f(x0);
      for (let q = 1; q <= N; q++) {
        const x1 = s.a + ((s.b - s.a) * q) / N, f1 = f(x1);
        if (f0 === 0) cand.push(x0);
        else if (f0 * f1 < 0) { let lo = x0, hi = x1; for (let it = 0; it < 80; it++) { const mid = (lo + hi) / 2; if (f(lo) * f(mid) <= 0) hi = mid; else lo = mid; } cand.push((lo + hi) / 2); }
        x0 = x1; f0 = f1;
      }
    });
    cand.forEach((x) => { const d = pointDisp(md, el, cv, k, x); if (Math.abs(d.dy) > Math.abs(best.dy) + 1e-15) best = { dy: d.dy, x: md.joints[m.i].x + m.c * x, member: k, at: x }; });
  });
  return best;
}
export { internal };
