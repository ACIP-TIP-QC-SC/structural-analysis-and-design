// Structural Theory: 3D, Stress and Play model builders (hand-off THEORY 7). Pure: no DOM, no three.js.
// Registered in js/ui/viz/models.js. The plane structure lies in the x-y plane with z across. Members are
// prisms (beams and frames: depth about L/15 of the longest member, width half the depth; truss bars square,
// a third of that), joints small cubes, hinges spheres, supports 3D symbols. Everything is illustrative.
import { EXT, TUBE } from '../../ui/viz/geom.js';

const PI = Math.PI, DEG = PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const BX = (x0, x1, y0, y1, z0, z1, seg) => ({ type: 'box', min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)], seg: seg || [1, 1, 1] });
const CY = (a, b, r, seg, radial) => ({ type: 'cyl', a, b, r, seg: seg || 1, radial: radial || 12 });
const P = (geoms, mat, extra) => Object.assign({ geoms: Array.isArray(geoms) ? geoms : [geoms], mat }, extra || {});
const rectLoop = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];

// Sizes of the drawing from the structure.
export function sizes(D) {
  const Lmax = Math.max(...(D.members || []).map((m) => m.L), 1);
  const dep = clamp(Lmax / 15, 0.05, 2), bar = dep / 3;
  return { Lmax, dep, wid: dep / 2, bar, sup: Math.max(dep * 1.3, 0.12) };
}

// One member as a prism along i → j, split into nseg segments so it can bend.
export function memberPart(D, m, k, S, extra) {
  const a = D.joints[m.i], b = D.joints[m.j], c = (b.x - a.x) / m.L, s = (b.y - a.y) / m.L;
  const truss = m.type === 'truss', h = truss ? S.bar : S.dep, w = truss ? S.bar : S.wid;
  const seg = clamp(Math.round(m.L / (S.Lmax / 40)), 4, 48);
  return P(EXT([rectLoop(w, h)], [a.x, a.y, 0], [c, s, 0], [0, 0, 1], [-s, c, 0], m.L, seg), 'steel', Object.assign({ role: 'member', member: k, color: 0xb9bec6 }, extra || {}));
}

// Support symbol at joint j: a wedge on a base plate (pin), the wedge on two cylinders (roller), a block (fixed),
// a sleeve (guided). The wedge points along the reaction normal n.
export function supportParts(D, j, S) {
  const t = j.support, out = [];
  if (!t || t === 'free') return out;
  const z = S.wid * 1.6, sz = S.sup;
  let n = [0, 1];
  if (t === 'rollerX') n = [1, 0];
  if (t === 'inclined') { const a = (j.angle || 0) * DEG; n = [-Math.sin(a), Math.cos(a)]; }
  const tvec = [n[1], -n[0]];
  const at = (u, v) => [j.x + tvec[0] * u - n[0] * v, j.y + tvec[1] * u - n[1] * v];
  if (t === 'fixed') {
    // concrete block the member enters: below a frame joint, beside a beam end
    let dir = [0, -1];
    if (D.beam) { const xs = D.joints.map((q) => q.x); dir = j.x <= Math.min(...xs) + 1e-9 ? [-1, 0] : j.x >= Math.max(...xs) - 1e-9 ? [1, 0] : [0, -1]; }
    const c = [j.x + dir[0] * sz * 0.7, j.y + dir[1] * sz * 0.7];
    out.push(P(BX(c[0] - (dir[0] ? sz * 0.7 : sz * 1.4), c[0] + (dir[0] ? sz * 0.7 : sz * 1.4), c[1] - (dir[1] ? sz * 0.7 : sz * 1.4), c[1] + (dir[1] ? sz * 0.7 : sz * 1.4), -z * 1.4, z * 1.4), 'concrete', { role: 'support', piece: 'S', stress: false, solid: true }));
    return out;
  }
  if (t === 'guidedX' || t === 'guidedY') {
    const along = t === 'guidedX' ? [1, 0] : [0, 1];
    out.push(P(BX(j.x - (along[0] ? sz : sz * 0.45), j.x + (along[0] ? sz : sz * 0.45), j.y - (along[1] ? sz : sz * 0.45), j.y + (along[1] ? sz : sz * 0.45), -z, z), 'support', { role: 'support', piece: 'S', stress: false, opacity: 0.55 }));
    return out;
  }
  const tri = [[0, 0], [-sz * 0.55, sz * 0.8], [sz * 0.55, sz * 0.8]];
  const loop = tri.map(([u, v]) => { const p = at(u, v); return [p[0] - j.x, p[1] - j.y]; });
  out.push(P(EXT([loop], [j.x, j.y, -z], [0, 0, 1], [1, 0, 0], [0, 1, 0], 2 * z, 1), 'support', { role: 'support', piece: 'S', stress: false }));
  const roller = t === 'rollerY' || t === 'rollerX' || t === 'inclined';
  const v0 = sz * 0.8, r = sz * 0.14;
  if (roller) [-0.3, 0.3].forEach((u) => { const p = at(u * sz, v0 + r); out.push(P(CY([p[0], p[1], -z], [p[0], p[1], z], r, 1, 16), 'support', { role: 'support', piece: 'S', stress: false })); });
  const base = roller ? v0 + 2 * r : v0, q1 = at(-sz * 0.8, base), q2 = at(sz * 0.8, base), q3 = at(sz * 0.8, base + sz * 0.15), q4 = at(-sz * 0.8, base + sz * 0.15);
  out.push(P(EXT([[q1, q2, q3, q4].map((p) => [p[0] - j.x, p[1] - j.y])], [j.x, j.y, -z * 1.2], [0, 0, 1], [1, 0, 0], [0, 1, 0], 2.4 * z, 1), 'concrete', { role: 'support', piece: 'S', stress: false, solid: true }));
  return out;
}

