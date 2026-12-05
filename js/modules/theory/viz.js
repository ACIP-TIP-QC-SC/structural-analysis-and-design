// Structural Theory: 3D, Stress and Play model builders (hand-off THEORY 7). Pure: no DOM, no three.js.
// Registered in js/ui/viz/models.js. The plane structure lies in the x-y plane with z across (1 unit = 1 m).
// Members are real AISC sections drawn to scale (dimensions from data/steel-shapes.json, the AISC Shapes Database
// that NSCP 2015 also uses): beams and frames a W shape with its root fillets, web in the plane of bending; truss
// bars double angles back to back on gusset plates with bolts. Supports read as their boundary condition (pin:
// pedestal, base plate, clevis and pin; roller: the same on rollers; fixed: the member built into a concrete block).
// Diagrams are translucent closed prisms standing on the members in the plane of bending; axial forces are sleeves.
// Deformed members bend smoothly (many segments) with their sections kept square to the curve.
import { EXT, TUBE, steelSection, bolt, rounded, circle } from '../../ui/viz/geom.js';

const PI = Math.PI, DEG = PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const BX = (x0, x1, y0, y1, z0, z1, seg) => ({ type: 'box', min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)], seg: seg || [1, 1, 1] });
const CY = (a, b, r, seg, radial, r2) => Object.assign({ type: 'cyl', a, b, r, seg: seg || 1, radial: radial || 32 }, r2 != null ? { r2 } : {});
const P = (geoms, mat, extra) => Object.assign({ geoms: Array.isArray(geoms) ? geoms : [geoms], mat }, extra || {});
const f4 = (x) => String(Number((Math.abs(x) < 1e-9 ? 0 : x).toPrecision(4)));
// Labels and readouts in the page's unit system: the builders set FQ from ctx.fq (SI text when absent, as in tests).
let FQ = null;
const QSI = { force: ' kN', moment: ' kN·m', lineload: ' kN/m', length_m: ' m', disp: ' mm', rotation: ' rad' };
const uq = (v, q) => (FQ ? FQ(v, q, true) : f4(v) + (QSI[q] || ''));
const BLUE = 0x2f6fd0, RED = 0xd0473f, GREEN = 0x1f9d55, PURPLE = 0x7a3db8;

// ---- sections (AISC Shapes Database, mm) -----------------------------------------------------------------------
const WSHAPES = [
  ['W8X31', 'W200x47', 203, 203, 7.2, 11, 21.1], ['W10X33', 'W250x50', 247, 202, 7.4, 11, 23.7], ['W12X50', 'W300x75', 310, 205, 9.4, 16.3, 29],
  ['W14X48', 'W350x72', 351, 204, 8.6, 15.1, 30.2], ['W16X57', 'W400x85', 417, 181, 10.9, 18.2, 28.4], ['W18X76', 'W450x114', 462, 279, 10.8, 17.3, 27.4],
  ['W21X93', 'W525x139', 549, 214, 14.7, 23.6, 36.3], ['W24X104', 'W600x155', 612, 325, 12.7, 19.1, 31.8], ['W27X114', 'W675x170', 693, 257, 14.5, 23.6, 38.9],
  ['W30X116', 'W750x173', 762, 267, 14.4, 21.6, 38.1], ['W33X130', 'W825x194', 841, 292, 14.7, 21.7, 39.6], ['W36X150', 'W900x224', 912, 305, 15.9, 23.9, 42.9]
];
const LSHAPES = [
  ['L3X3X3/8', 'L77x77x10', 76.2, 9.5, 19.1, 22.5], ['L3-1/2X3-1/2X3/8', 'L89x89x10', 88.9, 9.5, 19.1, 25.4], ['L4X4X1/2', 'L102x102x13', 101.6, 12.7, 22.2, 30],
  ['L5X5X1/2', 'L127x127x13', 127, 12.7, 25.4, 36.1], ['L6X6X5/8', 'L153x153x16', 152.4, 15.9, 28.7, 43.7], ['L8X8X3/4', 'L204x204x20', 203.2, 19.1, 35.1, 57.4]
];
// A W shape about L/20 deep (strong axis in the plane of bending) and double angles about L/45 for truss bars.
export function sections(D) {
  const Lmax = Math.max(...(D.members || []).map((m) => m.L), 1);
  const frames = (D.members || []).filter((m) => m.type !== 'truss'), bars = (D.members || []).filter((m) => m.type === 'truss');
  const Lf = Math.max(...frames.map((m) => m.L), 1), Lb = Math.max(...bars.map((m) => m.L), 1);
  const w = WSHAPES.find((r) => r[2] >= (Lf * 1000) / 20) || WSHAPES[WSHAPES.length - 1];
  const l = LSHAPES.find((r) => r[2] >= (Lb * 1000) / 45) || LSHAPES[LSHAPES.length - 1];
  const W = steelSection('W', { d: w[2], bf: w[3], tw: w[4], tf: w[5], kdes: w[6] });
  const L = steelSection('L', { d: l[2], b: l[2], t: l[3], kdes: l[4] });
  const tg = l[2] >= 150 ? 0.019 : l[2] >= 100 ? 0.016 : 0.0127, db = l[2] >= 150 ? 0.0222 : 0.019;
  return { Lmax, W, wName: w[0] + ' (' + w[1] + ')', L, lName: '2' + l[0] + ' (2' + l[1] + ')', tg, db, d: W.d, bf: W.b, a: L.d, t: L.t, qc: L.qc };
}
const center = (loops, dq) => loops.map((lp) => lp.map(([p, q]) => [p, q - dq]));
const mirrorP = (lp) => lp.map(([p, q]) => [-p, q]).reverse();
// cross-section loops of member m (p across the plane, q along the local normal), centroid on the axis
function memberLoops(S, m) {
  if (m.type === 'truss') {
    const ang = S.L.loops[0].map(([p, q]) => [p + S.tg / 2, q - S.qc]);
    return [[ang], [mirrorP(ang)]];
  }
  return [center(S.W.loops, S.W.d / 2)];
}

// ---- members, connections, supports ------------------------------------------------------------------------------
export function memberParts(D, m, k, S, extra) {
  const a = D.joints[m.i], b = D.joints[m.j], c = (b.x - a.x) / m.L, s = (b.y - a.y) / m.L;
  const seg = m.type === 'truss' ? 24 : clamp(Math.round(m.L / 0.05), 120, 240);
  return memberLoops(S, m).map((loops, n) => P(EXT(loops, [a.x, a.y, 0], [c, s, 0], [0, 0, 1], [-s, c, 0], m.L, seg), 'steel',
    Object.assign({ role: 'member', member: k, half: n, color: m.type === 'truss' ? 0x8d99a6 : 0x9aa7b4, lines: false }, extra || {})));
}
// Gusset plate with bolts at a truss joint (all its truss members), or a pinned connection at a hinge.
function connectionParts(D, S, n) {
  const j = D.joints[n], out = [];
  const bars = D.members.map((m, k) => [m, k]).filter(([m]) => m.type === 'truss' && (m.i === n || m.j === n));
  if (bars.length) {
    const g = 2.6 * S.a, w = 0.75 * S.a, pts = [];
    const dirs = bars.map(([m]) => { const o = D.joints[m.i === n ? m.j : m.i], L = Math.hypot(o.x - j.x, o.y - j.y); return [(o.x - j.x) / L, (o.y - j.y) / L, L]; });
    dirs.forEach(([ex, ey, L]) => { const gg = Math.min(g, 0.35 * L); [-1, 1].forEach((sd) => pts.push([ex * gg - ey * w * sd, ey * gg + ex * w * sd])); });
    pts.push([0.35 * S.a, 0.35 * S.a], [-0.35 * S.a, 0.35 * S.a], [-0.35 * S.a, -0.35 * S.a], [0.35 * S.a, -0.35 * S.a]);
    const hull = convexHull(pts);
    out.push(P(EXT([rounded(hull.map((p) => [p[0], p[1], 0.01]), 3)], [j.x, j.y, -S.tg / 2], [0, 0, 1], [1, 0, 0], [0, 1, 0], S.tg, 1), 'plate', { role: 'conn', joint: n, color: 0x7d8b99 }));
    // two bolts on the gauge line of each member, through the gusset and both angles
    const bolts = [];
    dirs.forEach(([ex, ey, L]) => {
      const gg = Math.min(g, 0.35 * L), qg = 0.55 * S.a - S.qc, nx = -ey, ny = ex;
      [0.5, 0.85].forEach((f) => {
        const x = j.x + ex * gg * f + nx * qg, y = j.y + ey * gg * f + ny * qg, z = S.tg / 2 + S.t;
        bolts.push(...bolt([x, y, -z], [x, y, z], S.db, { washerHead: true }));
      });
    });
    out.push(P(bolts, 'bolt', { role: 'conn', joint: n, lines: false, color: 0x6d6f73 }));
  }
  if (j.hinge) out.push(...pinParts(j.x, j.y, S, n, 'hinge'));
  return out;
}
function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  p.forEach((q) => { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); });
  p.slice().reverse().forEach((q) => { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); });
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// A visible pin through two plates (internal hinge or member-end release).
function pinParts(x, y, S, n, role) {
  const zp = S.bf / 2 + 0.012, r = clamp(0.18 * S.d, 0.025, 0.09);
  const plate = circle(0, 0, 2.1 * r, 40);
  return [
    P([EXT([plate], [x, y, zp], [0, 0, 1], [1, 0, 0], [0, 1, 0], 0.014, 1), EXT([plate], [x, y, -zp - 0.014], [0, 0, 1], [1, 0, 0], [0, 1, 0], 0.014, 1)], 'plate', { role: 'conn', joint: n, color: 0x7d8b99, lines: false }),
    P([CY([x, y, -zp - 0.04], [x, y, zp + 0.04], r, 1, 32), CY([x, y, zp + 0.014], [x, y, zp + 0.03], 1.35 * r, 1, 6), CY([x, y, -zp - 0.03], [x, y, -zp - 0.014], 1.35 * r, 1, 6)], 'bolt', { role: role || 'hinge', joint: n, color: 0xc9ccd1, lines: false })
  ];
}
// Support at joint j in a local frame: n points from the support into the structure, t along the bearing surface.
export function supportParts(D, j, S) {
  const t = j.support, out = [];
  if (!t || t === 'free') return out;
  const n0 = D.joints.indexOf(j);
  let nv = [0, 1];
  if (t === 'rollerX') nv = [1, 0];
  if (t === 'inclined') { const a = (j.angle || 0) * DEG; nv = [-Math.sin(a), Math.cos(a)]; }
  const tv = [nv[1], -nv[0]];
  const at = (u, v) => [j.x + tv[0] * u + nv[0] * v, j.y + tv[1] * u + nv[1] * v];
  const zw = S.bf / 2 + 0.03;                 // the support is a little wider than the member
  const sup = (part, mat, extra) => out.push(P(part, mat, Object.assign({ role: 'support', piece: 'S', stress: false }, extra || {})));
  // a block in the (t, n) frame: from u0..u1, v0..v1, z0..z1
  const blk = (u0, u1, v0, v1, z0, z1) => { const o = at(u0, v0); return EXT([[[0, 0], [u1 - u0, 0], [u1 - u0, v1 - v0], [0, v1 - v0]]], [o[0], o[1], z0], [0, 0, 1], [tv[0], tv[1], 0], [nv[0], nv[1], 0], z1 - z0, 1); };
  if (t === 'fixed') {
    // the member is built into a concrete block (a wall at a beam end, a footing under a column)
    const m = D.members.find((q) => q.i === n0 || q.j === n0);
    let e = [0, 1];
    if (m) { const o = D.joints[m.i === n0 ? m.j : m.i], L = Math.hypot(o.x - j.x, o.y - j.y); e = [(o.x - j.x) / L, (o.y - j.y) / L]; }
    const ne = [-e[1], e[0]], h = Math.max(1.8 * S.d, 0.45), back = Math.max(1.6 * S.d, 0.4), emb = 0.6 * S.d;
    const o = [j.x - e[0] * back - ne[0] * h, j.y - e[1] * back - ne[1] * h];
    sup(EXT([[[0, 0], [back + emb, 0], [back + emb, 2 * h], [0, 2 * h]]], [o[0], o[1], -zw - 0.25], [0, 0, 1], [e[0], e[1], 0], [ne[0], ne[1], 0], 2 * (zw + 0.25), 1), 'concrete', { solid: true, color: 0xc9c3b6 });
    // a cap plate where the member enters
    const p0 = [j.x + e[0] * emb - ne[0] * 0.6 * h, j.y + e[1] * emb - ne[1] * 0.6 * h];
    sup(EXT([[[0, 0], [0.012, 0], [0.012, 1.2 * h], [0, 1.2 * h]]], [p0[0], p0[1], -zw - 0.06], [0, 0, 1], [e[0], e[1], 0], [ne[0], ne[1], 0], 2 * zw + 0.12, 1), 'plate', { color: 0x6b7680 });
    return out;
  }
  if (t === 'guidedX' || t === 'guidedY') {
    const along = t === 'guidedX' ? [1, 0] : [0, 1], w = 0.6 * S.d + 0.05, L = 1.6 * S.d + 0.2;
    const nn = [-along[1], along[0]];
    [-1, 1].forEach((sd) => { const o = [j.x - along[0] * L / 2 + nn[0] * sd * w, j.y - along[1] * L / 2 + nn[1] * sd * w]; sup(EXT([[[0, -0.02], [L, -0.02], [L, 0.02], [0, 0.02]]], [o[0], o[1], -zw], [0, 0, 1], [along[0], along[1], 0], [nn[0], nn[1], 0], 2 * zw, 1), 'plate', { color: 0x6b7680 }); });
    return out;
  }
  // pin / roller / inclined roller: clevis plates and pin, base plate, (rollers, sole plate), concrete pedestal
  const d2 = S.d / 2, r = clamp(0.18 * S.d, 0.025, 0.09), tp = 0.02, hc = d2 + 0.06;
  const zc = S.bf / 2 + 0.012;
  const clevis = rounded([[-2.2 * r, -hc, 0], [2.2 * r, -hc, 0], [2.2 * r, 0, 2.2 * r * 0.98], [-2.2 * r, 0, 2.2 * r * 0.98]], 10);
  [zc, -zc - tp].forEach((z0) => sup(EXT([clevis], [j.x, j.y, z0], [0, 0, 1], [tv[0], tv[1], 0], [nv[0], nv[1], 0], tp, 1), 'plate', { color: 0x6b7680, lines: false }));
  sup([CY([j.x, j.y, -zc - tp - 0.035], [j.x, j.y, zc + tp + 0.035], r, 1, 32), CY([j.x, j.y, zc + tp], [j.x, j.y, zc + tp + 0.02], 1.4 * r, 1, 6), CY([j.x, j.y, -zc - tp - 0.02], [j.x, j.y, -zc - tp], 1.4 * r, 1, 6)], 'bolt', { color: 0xc9ccd1, lines: false });
  const wB = Math.max(4.6 * r, 0.35 * S.d + 0.1), zB = zc + tp + 0.06;
  let v = -hc;
  sup(blk(-wB, wB, v - 0.025, v, -zB, zB), 'plate', { color: 0x59646e });              // bearing (base) plate
  v -= 0.025;
  const roller = t === 'rollerY' || t === 'rollerX' || t === 'inclined';
  if (roller) {
    const rr = 0.045;
    const rolls = [-0.6, 0, 0.6].map((f) => { const c = at(f * wB * 0.8, v - rr); return CY([c[0], c[1], -zB + 0.01], [c[0], c[1], zB - 0.01], rr, 1, 32); });
    sup(rolls, 'bolt', { color: 0xb8bcc2, lines: false });
    v -= 2 * rr;
    sup(blk(-wB * 1.15, wB * 1.15, v - 0.03, v, -zB - 0.02, zB + 0.02), 'plate', { color: 0x59646e });   // sole plate
    v -= 0.03;
  } else {
    // anchor bolts through the base plate
    const ab = [];
    [[-0.75, -0.75], [0.75, -0.75], [-0.75, 0.75], [0.75, 0.75]].forEach(([fu, fz]) => { const c = at(fu * wB, v); const c2 = at(fu * wB, v + 0.06); ab.push(CY([c[0], c[1], fz * zB], [c2[0], c2[1], fz * zB], 0.012, 1, 16), CY([c[0] + nv[0] * 0.025, c[1] + nv[1] * 0.025, fz * zB], [c[0] + nv[0] * 0.045, c[1] + nv[1] * 0.045, fz * zB], 0.022, 1, 6)); });
    sup(ab, 'bolt', { color: 0x6d6f73, lines: false });
  }
  const hp = Math.max(0.35, 0.8 * S.d);
  sup(blk(-wB * 1.5, wB * 1.5, v - hp, v, -zB - 0.12, zB + 0.12), 'concrete', { solid: true, color: 0xc9c3b6 });       // pedestal
  return out;
}

