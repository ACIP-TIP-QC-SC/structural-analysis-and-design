// Geometry helpers for the 3D models (pure: no DOM, no three.js, testable in node).
//
// Besides boxes ('box') and straight cylinders ('cyl'), the viewer draws:
//   { type: 'ext',  loops, o, ax, u, v, len, seg }  a cross-section extruded along ax: point = o + t ax + p u + q v,
//        loops[0] the outline and loops[1..] holes, each a list of [p, q] in metres; seg segments along the length.
//   { type: 'tube', pts, r, radial }               a round bar swept along a polyline (bends drawn as arcs).
// Steel cross-sections follow the AISC Manual, Part 1 descriptions: W shapes with root fillets (k - tf), S shapes and
// C shapes with the 16 2/3 % (2 on 12) slope on the inner flange faces (tf is the average flange thickness),
// L shapes with a root fillet and rounded toes, rectangular HSS with outside corner radius 2t and inside radius t,
// round HSS and pipe as circular tubes.
const PI = Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const EXT = (loops, o, ax, u, v, len, seg) => ({ type: 'ext', loops, o, ax, u, v, len: Math.max(len, 1e-4), seg: Math.max(1, Math.round(seg || 1)) });
// Member along x: section p across (z), q up (y).
export const extX = (loops, x0, x1, seg, y0 = 0, z0 = 0) => EXT(loops, [x0, y0, z0], [1, 0, 0], [0, 0, 1], [0, 1, 0], x1 - x0, seg);
// Member along y (columns): p along x, q along z.
export const extY = (loops, y0, y1, seg, x0 = 0, z0 = 0) => EXT(loops, [x0, y0, z0], [0, 1, 0], [1, 0, 0], [0, 0, 1], y1 - y0, seg);
// Flat plate in the x-z plane from y0 to y1 with an outline in (x, z).
export const extUp = (loops, y0, y1) => EXT(loops, [0, y0, 0], [0, 1, 0], [1, 0, 0], [0, 0, 1], y1 - y0, 1);
export const TUBE = (pts, r, radial) => ({ type: 'tube', pts, r, radial: radial || 8 });

// Points of a geometry for bounds and tests.
export function geomPoints(g) {
  if (g.type === 'box') return [g.min, g.max];
  if (g.type === 'cyl') return [g.a, g.b].map((p) => p);
  if (g.type === 'tube') return g.pts;
  const out = [];
  g.loops[0].forEach(([p, q]) => [0, g.len].forEach((t) => out.push([0, 1, 2].map((i) => g.o[i] + t * g.ax[i] + p * g.u[i] + q * g.v[i]))));
  return out;
}
export const geomPad = (g) => (g.type === 'cyl' ? Math.max(g.r, g.r2 || 0) : g.type === 'tube' ? g.r : 0);

