// Structural Theory engine: input normalising (hand-off THEORY 4.2, 4.3). Pure, no rounding.
//
// buildModel(input) -> { mode, joints, jidx, members, mid, errors, warnings, notes }
//   joints[n]  = { id, x, y, support, angle, hinge, FX, FY, M, dx, dy, rot }        (kN, m, rad)
//   members[k] = { id, i, j (joint indices), L, c, s, type: 'frame' | 'truss', ri, rj, items, E, I, A, dT, dL }
// Beam mode: members are the spans between consecutive joints sorted by x (unless members are listed), and
// loads use global x: { type: 'point', x, P, angle? }, { type: 'couple', x, C }, { type: 'dist', x1, x2, w1, w2? }.
import { num, memberItems } from './loads.js';

export const SUPPORTS = ['free', 'pin', 'rollerY', 'rollerX', 'fixed', 'guidedX', 'guidedY', 'inclined'];
export const SUPPORT_WORDS = {
  free: 'Free', pin: 'Pin (hinged support)', rollerY: 'Roller (vertical reaction)', rollerX: 'Roller (horizontal reaction)', fixed: 'Fixed',
  guidedX: 'Guided (slides in X)', guidedY: 'Guided (slides in Y)', inclined: 'Inclined roller'
};
// Restrained global directions (x, y, rotation); an inclined roller restrains its surface normal only.
export const RESTRAINT = { free: [0, 0, 0], pin: [1, 1, 0], rollerY: [0, 1, 0], rollerX: [1, 0, 0], fixed: [1, 1, 1], guidedX: [0, 1, 1], guidedY: [1, 0, 1] };
export const restraintOf = (j) => (j.support === 'inclined' ? 'incl' : RESTRAINT[j.support] || RESTRAINT.free);

const blank = (v) => v === '' || v == null;
const label = (v) => (v == null ? '' : String(v).trim());