// ---- arrows (cone and shaft), sized by magnitude --------------------------------------------------------------
function arrowParts(tip, dir, len, color, extra) {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1, e = [dir[0] / l, dir[1] / l, dir[2] / l];
  const r = Math.max(0.012, len * 0.032), hl = Math.min(0.3 * len, 7 * r);
  const base = [tip[0] - e[0] * len, tip[1] - e[1] * len, tip[2] - e[2] * len], neck = [tip[0] - e[0] * hl, tip[1] - e[1] * hl, tip[2] - e[2] * hl];
  return P([CY(base, neck, r, 1, 20), CY(neck, tip, 2.7 * r, 1, 24, 0)], 'plate', Object.assign({ role: 'arrow', tip, color, stress: false, lines: false, shadow: false }, extra || {}));
}
// Loads and reactions as arrows with value labels: { parts, labels }.
function loadParts(D, S, span, opts = {}) {
  const parts = [], labels = [], Lb = Math.max(0.14 * span, 0.5), zl = 0;
  const items = (D.loadDraw || []).filter((l) => l.kind === 'point').map((l) => Math.abs(l.P)).concat(D.joints.flatMap((j) => [Math.abs(j.FX || 0), Math.abs(j.FY || 0)]));
  const Pmax = Math.max(1e-9, ...items);
  const lenOf = (P) => Lb * (0.45 + 0.55 * Math.min(1, Math.abs(P) / Pmax));
  const top = (y) => y + (D.beam || D.truss ? S.d / 2 : 0);
  (D.loadDraw || []).forEach((ld) => {
    if (ld.kind === 'point') {
      const a = ld.angle * DEG, e = [Math.cos(a), Math.sin(a), 0], L = lenOf(ld.P), off = S.d / 2 + 0.01;
      const tip = [ld.x - e[0] * off, ld.y - e[1] * off, zl];
      parts.push(arrowParts(tip, e, L, PURPLE, { piece: 'load', grow: true }));
      labels.push({ p: [tip[0] - e[0] * L, tip[1] - e[1] * L, zl], text: uq(Math.abs(ld.P), 'force'), kind: 'load' });
    } else if (ld.kind === 'dist') {
      const a = ld.angle * DEG, e = [Math.cos(a), Math.sin(a), 0], wmax = Math.max(Math.abs(ld.w1), Math.abs(ld.w2), 1e-12);
      const len = Math.hypot(ld.x2 - ld.x1, ld.y2 - ld.y1), n = clamp(Math.round(len / (span / 14)), 3, 16), off = S.d / 2 + 0.01, tails = [];
      for (let q = 0; q <= n; q++) {
        const t = q / n, w = ld.w1 + (ld.w2 - ld.w1) * t, sg = Math.sign(w) || 1, L = Lb * 0.75 * (0.3 + 0.7 * Math.abs(w) / wmax);
        const tip = [ld.x1 + (ld.x2 - ld.x1) * t - e[0] * sg * off, ld.y1 + (ld.y2 - ld.y1) * t - e[1] * sg * off, zl];
        if (Math.abs(w) > 1e-12) parts.push(arrowParts(tip, [e[0] * sg, e[1] * sg, 0], L * 0.999, 0x9b6bd0, { piece: 'load', grow: true }));
        tails.push([tip[0] - e[0] * sg * L, tip[1] - e[1] * sg * L, zl]);
      }
      // the top line through the tails
      const lines = []; for (let q = 0; q + 1 < tails.length; q++) lines.push(CY(tails[q], tails[q + 1], Math.max(0.008, Lb * 0.012), 1, 12));
      parts.push(P(lines, 'plate', { role: 'arrow', piece: 'load', color: 0x9b6bd0, stress: false, lines: false, shadow: false }));
      const mid = tails[Math.floor(tails.length / 2)];
      labels.push({ p: mid, text: (Math.abs(ld.w1 - ld.w2) < 1e-9 ? uq(Math.abs(ld.w1), 'lineload') : f4(Math.abs(ld.w1)) + ' to ' + uq(Math.abs(ld.w2), 'lineload')), kind: 'load' });
    } else if (ld.kind === 'couple') {
      const r = Math.max(S.d * 1.4, Lb * 0.35), pts = [];
      for (let q = 0; q <= 24; q++) { const t = (q / 24) * 1.5 * PI + 0.25 * PI; pts.push([ld.x + r * Math.cos(t), ld.y + r * Math.sin(t), zl]); }
      if (ld.C < 0) pts.reverse();
      const e = pts[pts.length - 1], f = pts[pts.length - 2];
      parts.push(P([TUBE(pts.slice(0, -2), Math.max(0.01, r * 0.04), 12)], 'plate', { role: 'arrow', piece: 'load', color: PURPLE, stress: false, lines: false }));
      parts.push(arrowParts(e, [e[0] - f[0], e[1] - f[1], 0], r * 0.45, PURPLE, { piece: 'load' }));
      labels.push({ p: [ld.x, ld.y + r, zl], text: uq(Math.abs(ld.C), 'moment'), kind: 'load' });
    }
  });
  D.joints.forEach((j) => {
    [['FX', [1, 0, 0]], ['FY', [0, 1, 0]]].forEach(([key, e0]) => {
      const F = j[key]; if (!F) return;
      const e = e0.map((x) => x * Math.sign(F)), L = lenOf(F), off = 0.6 * S.d + 0.02;
      const tip = [j.x - e[0] * off, j.y - e[1] * off, zl];
      parts.push(arrowParts(tip, e, L, PURPLE, { piece: 'load', grow: true, joint: D.joints.indexOf(j) }));
      labels.push({ p: [tip[0] - e[0] * L, tip[1] - e[1] * L, zl], text: uq(Math.abs(F), 'force'), kind: 'load' });
    });
  });
  // reactions in green under (or beside) the supports
  if (opts.reac !== false && D.reac) D.joints.forEach((j) => {
    const r = D.reac[j.id]; if (!r) return;
    const Lr = Lb * 0.8, drop = Math.max(0.35, 0.8 * S.d) + S.d / 2 + 0.25;
    if (r.Ry && Math.abs(r.Ry) > 1e-9) { const sg = Math.sign(r.Ry), tip = [j.x, j.y - drop - (sg < 0 ? Lr : 0), 0]; parts.push(arrowParts(sg > 0 ? tip : [j.x, j.y - drop - Lr, 0], [0, sg, 0], Lr, GREEN, { piece: 'S', role: 'reac', grow: true })); labels.push({ p: [j.x, j.y - drop - Lr, 0], text: uq(Math.abs(r.Ry), 'force') + ' ' + (sg > 0 ? '↑' : '↓'), kind: 'reac' }); }
    if (r.Rx && Math.abs(r.Rx) > 1e-9) { const sg = Math.sign(r.Rx), y = j.y - drop + 0.2, tip = [j.x - sg * (0.4 * S.d + 0.25), y, 0]; parts.push(arrowParts(tip, [sg, 0, 0], Lr * 0.8, GREEN, { piece: 'S', role: 'reac', grow: true })); labels.push({ p: [tip[0] - sg * Lr * 0.8, y, 0], text: uq(Math.abs(r.Rx), 'force') + ' ' + (sg > 0 ? '→' : '←'), kind: 'reac' }); }
    if (r.M && Math.abs(r.M) > 1e-9) labels.push({ p: [j.x, j.y + S.d, 0.3], text: 'M = ' + uq(Math.abs(r.M), 'moment') + ' ' + (r.M > 0 ? '↺' : '↻'), kind: 'reac' });
  });
  void top;
  return { parts, labels };
}

// ---- diagrams: translucent closed prisms in the plane of bending ---------------------------------------------
// Outlines (in (x, value × sc)) of the runs of one sign of a polyline [[x, value]]: { 1: [loops], -1: [loops] }.
function signLoops(pts, sc) {
  const runs = []; let cur = null;
  const push = (sg, x, v) => { if (!cur || cur.sg !== sg) { cur = { sg, p: [] }; runs.push(cur); } cur.p.push([x, v]); };
  for (let n = 0; n < pts.length; n++) {
    const [x, v] = pts[n], sg = v > 0 ? 1 : v < 0 ? -1 : 0;
    if (n > 0) { const [x0, v0] = pts[n - 1]; if (v0 * v < 0 && x - x0 > 1e-12) { const xz = x0 + (v0 / (v0 - v)) * (x - x0); push(Math.sign(v0), xz, 0); push(sg, xz, 0); } else if (v0 * v < 0) { push(Math.sign(v0), x, 0); push(sg, x, 0); } }
    if (sg) push(sg, x, v); else if (cur) push(cur.sg, x, 0);
  }
  const out = { 1: [], '-1': [] };
  runs.forEach((r) => {
    const p = r.p.filter((q, n) => n === 0 || Math.abs(q[0] - r.p[n - 1][0]) > 1e-12 || Math.abs(q[1] - r.p[n - 1][1]) > 1e-12);
    if (p.length < 2 || p[p.length - 1][0] - p[0][0] < 1e-9 || p.every((q) => Math.abs(q[1]) < 1e-12)) return;
    const loop = [[p[0][0], 0], [p[p.length - 1][0], 0]];
    for (let n = p.length - 1; n >= 0; n--) loop.push([p[n][0], p[n][1] * sc]);
    const lp = loop.filter((q, n) => { const r2 = loop[(n + loop.length - 1) % loop.length]; return Math.abs(q[0] - r2[0]) > 1e-9 || Math.abs(q[1] - r2[1]) > 1e-9; });
    if (lp.length >= 3) out[r.sg].push(lp);
  });
  return out;
}
// pts: [[x along the member, value]]; one closed prism per run of one sign (blue +, red −), thickness = flange width.
function diagramParts(D, k, pts, sc, thick, show, opts = {}) {
  const m = D.members[k], A = D.joints[m.i], c = (D.joints[m.j].x - A.x) / m.L, s = (D.joints[m.j].y - A.y) / m.L;
  const runs = []; let cur = null;
  const push = (sg, x, v) => { if (!cur || cur.sg !== sg) { cur = { sg, p: [] }; runs.push(cur); } cur.p.push([x, v]); };
  for (let n = 0; n < pts.length; n++) {
    const [x, v] = pts[n], sg = v > 0 ? 1 : v < 0 ? -1 : 0;
    if (n > 0) { const [x0, v0] = pts[n - 1]; if (v0 * v < 0 && x - x0 > 1e-12) { const xz = x0 + (v0 / (v0 - v)) * (x - x0); push(Math.sign(v0), xz, 0); push(sg, xz, 0); } }
    if (sg) push(sg, x, v); else if (cur) push(cur.sg, x, 0);
  }
  const geoms = { 1: [], '-1': [] };
  runs.forEach((r) => {
    const p = r.p.filter((q, n) => n === 0 || Math.abs(q[0] - r.p[n - 1][0]) > 1e-12 || Math.abs(q[1] - r.p[n - 1][1]) > 1e-12);
    if (p.length < 2 || p[p.length - 1][0] - p[0][0] < 1e-9 || p.every((q) => Math.abs(q[1]) < 1e-12)) return;
    const loop = [[p[0][0], 0], [p[p.length - 1][0], 0]];
    for (let n = p.length - 1; n >= 0; n--) loop.push([p[n][0], p[n][1] * sc]);
    const lp = loop.filter((q, n) => { const r2 = loop[(n + loop.length - 1) % loop.length]; return Math.abs(q[0] - r2[0]) > 1e-9 || Math.abs(q[1] - r2[1]) > 1e-9; });
    if (lp.length >= 3) geoms[r.sg].push(EXT([lp], [A.x, A.y, -thick / 2], [0, 0, 1], [c, s, 0], [-s, c, 0], thick, 1));
  });
  const out = [];
  [[1, opts.pos || BLUE], [-1, opts.neg || RED]].forEach(([sg, col]) => { if (geoms[sg].length) out.push(P(geoms[sg], 'plate', { role: 'diagram', member: k, show, color: col, opacity: 0.5, stress: false, shadow: false })); });
  return out;
}
// Peak labels of a diagram on member k (largest of each sign; the ends when they differ).
function diagramLabels(D, k, pts, sc, unit, show) {
  const m = D.members[k], A = D.joints[m.i], c = (D.joints[m.j].x - A.x) / m.L, s = (D.joints[m.j].y - A.y) / m.L, out = [];
  const put = ([x, v]) => out.push({ p: [A.x + c * x - s * v * sc, A.y + s * x + c * v * sc, 0], text: uq(v, unit === 'kN·m' ? 'moment' : 'force'), kind: v >= 0 ? 'pos' : 'neg', show });
  const mx = pts.reduce((a, q) => (q[1] > a[1] ? q : a), [0, 0]), mn = pts.reduce((a, q) => (q[1] < a[1] ? q : a), [0, 0]);
  const big = Math.max(Math.abs(mx[1]), Math.abs(mn[1]), 1e-12);
  if (D.members.length > 4) { put(Math.abs(mx[1]) >= Math.abs(mn[1]) ? mx : mn); return out; }   // many members: the largest value only
  if (mx[1] > 1e-6 * big) put(mx);
  if (mn[1] < -1e-6 * big) put(mn);
  [pts[0], pts[pts.length - 1]].forEach((q) => { if (Math.abs(q[1]) > 0.02 * big && !out.some((o) => Math.abs(o.text.split(' ')[0] - f4(q[1])) < 1e-9)) put(q); });
  return out;
}
// Axial force as a sleeve around the member: thicker for a larger force, red tension, blue compression.
function sleeveParts(D, k, N, Nmax, S, show) {
  const m = D.members[k], A = D.joints[m.i], c = (D.joints[m.j].x - A.x) / m.L, s = (D.joints[m.j].y - A.y) / m.L;
  if (Math.abs(N) < 1e-9 * Nmax) return [];
  const hw = m.type === 'truss' ? S.tg / 2 + S.a + 0.01 : S.bf / 2 + 0.01, hh = m.type === 'truss' ? S.a * 0.75 + 0.01 : S.d / 2 + 0.01;
  const g = 0.02 + 0.18 * S.d * Math.sqrt(Math.abs(N) / Nmax) + 0.6 * S.a * (Math.abs(N) / Nmax);
  const o = [[-hw - g, -hh - g], [hw + g, -hh - g], [hw + g, hh + g], [-hw - g, hh + g]], h = [[-hw, -hh], [-hw, hh], [hw, hh], [hw, -hh]];
  const L0 = Math.min(0.18 * m.L, 6 * S.a), len = m.L - 2 * L0;
  if (len <= 0) return [];
  return [P(EXT([o, h], [A.x + c * L0, A.y + s * L0, 0], [c, s, 0], [0, 0, 1], [-s, c, 0], len, 1), 'plate', { role: 'diagram', member: k, show, color: N > 0 ? RED : BLUE, opacity: 0.5, stress: false, shadow: false })];
}