// ---- 2D outlines (metres). Arc from angle a0 to a1 about (cx, cy).
function arc(cx, cy, r, a0, a1, n) { const out = []; for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return out; }
// Rounded corner at point B between A and C (fillet of radius r), as a list of points.
function fillet(A, B, C, r, n = 5) {
  const u1 = norm([A[0] - B[0], A[1] - B[1]]), u2 = norm([C[0] - B[0], C[1] - B[1]]);
  const cosT = clamp(u1[0] * u2[0] + u1[1] * u2[1], -1, 1), th = Math.acos(cosT);
  if (r <= 1e-6 || th < 1e-3 || th > PI - 1e-3) return [B];
  const dist = r / Math.tan(th / 2), lenA = Math.hypot(A[0] - B[0], A[1] - B[1]), lenC = Math.hypot(C[0] - B[0], C[1] - B[1]);
  const d = Math.min(dist, 0.45 * lenA, 0.45 * lenC), rr = d * Math.tan(th / 2);
  const P1 = [B[0] + u1[0] * d, B[1] + u1[1] * d], P2 = [B[0] + u2[0] * d, B[1] + u2[1] * d];
  const bis = norm([u1[0] + u2[0], u1[1] + u2[1]]), hc = rr / Math.sin(th / 2), Cc = [B[0] + bis[0] * hc, B[1] + bis[1] * hc];
  let a0 = Math.atan2(P1[1] - Cc[1], P1[0] - Cc[0]), a1 = Math.atan2(P2[1] - Cc[1], P2[0] - Cc[0]);
  let da = a1 - a0; while (da > PI) da -= 2 * PI; while (da < -PI) da += 2 * PI;
  return arc(Cc[0], Cc[1], rr, a0, a0 + da, n);
}
function norm(v) { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; }
// Polygon with some corners rounded: pts [[p,q,r?], ...] closed.
export function rounded(pts, n) {
  const out = [];
  pts.forEach((P, i) => { const A = pts[(i + pts.length - 1) % pts.length], C = pts[(i + 1) % pts.length]; if (P[2] > 0) out.push(...fillet(A, P, C, P[2], n)); else out.push([P[0], P[1]]); });
  return out;
}
// Split long edges so stresses that vary across the section are drawn smoothly.
export function refine(loop, maxLen) {
  const out = [];
  loop.forEach((P, i) => {
    const Q = loop[(i + 1) % loop.length], L = Math.hypot(Q[0] - P[0], Q[1] - P[1]), k = Math.max(1, Math.ceil(L / maxLen));
    for (let j = 0; j < k; j++) out.push([P[0] + ((Q[0] - P[0]) * j) / k, P[1] + ((Q[1] - P[1]) * j) / k]);
  });
  return out;
}
export function circle(cx, cy, r, n = 24) { const out = []; for (let i = 0; i < n; i++) { const a = (2 * PI * i) / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return out; }
export function rect(p0, q0, p1, q1) { return [[p0, q0], [p1, q0], [p1, q1], [p0, q1]]; }

// ---- steel cross-sections. Dimensions in mm; outline in metres with q from 0 (bottom) to d, p centred on the web
// (for C and L, p = 0 at the back of the web or the heel; the centroid offset is returned as pc, qc).
// type: 'W', 'M', 'S', 'HP', 'C', 'MC', 'L', '2L', 'WT', 'MT', 'ST', 'HSS', 'HSSR', 'PIPE' or 'I' (custom, no fillets).
// Tees lie on their side (flange back at p = 0, stem toward +p) so a gusset meets the flange as it does a channel web.
// Double angles: the connected legs back to back at p = ±gap/2 with the outstanding legs outward; the second angle
// is returned in twin (a separate outline).
export function steelSection(type, dm) {
  const k = 1 / 1000, n = 4;
  if (type === 'M' || type === 'HP') type = 'W';
  if (type === 'MC') type = 'C';
  if (type === 'WT' || type === 'MT' || type === 'ST') {
    const D = dm.d * k, B = (dm.bf || dm.d) * k, tF = (dm.tf || 10) * k, tW = (dm.tw || 10) * k;
    const r = clamp(((dm.kdes || 0) * k - tF) || tW, 0.3 * tW, 2 * tW);
    const o = rounded([[0, 0, 0], [tF, 0, 0], [tF, B / 2 - tW / 2, r], [D, B / 2 - tW / 2, 0], [D, B / 2 + tW / 2, 0], [tF, B / 2 + tW / 2, r], [tF, B, 0], [0, B, 0]], n);
    const A = B * tF + (D - tF) * tW, pc = (B * tF * tF / 2 + (D - tF) * tW * (tF + (D - tF) / 2)) / A;
    return { kind: 'T', loops: [refine(o, Math.max(D, B) / 10)], d: B, b: D, tw: tW, tf: tF, pc, qc: B / 2 };
  }
  if (type === '2L') {
    const a = dm.d * k, b = (dm.b || dm.d) * k, t = (dm.t || 10) * k, g = (dm.gap || 0) * k, rt = 0.5 * t, r = 0.8 * t;
    const one = (sg) => rounded([[sg * g / 2, 0, 0], [sg * (g / 2 + b), 0, 0], [sg * (g / 2 + b), t, rt], [sg * (g / 2 + t), t, r], [sg * (g / 2 + t), a, rt], [sg * g / 2, a, 0]].map(([p, q, rr]) => [p, q, rr]), n);
    const A = (a + b - t) * t, qc = (a * t * (a / 2) + (b - t) * t * (t / 2)) / A;
    const right = one(1), left = one(-1).reverse();
    return { kind: '2L', loops: [refine(right, Math.max(a, b) / 10)], twin: [refine(left, Math.max(a, b) / 10)], d: a, b: 2 * b + g, t, gap: g, pc: 0, qc };
  }
  const d = dm.d * k, bf = (dm.bf || dm.d) * k, tw = (dm.tw || dm.t || 10) * k, tf = (dm.tf || dm.t || 10) * k;
  if (type === 'HSS') {
    const t = (dm.t || dm.tw || tf / k) * k, ro = Math.min(2 * t, 0.45 * Math.min(bf, d)), ri = Math.max(ro - t, 0.0005);
    const o = rounded([[-bf / 2, 0, ro], [bf / 2, 0, ro], [bf / 2, d, ro], [-bf / 2, d, ro]], 5);
    const h = rounded([[-bf / 2 + t, t, ri], [-bf / 2 + t, d - t, ri], [bf / 2 - t, d - t, ri], [bf / 2 - t, t, ri]], 5);
    return { kind: 'box', loops: [refine(o, d / 10), refine(h, d / 10)], d, b: bf, t, pc: 0, qc: d / 2 };
  }
  if (type === 'HSSR' || type === 'PIPE') {
    const t = (dm.t || dm.tw || tf / k) * k, R = d / 2;
    const ring = [circle(0, R, R, 32), circle(0, R, R - t, 32).reverse()];
    return { kind: 'round', loops: ring, d, b: d, t, R, pc: 0, qc: R };
  }
  if (type === 'L') {
    // Legs: vertical leg d (along q), horizontal leg b (along p), thickness t; heel at the origin.
    const a = dm.d * k, b = (dm.b || dm.bf || dm.d) * k, t = (dm.t || dm.tw) * k, r = clamp(((dm.kdes || 0) * k - t) || 0.8 * t, 0.3 * t, 1.5 * t), rt = 0.5 * t;
    const o = rounded([[0, 0, 0], [b, 0, 0], [b, t, rt], [t, t, r], [t, a, rt], [0, a, 0]], n);
    const A = (a + b - t) * t, pc = (b * t * (b / 2) + (a - t) * t * (t / 2)) / A, qc = (a * t * (a / 2) + (b - t) * t * (t / 2)) / A;
    return { kind: 'L', loops: [refine(o, Math.max(a, b) / 10)], d: a, b, t, pc, qc };
  }
  if (type === 'C') {
    // Web at p = 0..tw (back of web at p = 0), flanges toward +p. tf is the average flange thickness;
    // the inner flange faces slope 1 in 6.
    const L = bf - tw, s = 1 / 6, tToe = Math.max(tf - (L / 2) * s, 0.4 * tf), tRoot = tf + (L / 2) * s;
    const r = clamp(((dm.kdes || 0) * k - tRoot) || tw, 0.3 * tw, 2 * tw), rt = 0.3 * tToe;
    const o = rounded([[0, 0, 0], [bf, 0, 0], [bf, tToe, rt], [tw, tRoot, r], [tw, d - tRoot, r], [bf, d - tToe, rt], [bf, d, 0], [0, d, 0]], n);
    const A = d * tw + 2 * L * tf, pc = (d * tw * tw / 2 + 2 * L * tf * (tw + L / 2)) / A;
    return { kind: 'C', loops: [refine(o, d / 10)], d, b: bf, tw, tf, pc, qc: d / 2 };
  }
  // I shapes. S: tapered inner flange faces; W: parallel flanges with root fillets.
  const S = type === 'S', L = (bf - tw) / 2, s = S ? 1 / 6 : 0;
  const tToe = Math.max(tf - (L / 2) * s, 0.4 * tf), tRoot = tf + (L / 2) * s;
  const r = type === 'I' ? 0 : clamp(((dm.kdes || 0) * k - tRoot) || 1.2 * tw, 0.3 * tw, 3 * tw), rt = S ? 0.35 * tToe : 0;
  const pts = [[-bf / 2, 0, 0], [bf / 2, 0, 0], [bf / 2, tToe, rt], [tw / 2, tRoot, r], [tw / 2, d - tRoot, r], [bf / 2, d - tToe, rt], [bf / 2, d, 0],
    [-bf / 2, d, 0], [-bf / 2, d - tToe, rt], [-tw / 2, d - tRoot, r], [-tw / 2, tRoot, r], [-bf / 2, tToe, rt]];
  return { kind: 'I', loops: [refine(rounded(pts, n), d / 10)], d, b: bf, tw, tf, tRoot, r, pc: 0, qc: d / 2 };
}
// Is the section point (p, q) in the web of an I or C section (for web shear and web buckling)?
export function inWeb(sec, p, q) {
  if (sec.kind === 'I') return Math.abs(p) <= sec.tw / 2 + 1e-4 && q > sec.tf * 0.9 && q < sec.d - sec.tf * 0.9;
  if (sec.kind === 'C') return p <= sec.tw + 1e-4 && q > sec.tf * 0.9 && q < sec.d - sec.tf * 0.9;
  if (sec.kind === 'box') return Math.abs(Math.abs(p) - sec.b / 2) <= sec.t + 1e-4;
  return true;
}
// Section family of a shape row (or 'I' for a custom section).
export function shapeType(row, name) {
  if (row && row.type) return row.type;
  const s = String(name || '');
  if (/^PIPE/i.test(s)) return 'PIPE';
  if (/^HSS[\d.]+x[\d.]+$/i.test(s)) return 'HSSR';
  if (/^HSS/i.test(s)) return 'HSS';
  const m = /^(HP|MC|MT|ST|WT|2L|W|M|S|C|L)\d/i.exec(s);
  return m ? m[1].toUpperCase() : 'I';
}

// ---- bars. Closed stirrup or tie on a rectangle in a plane: corners at (p0..p1, q0..q1) with bend radius rb,
// both ends finished with 135 degree hooks of length ext into the core. place(p, q) -> [x, y, z].
export function hoop(p0, q0, p1, q1, rb, ext, place, n = 4) {
  const r = clamp(rb, 0.002, 0.45 * Math.min(p1 - p0, q1 - q0)), d = PI / 180;
  const TL = [p0 + r, q1 - r], BL = [p0 + r, q0 + r], BR = [p1 - r, q0 + r], TR = [p1 - r, q1 - r];
  const at = (C, a) => [C[0] + r * Math.cos(a), C[1] + r * Math.sin(a)];
  const s45 = at(TL, 45 * d), e225 = at(TL, 225 * d), k = ext / Math.SQRT2;
  const pts = [[s45[0] + k, s45[1] - k]]
    .concat(arc(TL[0], TL[1], r, 45 * d, 180 * d, n + 2), arc(BL[0], BL[1], r, 180 * d, 270 * d, n), arc(BR[0], BR[1], r, 270 * d, 360 * d, n),
      arc(TR[0], TR[1], r, 0, 90 * d, n), arc(TL[0], TL[1], r, 90 * d, 225 * d, n + 2), [[e225[0] + k, e225[1] - k]]);
  return dedupe(pts).map(([p, q], i) => place(p, q, i));
}
// Cross tie across a section: straight bar from (pa, q) to (pb, q) with a 135 degree hook at one end and a 90 degree hook
// at the other, both bent down by ext (sign s).
export function crossTie(pa, pb, q, ext, place, s = -1) {
  const h = ext / Math.SQRT2;
  return [[pa + h, q + s * h], [pa, q], [pb, q], [pb, q + s * ext]].map(([p, qq], i) => place(p, qq, i));
}
// Helix (spiral) of radius R from y0 to y1 at pitch s; place(x, y, z) at the centre.
export function helix(R, y0, y1, pitch, nPerTurn = 16) {
  const turns = Math.max(1, (y1 - y0) / pitch), N = Math.min(2400, Math.ceil(turns * nPerTurn)), out = [];
  for (let i = 0; i <= N; i++) { const a = (2 * PI * turns * i) / N; out.push([R * Math.cos(a), y0 + ((y1 - y0) * i) / N, R * Math.sin(a)]); }
  return out;
}
// L-shaped or J-shaped bar ends. Straight bar from A to B (3D), then a bend of radius rb and a tail of length tail in
// direction dir (unit) for 'L' (90 degrees) or a 180 degree hook for 'J'.
export function hookedBar(A, B, dir, rb, tail, kind = 'L', n = 6) {
  const t = norm3(sub3(B, A)), out = [A];
  const C0 = add3(B, scale3(t, -rb)); // start of the bend
  out.push(C0);
  const ctr = add3(C0, scale3(dir, rb));
  const sweep = kind === 'J' ? PI : PI / 2;
  for (let i = 1; i <= n; i++) { const a = (sweep * i) / n; out.push(add3(ctr, add3(scale3(dir, -rb * Math.cos(a)), scale3(t, rb * Math.sin(a))))); }
  const end = out[out.length - 1], tdir = kind === 'J' ? scale3(t, -1) : dir;
  out.push(add3(end, scale3(tdir, tail)));
  return out;
}
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function dedupe(pts) { return pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-5); }