// Joints (cubes) and hinges (spheres, drawn as short wide cylinders across z).
export function jointParts(D, S) {
  const out = [];
  D.joints.forEach((j, n) => {
    const r = S.wid * 0.62;
    if (j.hinge) out.push(P(CY([j.x, j.y, -S.wid * 0.75], [j.x, j.y, S.wid * 0.75], S.dep * 0.42, 1, 20), 'plate', { role: 'hinge', joint: n, color: 0xf4f4f2 }));
    else out.push(P(BX(j.x - r, j.x + r, j.y - r, j.y + r, -r, r), 'steel', { role: 'joint', joint: n, color: 0x8f96a0 }));
  });
  D.members.forEach((m, k) => {
    if (m.type === 'truss') return;
    [[m.ri, m.i, m.j], [m.rj, m.j, m.i]].forEach(([rel, a, b]) => {
      if (!rel || D.joints[a].hinge) return;
      const A = D.joints[a], B = D.joints[b], L = Math.hypot(B.x - A.x, B.y - A.y), t = Math.min(0.5, (S.dep * 0.9) / L);
      const x = A.x + (B.x - A.x) * t, y = A.y + (B.y - A.y) * t;
      out.push(P(CY([x, y, -S.wid * 0.7], [x, y, S.wid * 0.7], S.dep * 0.36, 1, 20), 'plate', { role: 'hinge', member: k, color: 0xf4f4f2 }));
    });
  });
  return out;
}

// Displacement of a point on member k at parameter t (0 at i, 1 at j) by linear interpolation of the joint
// movements (rigid parts of a mechanism move this way).
export function interpJoint(D, U, k, x, y) {
  const m = D.members[k], a = D.joints[m.i], b = D.joints[m.j];
  const t = clamp(((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (m.L * m.L), 0, 1);
  return [(1 - t) * U[3 * m.i] + t * U[3 * m.j], (1 - t) * U[3 * m.i + 1] + t * U[3 * m.j + 1]];
}

function bounds(parts) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const add = (p, r) => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i] - r); hi[i] = Math.max(hi[i], p[i] + r); } };
  parts.forEach((pt) => pt.geoms.forEach((g) => {
    if (g.type === 'box') { add(g.min, 0); add(g.max, 0); }
    else if (g.type === 'cyl') { add(g.a, g.r); add(g.b, g.r); }
    else if (g.type === 'tube') g.pts.forEach((p) => add(p, g.r));
    else g.loops[0].forEach(([p, q]) => [0, g.len].forEach((t) => add([0, 1, 2].map((i) => g.o[i] + t * g.ax[i] + p * g.u[i] + q * g.v[i]), 0)));
  }));
  return [lo, hi];
}
export function finishModel(model) {
  if (model.stresses && model.stresses.length) model.stress = model.stresses[0];
  else if (model.stress) model.stresses = [model.stress];
  model.bounds = bounds(model.parts);
  model.lamEnd = model.lamEnd || 1;
  model.fails = !!model.fails;
  model.failText = model.failText || '';
  return model;
}

// ---- module 1: determinacy. 3D shows the structure; an unstable one moves along its mechanism in Play.
export function determinacyModel(inp, R) {
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.members.length) return null;
  const S = sizes(D), parts = [];
  D.members.forEach((m, k) => parts.push(memberPart(D, m, k, S)));
  parts.push(...jointParts(D, S));
  D.joints.forEach((j) => parts.push(...supportParts(D, j, S)));
  const mech = D.mechanism, amp = 0.12 * Math.max(S.Lmax, 1);
  const U = mech || null;
  return finishModel({
    parts, hasRebar: false, cracks: [], loads: [], view: D.beam ? [0.4, 0.35, 1.4] : [0.55, 0.45, 1.3], ground: true,
    noAnim: !U, motion: 'cycle',
    hud: () => ['Mechanism: the structure moves without resistance'],
    disp(x, y, z, part, s) {
      if (!U || part.piece === 'S' || part.role === 'support') return [0, 0, 0];
      const g = Math.sin(2 * PI * (s.t || 0)) * amp;
      if (part.member != null) { const d = interpJoint(D, U, part.member, x, y); return [d[0] * g, d[1] * g, 0]; }
      if (part.joint != null) return [U[3 * part.joint] * g, U[3 * part.joint + 1] * g, 0];
      return [0, 0, 0];
    },
    lamEnd: 1,
    ampText: U ? 'A possible movement of the unstable structure (exaggerated): no member or support resists it.' : '',
    note: D.det ? (D.det.status === 'unstable' ? 'Unstable: press Play to see a possible movement.' : D.det.status === 'determinate' ? 'Stable and statically determinate.' : 'Stable, indeterminate to degree ' + D.det.degree + '.') : ''
  });
}


// ---- shared by modules 2 and 3 ----------------------------------------------------------------------------
const RED = 0xd0473f, BLUE = 0x2f6fd0;
const mix = (a, b, t) => { const c = (x, sh) => (x >> sh) & 255, r = (sh) => Math.round(c(a, sh) + (c(b, sh) - c(a, sh)) * t); return (r(16) << 16) | (r(8) << 8) | r(0); };