// ---- where diagrams go: never on the members ------------------------------------------------------------------
// Beams (every member horizontal): below the beam, clear of the supports, on a datum line with drop lines at the
// joints. Frames and trusses: on a ghost copy of the member axes in a parallel plane behind the structure, with
// connectors at the joints. Returns { off: [dx, dy, dz], guides(show) -> parts }.
const movePart = (pt, d) => Object.assign({}, pt, { geoms: pt.geoms.map((g) => {
  const q = Object.assign({}, g), m3 = (v) => [v[0] + d[0], v[1] + d[1], v[2] + d[2]];
  if (g.o) q.o = m3(g.o);
  if (g.min) { q.min = m3(g.min); q.max = m3(g.max); }
  if (g.a) { q.a = m3(g.a); q.b = m3(g.b); }
  if (g.pts) q.pts = g.pts.map(m3);
  return q;
}) });
function placement(D, S, span, extent) {
  const beam = D.beam || D.members.every((m) => Math.abs(D.joints[m.i].y - D.joints[m.j].y) < 1e-9);
  const ys = D.joints.map((j) => j.y), xs = D.joints.map((j) => j.x);
  const gap = Math.max(0.1 * span, 0.6), r = Math.max(0.012, S.d * 0.05), guide = (geoms, show) => P(geoms, 'plate', { role: 'guide', show, color: 0x6f7882, opacity: 0.8, stress: false, shadow: false, lines: false });
  if (beam) {
    // lowest point of the supports (pedestals hang about 0.9 m below a W shape's axis), then the gap, then room
    // for the negative part of the diagram
    const low = Math.min(...ys) - (S.d / 2 + 0.2 + Math.max(0.35, 0.8 * S.d) + 0.1);
    const y0 = low - gap - (extent ? extent.neg : 0);
    return {
      off: [0, y0 - Math.min(...ys), 0], kind: 'below',
      guides: (show) => [guide([CY([Math.min(...xs), y0, 0], [Math.max(...xs), y0, 0], r, 1, 12)].concat(D.joints.filter((j) => j.support !== 'free' || j.hinge || D.joints.indexOf(j) === 0 || D.joints.indexOf(j) === D.joints.length - 1).map((j) => CY([j.x, low, 0], [j.x, y0, 0], r * 0.6, 1, 8))), show)]
    };
  }
  // frames and trusses: a ghost of the member axes below the supports (its top, with the diagram, clears them)
  const low = Math.min(...ys) - (S.d / 2 + 0.2 + Math.max(0.35, 0.8 * S.d) + 0.1);
  const top = Math.max(...ys) + (extent ? extent.all : 0);
  const dy = low - gap - top;
  return {
    off: [0, dy, 0], kind: 'below',
    guides: (show) => [guide(D.members.map((m) => { const a = D.joints[m.i], b = D.joints[m.j]; return CY([a.x, a.y + dy, 0], [b.x, b.y + dy, 0], r, 1, 12); })
      .concat(D.joints.filter((j) => j.support !== 'free').map((j) => CY([j.x, low, 0], [j.x, j.y + dy, 0], r * 0.6, 1, 8))), show)]
  };
}

// ---- shared helpers -----------------------------------------------------------------------------------------
function along(D, k, x, y) {
  const m = D.members[k], a = D.joints[m.i], b = D.joints[m.j];
  return clamp(((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / m.L, 0, m.L);
}
function stationValue(st, x, q) {
  if (!st || !st.length) return 0;
  if (x <= st[0][0]) return st[0][q];
  for (let n = 0; n + 1 < st.length; n++) { const a = st[n], b = st[n + 1]; if (x >= a[0] - 1e-12 && x <= b[0] + 1e-12) { const d = b[0] - a[0]; return d < 1e-12 ? a[q] : a[q] + ((b[q] - a[q]) * (x - a[0])) / d; } }
  return st[st.length - 1][q];
}
function shapeAt(sh, x) {
  if (!sh || !sh.x || !sh.x.length) return [0, 0];
  const X = sh.x;
  if (x <= X[0]) return [sh.dx[0], sh.dy[0]];
  for (let n = 0; n + 1 < X.length; n++) if (x <= X[n + 1] + 1e-12) { const d = X[n + 1] - X[n], t = d < 1e-12 ? 0 : (x - X[n]) / d; return [sh.dx[n] + (sh.dx[n + 1] - sh.dx[n]) * t, sh.dy[n] + (sh.dy[n + 1] - sh.dy[n]) * t]; }
  const l = X.length - 1; return [sh.dx[l], sh.dy[l]];
}
// Displacement of a member point with its section kept square to the bent axis: w(x) plus the section offset q
// (along the local normal) turned by the slope θ.
function bentDisp(D, k, x, y, wAt) {
  const m = D.members[k], A = D.joints[m.i], c = (D.joints[m.j].x - A.x) / m.L, s = (D.joints[m.j].y - A.y) / m.L;
  const t = along(D, k, x, y), q = -(x - A.x) * s + (y - A.y) * c;
  const w = wAt(k, t), h = Math.max(m.L / 400, 1e-4);
  const w1 = wAt(k, clamp(t - h, 0, m.L)), w2 = wAt(k, clamp(t + h, 0, m.L)), dt = clamp(t + h, 0, m.L) - clamp(t - h, 0, m.L);
  const vslope = dt > 0 ? ((-(w2[0] - w1[0]) * s + (w2[1] - w1[1]) * c) / dt) : 0, th = Math.atan(vslope);
  const sn = Math.sin(th), cs = Math.cos(th);
  return [w[0] + q * (-sn * c - (cs - 1) * s), w[1] + q * (-sn * s + (cs - 1) * c)];
}
function bounds(parts) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const add = (p, r) => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i] - r); hi[i] = Math.max(hi[i], p[i] + r); } };
  parts.filter((pt) => !pt.noFit).forEach((pt) => pt.geoms.forEach((g) => {
    if (g.type === 'box') { add(g.min, 0); add(g.max, 0); }
    else if (g.type === 'cyl') { add(g.a, g.r); add(g.b, g.r); }
    else if (g.type === 'tube') g.pts.forEach((p) => add(p, g.r));
    else g.loops[0].forEach(([p, q]) => [0, g.len].forEach((t) => add([0, 1, 2].map((i) => g.o[i] + t * g.ax[i] + p * g.u[i] + q * g.v[i]), 0)));
  }));
  return [lo, hi];
}
// A field that is zero in theory (M of a parabolic arch under a uniform load, bar forces from temperature alone in a
// determinate truss) comes out as rounding noise near 1e−13; stretched over the colour scale that noise would read as
// a real distribution. Such a field is snapped to zero on a fixed scale.
function snapZeroFields(model) {
  (model.stresses || []).forEach((st, k) => {
    if (Array.isArray(st.range)) return;
    let big = 0;
    model.parts.forEach((q) => {
      if (q.stress === false || q.show != null || q.stressHide) return;
      q.geoms.forEach((g) => {
        const pts = g.type === 'ext' ? Array.from({ length: 21 }, (_, n) => [0, 1, 2].map((i) => g.o[i] + ((g.len * n) / 20) * g.ax[i])) : g.type === 'cyl' ? [g.a, g.b] : g.min ? [g.min, g.max] : (g.pts || []);
        pts.forEach((pt) => { const v = st.f(pt[0], pt[1], pt[2], q, 1, null); if (v != null && isFinite(v)) big = Math.max(big, Math.abs(v)); });
      });
    });
    if (big < 1e-6) model.stresses[k] = Object.assign({}, st, { range: [st.signed ? -1 : 0, 1], note: (st.note ? st.note + ' ' : '') + 'Zero everywhere for this case.', f: (x, y, z, part, lam, s2) => (st.f(x, y, z, part, lam, s2) == null ? null : 0) });
  });
}
export function finishModel(model) {
  snapZeroFields(model);
  if (model.stresses && model.stresses.length) model.stress = model.stresses[0];
  else if (model.stress) model.stresses = [model.stress];
  model.bounds = bounds(model.parts);
  // the stress view hides the diagrams (parts with a show): fit the camera to the rest
  if (model.parts.some((pt) => pt.show != null)) model.stressBounds = bounds(model.parts.filter((pt) => pt.show == null));
  model.lamEnd = model.lamEnd || 1;
  model.fails = !!model.fails;
  model.failText = model.failText || '';
  return model;
}
// The structure: members, connections, supports.
function structureParts(D, S, colorOf) {
  const parts = [];
  D.members.forEach((m, k) => parts.push(...memberParts(D, m, k, S, colorOf ? { color: colorOf(k) } : null)));
  D.joints.forEach((j, n) => parts.push(...connectionParts(D, S, n)));
  D.members.forEach((m, k) => {
    if (m.type === 'truss') return;
    [[m.ri, m.i, m.j], [m.rj, m.j, m.i]].forEach(([rel, a, b]) => {
      if (!rel || D.joints[a].hinge) return;
      const A = D.joints[a], B = D.joints[b], L = Math.hypot(B.x - A.x, B.y - A.y), t = Math.min(0.45, (1.2 * S.d) / L);
      parts.push(...pinParts(A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t, S, null, 'hinge').map((p) => Object.assign(p, { member: k, joint: null })));
    });
  });
  D.joints.forEach((j) => parts.push(...supportParts(D, j, S)));
  return parts;
}
const spanOf = (D) => { const xs = D.joints.map((j) => j.x), ys = D.joints.map((j) => j.y); return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-3); };
const ramp = (t) => clamp(t / 0.6, 0, 1);
// a stress field whose loads rise in Play: the value times the load ramp (full value outside Play)
const rampF = (st) => Object.assign({}, st, { f: (x, y, z, part, lam, s) => { const v = st.f(x, y, z, part, lam); return v == null ? null : v * (s ? ramp(s.t || 0) : 1); } });
const sectionNote = (D, S) => (D.members.some((m) => m.type !== 'truss') ? S.wName : '') + (D.members.some((m) => m.type !== 'truss') && D.members.some((m) => m.type === 'truss') ? '; ' : '') + (D.members.some((m) => m.type === 'truss') ? S.lName + ' on gusset plates' : '');
// growing arrows and loads: scale toward the tip
const grow = (part, x, y, z, g) => (part.grow && part.tip ? [(part.tip[0] - x) * (1 - g), (part.tip[1] - y) * (1 - g), (part.tip[2] - z) * (1 - g)] : [0, 0, 0]);
// a displacement function from a normalized shape (D.shape) with amplitude amp
function shapeDispFn(D, shape, amp) {
  const wAt = (k, t) => { const d = shapeAt(shape[k], t); return [d[0] * amp, d[1] * amp]; };
  const jointW = (n) => { const k = D.members.findIndex((m) => m.i === n || m.j === n); if (k < 0 || !shape[k]) return [0, 0]; return wAt(k, D.members[k].i === n ? 0 : D.members[k].L); };
  return (x, y, z, part, g) => {
    if (part.role === 'support' || part.piece === 'S') return [0, 0, 0];
    if (part.role === 'member' && shape[part.member]) { const d = bentDisp(D, part.member, x, y, wAt); return [d[0] * g, d[1] * g, 0]; }
    if (part.role === 'diagram' || part.role === 'guide') return [0, 0, 0];
    if (part.joint != null) { const d = jointW(part.joint); return [d[0] * g, d[1] * g, 0]; }
    if (part.member != null && shape[part.member]) { const d = wAt(part.member, along(D, part.member, x, y)); return [d[0] * g, d[1] * g, 0]; }
    if (part.piece === 'load') {
      let best = -1, bd = Infinity;
      D.members.forEach((m, k) => { const a = D.joints[m.i], t = along(D, k, x, y), px = a.x + ((D.joints[m.j].x - a.x) / m.L) * t, py = a.y + ((D.joints[m.j].y - a.y) / m.L) * t, dd = Math.hypot(px - x, py - y); if (dd < bd) { bd = dd; best = k; } });
      if (best < 0 || !shape[best]) return [0, 0, 0];
      const d = wAt(best, along(D, best, x, y)); return [d[0] * g, d[1] * g, 0];
    }
    return [0, 0, 0];
  };
}