// ---- bolts: hex head, washer, shank and hex nut with the thread end showing, along a unit axis from P (under the
// head) to Q (under the nut). Diameter db in metres. Returns geometries.
export function bolt(P, Q, db, o = {}) {
  const ax = norm3(sub3(Q, P)), at = (base, s) => add3(base, scale3(ax, s));
  const head = 0.65 * db, nut = 0.85 * db, wt = 0.16 * db, hexR = 0.85 * db, washR = 1.05 * db;
  const g = [];
  g.push({ type: 'cyl', a: at(P, -head - (o.washerHead ? wt : 0)), b: at(P, -(o.washerHead ? wt : 0)), r: hexR, radial: 6, seg: 1 });
  if (o.washerHead) g.push({ type: 'cyl', a: at(P, -wt), b: P, r: washR, radial: 20, seg: 1 });
  g.push({ type: 'cyl', a: at(P, -0.001), b: at(Q, wt + nut + 0.35 * db), r: db / 2, radial: 12, seg: 2 });
  g.push({ type: 'cyl', a: Q, b: at(Q, wt), r: washR, radial: 20, seg: 1 });
  g.push({ type: 'cyl', a: at(Q, wt), b: at(Q, wt + nut), r: hexR, radial: 6, seg: 1 });
  return g;
}
// Fillet weld of leg w along a line from A to B, in the corner between two faces with outward normals nA and nB
// (unit vectors of the two plates' surfaces the weld sits on). Drawn as a triangular prism with a slight convexity.
export function filletWeld(A, B, n1, n2, w, seg = 4) {
  const ax = sub3(B, A), len = Math.hypot(ax[0], ax[1], ax[2]);
  const loop = [[0, 0], [w, 0], [w * 0.55, w * 0.55], [0, w]];
  return EXT([loop], A, norm3(ax), n1, n2, len, seg);
}