// Position along member k (0 to L) of a world point, clamped.
function along(D, k, x, y) {
  const m = D.members[k], a = D.joints[m.i], b = D.joints[m.j];
  return clamp(((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / m.L, 0, m.L);
}
// Value of column q of the stations [[x, N, V, M], ...] at distance x (the first value at a jump).
function stationValue(st, x, q) {
  if (!st || !st.length) return 0;
  if (x <= st[0][0]) return st[0][q];
  for (let n = 0; n + 1 < st.length; n++) {
    const a = st[n], b = st[n + 1];
    if (x >= a[0] - 1e-12 && x <= b[0] + 1e-12) { const d = b[0] - a[0]; return d < 1e-12 ? a[q] : a[q] + ((b[q] - a[q]) * (x - a[0])) / d; }
  }
  return st[st.length - 1][q];
}
// Displacement (normalized, global) of the point at distance x on member k from the shape data.
function shapeAt(sh, x) {
  if (!sh || !sh.x || !sh.x.length) return [0, 0];
  const X = sh.x;
  if (x <= X[0]) return [sh.dx[0], sh.dy[0]];
  for (let n = 0; n + 1 < X.length; n++) if (x <= X[n + 1] + 1e-12) { const d = X[n + 1] - X[n], t = d < 1e-12 ? 0 : (x - X[n]) / d; return [sh.dx[n] + (sh.dx[n + 1] - sh.dx[n]) * t, sh.dy[n] + (sh.dy[n + 1] - sh.dy[n]) * t]; }
  const l = X.length - 1; return [sh.dx[l], sh.dy[l]];
}

// A diagram as a translucent ribbon standing on member k across the plane (+z positive, -z negative),
// one polygon per run of one sign: red positive, blue negative.
function ribbonParts(D, k, pts, sc, S, show) {
  const m = D.members[k], A = D.joints[m.i], c = (D.joints[m.j].x - A.x) / m.L, s = (D.joints[m.j].y - A.y) / m.L;
  const th = Math.max(S.wid * 0.06, 1e-3), out = [], runs = [];
  let cur = null;
  const push = (sg, x, v) => { if (!cur || cur.sg !== sg) { cur = { sg, p: [] }; runs.push(cur); } cur.p.push([x, v]); };
  for (let n = 0; n < pts.length; n++) {
    const [x, v] = pts[n], sg = v > 0 ? 1 : v < 0 ? -1 : 0;
    if (n > 0) {
      const [x0, v0] = pts[n - 1];
      if (v0 * v < 0 && x - x0 > 1e-12) { const xz = x0 + (v0 / (v0 - v)) * (x - x0); push(Math.sign(v0), xz, 0); push(sg, xz, 0); }
    }
    if (sg) push(sg, x, v); else if (cur) push(cur.sg, x, 0);
  }
  const geoms = { 1: [], '-1': [] };
  runs.forEach((r) => {
    const p = r.p.filter((q, n) => n === 0 || Math.abs(q[0] - r.p[n - 1][0]) > 1e-12 || Math.abs(q[1] - r.p[n - 1][1]) > 1e-12);
    const x0 = p[0][0], x1 = p[p.length - 1][0];
    if (x1 - x0 < 1e-9 || p.every((q) => Math.abs(q[1]) < 1e-12)) return;
    const loop = [[x0, 0], [x1, 0]];
    for (let n = p.length - 1; n >= 0; n--) loop.push([p[n][0], p[n][1] * sc]);
    // drop repeated points of the outline
    const lp = loop.filter((q, n) => { const r2 = loop[(n + loop.length - 1) % loop.length]; return Math.abs(q[0] - r2[0]) > 1e-9 || Math.abs(q[1] - r2[1]) > 1e-9; });
    if (lp.length >= 3) geoms[r.sg].push(EXT([lp], [A.x + s * th / 2, A.y - c * th / 2, 0], [-s, c, 0], [c, s, 0], [0, 0, 1], th, 1));
  });
  [[1, RED], [-1, BLUE]].forEach(([sg, col]) => { if (geoms[sg].length) out.push(P(geoms[sg], 'plate', { role: 'diagram', member: k, show, color: col, opacity: 0.55, stress: false, shadow: false })); });
  return out;
}

// Load arrows of the structure (point loads, joint loads, distributed loads as a row of arrows on a band).
function loadArrows(D, S, parts) {
  const out = [], len = Math.max(S.Lmax * 0.12, 0.25);
  (D.loadDraw || []).forEach((ld) => {
    if (ld.kind === 'point') { const a = ld.angle * DEG; out.push({ p: [ld.x, ld.y, 0], dir: [Math.cos(a), Math.sin(a), 0], len }); }
    else if (ld.kind === 'dist') {
      const a = ld.angle * DEG, d = [Math.cos(a), Math.sin(a), 0], wmax = Math.max(Math.abs(ld.w1), Math.abs(ld.w2), 1e-12);
      const Lk = Math.hypot(ld.x2 - ld.x1, ld.y2 - ld.y1), n = clamp(Math.round(Lk / (S.Lmax / 10)), 2, 12);
      for (let q = 0; q <= n; q++) {
        const t = q / n, w = ld.w1 + (ld.w2 - ld.w1) * t, sg = Math.sign(w) || 1;
        if (Math.abs(w) < 1e-12) continue;
        out.push({ p: [ld.x1 + (ld.x2 - ld.x1) * t, ld.y1 + (ld.y2 - ld.y1) * t, 0], dir: [d[0] * sg, d[1] * sg, 0], len: len * (0.35 + 0.65 * Math.abs(w) / wmax) });
      }
      // the translucent band through the arrow tails
      const tl = (t, w) => { const sg = Math.sign(w) || 1, l = len * (0.35 + 0.65 * Math.abs(w) / wmax); return [ld.x1 + (ld.x2 - ld.x1) * t - d[0] * sg * l, ld.y1 + (ld.y2 - ld.y1) * t - d[1] * sg * l]; };
      const p1 = [ld.x1, ld.y1], p2 = [ld.x2, ld.y2], t1 = tl(0, ld.w1), t2 = tl(1, ld.w2);
      const loop = [p1, p2, t2, t1].map((q) => [q[0], q[1]]);
      parts.push(P(EXT([loop], [0, 0, -S.wid * 0.5], [0, 0, 1], [1, 0, 0], [0, 1, 0], S.wid, 1), 'plate', { role: 'load', color: 0xe8a25a, opacity: 0.22, stress: false, shadow: false }));
    } else if (ld.kind === 'couple') {
      const r = Math.max(S.dep * 1.6, len * 0.35), pts = [];
      for (let q = 0; q <= 16; q++) { const t = (q / 16) * 1.5 * PI + 0.25 * PI; pts.push([ld.x + r * Math.cos(t), ld.y + r * Math.sin(t), 0]); }
      if (ld.C < 0) pts.reverse();
      parts.push(P(TUBE(pts, r * 0.06, 8), 'plate', { role: 'load', color: 0xd9822b, stress: false }));
      const e = pts[pts.length - 1], f = pts[pts.length - 2], dv = [e[0] - f[0], e[1] - f[1], 0];
      out.push({ p: e, dir: dv, len: r * 0.5 });
    }
  });
  D.joints.forEach((j) => {
    if (j.FX) out.push({ p: [j.x, j.y, 0], dir: [Math.sign(j.FX), 0, 0], len });
    if (j.FY) out.push({ p: [j.x, j.y, 0], dir: [0, Math.sign(j.FY), 0], len });
  });
  return out;
}
// Reactions as arrows in a second colour, in their true sense, ending at the support.
function reactionArrows(D, S) {
  const out = [], len = Math.max(S.Lmax * 0.1, 0.22), col = 0x1f9d55, off = S.sup * 1.2;
  if (!D.reac) return out;
  D.joints.forEach((j) => {
    const r = D.reac[j.id]; if (!r) return;
    if (r.Rx && Math.abs(r.Rx) > 1e-9) out.push({ p: [j.x - Math.sign(r.Rx) * off * 0.2, j.y - off * 0.6, 0], dir: [Math.sign(r.Rx), 0, 0], len, color: col });
    if (r.Ry && Math.abs(r.Ry) > 1e-9) out.push({ p: [j.x, j.y - off * (r.Ry > 0 ? 1 : 0.2), 0], dir: [0, Math.sign(r.Ry), 0], len, color: col });
  });
  return out;
}

function structureModel(D, S, colorOf) {
  const parts = [];
  D.members.forEach((m, k) => parts.push(memberPart(D, m, k, S, colorOf ? { color: colorOf(k) } : null)));
  parts.push(...jointParts(D, S));
  D.joints.forEach((j) => parts.push(...supportParts(D, j, S)));
  return parts;
}
// Displacement of a part at load factor g from the shape data (amplitude amp).
function shapeDisp(D, x, y, part, g, amp) {
  const sh = D.shape;
  if (!sh || part.role === 'support' || part.piece === 'S') return [0, 0, 0];
  if (part.member != null) { const d = shapeAt(sh[part.member], along(D, part.member, x, y)); return [d[0] * g * amp, d[1] * g * amp, 0]; }
  if (part.joint != null) {
    const k = D.members.findIndex((m) => m.i === part.joint || m.j === part.joint); if (k < 0 || !sh[k]) return [0, 0, 0];
    const d = shapeAt(sh[k], D.members[k].i === part.joint ? 0 : D.members[k].L); return [d[0] * g * amp, d[1] * g * amp, 0];
  }
  if (part.mat === 'load' || part.role === 'load') {
    // arrows and bands follow the nearest member
    let best = -1, bd = Infinity;
    D.members.forEach((m, k) => { const a = D.joints[m.i], t = along(D, k, x, y), px = a.x + ((D.joints[m.j].x - a.x) / m.L) * t, py = a.y + ((D.joints[m.j].y - a.y) / m.L) * t, dd = Math.hypot(px - x, py - y); if (dd < bd) { bd = dd; best = k; } });
    if (best < 0 || !sh[best]) return [0, 0, 0];
    const d = shapeAt(sh[best], along(D, best, x, y)); return [d[0] * g * amp, d[1] * g * amp, 0];
  }
  return [0, 0, 0];
}
const ramp = (t) => clamp(t / 0.6, 0, 1);        // loads rise over the first 60% of the loop, then hold

// ---- module 2: reactions, shear and moment ----------------------------------------------------------------
export function shearMomentModel(inp, R) {
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.members.length || !D.solved || !D.mem) return null;
  const S = sizes(D), parts = structureModel(D, S);
  const span = Math.max(S.Lmax, ...D.joints.map((j) => j.x)) - Math.min(...D.joints.map((j) => j.x)) || S.Lmax;
  const QS = [[3, 'M', 'Bending moment', 'moment', ' (+ sagging)'], [2, 'V', 'Shear', 'force', ' (sign as in the diagrams)'], [1, 'N', 'Axial force', 'force', ' (+ tension, − compression)']];
  QS.forEach(([q, id]) => {
    const big = Math.max(1e-12, ...D.mem.flatMap((m) => m.st.map((r) => Math.abs(r[q]))));
    if (big <= 1e-9) return;
    const sc = (0.15 * span) / big;
    D.mem.forEach((m, k) => parts.push(...ribbonParts(D, k, m.st.map((r) => [r[0], r[q]]), sc, S, id)));
  });
  // deflection ribbon: the qualitative shape as a thin tube
  const amp = 0.08 * span;
  if (D.shape) D.members.forEach((m, k) => {
    const sh = D.shape[k]; if (!sh) return;
    const A = D.joints[m.i], c = (D.joints[m.j].x - A.x) / m.L, s = (D.joints[m.j].y - A.y) / m.L;
    parts.push(P(TUBE(sh.x.map((x, n) => [A.x + c * x + sh.dx[n] * amp, A.y + s * x + sh.dy[n] * amp, 0]), S.wid * 0.18, 8), 'plate', { role: 'diagram', show: 'defl', color: 0x2c6fb7, stress: false, shadow: false }));
  });
  const shows = [{ id: 'none', label: 'none' }].concat(QS.filter(([q]) => D.mem.some((m) => m.st.some((r) => Math.abs(r[q]) > 1e-9))).map(([, id, name]) => ({ id, label: id + ' (' + name.toLowerCase() + ')' })), D.shape ? [{ id: 'defl', label: 'deflection (qualitative)' }] : []);
  const stresses = QS.map(([q, id, name, unit, note]) => ({
    label: name + (unit === 'moment' ? ' (kN·m)' : ' (kN)'), name: name + ' ' + id, q: unit, signed: true, signNote: note, note: 'Members coloured by ' + name.toLowerCase() + ' (a force map: this group has no cross-section).',
    f: (x, y, z, part) => (part.role === 'member' ? stationValue(D.mem[part.member].st, along(D, part.member, x, y), q) : null)
  }));
  return finishModel({
    parts, hasRebar: false, cracks: [], loads: loadArrows(D, S, parts).concat(reactionArrows(D, S)),
    view: D.beam ? [0.4, 0.35, 1.4] : [0.55, 0.45, 1.3], ground: true, stresses, shows, showDefault: 'M', motion: 'cycle',
    loadScale: (s) => ramp(s.t || 0),
    hud: (s) => ['Loads: ' + Math.round(ramp(s.t || 0) * 100) + '%', 'Qualitative deflected shape (EI constant)'],
    disp: (x, y, z, part, s) => (part.show === 'defl' ? [0, 0, 0] : shapeDisp(D, x, y, part, ramp(s.t || 0), amp)),
    ampText: 'Displacements exaggerated; the shape is qualitative.',
    note: 'Diagram ribbons stand across the plane of the structure: red positive, blue negative.'
  });
}

// ---- module 3: trusses ------------------------------------------------------------------------------------
export function trussModel(inp, R) {
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.members.length) return null;
  const S = sizes(D), solved = !!(D.solved && D.N);
  const big = solved ? Math.max(1e-12, ...D.N.map(Math.abs)) : 1;
  const colorOf = (k) => { if (!solved) return 0xb9bec6; const t = Math.abs(D.N[k]) / big; return t <= 1e-9 ? 0xb9bec6 : mix(0xc4c7cc, D.N[k] > 0 ? RED : BLUE, 0.25 + 0.75 * t); };
  const parts = structureModel(D, S, colorOf);
  const span = Math.max(...D.joints.map((j) => j.x)) - Math.min(...D.joints.map((j) => j.x)) || S.Lmax, amp = 0.05 * span;
  if (solved) D.members.forEach((m, k) => parts.push(...ribbonParts(D, k, [[0, D.N[k]], [m.L, D.N[k]]], (0.06 * span) / big, S, 'N')));
  return finishModel({
    parts, hasRebar: false, cracks: [], loads: loadArrows(D, S, parts).concat(solved ? reactionArrows(D, S) : []),
    view: [0.45, 0.4, 1.35], ground: true, motion: 'cycle', noAnim: !solved,
    shows: solved ? [{ id: 'none', label: 'none' }, { id: 'N', label: 'N (member force)' }] : null, showDefault: 'N',
    stresses: solved ? [{ label: 'Member force (kN)', name: 'Member force N', q: 'force', signed: true, note: 'Bars coloured by their force (a force map: this group has no cross-section).', f: (x, y, z, part) => (part.role === 'member' ? D.N[part.member] : null) }] : [],
    loadScale: (s) => ramp(s.t || 0),
    hud: (s) => ['Loads: ' + Math.round(ramp(s.t || 0) * 100) + '%', 'Red: tension, blue: compression'],
    disp: (x, y, z, part, s) => (part.show === 'defl' ? [0, 0, 0] : shapeDisp(D, x, y, part, ramp(s.t || 0), amp)),
    ampText: 'Joint movements by the elastic solve with EA constant, exaggerated.',
    note: solved ? 'Bars: red tension, blue compression, deeper colour for a larger force.' : ''
  });
}