// ---- module 1: determinacy. 3D shows the structure; an unstable one moves along its mechanism in Play.
export function determinacyModel(inp, R, mode, ctx) {
  FQ = (ctx && ctx.fq) || null;
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.members.length) return null;
  const S = sections(D), parts = structureParts(D, S), span = spanOf(D);
  const U = D.mechanism || null, amp = 0.1 * span;
  // rigid parts of a mechanism: joints move along the null vector, members follow (turning about the hinges)
  const jointU = (n) => (U ? [U[3 * n], U[3 * n + 1]] : [0, 0]);
  const memW = (k, t) => { const m = D.members[k], a = jointU(m.i), b = jointU(m.j), f = t / m.L; return [(a[0] + (b[0] - a[0]) * f) * amp, (a[1] + (b[1] - a[1]) * f) * amp]; };
  return finishModel({
    parts, hasRebar: false, cracks: [], loads: [], view: D.beam ? [0.4, 0.35, 1.4] : [0.55, 0.45, 1.3], ground: true,
    noAnim: !U, motion: 'cycle',
    labels: D.joints.map((j) => ({ p: [j.x, j.y + S.d * 0.9 + 0.1, 0], text: j.id, kind: 'name' })),
    stresses: U ? [{ label: 'Mechanism movement (relative)', name: 'Mechanism movement', q: 'ratio', signed: false, note: 'How far each part moves in the mechanism (no forces: the structure cannot carry load).',
        f: (x, y, z, part) => (part.role === 'member' ? Math.hypot(...memW(part.member, along(D, part.member, x, y))) / amp : null) }]
      : D.needed ? [{ label: 'Needed for stability (1) or redundant (0)', name: 'Needed for stability', q: 'ratio', signed: false, note: 'Red: removing the member makes the structure unstable; blue: a redundant member (removing it leaves a stable structure).',
        f: (x, y, z, part) => (part.role === 'member' ? (D.needed[part.member] ? 1 : 0) : null) }] : [],
    hud: () => ['Mechanism: the structure moves without resistance (rigid parts turning about the hinges)'],
    disp(x, y, z, part, s) {
      if (!U || part.piece === 'S' || part.role === 'support') return [0, 0, 0];
      const g = Math.sin(2 * PI * (s.t || 0));
      if (part.role === 'member') { const d = bentDisp(D, part.member, x, y, memW); return [d[0] * g, d[1] * g, 0]; }
      if (part.joint != null) { const u = jointU(part.joint); return [u[0] * amp * g, u[1] * amp * g, 0]; }
      if (part.member != null) { const d = memW(part.member, along(D, part.member, x, y)); return [d[0] * g, d[1] * g, 0]; }
      return [0, 0, 0];
    },
    ampText: U ? 'A possible movement of the unstable structure (exaggerated): no member or support resists it.' : '',
    note: (D.det ? (D.det.status === 'unstable' ? 'Unstable: press Play to see a possible movement. ' : D.det.status === 'determinate' ? 'Stable and statically determinate. ' : 'Stable, indeterminate to degree ' + D.det.degree + '. ') : '') + 'Sections (illustrative): ' + sectionNote(D, S) + ', AISC dimensions.'
  });
}

// ---- module 2: reactions, shear and moment ----------------------------------------------------------------
export function shearMomentModel(inp, R, mode, ctx) {
  FQ = (ctx && ctx.fq) || null;
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.members.length || !D.solved || !D.mem) return null;
  const S = sections(D), span = spanOf(D), parts = structureParts(D, S), labels = [];
  const QS = [[3, 'M', 'Bending moment', 'kN·m', ' (+ sagging)'], [2, 'V', 'Shear', 'kN', ' (sign as in the diagrams)'], [1, 'N', 'Axial force', 'kN', ' (+ tension, − compression)']];
  const has = (q) => D.mem.some((m) => m.st.some((r) => Math.abs(r[q]) > 1e-9));
  QS.forEach(([q, id, , unit]) => {
    if (!has(q)) return;
    const big = Math.max(1e-12, ...D.mem.flatMap((m) => m.st.map((r) => Math.abs(r[q])))), sc = (0.16 * span) / big;
    const neg = Math.max(0, ...D.mem.flatMap((m) => m.st.map((r) => -r[q]))) * sc;
    const pl = placement(D, S, span, { neg: q === 1 ? 0 : neg, all: q === 1 ? 0.3 : 0.16 * span }), at = parts.length, at2 = labels.length;
    parts.push(...pl.guides(id));
    D.mem.forEach((m, k) => {
      if (q === 1 && D.members[k].type === 'truss') { parts.push(...sleeveParts(D, k, m.st[0][1], big, S, id)); return; }
      const pts = m.st.map((r) => [r[0], r[q]]);
      if (q === 1) { const N = m.st.reduce((a, r) => (Math.abs(r[1]) > Math.abs(a) ? r[1] : a), 0); parts.push(...sleeveParts(D, k, N, big, S, id)); labels.push(...diagramLabels(D, k, [[m.L / 2, N]], 0, unit, id).map((l) => Object.assign(l, { p: [l.p[0], l.p[1] + S.d, 0] }))); return; }
      parts.push(...diagramParts(D, k, pts, sc, S.bf, id));
      labels.push(...diagramLabels(D, k, pts, sc, unit, id));
    });
    // move this quantity's diagrams (not the guides) to their place away from the members
    for (let n = at; n < parts.length; n++) if (parts[n].role === 'diagram') parts[n] = movePart(parts[n], pl.off);
    for (let n = at2; n < labels.length; n++) labels[n].p = labels[n].p.map((v, i) => v + pl.off[i]);
  });
  const amp = 0.08 * span;
  const L = loadParts(D, S, span);
  parts.push(...L.parts);
  const shows = [{ id: 'none', label: 'none' }].concat(QS.filter(([q]) => has(q)).map(([, id, name]) => ({ id, label: id + ' (' + name.toLowerCase() + ')' })));
  const disp = D.shape ? shapeDispFn(D, D.shape, amp) : () => [0, 0, 0];
  return finishModel({
    parts, hasRebar: false, cracks: [], loads: [],
    labels: L.labels.concat(labels).map((l) => Object.assign(l, { hideInPlay: true })),
    view: D.beam ? [0.4, 0.35, 1.4] : [0.55, 0.45, 1.3], ground: true, shows, showDefault: 'M', motion: 'cycle',
    stresses: QS.filter(([q]) => has(q)).map(([q, id, name, unit, note]) => rampF({
      label: name, name: name + ' ' + id, q: q === 3 ? 'moment' : 'force', signed: true, signNote: note, note: 'Members coloured by ' + name.toLowerCase() + ' (a force map: this group has no cross-section).',
      f: (x, y, z, part) => (part.role === 'member' ? stationValue(D.mem[part.member].st, along(D, part.member, x, y), q) : null)
    })),
    hud: (s) => ['Loads: ' + Math.round(ramp(s.t || 0) * 100) + '%', 'Qualitative deflected shape (EI constant), not to scale'],
    disp: (x, y, z, part, s) => { const g = ramp(s.t || 0); const a = grow(part, x, y, z, Math.max(g, 0.04)), b = part.piece === 'load' && part.role === 'arrow' ? [0, 0, 0] : disp(x, y, z, part, g); return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; },
    ampText: 'The shape is qualitative: drawn to a fixed size, not to scale.',
    note: (D.beam || D.members.every((m) => Math.abs(D.joints[m.i].y - D.joints[m.j].y) < 1e-9) ? 'Diagrams below the beam on a datum line' : 'Diagrams below the structure on a ghost of its axes') + ' (blue +, red −). Sections (illustrative): ' + sectionNote(D, S) + ', AISC dimensions.'
  });
}

// ---- module 3: trusses ------------------------------------------------------------------------------------
export function trussModel(inp, R, mode, ctx) {
  FQ = (ctx && ctx.fq) || null;
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.members.length) return null;
  const S = sections(D), span = spanOf(D), solved = !!(D.solved && D.N);
  const big = solved ? Math.max(1e-12, ...D.N.map(Math.abs)) : 1;
  const mix = (a, b, t) => { const c = (x, sh) => (x >> sh) & 255, r = (sh) => Math.round(c(a, sh) + (c(b, sh) - c(a, sh)) * t); return (r(16) << 16) | (r(8) << 8) | r(0); };
  const colorOf = (k) => { if (!solved) return 0x8d99a6; const t = Math.abs(D.N[k]) / big; return t <= 1e-9 ? 0x8d99a6 : mix(0x8d99a6, D.N[k] > 0 ? RED : BLUE, 0.3 + 0.7 * t); };
  const parts = structureParts(D, S, colorOf), labels = [];
  const plT = placement(D, S, span);
  if (solved) parts.push(...plT.guides('N'));
  if (solved) D.members.forEach((m, k) => {
    parts.push(...sleeveParts(D, k, D.N[k], big, S, 'N').map((pt) => movePart(pt, plT.off)));
    const a = D.joints[m.i], b = D.joints[m.j];
    labels.push({ p: [(a.x + b.x) / 2 + plT.off[0], (a.y + b.y) / 2 + 0.6 * S.a + plT.off[1], plT.off[2]], text: m.id + ' ' + (Math.abs(D.N[k]) < 1e-9 * big ? '0' : f4(Math.abs(D.N[k])) + (D.N[k] > 0 ? ' T' : ' C')), kind: D.N[k] > 0 ? 'neg' : 'pos', show: 'N' });
  });
  const L = loadParts(D, S, span, { reac: solved });
  parts.push(...L.parts);
  const amp = 0.05 * span, disp = D.shape ? shapeDispFn(D, D.shape, amp) : () => [0, 0, 0];
  return finishModel({
    parts, hasRebar: false, cracks: [], loads: [], labels: L.labels.concat(labels).map((l) => Object.assign(l, { hideInPlay: true })),
    view: [0.45, 0.4, 1.35], ground: true, motion: 'cycle', noAnim: !solved,
    shows: solved ? [{ id: 'none', label: 'none' }, { id: 'N', label: 'N (member force)' }] : null, showDefault: 'N',
    stresses: solved ? [rampF({ label: 'Member force', name: 'Member force N', q: 'force', signed: true, note: 'Bars coloured by their force (a force map: this group has no cross-section).', f: (x, y, z, part) => (part.role === 'member' ? D.N[part.member] : null) })] : [],
    hud: (s) => ['Loads: ' + Math.round(ramp(s.t || 0) * 100) + '%', 'Red: tension, blue: compression (deeper colour, larger force)'],
    disp: (x, y, z, part, s) => { const g = ramp(s.t || 0); const a = grow(part, x, y, z, Math.max(g, 0.04)), b = part.piece === 'load' && part.role === 'arrow' ? [0, 0, 0] : disp(x, y, z, part, g); return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; },
    ampText: 'Joint movements by the elastic solve with EA constant, drawn to a fixed size (not to scale).',
    note: solved ? 'Below the truss: sleeves on a ghost of its axes show the member forces (red tension, blue compression). Bars: ' + S.lName + ' on gusset plates, AISC dimensions.' : 'Bars: ' + S.lName + '.'
  });
}

