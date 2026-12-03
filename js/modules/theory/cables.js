// Structural Theory engine: cables and three-hinged arches (hand-off THEORY 6.5). Pure.
// Hibbeler 5.2 (cable under concentrated loads), 5.3 (cable under a uniform load per horizontal length),
// 5.4 to 5.5 (three-hinged arch); Kassimali 5 (arches). Loads are vertical, P and w positive downward.
const num = (v, d = 0) => (v === '' || v == null || !isFinite(Number(v)) ? d : Number(v));

// Simple-beam moment (sagging +) at x of point loads [{ x, P }] and a uniform load w over [x0, x1], span x0..x1.
function simpleM(x0, x1, pts, w, x, side = 'left') {
  const L = x1 - x0;
  let RA = 0; pts.forEach((p) => { RA += (p.P * (x1 - p.x)) / L; }); RA += (w * L) / 2;
  let M = RA * (x - x0);
  pts.forEach((p) => { if (side === 'left' ? p.x < x - 1e-12 : p.x <= x + 1e-12) M -= p.P * (x - p.x); });
  M -= (w * (x - x0) ** 2) / 2;
  return { M, RA };
}
// Simple-beam shear just left of x (loads at x not included)
function simpleV(x0, x1, pts, w, x) {
  const L = x1 - x0;
  let RA = 0; pts.forEach((p) => { RA += (p.P * (x1 - p.x)) / L; }); RA += (w * L) / 2;
  let V = RA; pts.forEach((p) => { if (p.x < x - 1e-12) V -= p.P; }); V -= w * (x - x0);
  return V;
}

// Cable with concentrated loads and one known point: y(x) = chord(x) − M(x)/H.
export function cablePoints(inp) {
  const A = inp.A.map(Number), B = inp.B.map(Number), la = inp.labelA || 'A', lb = inp.labelB || 'B';
  const pts = (inp.points || []).map((p) => ({ label: String(p.label), x: num(p.x), P: num(p.P), y: p.y === '' || p.y == null ? null : num(p.y) })).sort((a, b) => a.x - b.x);
  if (!(B[0] > A[0])) return { error: 'Support B must be to the right of support A.' };
  if (pts.some((p) => p.x <= A[0] || p.x >= B[0])) return { error: 'Every load must lie between the supports.' };
  const known = pts.filter((p) => p.y != null);
  if (known.length !== 1) return { error: 'Give the elevation y of exactly one load point (the known sag).' };
  const chord = (x) => A[1] + ((B[1] - A[1]) * (x - A[0])) / (B[0] - A[0]);
  const k = known[0], Mk = simpleM(A[0], B[0], pts, 0, k.x).M, dk = chord(k.x) - k.y;
  if (!(Math.abs(dk) > 1e-12)) return { error: 'The known point lies on the chord: the cable would need an infinite tension.' };
  const H = Mk / dk;
  if (!(H > 0)) return { error: 'The known point is above the chord for these loads: a cable cannot carry them in tension.' };
  const nodes = [{ label: la, x: A[0], y: A[1], P: 0 }].concat(pts.map((p) => ({ label: p.label, x: p.x, y: chord(p.x) - simpleM(A[0], B[0], pts, 0, p.x).M / H, P: p.P })), [{ label: lb, x: B[0], y: B[1], P: 0 }]);
  const segs = [];
  for (let n = 0; n + 1 < nodes.length; n++) { const a = nodes[n], b = nodes[n + 1], sl = (b.y - a.y) / (b.x - a.x); segs.push({ a: a.label, b: b.label, slope: sl, T: H * Math.sqrt(1 + sl * sl), angle: (Math.atan(sl) * 180) / Math.PI }); }
  const Tmax = Math.max(...segs.map((s) => s.T));
  const RA = simpleM(A[0], B[0], pts, 0, A[0]).RA;
  return { kind: 'points', H, nodes, segs, Tmax, known: k, Mk, dk, chordAt: chord, RAs: RA };
}