// ---- module 5: deflections. Play: the elastic curve grows from straight to the computed shape (exaggerated),
// with the movements at the points asked counting up.
export function deflectionModel(inp, R) {
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.members.length || !D.solved) return null;
  const S = sizes(D), parts = structureModel(D, S);
  const xs = D.joints.map((j) => j.x), ys = D.joints.map((j) => j.y);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), S.Lmax), amp = 0.08 * span;
  // the deflected shape as a tube (Show: deflection) and the moment ribbons (Show: M)
  if (D.shape) D.members.forEach((m, k) => {
    const sh = D.shape[k]; if (!sh) return;
    const A = D.joints[m.i], c = (D.joints[m.j].x - A.x) / m.L, s = (D.joints[m.j].y - A.y) / m.L;
    parts.push(P(TUBE(sh.x.map((x, n) => [A.x + c * x + sh.dx[n] * amp, A.y + s * x + sh.dy[n] * amp, 0]), S.wid * 0.18, 8), 'plate', { role: 'diagram', show: 'defl', color: 0x2c6fb7, stress: false, shadow: false }));
  });
  const hasM = D.mem && D.mem.some((m) => m.st.some((r) => Math.abs(r[3]) > 1e-9));
  if (hasM) {
    const big = Math.max(1e-12, ...D.mem.flatMap((m) => m.st.map((r) => Math.abs(r[3]))));
    D.mem.forEach((m, k) => parts.push(...ribbonParts(D, k, m.st.map((r) => [r[0], r[3]]), (0.15 * span) / big, S, 'M')));
  }
  if (D.truss && D.N) { const big = Math.max(1e-12, ...D.N.map(Math.abs)); D.members.forEach((m, k) => parts.push(...ribbonParts(D, k, [[0, D.N[k]], [m.L, D.N[k]]], (0.06 * span) / big, S, 'N'))); }
  const shows = [{ id: 'none', label: 'none' }, { id: 'defl', label: 'deflection' }].concat(hasM ? [{ id: 'M', label: 'M (bending moment)' }] : [], D.truss ? [{ id: 'N', label: 'N (member force)' }] : []);
  const fmtv = (x, comp) => (D.sym ? Number(x.toPrecision(4)) + '/' + D.sym : comp === 'rot' ? x.toFixed(5) + ' rad' : (x * 1000).toFixed(2) + ' mm');
  return finishModel({
    parts, hasRebar: false, cracks: [], loads: loadArrows(D, S, parts).concat(reactionArrows(D, S)),
    view: D.beam ? [0.4, 0.35, 1.4] : [0.5, 0.42, 1.3], ground: true, shows, showDefault: 'defl', motion: 'cycle',
    stresses: hasM ? [{ label: 'Bending moment (kN·m)', name: 'Bending moment M', q: 'moment', signed: true, signNote: ' (+ sagging)', f: (x, y, z, part) => (part.role === 'member' ? stationValue(D.mem[part.member].st, along(D, part.member, x, y), 3) : null) }]
      : D.truss && D.N ? [{ label: 'Member force (kN)', name: 'Member force N', q: 'force', signed: true, f: (x, y, z, part) => (part.role === 'member' ? D.N[part.member] : null) }] : [],
    loadScale: (s) => ramp(s.t || 0),
    hud: (s) => { const g = ramp(s.t || 0); return (D.P || []).map((p) => p.label + ': ' + (D.beam ? '' : 'Δx ' + fmtv(p.d.dx * g, 'dx') + ', ') + 'Δy ' + fmtv(p.d.dy * g, 'dy') + (D.truss || D.joints[p.joint].hinge ? '' : ', θ ' + fmtv(p.d.rot * g, 'rot'))); },
    disp: (x, y, z, part, s) => (part.show === 'defl' ? [0, 0, 0] : shapeDisp(D, x, y, part, ramp(s.t || 0), amp)),
    ampText: 'Displacements exaggerated.',
    note: 'Show: deflection draws the elastic curve to an exaggerated scale; press Play to see it grow.'
  });
}