// ---- module 5: deflections ------------------------------------------------------------------------------------
export function deflectionModel(inp, R, mode, ctx) {
  FQ = (ctx && ctx.fq) || null;
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.members.length || !D.solved) return null;
  const S = sections(D), span = spanOf(D), parts = structureParts(D, S), labels = [];
  const amp = 0.06 * span;
  const hasM = D.mem && D.mem.some((m) => m.st.some((r) => Math.abs(r[3]) > 1e-9));
  if (hasM) {
    const big = Math.max(1e-12, ...D.mem.flatMap((m) => m.st.map((r) => Math.abs(r[3])))), sc = (0.16 * span) / big;
    const neg = Math.max(0, ...D.mem.flatMap((m) => m.st.map((r) => -r[3]))) * sc, pl = placement(D, S, span, { neg, all: 0.16 * span });
    parts.push(...pl.guides('M'));
    D.mem.forEach((m, k) => { if (D.members[k].type === 'truss') return; const pts = m.st.map((r) => [r[0], r[3]]); parts.push(...diagramParts(D, k, pts, sc, S.bf, 'M').map((pt) => movePart(pt, pl.off))); labels.push(...diagramLabels(D, k, pts, sc, 'kN·m', 'M').map((l) => Object.assign(l, { p: l.p.map((v, i) => v + pl.off[i]) }))); });
  }
  if (D.N && D.members.some((m) => m.type === 'truss')) { const big = Math.max(1e-12, ...D.N.map(Math.abs)), pl = placement(D, S, span); parts.push(...pl.guides('N')); D.members.forEach((m, k) => { if (m.type === 'truss') parts.push(...sleeveParts(D, k, D.N[k], big, S, 'N').map((pt) => movePart(pt, pl.off))); }); }
  // the deflected shape: a slim tube along the curve, and the members bent in Play
  if (D.shape) D.members.forEach((m, k) => {
    const sh = D.shape[k]; if (!sh) return;
    const A = D.joints[m.i], c = (D.joints[m.j].x - A.x) / m.L, s = (D.joints[m.j].y - A.y) / m.L, z = (m.type === 'truss' ? S.tg / 2 + S.a : S.bf / 2) + 0.06;
    parts.push(P(TUBE(sh.x.map((x, n) => [A.x + c * x + sh.dx[n] * amp, A.y + s * x + sh.dy[n] * amp, z]), Math.max(0.01, S.d * 0.06), 16), 'plate', { role: 'curve', show: 'defl', color: 0x2c6fb7, stress: false, shadow: false, lines: false }));
  });
  const fmtv = (x, comp) => (D.sym ? f4(x) + '/' + D.sym : comp === 'rot' ? uq(x, 'rotation') : uq(x * 1000, 'disp'));
  (D.P || []).forEach((p) => { const j = D.joints[p.joint]; labels.push({ p: [j.x + p.d.dx * amp / Math.max(1e-30, D.big || 1), j.y + p.d.dy * amp / Math.max(1e-30, D.big || 1) - 0.9 * S.d, S.bf], text: p.label + ': Δy ' + fmtv(p.d.dy, 'dy'), kind: 'name', show: 'defl' }); });
  const L = loadParts(D, S, span);
  parts.push(...L.parts);
  const shows = [{ id: 'none', label: 'none' }, { id: 'defl', label: 'deflection' }].concat(hasM ? [{ id: 'M', label: 'M (bending moment)' }] : [], D.truss ? [{ id: 'N', label: 'N (member force)' }] : []);
  const disp = D.shape ? shapeDispFn(D, D.shape, amp) : () => [0, 0, 0];
  const factor = !D.sym && D.big > 0 ? Math.round(amp / D.big) : null;
  return finishModel({
    parts, hasRebar: false, cracks: [], loads: [], labels: L.labels.concat(labels).map((l) => Object.assign(l, { hideInPlay: l.show !== 'defl' })),
    view: D.beam ? [0.4, 0.35, 1.4] : [0.5, 0.42, 1.3], ground: true, shows, showDefault: 'defl', motion: 'cycle',
    stresses: hasM ? [rampF({ label: 'Bending moment', name: 'Bending moment M', q: 'moment', signed: true, signNote: ' (+ sagging)', f: (x, y, z, part) => (part.role === 'member' ? stationValue(D.mem[part.member].st, along(D, part.member, x, y), 3) : null) })]
      : D.truss && D.N ? [rampF({ label: 'Member force', name: 'Member force N', q: 'force', signed: true, f: (x, y, z, part) => (part.role === 'member' ? D.N[part.member] : null) })] : [],
    hud: (s) => { const g = ramp(s.t || 0); return (D.P || []).map((p) => p.label + ': ' + (D.beam ? '' : 'Δx ' + fmtv(p.d.dx * g, 'dx') + ', ') + 'Δy ' + fmtv(p.d.dy * g, 'dy') + (D.truss || D.joints[p.joint].hinge ? '' : ', θ ' + fmtv(p.d.rot * g, 'rot'))); },
    disp: (x, y, z, part, s) => { const g = ramp(s.t || 0); if (part.role === 'curve') return [0, 0, 0]; const a = grow(part, x, y, z, Math.max(g, 0.04)), b = part.piece === 'load' && part.role === 'arrow' ? [0, 0, 0] : disp(x, y, z, part, g); return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; },
    ampText: factor ? 'Deflections exaggerated ×' + factor + '.' : 'Answers in 1/' + (D.sym || 'EI') + ': the shape is drawn to a fixed size.',
    note: 'Show picks the view: deflection, the elastic curve' + (factor ? ' (×' + factor + ')' : '') + (hasM ? '; M, the bending moment on the members' : '') + (D.truss && D.N ? '; N, the member forces' : '') + '. Press Play to see the structure deflect. Sections (illustrative): ' + sectionNote(D, S) + '.'
  });
}

// ---- module 6: influence lines and moving loads ------------------------------------------------------------
// A bridge: the analysed girder (or truss) on both sides of a deck (slab, wearing surface, curbs and barriers;
// floor beams and stringers for a floor system or a through truss). A truck (7.4) drives along +x and leaves; its
// wheels roll; the influence line of the first function stands as a translucent prism on the far girder with a
// marker under each axle; the HUD counts the response and its running maximum.
const shiftPart = (pt, dz) => Object.assign({}, pt, { geoms: pt.geoms.map((g) => {
  const q = Object.assign({}, g);
  if (g.o) q.o = [g.o[0], g.o[1], g.o[2] + dz];
  if (g.min) { q.min = [g.min[0], g.min[1], g.min[2] + dz]; q.max = [g.max[0], g.max[1], g.max[2] + dz]; }
  if (g.a) { q.a = [g.a[0], g.a[1], g.a[2] + dz]; q.b = [g.b[0], g.b[1], g.b[2] + dz]; }
  if (g.pts) q.pts = g.pts.map((p) => [p[0], p[1], p[2] + dz]);
  return q;
}), tip: pt.tip ? [pt.tip[0], pt.tip[1], pt.tip[2] + dz] : undefined });

