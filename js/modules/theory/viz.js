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
export { TUBE };