export function buildModel(input) {
  const mode = input.mode === 'beam' || input.mode === 'truss' ? input.mode : input.mode === 'frame' ? 'frame' : input.mode || 'frame';
  const beam = mode === 'beam', truss = mode === 'truss';
  const errors = [], warnings = [], notes = [];
  const rows = Array.isArray(input.joints) ? input.joints : [];
  const joints = rows.map((r, n) => ({
    id: label(r.id) || String.fromCharCode(65 + n), x: num(r.x, NaN), y: beam ? 0 : num(r.y, NaN),
    support: SUPPORTS.includes(r.support) ? r.support : r.support === 'roller' ? 'rollerY' : r.support === 'hinge' ? 'pin' : 'free',
    angle: num(r.angle), hinge: !truss && (r.hinge === true || r.hinge === 'true' || r.hinge === 'yes'),
    FX: num(r.FX), FY: num(r.FY), M: num(r.M), dx: num(r.dx), dy: num(r.dy), rot: num(r.rot),
    settled: !blank(r.dx) || !blank(r.dy) || !blank(r.rot)
  }));
  const jidx = new Map();
  joints.forEach((j, n) => {
    if (!isFinite(j.x) || !isFinite(j.y)) errors.push('Joint ' + j.id + ' needs ' + (beam ? 'its x' : 'its x and y') + '.');
    if (/\./.test(j.id)) errors.push('Joint label ' + j.id + ' may not contain a dot.');
    if (jidx.has(j.id)) errors.push('Joint label ' + j.id + ' is used twice.');
    else jidx.set(j.id, n);
  });
  if (joints.length < 2) errors.push('Give at least two joints.');
  if (joints.length > 60) warnings.push('More than 60 joints: the drawing and the worked solution may be slow.');

  // members
  let mrows = Array.isArray(input.members) && input.members.length ? input.members : null;
  if (beam && !mrows && !errors.length) {
    const order = joints.map((j, n) => n).sort((a, b) => joints[a].x - joints[b].x);
    mrows = order.slice(1).map((b, k) => ({ i: joints[order[k]].id, j: joints[b].id }));
  }
  const members = [], mid = new Map();
  (mrows || []).forEach((r, k) => {
    const a = label(r.i), b = label(r.j);
    if (!jidx.has(a) || !jidx.has(b)) { errors.push('Member ' + (k + 1) + ' refers to joint ' + (!jidx.has(a) ? a || '(blank)' : b || '(blank)') + ', which is not in the joint table.'); return; }
    const i = jidx.get(a), j = jidx.get(b), dx = joints[j].x - joints[i].x, dy = joints[j].y - joints[i].y, L = Math.hypot(dx, dy);
    const id = label(r.id) || a + b;
    if (!(L > 1e-9)) { errors.push('Member ' + id + ' has zero length.'); return; }
    if (mid.has(id)) { errors.push('Member label ' + id + ' is used twice.'); return; }
    const type = truss ? 'truss' : r.type === 'truss' ? 'truss' : 'frame';
    const rel = r.release || 'none';
    let ri = rel === 'i' || rel === 'both', rj = rel === 'j' || rel === 'both';
    if (type === 'frame') { if (joints[i].hinge) ri = true; if (joints[j].hinge) rj = true; }
    const pick = (key) => (blank(r[key]) ? (blank(input[key]) ? null : num(input[key])) : num(r[key]));
    mid.set(id, members.length);
    members.push({ id, i, j, L, c: dx / L, s: dy / L, type, ri, rj, items: [], E: pick('E'), I: pick('I'), A: pick('A'), dT: num(r.dT), dL: num(r.dL), raw: r });
  });
  if (!members.length && !errors.length) errors.push('Give at least one member.');
  // joints with no member
  joints.forEach((j, n) => { if (members.length && !members.some((m) => m.i === n || m.j === n)) warnings.push('Joint ' + j.id + ' is not connected to any member.'); });

  // loads
  const loads = Array.isArray(input.loads) ? input.loads : [];
  if (!errors.length) {
    loads.forEach((ld, k) => {
      if (beam && blank(ld.member)) return beamLoad(ld, k);
      const m = members[mid.get(label(ld.member))];
      if (!m) { errors.push('Load ' + (k + 1) + ' is on member ' + label(ld.member) + ', which is not in the member table.'); return; }
      if (truss || m.type === 'truss') { errors.push('Load ' + (k + 1) + ': a truss takes joint loads only.'); return; }
      if (ld.type === 'dist') {
        const a = num(ld.a), b = blank(ld.b) ? m.L : num(ld.b);
        if (b > m.L + 1e-9 || a < -1e-9) warnings.push('Load ' + (k + 1) + ' runs past the end of member ' + m.id + ': it was clipped to the member.');
        m.items.push(...memberItems(m, ld, k, Math.max(0, a), Math.min(m.L, b)));
      } else {
        if (num(ld.a) < -1e-9 || num(ld.a) > m.L + 1e-9) { errors.push('Load ' + (k + 1) + ' is off member ' + m.id + '.'); return; }
        m.items.push(...memberItems(m, ld, k));
      }
    });
  }
  function beamLoad(ld, k) {
    if (ld.type === 'point' || ld.type === 'couple') {
      const x = num(ld.x, NaN);
      const last = members.reduce((b, q) => (!b || joints[q.j].x > joints[b.j].x ? q : b), null);
      const m = members.find((q) => { const x0 = joints[q.i].x, x1 = joints[q.j].x; return (x0 - 1e-9 <= x && x < x1 - 1e-9) || (q === last && Math.abs(x - x1) < 1e-9); });
      if (!m) { errors.push('Load ' + (k + 1) + ' at x = ' + ld.x + ' is outside the beam.'); return; }
      m.items.push(...memberItems(m, ld, k, x - joints[m.i].x));
      return;
    }
    const xa = num(ld.x1, NaN), xb = num(ld.x2, NaN), w1 = num(ld.w1), w2 = blank(ld.w2) ? w1 : num(ld.w2);
    if (!(xb > xa)) { errors.push('Distributed load ' + (k + 1) + ' needs x2 greater than x1.'); return; }
    const x0b = Math.min(...joints.map((j) => j.x)), x1b = Math.max(...joints.map((j) => j.x));
    if (xa < x0b - 1e-9 || xb > x1b + 1e-9) { errors.push('Distributed load ' + (k + 1) + ' runs outside the beam.'); return; }
    const w = (x) => w1 + ((w2 - w1) * (x - xa)) / (xb - xa);
    members.forEach((m) => {
      const x0 = joints[m.i].x, x1 = joints[m.j].x, lo = Math.max(xa, x0), hi = Math.min(xb, x1);
      if (hi - lo > 1e-12) m.items.push(...memberItems(m, Object.assign({}, ld, { w1: w(lo), w2: w(hi) }), k, lo - x0, hi - x0));
    });
  }
  return { mode, beam, truss, joints, jidx, members, mid, loads, errors, warnings, notes, input };
}