// One wheel (tyre with tread and shoulders, steel rim with dish, hub and lug nuts) on an axle at (x, y), from z0 to z1.
function wheelGeoms(x, y, z0, z1, R, outward) {
  const tyre = [], rim = [], nuts = [];
  const w = z1 - z0, Rr = 0.57 * R;
  // tread: an outline with grooves, extruded across the tyre width (shoulders slightly smaller)
  const tread = []; const N = 64; for (let i = 0; i < N; i++) { const a = (2 * PI * i) / N, rr = i % 2 ? R - 0.012 : R; tread.push([rr * Math.cos(a), rr * Math.sin(a)]); }
  const bore = circle(0, 0, Rr, 48).reverse();
  tyre.push(EXT([tread, bore], [x, y, z0 + 0.12 * w], [0, 0, 1], [1, 0, 0], [0, 1, 0], 0.76 * w, 1));
  [[z0, 0.12 * w], [z0 + 0.88 * w, 0.12 * w]].forEach(([zs, ws]) => tyre.push(EXT([circle(0, 0, R - 0.03, 48), circle(0, 0, Rr, 48).reverse()], [x, y, zs], [0, 0, 1], [1, 0, 0], [0, 1, 0], ws, 1)));
  // rim, dish, hub and ten lug nuts on the outer face
  rim.push(EXT([circle(0, 0, Rr + 0.004, 48), circle(0, 0, Rr - 0.025, 48).reverse()], [x, y, z0 + 0.02 * w], [0, 0, 1], [1, 0, 0], [0, 1, 0], 0.96 * w, 1));
  const zf = outward > 0 ? z1 - 0.06 * w : z0 + 0.06 * w, zo = outward > 0 ? z1 : z0;
  rim.push(CY([x, y, zf], [x, y, zf + outward * 0.012], Rr - 0.02, 1, 48));
  rim.push(CY([x, y, zf], [x, y, zo + outward * 0.03], 0.11 * R / 0.5, 1, 32, 0.08 * R / 0.5));
  for (let i = 0; i < 10; i++) { const a = (2 * PI * i) / 10, r = 0.142 * R / 0.5; nuts.push(CY([x + r * Math.cos(a), y + r * Math.sin(a), zf + outward * 0.012], [x + r * Math.cos(a), y + r * Math.sin(a), zf + outward * 0.032], 0.0165, 1, 6)); }
  return { tyre, rim, nuts };
}
// The truck: axles [{ P, off }] behind the front axle at xF; deck level yD. Built facing +x.
function truckParts(T, xF, yD) {
  const out = [], labels = [];
  const add = (geoms, mat, color, extra) => out.push(P(geoms, mat, Object.assign({ role: 'vehicle', piece: 'veh', color, stress: false, lines: false }, extra || {})));
  const ax = T.axles.map((a) => xF - a.off), n = ax.length, len = T.len;
  const R = 0.52, tw = 0.28, track = 1.85, Wt = 2.5, yA = yD + R;
  const maxP = Math.max(...T.axles.map((a) => a.P));
  const dual = T.axles.map((a, i) => i > 0 && (T.kind === 'flatbed' || a.P >= 0.6 * maxP || a.P > 100));
  // vehicle type
  const gaps = ax.slice(1).map((x, i) => ax[i] - x);
  const tandemRear = n >= 3 && gaps[n - 2] <= 1.6;
  const semi = T.kind === 'flatbed' || (n >= 3 && !(n <= 4 && tandemRear));
  const tractorAxles = semi ? (n >= 3 && gaps[1] <= 1.6 ? 3 : Math.min(2, n)) : n;
  const PAINT = 0xc0392b, PAINT2 = 0x2c3e50, CHROME = 0xd8dde2, BLACK = 0x1c1d20, GLASS = 0x1b2a38;
  // wheels and axles (each wheel its own part so it can roll)
  ax.forEach((x, i) => {
    [-1, 1].forEach((sd) => {
      const zOut = sd * (track / 2 + (dual[i] ? 0.33 : 0.15)), zIn = zOut - sd * tw;
      const set = [[Math.min(zIn, zOut), Math.max(zIn, zOut)]];
      if (dual[i]) { const z2 = zIn - sd * 0.05, z3 = z2 - sd * tw; set.push([Math.min(z2, z3), Math.max(z2, z3)]); }
      set.forEach(([a, b], q) => {
        const g = wheelGeoms(x, yA, a, b, R, q === 0 ? sd : -sd);
        const wheel = { wheel: [x, yA], R };
        add(g.tyre, 'concrete', BLACK, Object.assign({ roughness: 0.9 }, wheel));
        add(g.rim, 'steel', 0xc7ccd2, wheel);
        add(g.nuts, 'bolt', 0x9aa0a6, wheel);
      });
    });
    add([CY([x, yA, -track / 2 - 0.1], [x, yA, track / 2 + 0.1], 0.055, 1, 24)], 'steel', 0x3a3d42);
    if (i > 0) add([CY([x, yA, -0.18], [x, yA, 0.18], 0.17, 1, 32), CY([x - 0.22, yA, 0], [x, yA, 0], 0.08, 1, 24)], 'steel', 0x3a3d42);   // differential
    // leaf springs (three leaves) under each frame rail
    [-1, 1].forEach((sd) => { for (let l = 0; l < 3; l++) { const hl = 0.6 - 0.15 * l; add([BX(x - hl, x + hl, yA + 0.07 + l * 0.022, yA + 0.088 + l * 0.022, sd * 0.47 - 0.04, sd * 0.47 + 0.04)], 'steel', 0x2e3135); } });
    labels.push({ p: [x, yD + 4.4, 0], text: uq(T.axles[i].P, 'force'), kind: 'load', moving: true, axle: i });
  });
  // frame rails (channels) and cross members
  const front = xF + 1.35, rear = ax[n - 1] - 1.2;
  const yR = yA + 0.16;
  const rail = steelSection('C', { d: 254, bf: 69.6, tw: 9.6, tf: 11.1 }), rl = rail.loops[0].map(([p, q2]) => [p, q2 - rail.d / 2]);
  const r0 = semi ? ax[tractorAxles - 1] - 1.0 : rear;
  // channels with their flanges turned inward, one under each side of the cab and body
  [-1, 1].forEach((sd) => add([EXT([sd > 0 ? rl.map(([p, q2]) => [-p, q2]).reverse() : rl], [r0, yR, sd * 0.47], [1, 0, 0], [0, 0, 1], [0, 1, 0], front - r0, 1)], 'steel', 0x2a2d31));
  for (let xc = front - 0.4; xc > r0 + 0.2; xc -= 1.3) add([BX(xc - 0.04, xc + 0.04, yR - 0.08, yR + 0.08, -0.47, 0.47)], 'steel', 0x2a2d31);
  // fuel tank on the left side, steps
  add([CY([xF - 1.6, yR + 0.05, 0.95], [xF - 0.4, yR + 0.05, 0.95], 0.28, 1, 40)], 'steel', CHROME, { metalness: 0.8, roughness: 0.25 });
  // cab (cab-over for rigid trucks, conventional with a hood for a tractor)
  const yC = yR + 0.3, cabW = Wt / 2;
  if (semi) {
    const xb = xF - 1.9;                     // back of cab
    const prof = rounded([[xb, yC, 0], [xF + 0.45, yC, 0], [xF + 0.45, yC + 0.95, 0.12], [xF + 1.45, yC + 1.05, 0.15], [xF + 1.55, yC + 0.45, 0.08], [xF + 1.55, yC, 0],
      [xF + 1.7, yC, 0], [xF + 1.7, yC - 0.15, 0], [xb, yC - 0.15, 0]].map(([p, q, r]) => [p, q, r]), 6);
    void prof;
    // hood (rounded box) and cab body with a sloped windshield
    add([EXT([rounded([[xF + 0.3, 0, 0], [xF + 1.6, 0, 0], [xF + 1.6, 1.0, 0.18], [xF + 0.3, 1.1, 0.05]], 8).map(([p, q]) => [p, q])], [0, yC, -1.0], [0, 0, 1], [1, 0, 0], [0, 1, 0], 2.0, 1)], 'plate', PAINT, { roughness: 0.3, metalness: 0.4 });
    add([EXT([rounded([[xb, 0, 0], [xF + 0.32, 0, 0], [xF + 0.32, 1.15, 0.05], [xF - 0.05, 2.25, 0.12], [xb, 2.3, 0.15]], 8)], [0, yC, -cabW], [0, 0, 1], [1, 0, 0], [0, 1, 0], 2 * cabW, 1)], 'plate', PAINT, { roughness: 0.3, metalness: 0.4 });
    add([EXT([[[xF + 0.33, 1.18], [xF - 0.03, 2.2], [xF - 0.01, 2.2], [xF + 0.35, 1.18]]], [0, yC, -cabW + 0.12], [0, 0, 1], [1, 0, 0], [0, 1, 0], 2 * cabW - 0.24, 1)], 'plate', GLASS, { opacity: 0.6, metalness: 0.1, roughness: 0.05 });
    // grille with slats, headlights, bumper
    for (let i = 0; i < 7; i++) add([BX(xF + 1.6, xF + 1.63, yC + 0.25 + i * 0.09, yC + 0.29 + i * 0.09, -0.55, 0.55)], 'steel', CHROME, { metalness: 0.85, roughness: 0.2 });
    [-1, 1].forEach((sd) => add([BX(xF + 1.58, xF + 1.64, yC + 0.55, yC + 0.72, sd * 0.85 - 0.16, sd * 0.85 + 0.16)], 'plate', 0xfff6d0, { emissive: 0xfff0b0, emissiveIntensity: 0.9 }));
    add([BX(xF + 1.6, xF + 1.78, yC - 0.2, yC + 0.12, -1.2, 1.2)], 'steel', CHROME, { metalness: 0.85, roughness: 0.25 });
    cabDetails(add, xb, xF + 0.3, yC, cabW, GLASS, CHROME, BLACK);
    // fifth wheel and the semi-trailer
    const xT = ax[tractorAxles - 1];
    add([CY([xT, yR + 0.3, -0.5], [xT, yR + 0.36, 0.5], 0.45, 1, 40)], 'steel', 0x26282c);
    const tFront = xb - 0.4, tRear = ax[n - 1] - 1.3, yT = yA + R + 0.55;
    if (T.kind === 'flatbed') {
      add([BX(tRear, tFront, yT, yT + 0.2, -cabW, cabW)], 'plate', 0x6b4a2b, { roughness: 0.8, metalness: 0.1 });
      const nc = Math.max(1, Math.round((tFront - tRear - 0.3) / 1.25));
      for (let q = 0; q < nc; q++) { const a = tRear + 0.15 + ((tFront - tRear - 0.3) * q) / nc, b = a + ((tFront - tRear - 0.3) / nc) * 0.86; add([BX(a, b, yT + 0.2, yT + 1.15, -1.0, 1.0)], 'plate', 0xc89b5a, { roughness: 0.85, metalness: 0, lines: true }); }
    } else cargoBox(add, tRear, tFront, yT, cabW, PAINT2);
    // landing gear and the trailer's frame over its axles
    add([BX(tFront - 2.2, tFront - 2.1, yD + 0.25, yT, -0.9, -0.8), BX(tFront - 2.2, tFront - 2.1, yD + 0.25, yT, 0.8, 0.9)], 'steel', 0x2a2d31);
    add([BX(tRear, tFront, yT - 0.25, yT, -0.5, -0.4), BX(tRear, tFront, yT - 0.25, yT, 0.4, 0.5)], 'steel', 0x2a2d31);
    fendersAndFlaps(add, ax, dual, tractorAxles, R, yA, track, BLACK);
  } else {
    // rigid truck with a flat cab-over front: six-wheeler (2 axles) or ten-wheeler (tandem rear)
    const xb = xF - 0.8;
    add([EXT([rounded([[xb, 0, 0], [xF + 1.35, 0, 0], [xF + 1.35, 1.0, 0.1], [xF + 1.12, 2.15, 0.14], [xb, 2.25, 0.16]], 8)], [0, yC, -cabW], [0, 0, 1], [1, 0, 0], [0, 1, 0], 2 * cabW, 1)], 'plate', PAINT, { roughness: 0.3, metalness: 0.4 });
    add([EXT([[[xF + 1.355, 1.08], [xF + 1.14, 2.08], [xF + 1.16, 2.08], [xF + 1.375, 1.08]]], [0, yC, -cabW + 0.12], [0, 0, 1], [1, 0, 0], [0, 1, 0], 2 * cabW - 0.24, 1)], 'plate', GLASS, { opacity: 0.6, metalness: 0.1, roughness: 0.05 });
    for (let i = 0; i < 5; i++) add([BX(xF + 1.35, xF + 1.38, yC + 0.3 + i * 0.1, yC + 0.35 + i * 0.1, -0.6, 0.6)], 'steel', CHROME, { metalness: 0.85, roughness: 0.2 });
    [-1, 1].forEach((sd) => add([BX(xF + 1.34, xF + 1.4, yC + 0.2, yC + 0.36, sd * 0.9 - 0.17, sd * 0.9 + 0.17)], 'plate', 0xfff6d0, { emissive: 0xfff0b0, emissiveIntensity: 0.9 }));
    add([BX(xF + 1.36, xF + 1.52, yC - 0.22, yC + 0.1, -1.22, 1.22)], 'steel', 0x2a2d31);
    cabDetails(add, xb, xF + 1.0, yC, cabW, GLASS, CHROME, BLACK);
    const bFront = xb - 0.15, bRear = Math.min(ax[n - 1] - 1.3, bFront - 2.5), yT = yR + 0.3;
    if (T.kind === 'flatbed') {
      add([BX(bRear, bFront, yT, yT + 0.18, -cabW, cabW)], 'plate', 0x6b4a2b, { roughness: 0.8, metalness: 0.1 });
      const nc = Math.max(1, Math.round((bFront - bRear - 0.3) / 1.25));
      for (let q = 0; q < nc; q++) { const a = bRear + 0.15 + ((bFront - bRear - 0.3) * q) / nc, b = a + ((bFront - bRear - 0.3) / nc) * 0.86; add([BX(a, b, yT + 0.18, yT + 1.1, -1.0, 1.0)], 'plate', 0xc89b5a, { roughness: 0.85, metalness: 0, lines: true }); }
    } else cargoBox(add, bRear, bFront, yT, cabW, PAINT2);
    fendersAndFlaps(add, ax, dual, 1, R, yA, track, BLACK);
  }
  void len;
  return { parts: out, labels };
}
function cabDetails(add, xb, xw, yC, cabW, GLASS, CHROME, BLACK) {
  [-1, 1].forEach((sd) => {
    const z = sd * (cabW + 0.004);
    // side window with its frame, door seam and handle, step, mirror on an arm
    add([BX(xw - 0.95, xw - 0.15, yC + 1.25, yC + 1.95, z - 0.004, z + 0.004)], 'plate', 0x2a2d31);
    add([BX(xw - 0.9, xw - 0.2, yC + 1.3, yC + 1.9, z - 0.006 * sd, z + 0.006 * sd)], 'plate', GLASS, { opacity: 0.65, roughness: 0.05 });
    add([BX(xw - 1.05, xw - 1.03, yC + 0.1, yC + 2.0, z - 0.006, z + 0.006), BX(xw - 0.12, xw - 0.1, yC + 0.1, yC + 2.0, z - 0.006, z + 0.006)], 'plate', 0x2a2d31);
    add([BX(xw - 0.95, xw - 0.8, yC + 1.05, yC + 1.09, z, z + sd * 0.03)], 'steel', CHROME);
    add([BX(xw - 0.85, xw - 0.35, yC - 0.32, yC - 0.29, z - sd * 0.25, z), BX(xw - 0.85, xw - 0.35, yC + 0.05, yC + 0.08, z - sd * 0.2, z)], 'steel', CHROME);
    add([CY([xw, yC + 1.6, z], [xw + 0.12, yC + 1.6, z + sd * 0.32], 0.012, 1, 12), BX(xw + 0.06, xw + 0.18, yC + 1.35, yC + 1.75, z + sd * 0.3, z + sd * 0.38)], 'plate', BLACK);
  });
  // roof marker lights
  for (let i = -2; i <= 2; i++) add([BX(xw - 0.25, xw - 0.18, yC + 2.18, yC + 2.24, i * 0.3 - 0.05, i * 0.3 + 0.05)], 'plate', 0xffb347, { emissive: 0xff9b20, emissiveIntensity: 0.6 });
  void xb;
}
function cargoBox(add, x0, x1, y0, hw, color) {
  const H = 2.4;
  add([BX(x0, x1, y0, y0 + 0.14, -hw, hw)], 'steel', 0x2a2d31);                  // floor and sill
  add([BX(x0 + 0.04, x1 - 0.04, y0 + 0.14, y0 + H, -hw + 0.02, hw - 0.02)], 'plate', 0xe7e9ec, { roughness: 0.45, metalness: 0.2 });
  // ribbed side panels, corner posts, top rails
  for (let x = x0 + 0.3; x < x1 - 0.2; x += 0.45) [-1, 1].forEach((sd) => add([BX(x - 0.025, x + 0.025, y0 + 0.2, y0 + H - 0.05, sd * hw - 0.02, sd * hw + 0.015 * sd)], 'plate', 0xcfd3d8));
  [[x0, -1], [x0, 1], [x1, -1], [x1, 1]].forEach(([x, sd]) => add([BX(x - 0.06, x + 0.06, y0 + 0.1, y0 + H + 0.03, sd * hw - 0.06, sd * hw + 0.01 * sd)], 'steel', color));
  [-1, 1].forEach((sd) => add([BX(x0, x1, y0 + H - 0.08, y0 + H + 0.03, sd * hw - 0.04, sd * hw + 0.01 * sd)], 'steel', color));
  // rear doors with hinges, locking bars and handles; tail lights
  add([BX(x0 - 0.02, x0, y0 + 0.16, y0 + H - 0.04, -hw + 0.06, -0.01), BX(x0 - 0.02, x0, y0 + 0.16, y0 + H - 0.04, 0.01, hw - 0.06)], 'plate', 0xdde0e4);
  [-0.85, -0.3, 0.3, 0.85].forEach((zf) => add([CY([x0 - 0.04, y0 + 0.2, zf * hw], [x0 - 0.04, y0 + H - 0.1, zf * hw], 0.016, 1, 16), BX(x0 - 0.1, x0 - 0.03, y0 + 1.0, y0 + 1.04, zf * hw - 0.02, zf * hw + 0.12)], 'steel', 0x9aa0a6));
  [-1, 1].forEach((sd) => [0.4, 1.2, 2.0].forEach((h) => add([CY([x0 - 0.03, y0 + h, sd * (hw - 0.07)], [x0 - 0.03, y0 + h + 0.12, sd * (hw - 0.07)], 0.025, 1, 16)], 'steel', 0x5a5f66)));
  [-1, 1].forEach((sd) => add([BX(x0 - 0.04, x0 - 0.01, y0 - 0.08, y0 + 0.08, sd * hw - sd * 0.3, sd * hw - sd * 0.08)], 'plate', 0xd62020, { emissive: 0xb00000, emissiveIntensity: 0.7 }));
}
function fendersAndFlaps(add, ax, dual, nFront, R, yA, track, BLACK) {
  ax.forEach((x, i) => [-1, 1].forEach((sd) => {
    const zo = sd * (track / 2 + (dual[i] ? 0.36 : 0.18)), wz = dual[i] ? 0.66 : 0.34;
    if (i < nFront) {
      // curved fender over the wheel: an arc band extruded across the tyre
      const arcPts = []; for (let q = 0; q <= 20; q++) { const a = PI * (0.05 + 0.9 * q / 20); arcPts.push([(R + 0.1) * Math.cos(a), (R + 0.1) * Math.sin(a)]); }
      const inner = arcPts.map(([p, q]) => [p * (R + 0.04) / (R + 0.1), q * (R + 0.04) / (R + 0.1)]).reverse();
      add([EXT([arcPts.concat(inner)], [x, yA, Math.min(zo, zo - sd * wz)], [0, 0, 1], [1, 0, 0], [0, 1, 0], wz, 1)], 'plate', 0x2a2d31);
    }
    // mud flap behind the wheel
    add([BX(x - R - 0.12, x - R - 0.1, yA - R + 0.12, yA + 0.25, Math.min(zo, zo - sd * wz), Math.max(zo, zo - sd * wz))], 'concrete', BLACK);
  }));
}

