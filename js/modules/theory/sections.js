// Structural Theory engine: internal forces along a member (hand-off THEORY 4.7). Pure, no rounding.
// Sign conventions (Kassimali 5.1): N tension +; V = sum of the local +y forces on the part between end i and
// the section; M sagging + (tension on the local −y side). q = end forces on the member, local
// [fix, fiy, mi, fjx, fjy, mj] (moments counterclockwise).
import { triangleParts } from './loads.js';

// N, V, M at x from end i; side 'right' (just past x) or 'left' (just before x).
export function internal(mm, q, x, side = 'right') {
  const xs = x + (side === 'right' ? 1e-9 : -1e-9);
  let N = -q[0], V = q[1], M = -q[2] + q[1] * x;
  mm.items.forEach((it) => {
    if (it.k === 'px') { if (it.a < xs) N -= it.P; }
    else if (it.k === 'py') { if (it.a < xs) { V += it.P; M += it.P * (x - it.a); } }
    else if (it.k === 'm') { if (it.a < xs) M -= it.C; }
    else {
      const hi = Math.min(it.b, x);
      if (hi <= it.a) return;
      const wa = it.w1, wh = it.w1 + ((it.w2 - it.w1) * (hi - it.a)) / (it.b - it.a), R = ((wa + wh) / 2) * (hi - it.a);
      if (it.k === 'wx') N -= R;
      else { V += R; triangleParts(it.a, hi, wa, wh).forEach(([w, p]) => { M += w * (x - p); }); }
    }
  });
  return { N, V, M };
}

// Key points of a member: ends, point loads, couples, and the starts and ends of distributed loads.
export function keyPoints(mm) {
  const pts = [0, mm.L];
  mm.items.forEach((it) => { if (it.k === 'wx' || it.k === 'wy') pts.push(it.a, it.b); else pts.push(it.a); });
  return [...new Set(pts.filter((p) => p >= -1e-12 && p <= mm.L + 1e-12).map((p) => Math.min(mm.L, Math.max(0, p))).map((p) => Number(p.toPrecision(14))))].sort((a, b) => a - b);
}

// Polynomial coefficients (in x from end i, ascending powers) of N, V and M on the open segment (a, b):
// fitted exactly through four interior points (every function is of degree ≤ 3 there).
export function segmentPoly(mm, q, a, b) {
  const xs = [0.15, 0.4, 0.65, 0.9].map((t) => a + t * (b - a));
  const fit = (key) => {
    const A = xs.map((x) => [1, x, x * x, x * x * x]), y = xs.map((x) => internal(mm, q, x, 'right')[key]);
    return gauss(A, y).map((c) => (Math.abs(c) < 1e-10 * Math.max(1, ...y.map(Math.abs)) ? 0 : c));
  };
  return { a, b, N: fit('N'), V: fit('V'), M: fit('M') };
}
function gauss(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}
export const polyAt = (c, x) => c.reduce((s, ck, k) => s + ck * x ** k, 0);

// Real roots of a polynomial of degree ≤ 3 inside (a, b), found by sampling and bisection (exact to 1e−12).
function rootsIn(f, a, b) {
  const n = 64, out = [];
  let x0 = a, f0 = f(a);
  for (let k = 1; k <= n; k++) {
    const x1 = a + ((b - a) * k) / n, f1 = f(x1);
    if (f0 === 0 && k > 1) out.push(x0);
    else if (f0 * f1 < 0) {
      let lo = x0, hi = x1, flo = f0;
      for (let it = 0; it < 80; it++) { const m = (lo + hi) / 2, fm = f(m); if (flo * fm <= 0) hi = m; else { lo = m; flo = fm; } }
      out.push((lo + hi) / 2);
    }
    x0 = x1; f0 = f1;
  }
  return out;
}

// Extremes of a member: Mmax, Mmin, Vmax, Vmin with their x (from i), from the key points (both sides) and
// the points of zero shear. Zero-shear points are returned too.
export function extremes(mm, q) {
  const kp = keyPoints(mm), best = { Mmax: [-Infinity, 0], Mmin: [Infinity, 0], Vmax: [-Infinity, 0], Vmin: [Infinity, 0] }, zeroV = [];
  const consider = (x, side) => {
    const f = internal(mm, q, x, side);
    if (f.M > best.Mmax[0] + 1e-12) best.Mmax = [f.M, x]; if (f.M < best.Mmin[0] - 1e-12) best.Mmin = [f.M, x];
    if (f.V > best.Vmax[0] + 1e-12) best.Vmax = [f.V, x]; if (f.V < best.Vmin[0] - 1e-12) best.Vmin = [f.V, x];
  };
  kp.forEach((x) => { if (x > 0) consider(x, 'left'); if (x < mm.L) consider(x, 'right'); });
  for (let k = 0; k + 1 < kp.length; k++) {
    const a = kp[k], b = kp[k + 1];
    if (b - a < 1e-12) continue;
    rootsIn((x) => internal(mm, q, x, 'right').V, a + (b - a) * 1e-9, b - (b - a) * 1e-9).forEach((x) => { zeroV.push(x); consider(x, 'right'); });
  }
  const out = {};
  Object.entries(best).forEach(([k, [v, x]]) => { out[k] = v; out['x' + k] = x; });
  out.zeroV = zeroV;
  return out;
}
// Points of zero moment strictly inside a member where the moment changes sign (inflection points).
export function inflections(mm, q) {
  const kp = keyPoints(mm), out = [];
  let big = 0; kp.forEach((x) => { big = Math.max(big, Math.abs(internal(mm, q, x, 'left').M), Math.abs(internal(mm, q, x, 'right').M)); });
  const ex = extremes(mm, q); big = Math.max(big, Math.abs(ex.Mmax), Math.abs(ex.Mmin));
  if (!big) return out;
  const f = (x) => internal(mm, q, x, 'right').M;
  for (let k = 0; k + 1 < kp.length; k++) {
    const a = kp[k], b = kp[k + 1], n = 200;
    for (let s = 0; s < n; s++) {
      const x0 = a + ((b - a) * s) / n, x1 = a + ((b - a) * (s + 1)) / n, f0 = f(x0 + (s ? 0 : 1e-9 * (b - a))), f1 = f(x1 - (s === n - 1 ? 1e-9 * (b - a) : 0));
      if (f0 * f1 < 0 && Math.abs(f0) > 1e-6 * big && Math.abs(f1) > 1e-6 * big) {
        let lo = x0, hi = x1, flo = f0;
        for (let it = 0; it < 80; it++) { const m = (lo + hi) / 2, fm = f(m); if (flo * fm <= 0) hi = m; else { lo = m; flo = fm; } }
        out.push((lo + hi) / 2);
      }
    }
  }
  return out;
}