// ---- module 6: influence lines and moving loads. A truck (7.4) drives along +x across the deck and leaves; the
// influence line of the first function stands behind the structure as a ribbon with a marker under each axle; the
// HUD counts the response and its running maximum; the structure deflects under the axles (EI, EA constant).
function vehicleParts(T, S, k, yDeck, x0) {
  // built with the front axle at x = x0, facing +x; every part has piece 'veh'
  const out = [], V = (geoms, color, extra) => out.push(P(geoms, 'plate', Object.assign({ role: 'vehicle', piece: 'veh', color, stress: false }, extra || {})));
  const r = 0.45 * k, yc = yDeck + r * 2.05, W2 = 1.15 * k, len = T.len;
  const tyre = (x, z0, z1) => V(CY([x, yDeck + r, z0], [x, yDeck + r, z1], r, 1, 18), 0x222428);
  const hub = (x, z0, z1) => V(CY([x, yDeck + r, z0], [x, yDeck + r, z1], r * 0.45, 1, 12), 0xd7d9dc);
  T.axles.forEach((a) => {
    const x = x0 - a.off, dual = a.P > 100;
    [-1, 1].forEach((sd) => {
      const zo = sd * W2, zi = sd * (W2 - (dual ? 0.62 : 0.32) * k);
      tyre(x, Math.min(zo, zi), Math.max(zo, zi));
      hub(x, sd > 0 ? zo : zo - 0.03 * k, sd > 0 ? zo + 0.03 * k : zo);
    });
    V(CY([x, yDeck + r, -W2 + 0.1 * k], [x, yDeck + r, W2 - 0.1 * k], r * 0.18, 1, 8), 0x55595f);
  });
  if (T.kind === 'weight' || T.kind === 'cart') {
    // a small cart (single load) or a unit weight
    V(BX(x0 - 0.9 * k, x0 + 0.9 * k, yDeck + r * 1.6, yDeck + r * 1.6 + 0.35 * k, -W2 * 0.9, W2 * 0.9), 0x2f6fd0);
    V(BX(x0 - 0.45 * k, x0 + 0.45 * k, yDeck + r * 1.6 + 0.35 * k, yDeck + r * 1.6 + 1.1 * k, -0.45 * k, 0.45 * k), T.kind === 'weight' ? 0x6b7078 : 0xd0473f);
    return out;
  }
  // chassis
  V(BX(x0 - len - 0.9 * k, x0 + 1.2 * k, yDeck + r * 1.55, yDeck + r * 1.55 + 0.22 * k, -0.7 * k, 0.7 * k), 0x3a3d42);
  // cab with a rounded front (two boxes), windscreen, headlights
  V(BX(x0 - 0.8 * k, x0 + 1.05 * k, yc, yc + 1.55 * k, -W2, W2), 0xd0473f);
  V(BX(x0 + 1.05 * k, x0 + 1.35 * k, yc, yc + 1.05 * k, -W2 * 0.94, W2 * 0.94), 0xd0473f);
  V(BX(x0 + 0.86 * k, x0 + 1.08 * k, yc + 0.95 * k, yc + 1.45 * k, -W2 * 0.9, W2 * 0.9), 0x1d2a36, { opacity: 0.7 });
  [-1, 1].forEach((sd) => V(BX(x0 + 1.35 * k, x0 + 1.4 * k, yc + 0.25 * k, yc + 0.45 * k, sd * 0.55 * k - 0.16 * k, sd * 0.55 * k + 0.16 * k), 0xfff3b0));
  if (T.kind === 'flatbed') {
    V(BX(x0 - len - 0.6 * k, x0 - 0.9 * k, yc, yc + 0.18 * k, -W2, W2), 0x8a6a46);
    const n = Math.max(1, Math.round((len - 0.3) / (1.2 * k)));
    for (let q = 0; q < n; q++) { const a = x0 - 0.95 * k - ((len - 0.3 * k) * (q + 0.1)) / n, b = a - ((len - 0.3 * k) * 0.8) / n; V(BX(b, a, yc + 0.18 * k, yc + 0.18 * k + 0.8 * k, -W2 * 0.8, W2 * 0.8), 0xc89b5a); }
  } else if (len > 1.2 * k) {
    V(BX(x0 - len - 0.7 * k, x0 - 0.95 * k, yc, yc + 2.0 * k, -W2 * 1.02, W2 * 1.02), 0xe4e6e9);
  }
  return out;
}
const ordAt = (pts, x) => { if (!pts || x < pts[0].x - 1e-9 || x > pts[pts.length - 1].x + 1e-9) return 0; for (let n = 0; n + 1 < pts.length; n++) if (x <= pts[n + 1].x + 1e-12) { const a = pts[n], b = pts[n + 1]; return b.x - a.x < 1e-12 ? a.yr : a.yr + ((b.yl - a.yr) * (x - a.x)) / (b.x - a.x); } return pts[pts.length - 1].yl; };