export function influenceModel(inp, R, mode, ctx) {
  FQ = (ctx && ctx.fq) || null;
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.members.length || !D.solved || !D.travel) return null;
  const T = D.travel, S = sections(D);
  const span = Math.max(T.x1 - T.x0, 1e-3);
  const truss = D.mode === 'truss', yd = truss ? D.deckY : 0;
  const deckHalf = 2.6;                       // one lane of about 3.6 m with shoulders, curbs and barriers
  const zs = truss ? deckHalf + 0.35 + S.a + S.tg : D.floor ? deckHalf - 0.2 : 1.55;
  const single = structureParts(D, S);
  const parts = single.flatMap((pt) => [shiftPart(pt, -zs), shiftPart(pt, zs)]);
  const labels = [];
  // the deck: floor beams and stringers (floor system, through truss), slab, wearing surface, curbs and barriers
  const fb = steelSection('W', { d: 462, bf: 279, tw: 10.8, tf: 17.3, kdes: 27.4 }), st = steelSection('W', { d: 310, bf: 205, tw: 9.4, tf: 16.3, kdes: 29 });
  let yTop = yd + (truss ? S.a * 0.75 : S.d / 2);
  const panels = truss ? D.joints.filter((j) => Math.abs(j.y - yd) < 1e-9).map((j) => j.x).sort((a, b) => a - b) : D.floor;
  if (panels) {
    const yF = truss ? yd - fb.d / 2 : S.d / 2 - fb.d;
    panels.forEach((x) => parts.push(P(EXT(center(fb.loops, 0).map((lp) => lp.map(([p, q]) => [p, q])), [x, yF, -zs], [0, 0, 1], [1, 0, 0], [0, 1, 0], 2 * zs, 8), 'steel', { role: 'deck', color: 0x8d99a6 })));
    const ySt = yF + fb.d;
    [-1.5, -0.5, 0.5, 1.5].forEach((zf) => parts.push(P(EXT(st.loops, [T.x0, ySt, zf * (deckHalf / 2) - 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], T.x1 - T.x0, 60), 'steel', { role: 'deck', color: 0xa9afb7 })));
    yTop = ySt + st.d;
  }
  const ySlab = yTop + 0.2, yDeck = ySlab + 0.05;
  parts.push(P(BX(T.x0, T.x1, yTop, ySlab, -deckHalf, deckHalf, [60, 1, 1]), 'concrete', { role: 'deck', color: 0xc9c3b6 }));
  parts.push(P(BX(T.x0, T.x1, ySlab, yDeck, -deckHalf + 0.5, deckHalf - 0.5, [60, 1, 1]), 'concrete', { role: 'deck', color: 0x3c3f44, roughness: 0.95 }));
  // lane markings
  parts.push(P(BX(T.x0, T.x1, yDeck, yDeck + 0.004, -deckHalf + 0.62, -deckHalf + 0.72, [60, 1, 1]), 'plate', { role: 'deck', color: 0xf2f2f2, lines: false }));
  parts.push(P(BX(T.x0, T.x1, yDeck, yDeck + 0.004, deckHalf - 0.72, deckHalf - 0.62, [60, 1, 1]), 'plate', { role: 'deck', color: 0xf2f2f2, lines: false }));
  // safety-shape (New Jersey) barriers on both edges
  const nj = [[0, 0], [0.38, 0], [0.38, 0.08], [0.26, 0.33], [0.2, 0.81], [0.05, 0.81], [0.05, 0]].map(([p, q]) => [p, q]);
  [-1, 1].forEach((sd) => parts.push(P(EXT([sd > 0 ? nj.map(([p, q]) => [deckHalf - p, q]).reverse() : nj.map(([p, q]) => [-deckHalf + p, q])], [T.x0, ySlab, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], T.x1 - T.x0, 60), 'concrete', { role: 'deck', color: 0xd8d2c4 })));
  // approach slabs on abutments at both ends, so the vehicle rolls on and off the bridge
  const appr = T.len + 4;
  [[T.x0 - appr, T.x0 - 0.02], [T.x1 + 0.02, T.x1 + appr]].forEach(([a, b]) => {
    parts.push(P(BX(a, b, yTop, ySlab, -deckHalf, deckHalf, [20, 1, 1]), 'concrete', { role: 'approach', color: 0xc9c3b6, stress: false, noFit: true }));
    parts.push(P(BX(a, b, ySlab, yDeck, -deckHalf + 0.5, deckHalf - 0.5, [20, 1, 1]), 'concrete', { role: 'approach', color: 0x3c3f44, roughness: 0.95, stress: false, noFit: true }));
    const xe = a < T.x0 ? b - 0.9 : a, yb = Math.min(...D.joints.map((j) => j.y)) - Math.max(0.35, 0.8 * S.d) - S.d / 2 - 0.4;
    parts.push(P(BX(xe, xe + 0.9, yb, yTop, -deckHalf - 0.5, deckHalf + 0.5), 'concrete', { role: 'approach', color: 0xb9b2a4, solid: true, stress: false, noFit: true }));
  });
  // the vehicle at the middle of its trip (static view)
  const frontAt = (u) => T.x0 + (T.x1 - T.x0 + T.len) * u;
  const base = frontAt(0.5);
  let veh;
  if (T.kind === 'weight' || T.kind === 'cart') {
    // a load cart: steel weight block on a two-wheel dolly (single moving load) or a 1 kN test weight
    const vp = [];
    const yA = yDeck + 0.3;
    [-0.45, 0.45].forEach((zc) => { const g = wheelGeoms(base, yA, zc - 0.08, zc + 0.08, 0.3, zc > 0 ? 1 : -1); vp.push(P(g.tyre, 'concrete', { role: 'vehicle', piece: 'veh', color: 0x1c1d20, wheel: [base, yA], R: 0.3, lines: false, stress: false }), P(g.rim.concat(g.nuts), 'steel', { role: 'vehicle', piece: 'veh', color: 0xc7ccd2, wheel: [base, yA], R: 0.3, lines: false, stress: false })); });
    vp.push(P([CY([base, yA, -0.55], [base, yA, 0.55], 0.03, 1, 20), BX(base - 0.5, base + 0.5, yA + 0.05, yA + 0.12, -0.5, 0.5)], 'steel', { role: 'vehicle', piece: 'veh', color: 0x3a3d42, stress: false }));
    vp.push(P([BX(base - 0.35, base + 0.35, yA + 0.12, yA + 0.72, -0.35, 0.35)], 'steel', { role: 'vehicle', piece: 'veh', color: T.kind === 'weight' ? 0x6b7078 : 0x2f6fd0, stress: false }));
    vp.push(P([TUBE([[base - 0.15, yA + 0.72, 0], [base - 0.15, yA + 0.95, 0], [base + 0.15, yA + 0.95, 0], [base + 0.15, yA + 0.72, 0]], 0.025, 12)], 'steel', { role: 'vehicle', piece: 'veh', color: 0x9aa0a6, stress: false, lines: false }));
    veh = { parts: vp, labels: [{ p: [base, yA + 1.2, 0], text: uq(T.axles[0].P, 'force'), kind: 'load', moving: true, axle: 0 }] };
  } else veh = truckParts(T, base, yDeck);
  parts.push(...veh.parts);
  labels.push(...veh.labels.map((l) => Object.assign(l, { hideInPlay: true })));
  // influence line of the first function: a translucent prism standing on the far girder in the plane of bending
  const F = (D.fns || [])[0];
  // the influence line sits below the bridge, in front of the near girder, on its own datum (never on the structure)
  const zIL = zs + (truss ? S.tg / 2 + S.a : S.bf / 2) + 1.2, thIL = 0.12;
  const yLow = Math.min(...D.joints.map((j) => j.y)) - Math.max(0.35, 0.8 * S.d) - S.d / 2 - 0.4;
  let scIL = 0, yIL = 0;
  const ordAt = (x) => { const pts = F.pts; if (x < pts[0].x - 1e-9 || x > pts[pts.length - 1].x + 1e-9) return 0; for (let n = 0; n + 1 < pts.length; n++) if (x <= pts[n + 1].x + 1e-12) { const a = pts[n], b = pts[n + 1]; return b.x - a.x < 1e-12 ? a.yr : a.yr + ((b.yl - a.yr) * (x - a.x)) / (b.x - a.x); } return pts[pts.length - 1].yl; };
  if (F) {
    const big = Math.max(1e-12, ...F.pts.flatMap((p) => [Math.abs(p.yl), Math.abs(p.yr)]));
    scIL = (0.16 * span) / big;
    const posMax = Math.max(0, ...F.pts.flatMap((p) => [p.yl, p.yr])) * scIL;
    yIL = yLow - Math.max(0.1 * span, 0.8) - posMax;
    // datum line and drop lines from the ends of the bridge
    const rg = 0.02;
    parts.push(P([CY([T.x0, yIL, zIL - thIL / 2], [T.x1, yIL, zIL - thIL / 2], rg, 1, 12), CY([T.x0, yLow, zIL - thIL / 2], [T.x0, yIL, zIL - thIL / 2], rg * 0.6, 1, 8), CY([T.x1, yLow, zIL - thIL / 2], [T.x1, yIL, zIL - thIL / 2], rg * 0.6, 1, 8)], 'plate', { role: 'il', color: 0x8a939c, opacity: 0.55, stress: false, shadow: false, lines: false, stressHide: true }));
    const pts = []; F.pts.forEach((p, n) => { if (n) pts.push([p.x, p.yl]); pts.push([p.x, p.yr]); });
    const lps = signLoops(pts, scIL);
    const pos = lps[1].map((lp) => EXT([lp], [0, yIL, zIL - thIL], [0, 0, 1], [1, 0, 0], [0, 1, 0], thIL, 1)), neg = lps[-1].map((lp) => EXT([lp], [0, yIL, zIL - thIL], [0, 0, 1], [1, 0, 0], [0, 1, 0], thIL, 1));
    if (pos.length) parts.push(P(pos, 'plate', { role: 'il', color: BLUE, opacity: 0.5, stress: false, shadow: false, stressHide: true }));
    if (neg.length) parts.push(P(neg, 'plate', { role: 'il', color: RED, opacity: 0.5, stress: false, shadow: false, stressHide: true }));
    F.pts.forEach((p) => { [p.yl, p.yr].filter((v2, i, arr) => i === 0 || Math.abs(v2 - arr[0]) > 1e-9).forEach((v2) => { if (Math.abs(v2) > 1e-9 * big) labels.push({ p: [p.x, yIL + v2 * scIL, zIL - thIL], text: f4(v2), kind: v2 >= 0 ? 'pos' : 'neg' }); }); });
    labels.push({ p: [T.x0, yIL + big * scIL * 1.15, zIL - thIL], text: 'Influence line of ' + F.f.label, kind: 'name' });
    T.axles.forEach((a, j) => { const x = base - a.off; parts.push(P([CY([x, yIL + ordAt(x) * scIL, zIL - thIL - 0.06], [x, yIL + ordAt(x) * scIL, zIL + 0.04], 0.09, 1, 24)], 'plate', { role: 'marker', axle: j, color: GREEN, stress: false, lines: false, stressHide: true })); });
  }
  // motion: the trip, the structure under the axles (precomputed elastic shapes), rolling wheels
  const uOf = (t) => { const u = clamp((t - 0.04) / 0.9, 0, 1); return u * u * (3 - 2 * u) * 0.25 + u * 0.75; };   // eased in and out
  const amp = (0.03 * span) / Math.max(1e-30, T.big);
  const shapeIdx = (u) => { const f = u * (T.shapes.length - 1), i = Math.floor(f); return [i, Math.min(T.shapes.length - 1, i + 1), f - i]; };
  const wAtU = (u) => (kk, t) => {
    const [i0, i1, w] = shapeIdx(u), a = T.shapes[i0], b = T.shapes[i1];
    const one = (sh) => (sh && sh[kk] ? shapeAt(sh[kk], t) : [0, 0]);
    const da = one(a), db = one(b);
    return [(da[0] * (1 - w) + db[0] * w) * amp, (da[1] * (1 - w) + db[1] * w) * amp];
  };
  const deckMembers = D.members.map((m, kk) => [m, kk]).filter(([m]) => Math.abs(D.joints[m.i].y - yd) < 1e-9 && Math.abs(D.joints[m.j].y - yd) < 1e-9);
  const deckDy = (x, u) => {
    const hit = deckMembers.find(([m]) => { const a = D.joints[m.i].x, b = D.joints[m.j].x; return x >= Math.min(a, b) - 1e-9 && x <= Math.max(a, b) + 1e-9; });
    return hit ? wAtU(u)(hit[1], along(D, hit[1], x, yd))[1] : 0;
  };
  const response = (front) => (F ? T.axles.reduce((acc, a) => acc + a.P * ordAt(front - a.off), 0) : 0);
  // member force at a point with the truck where Play puts it (or at the middle of its trip), between the
  // precomputed positions by linear interpolation
  const forceAt = (part, x, y, c, s) => {
    if (part.role !== 'member' || !T.forces) return null;
    const u = s ? uOf(s.t || 0) : 0.5, f = u * (T.forces.length - 1), i0 = Math.floor(f), i1 = Math.min(T.forces.length - 1, i0 + 1), w = f - i0;
    const val = (F2) => (F2 && F2[part.member] ? stationValue(F2[part.member], along(D, part.member, x, y), c) : 0);
    return val(T.forces[i0]) * (1 - w) + val(T.forces[i1]) * w;
  };
  const qq = F && (F.f.kind === 'M' || F.f.kind === 'Mr') ? 'moment' : 'force', q = '';
  const factor = Math.round(amp), scaleTxt = factor >= 1 ? 'exaggerated ×' + factor : 'drawn to a fixed size (E and I not given)';
  return finishModel({
    parts, hasRebar: false, cracks: [], loads: [],
    labels,
    view: [0.42, 0.42, 1.25], ground: true, motion: 'cycle',
    fitKey: 'il|' + D.joints.length + '|' + T.x0 + '|' + T.x1,
    stresses: T.forces && T.forces.some(Boolean) ? (truss
      ? [{ label: 'Member force under the truck', name: 'Member force N', q: 'force', signed: true, range: [-T.fmax[1], T.fmax[1]], note: 'Bar forces with the vehicle where it is (the middle of its trip when not playing; it follows the truck in Play).', f: (x, y, z, part, lam, s) => forceAt(part, x, y, 1, s) }]
      : [{ label: 'Bending moment under the truck', name: 'Bending moment M', q: 'moment', signed: true, signNote: ' (+ sagging)', range: [-T.fmax[3], T.fmax[3]], note: 'Girder moments with the vehicle where it is (the middle of its trip when not playing; it follows the truck in Play).', f: (x, y, z, part, lam, s) => forceAt(part, x, y, 3, s) },
        { label: 'Shear under the truck', name: 'Shear V', q: 'force', signed: true, signNote: ' (beam convention)', range: [-T.fmax[2], T.fmax[2]], note: 'Girder shear with the vehicle where it is; it follows the truck in Play.', f: (x, y, z, part, lam, s) => forceAt(part, x, y, 2, s) }]) : [],
    hud: (s) => {
      const u = uOf(s.t || 0), front = frontAt(u);
      if (!F) return ['Truck at x = ' + uq(front, 'length_m') + ' (front axle)'];
      let run = -Infinity; for (let n = 0; n <= 80; n++) run = Math.max(run, response(frontAt((u * n) / 80)));
      const best = (R.results || []).find((r) => r.label === F.f.label + ' max');
      return [F.f.label + ' now: ' + uq(response(front), qq) + '   running max: ' + uq(run, qq) + (best ? '   (largest, from the loading positions: ' + uq(best.value, qq) + ')' : ''),
        (T.kind === 'flatbed' ? 'Uniform live load on a flatbed of the loaded length (' + uq(T.loaded, 'length_m') + ')' : T.axles.length > 1 ? 'Axles: ' + T.axles.map((a) => f4(a.P)).join(', ') + ' kN at the spacings typed' : 'Load: ' + uq(T.axles[0].P, 'force')) + '; deflections ' + scaleTxt];
    },
    disp(x, y, z, part, s) {
      const u = uOf(s.t || 0), front = frontAt(u), dx = front - base;
      if (part.piece === 'veh' || part.role === 'vehicle') {
        const on = T.axles.map((a) => front - a.off).filter((xa) => xa >= T.x0 && xa <= T.x1);
        const dy = on.length ? on.reduce((acc, xa) => acc + deckDy(xa, u), 0) / on.length : 0;
        if (part.wheel) {
          // rolling: turn about the axle by the distance travelled over the radius (clockwise moving +x)
          const ph = -dx / part.R, cx = part.wheel[0], cy = part.wheel[1], rx = x - cx, ry = y - cy;
          const nx = rx * Math.cos(ph) - ry * Math.sin(ph), ny = rx * Math.sin(ph) + ry * Math.cos(ph);
          return [dx + nx - rx, dy + ny - ry, 0];
        }
        return [dx, dy, 0];
      }
      if (part.role === 'marker' && F) { const a = T.axles[part.axle], xb = base - a.off, xn = xb + dx; return [dx, (ordAt(xn) - ordAt(xb)) * scIL, 0]; }
      if (part.role === 'il' || part.role === 'support' || part.role === 'approach' || part.piece === 'S') return [0, 0, 0];
      if (part.role === 'deck') return [0, deckDy(clamp(x, T.x0, T.x1), u), 0];
      const W = wAtU(u);
      if (part.role === 'member') { const d = bentDisp(D, part.member, x, y, W); return [d[0], d[1], 0]; }
      if (part.joint != null) { const kk = D.members.findIndex((m) => m.i === part.joint || m.j === part.joint); if (kk < 0) return [0, 0, 0]; const J = D.joints[part.joint]; const d = W(kk, along(D, kk, J.x, J.y)); return [d[0], d[1], 0]; }
      if (part.member != null) { const d = W(part.member, along(D, part.member, x, y)); return [d[0], d[1], 0]; }
      return [0, 0, 0];
    },
    ampText: 'The bridge deflects under the axles (stiffness solves along the trip, EI and EA constant).',
    note: (F ? 'Below the bridge: the influence line of ' + F.f.label + ' (blue +, red −). ' : '') + 'Press Play: the truck crosses, its wheels roll and a marker follows each axle on the line. Girders: ' + sectionNote(D, S) + '.'
  });
}
// ---- module 8: indeterminate structures. Beams and frames as module 2 (diagrams below the structure), trusses as
// module 3; Play: the structure deflects (and sways) to the shape of the stiffness solve, exaggerated.
export function indeterminateModel(inp, R, mode, ctx) {
  FQ = (ctx && ctx.fq) || null;
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.solved) return null;
  const m = D.truss || !D.mem ? trussModel(inp, R, mode, ctx) : shearMomentModel(inp, R, mode, ctx);
  if (!m) return null;
  const sway = D.sway && D.sway.c && D.sway.c.length;
  m.hud = (s) => ['Loads: ' + Math.round(ramp(s.t || 0) * 100) + '%', 'Deflected shape from the stiffness solve' + (sway ? ', with the sidesway' : '') + ' (EI constant, exaggerated)'];
  m.ampText = 'Displacements exaggerated (drawn to a fixed size).';
  return m;
}
// ---- module 7: approximate analysis. As module 2, with the assumed hinges drawn as pins.
export function approximateModel(inp, R, mode, ctx) {
  FQ = (ctx && ctx.fq) || null;
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.solved || !D.mem) return null;
  const m = shearMomentModel(inp, R, mode, ctx);
  if (!m) return null;
  const S = sections(D);
  (D.hingeMarks || []).forEach(([x, y]) => m.parts.push(...pinParts(x, y, S, null, 'hinge')));
  m.note = 'Assumed inflection points drawn as pins. ' + m.note;
  m.hud = (s) => ['Loads: ' + Math.round(ramp(s.t || 0) * 100) + '%'];
  m.ampText = '';
  return finishModel(m);
}