// Cable under a uniform load w per horizontal length: parabola with its lowest point at x0.
export function cableUniform(inp) {
  const A = inp.A.map(Number), B = inp.B.map(Number), w = num(inp.w);
  if (!(B[0] > A[0])) return { error: 'Support B must be to the right of support A.' };
  if (!(w > 0)) return { error: 'Give the uniform load w (per horizontal length, downward).' };
  const L = B[0] - A[0];
  let H, x0, ylow;
  if (inp.ylow !== '' && inp.ylow != null) {
    ylow = num(inp.ylow);
    const hA = A[1] - ylow, hB = B[1] - ylow;
    if (!(hA >= 0 && hB >= 0) || hA + hB <= 0) return { error: 'The lowest point must be below both supports.' };
    const r = Math.sqrt(hA / Math.max(hB, 1e-300));
    x0 = hB > 0 ? (A[0] + r * B[0]) / (1 + r) : B[0];
    H = hA > 0 ? (w * (x0 - A[0]) ** 2) / (2 * hA) : (w * (B[0] - x0) ** 2) / (2 * hB);
  } else {
    const f = num(inp.sag);
    if (!(f > 0)) return { error: 'Give the elevation of the lowest point or the sag at midspan.' };
    H = (w * L * L) / (8 * f);
    x0 = A[0] + L / 2 - (H * (B[1] - A[1])) / (w * L);
    ylow = A[1] + ((B[1] - A[1]) * (x0 - A[0])) / L - (w * (x0 - A[0]) * (B[0] - x0)) / (2 * H);
    if (x0 < A[0] || x0 > B[0]) { ylow = Math.min(A[1], B[1]); }
  }
  const y = (x) => ylow + (w * (x - x0) ** 2) / (2 * H);
  const TA = Math.hypot(H, w * (x0 - A[0])), TB = Math.hypot(H, w * (B[0] - x0));
  // length: ∫ √(1 + (w (x − x0)/H)²) dx
  const F = (u) => { const a = w / H, t = a * u; return (t * Math.sqrt(1 + t * t) + Math.asinh(t)) / (2 * a); };
  const length = F(B[0] - x0) - F(A[0] - x0);
  return { kind: 'uniform', H, x0, ylow, TA, TB, Tlow: H, Tmax: Math.max(TA, TB, H), length, y, w, L };
}

// Three-hinged arch, supports at the same level at x = 0 and L, crown hinge at xc. Shape parabolic or circular.
export function arch(inp) {
  const L = num(inp.L), f = num(inp.rise), xc = inp.xc === '' || inp.xc == null ? L / 2 : num(inp.xc);
  if (!(L > 0 && f > 0)) return { error: 'Give the span L and the rise f.' };
  if (!(xc > 0 && xc < L)) return { error: 'The crown hinge must be between the supports.' };
  const circ = inp.shape === 'circular', R = (L * L / 4 + f * f) / (2 * f);
  const y = (x) => (circ ? Math.sqrt(Math.max(0, R * R - (x - L / 2) ** 2)) - (R - f) : (4 * f * x * (L - x)) / (L * L));
  const dy = (x) => (circ ? -(x - L / 2) / Math.max(1e-12, Math.sqrt(Math.max(1e-24, R * R - (x - L / 2) ** 2))) : (4 * f * (L - 2 * x)) / (L * L));
  const pts = [], loads = inp.loads || [];
  let w = 0;
  for (const ld of loads) {
    if (ld.type === 'uniform') w += num(ld.w);
    else { const x = num(ld.x); if (!(x >= 0 && x <= L)) return { error: 'A point load lies outside the span.' }; pts.push({ x, P: num(ld.P) }); }
  }
  const yc = y(xc);
  const Mc = simpleM(0, L, pts, w, xc).M;
  const H = Mc / yc;
  const Ay = simpleM(0, L, pts, w, 0).RA, total = pts.reduce((a, p) => a + p.P, 0) + w * L, Cy = total - Ay;
  const at = (x) => {
    const Ms = simpleM(0, L, pts, w, x).M, Vs = simpleV(0, L, pts, w, x), yy = y(x), s = dy(x), cs = 1 / Math.sqrt(1 + s * s), sn = s * cs;
    return { x, y: yy, M: Ms - H * yy, N: -(H * cs + Vs * sn), V: -H * sn + Vs * cs, Ms, Vs };
  };
  const secs = (inp.sections || []).map((s) => Object.assign({ label: String(s.label) }, at(num(s.x))));
  const thrust = (x) => simpleM(0, L, pts, w, x).M / H;      // thrust line: where the resultant passes
  return { kind: 'arch', L, f, xc, yc, H, Ay, Cy, Mc, y, dy, at, secs, thrust, circ, R, w, pts };
}