export function influenceModel(inp, R) {
  const D = R.diagram || {};
  if (!D.joints || !D.members || !D.members.length || !D.solved || !D.travel) return null;
  const T = D.travel, S = sizes(D);
  const span = Math.max(T.x1 - T.x0, 1e-3), k = clamp(span / 15, 0.12, 1);
  let parts = structureModel(D, S);
  if (D.mode === 'truss') {
    // a through truss: the plane truss drawn on both sides of the deck
    const zt = 1.15 * k * 1.35 + S.bar;
    const shift = (pt, dz) => Object.assign({}, pt, { geoms: pt.geoms.map((g) => {
      const q = Object.assign({}, g);
      if (g.o) q.o = [g.o[0], g.o[1], g.o[2] + dz];
      if (g.min) { q.min = [g.min[0], g.min[1], g.min[2] + dz]; q.max = [g.max[0], g.max[1], g.max[2] + dz]; }
      if (g.a) { q.a = [g.a[0], g.a[1], g.a[2] + dz]; q.b = [g.b[0], g.b[1], g.b[2] + dz]; }
      if (g.pts) q.pts = g.pts.map((p) => [p[0], p[1], p[2] + dz]);
      return q;
    }) });
    parts = parts.flatMap((pt) => [shift(pt, -zt), shift(pt, zt)]);
    D.joints.forEach((j) => { if (Math.abs(j.y - (D.deckY || 0)) < 1e-9) parts.push(P(BX(j.x - S.bar, j.x + S.bar, j.y - S.bar, j.y + S.bar, -zt, zt), 'steel', { role: 'joint', joint: D.joints.indexOf(j), color: 0x8f96a0 })); });
  }
  const truss = D.mode === 'truss', yd = truss ? D.deckY : 0;
  const yTop = yd + (truss ? S.bar / 2 : S.dep / 2);
  const slab = Math.max(0.04 * k, S.bar * 0.6), W2 = 1.15 * k;
  // the deck: a thin slab (stringers on floor beams for a floor system)
  if (D.floor) {
    const yS = yTop + 0.25 * k;
    D.floor.forEach((x) => parts.push(P(BX(x - 0.12 * k, x + 0.12 * k, yTop, yS, -W2 * 1.3, W2 * 1.3), 'steel', { role: 'deck', color: 0x8f96a0, stress: false })));
    [-0.6, 0.6].forEach((zz) => parts.push(P(BX(T.x0, T.x1, yS, yS + 0.18 * k, zz * W2 - 0.08 * k, zz * W2 + 0.08 * k), 'steel', { role: 'deck', color: 0xa9afb7, stress: false })));
  }
  const yDeck = (D.floor ? yTop + 0.43 * k : yTop) + slab;
  parts.push(P(BX(T.x0, T.x1, yDeck - slab, yDeck, -W2 * 1.35, W2 * 1.35), 'concrete', { role: 'deck', stress: false, opacity: 0.55 }));
  // the vehicle at the middle of its trip (static view)
  const frontAt = (u) => T.x0 + (T.x1 - T.x0 + T.len) * u;
  const base = frontAt(0.5);
  parts.push(...vehicleParts(T, S, k, yDeck, base));
  // the influence line of the first function, behind the structure, with a marker under each axle
  const F = (D.fns || [])[0];
  const zIL = -(W2 * 1.35 + 0.8 * k + S.wid);
  let scIL = 0, yIL = 0;
  if (F) {
    const big = Math.max(1e-12, ...F.pts.flatMap((p) => [Math.abs(p.yl), Math.abs(p.yr)]));
    scIL = (0.18 * span) / big; yIL = yDeck;
    const pts = []; F.pts.forEach((p, n) => { if (n) pts.push([p.x, p.yl]); pts.push([p.x, p.yr]); });
    const pos = [], neg = [];
    for (let n = 0; n + 1 < pts.length; n++) {
      let [xa, va] = pts[n], [xb, vb] = pts[n + 1];
      if (xb - xa < 1e-12) continue;
      const add = (a, b, ya, yb) => { const loop = [[a, 0], [b, 0], [b, yb * scIL], [a, ya * scIL]]; (ya + yb >= 0 ? pos : neg).push(EXT([loop], [0, yIL, zIL], [0, 0, 1], [1, 0, 0], [0, 1, 0], 0.02 * k, 1)); };
      if (va * vb < 0) { const xz = xa + (va / (va - vb)) * (xb - xa); add(xa, xz, va, 0); add(xz, xb, 0, vb); } else add(xa, xb, va, vb);
    }
    if (pos.length) parts.push(P(pos, 'plate', { role: 'il', color: 0xd0473f, opacity: 0.5, stress: false, shadow: false }));
    if (neg.length) parts.push(P(neg, 'plate', { role: 'il', color: 0x2f6fd0, opacity: 0.5, stress: false, shadow: false }));
    parts.push(P(BX(T.x0, T.x1, yIL - 0.01 * k, yIL + 0.01 * k, zIL - 0.02 * k, zIL + 0.04 * k), 'steel', { role: 'il', color: 0x55595f, stress: false }));
    T.axles.forEach((a, j) => { const x = base - a.off; parts.push(P(CY([x, yIL + ordAt(F.pts, x) * scIL, zIL - 0.06 * k], [x, yIL + ordAt(F.pts, x) * scIL, zIL + 0.1 * k], 0.12 * k, 1, 14), 'plate', { role: 'marker', axle: j, color: 0x1f9d55, stress: false })); });
  }
  // the movement at u (0 to 1 over the trip); the structure under the axles from the precomputed shapes
  const uOf = (t) => clamp((t - 0.04) / 0.9, 0, 1);
  const amp = (0.03 * span) / Math.max(1e-30, T.big);
  const shapeIdx = (u) => { const f = u * (T.shapes.length - 1), i = Math.floor(f); return [i, Math.min(T.shapes.length - 1, i + 1), f - i]; };
  const memDisp = (kk, x, y, u) => {
    const [i0, i1, w] = shapeIdx(u), a = T.shapes[i0], b = T.shapes[i1];
    const one = (sh) => (sh && sh[kk] ? shapeAt(sh[kk], along(D, kk, x, y)) : [0, 0]);
    const da = one(a), db = one(b);
    return [(da[0] * (1 - w) + db[0] * w) * amp, (da[1] * (1 - w) + db[1] * w) * amp];
  };
  const deckMembers = D.members.map((m, kk) => [m, kk]).filter(([m]) => Math.abs(D.joints[m.i].y - yd) < 1e-9 && Math.abs(D.joints[m.j].y - yd) < 1e-9);
  const deckDy = (x, u) => {
    const hit = deckMembers.find(([m]) => { const a = D.joints[m.i].x, b = D.joints[m.j].x; return x >= Math.min(a, b) - 1e-9 && x <= Math.max(a, b) + 1e-9; });
    return hit ? memDisp(hit[1], x, yd, u)[1] : 0;
  };
  const response = (front) => (F ? T.axles.reduce((acc, a) => acc + a.P * ordAt(F.pts, front - a.off), 0) : 0);
  const q = F && (F.f.kind === 'M' || F.f.kind === 'Mr') ? ' kN·m' : ' kN';
  const f4 = (x) => String(Number((Math.abs(x) < 1e-9 ? 0 : x).toPrecision(4)));
  return finishModel({
    parts, hasRebar: false, cracks: [],
    loads: T.axles.map((a) => { const r = 0.45 * k, yc = yDeck + r * 2.05; const top = T.kind === 'weight' || T.kind === 'cart' ? yDeck + r * 1.6 + 1.1 * k : T.kind === 'flatbed' ? yc + 1.0 * k : T.len > 1.2 * k ? yc + 2.0 * k : yc + 1.55 * k; return { p: [base - a.off, top + 0.05 * k, 0], dir: [0, -1, 0], len: 1.0 * k, piece: 'veh', color: 0x7a3db8 }; }),
    view: [0.42, 0.42, 1.25], ground: true, motion: 'cycle',
    fitKey: 'il|' + D.joints.length + '|' + T.x0 + '|' + T.x1,
    hud: (s) => {
      const u = uOf(s.t || 0), front = frontAt(u);
      if (!F) return ['Truck at x = ' + f4(front) + ' m (front axle)'];
      let run = -Infinity; for (let n = 0; n <= 60; n++) run = Math.max(run, response(frontAt((u * n) / 60)));
      const best = (R.results || []).find((r) => r.label === F.f.label + ' max');
      return [F.f.label + ' now: ' + f4(response(front)) + q + '   running max: ' + f4(run) + q + (best ? '   (largest, from the loading positions: ' + f4(best.value) + q + ')' : ''),
        (T.kind === 'flatbed' ? 'Uniform live load on a flatbed of the loaded length (' + f4(T.loaded) + ' m)' : T.kind === 'truck' ? 'Axles: ' + T.axles.map((a) => f4(a.P)).join(', ') + ' kN' : 'Load: ' + f4(T.axles[0].P) + ' kN') + '; deflections exaggerated'];
    },
    disp(x, y, z, part, s) {
      const u = uOf(s.t || 0), front = frontAt(u), dx = front - base;
      if (part.piece === 'veh' || part.role === 'vehicle') {
        // the vehicle stays rigid: it sits on the mean deflection under its axles
        const on = T.axles.map((a) => front - a.off).filter((xa) => xa >= T.x0 && xa <= T.x1);
        return [dx, on.length ? on.reduce((acc, xa) => acc + deckDy(xa, u), 0) / on.length : 0, 0];
      }
      if (part.role === 'marker' && F) { const a = T.axles[part.axle], xb = base - a.off, xn = xb + dx; return [dx, (ordAt(F.pts, xn) - ordAt(F.pts, xb)) * scIL, 0]; }
      if (part.role === 'il' || part.role === 'support' || part.piece === 'S') return [0, 0, 0];
      if (part.role === 'deck') return [0, deckDy(clamp(x, T.x0, T.x1), u), 0];
      if (part.member != null) { const d = memDisp(part.member, x, y, u); return [d[0], d[1], 0]; }
      if (part.joint != null) { const kk = D.members.findIndex((m) => m.i === part.joint || m.j === part.joint); if (kk < 0) return [0, 0, 0]; const m = D.members[kk], J = D.joints[part.joint]; const d = memDisp(kk, J.x, J.y, u); void m; return [d[0], d[1], 0]; }
      return [0, 0, 0];
    },
    ampText: 'The structure deflects under the axles (EI and EA constant, exaggerated).',
    note: F ? 'Behind the structure: the influence line of ' + F.f.label + ' (red +, blue −). Press Play: the truck crosses and a marker follows each axle on the line.' : 'Press Play: the truck crosses the beam.'
  });
}
export { TUBE };