// ---- module 4: cables and arches. Cable: a wire rope between anchors, loads as arrows; Play: the loads rise and the
// cable takes its shape from the chord. Arch: a W shape bent to the arch (short straight pieces), pins at A, B, C,
// the thrust line as a slim tube.
export function cablesArchesModel(inp, R, mode, ctx) {
  FQ = (ctx && ctx.fq) || null;
  const D = R.diagram || {};
  if (!D.solved) return null;
  const parts = [], labels = [];
  let pts;
  if (D.kind === 'points') pts = D.nodes.map((n) => [n.x, n.y]);
  else if (D.kind === 'uniform') pts = D.curve;
  else pts = D.curve;
  const xs = pts.map((p) => p[0]), span = Math.max(...xs) - Math.min(...xs) || 1;
  const anchor = (x, y, lab) => {
    parts.push(P([BX(x - 0.35, x + 0.35, y - 0.5, y - 0.12, -0.35, 0.35)], 'concrete', { role: 'support', piece: 'S', solid: true, color: 0xc9c3b6 }));
    parts.push(P([EXT([rounded([[-0.08, -0.12, 0], [0.08, -0.12, 0], [0.08, 0.05, 0.07], [-0.08, 0.05, 0.07]], 8)], [x, y, -0.06], [0, 0, 1], [1, 0, 0], [0, 1, 0], 0.012, 1), EXT([rounded([[-0.08, -0.12, 0], [0.08, -0.12, 0], [0.08, 0.05, 0.07], [-0.08, 0.05, 0.07]], 8)], [x, y, 0.048], [0, 0, 1], [1, 0, 0], [0, 1, 0], 0.012, 1)], 'plate', { role: 'support', piece: 'S', color: 0x6b7680, lines: false }));
    parts.push(P([CY([x, y, -0.08], [x, y, 0.08], 0.03, 1, 32)], 'bolt', { role: 'support', piece: 'S', color: 0xc9ccd1, lines: false }));
    labels.push({ p: [x, y + 0.25, 0], text: lab, kind: 'name' });
  };
  if (D.kind !== 'arch') {
    const r = Math.max(0.02, span / 400);
    const segsG = []; for (let n = 0; n + 1 < pts.length; n++) segsG.push(CY([pts[n][0], pts[n][1], 0], [pts[n + 1][0], pts[n + 1][1], 0], r, 4, 20));
    pts.forEach(([x, y], n) => { if (n > 0 && n < pts.length - 1) segsG.push(CY([x, y, -r], [x, y, r], r, 1, 20)); });   // smooth the kinks
    parts.push(P(segsG, 'steel', { role: 'cable', color: 0x5d6670, lines: false }));
    const A = pts[0], B = pts[pts.length - 1];
    anchor(A[0], A[1], D.kind === 'points' ? D.nodes[0].label : 'A'); anchor(B[0], B[1], D.kind === 'points' ? D.nodes[D.nodes.length - 1].label : 'B');
    if (D.kind === 'points') D.nodes.slice(1, -1).forEach((n) => {
      parts.push(P([CY([n.x, n.y - 0.06, 0], [n.x, n.y + 0.06, 0], r * 2.2, 1, 24)], 'bolt', { role: 'clamp', color: 0x9aa0a6, lines: false }));
      parts.push(arrowParts([n.x, n.y - 0.1, 0], [0, -1, 0], Math.max(0.4, span * 0.1), PURPLE, { piece: 'load', grow: true, role: 'arrow' }));
      labels.push({ p: [n.x, n.y - 0.15 - span * 0.1, 0], text: uq(n.P, 'force'), kind: 'load' });
    });
    else for (let n = 0; n <= 12; n++) { const x = pts[0][0] + ((B[0] - pts[0][0]) * n) / 12, y = pts.reduce((a, p) => (Math.abs(p[0] - x) < Math.abs(a[0] - x) ? p : a))[1]; parts.push(arrowParts([x, y + 0.04, 0], [0, -1, 0], Math.max(0.3, span * 0.06), 0x9b6bd0, { piece: 'load', grow: true, role: 'arrow' })); }
    D.segs && D.segs.forEach((s, k) => { const a = D.nodes[k], b = D.nodes[k + 1]; labels.push({ p: [(a.x + b.x) / 2, (a.y + b.y) / 2 + 0.2, 0], text: 'T ' + uq(s.T, 'force'), kind: 'pos' }); });
    const chord = (x) => A[1] + ((B[1] - A[1]) * (x - A[0])) / (B[0] - A[0]);
    return finishModel({
      parts, hasRebar: false, cracks: [], loads: [], labels: labels.map((l) => Object.assign(l, { hideInPlay: true })), view: [0.3, 0.3, 1.4], ground: true, motion: 'cycle',
      hud: (s) => ['Loads: ' + Math.round(ramp(s.t || 0) * 100) + '%', 'H = ' + uq(D.H, 'force')],
      disp: (x, y, z, part, s) => {
        const g = ramp(s.t || 0); if (part.role === 'support' || part.piece === 'S') return [0, 0, 0];
        // everything on the cable moves with it: from the chord (no load) to the final shape
        let yc = pts[0][1]; for (let n = 0; n + 1 < pts.length; n++) if (x <= pts[n + 1][0] + 1e-12) { const a = pts[n], b = pts[n + 1]; yc = a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0] || 1); break; }
        const a = grow(part, x, y, z, Math.max(g, 0.04));
        return [a[0], a[1] - (1 - g) * (yc - chord(x)), a[2]];
      },
      ampText: 'The cable takes its shape as the loads rise (illustrative).', note: 'Wire rope between pinned anchors; tensions labelled on the segments.',
      stresses: [rampF({ label: 'Cable tension', name: 'Tension T', q: 'force', signed: false, note: 'Tension along the cable: H √(1 + slope²); largest where the cable is steepest.',
        f: (x, y, z, part) => {
          if (part.role !== 'cable') return null;
          if (D.kind === 'uniform') return Math.hypot(D.H, D.w * (x - D.x0));
          const k = D.nodes.findIndex((nd, n) => n + 1 < D.nodes.length && x <= D.nodes[n + 1].x + 1e-9);
          return D.segs[Math.max(0, Math.min(D.segs.length - 1, k))].T;
        } })]
    });
  }
  // arch: a W section along the curve
  const S = sections({ members: [{ L: D.L / 1.2, type: 'frame' }] }), loops = center(S.W.loops, S.W.d / 2);
  const geoms = [];
  for (let n = 0; n + 1 < pts.length; n++) { const a = pts[n], b = pts[n + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), c = (b[0] - a[0]) / L, s = (b[1] - a[1]) / L; geoms.push(EXT(loops, [a[0], a[1], 0], [c, s, 0], [0, 0, 1], [-s, c, 0], L * 1.002, 2)); }
  parts.push(P(geoms, 'steel', { role: 'arch', color: 0x9aa7b4, lines: false }));
  const yc = pts.reduce((a, p) => (Math.abs(p[0] - D.xc) < Math.abs(a[0] - D.xc) ? p : a))[1];
  const pin = (x, y, lab) => { parts.push(...pinParts(x, y, S, null, 'hinge')); labels.push({ p: [x, y + S.d, 0], text: lab, kind: 'name' }); };
  const fake = { joints: [{ x: 0, y: 0, support: 'pin' }], members: [], beam: false };
  supportParts(Object.assign({}, fake, { joints: [{ x: 0, y: 0, support: 'pin' }] }), { x: 0, y: 0, support: 'pin' }, S).forEach((p) => parts.push(p));
  supportParts(Object.assign({}, fake, { joints: [{ x: D.L, y: 0, support: 'pin' }] }), { x: D.L, y: 0, support: 'pin' }, S).forEach((p) => parts.push(p));
  labels.push({ p: [0, S.d, 0], text: 'A', kind: 'name' }, { p: [D.L, S.d, 0], text: 'C', kind: 'name' });
  pin(D.xc, yc, 'B');
  parts.push(P([TUBE(D.thrust.map(([x, y]) => [x, y, S.bf / 2 + 0.05]), Math.max(0.012, S.d * 0.05), 12)], 'plate', { role: 'thrust', color: 0xe8a25a, lines: false, shadow: false }));
  const Lb = Math.max(0.5, D.L * 0.08);
  if (D.w) for (let n = 0; n <= 12; n++) { const x = (D.L * n) / 12, y = pts.reduce((a, p) => (Math.abs(p[0] - x) < Math.abs(a[0] - x) ? p : a))[1]; parts.push(arrowParts([x, y + S.d / 2 + 0.01, 0], [0, -1, 0], Lb, 0x9b6bd0, { piece: 'load', grow: true, role: 'arrow' })); }
  D.pts.forEach((p) => { const y = pts.reduce((a, q) => (Math.abs(q[0] - p.x) < Math.abs(a[0] - p.x) ? q : a))[1]; parts.push(arrowParts([p.x, y + S.d / 2 + 0.01, 0], [0, -1, 0], Lb * 1.4, PURPLE, { piece: 'load', grow: true, role: 'arrow' })); labels.push({ p: [p.x, y + Lb * 1.5, 0], text: uq(p.P, 'force'), kind: 'load' }); });
  return finishModel({
    parts, hasRebar: false, cracks: [], loads: [], labels: labels.map((l) => Object.assign(l, { hideInPlay: true })), view: [0.35, 0.3, 1.35], ground: true, motion: 'cycle',
    hud: (s) => ['Loads: ' + Math.round(ramp(s.t || 0) * 100) + '%', 'Thrust H = ' + uq(D.H, 'force') + '; orange: the thrust line'],
    disp: (x, y, z, part, s) => grow(part, x, y, z, Math.max(ramp(s.t || 0), 0.04)),
    ampText: '', note: 'Arch: ' + S.wName + ' bent to the arch; pins at A, B and C; the orange tube is the thrust line.',
    stresses: [[3, 'Bending moment', 'kN·m', 'moment', ' (+ sagging)'], [1, 'Normal force', 'kN', 'force', ' (+ tension, − compression)'], [2, 'Shear', 'kN', 'force', '']].map(([q, name, unit, qq, sn]) => rampF({
      label: name, name, q: qq, signed: true, signNote: sn, note: name + ' along the arch.',
      f: (x, y, z, part) => (part.role === 'arch' ? stationValue(D.st, x, q) : null) }))
  });
}
export { TUBE };
