// Structural Theory engine: cross-check by the direct stiffness method of Matrix Analysis (hand-off THEORY 4.9).
// Runs ../matrix/dsm.js on the same structure (frame elements, EA = 10⁶, EI = 1; truss members released at both
// ends) and returns the largest relative difference of the reactions from the statics solve. Pure.
import { analyse } from '../matrix/dsm.js';
import { restraintOf } from './model.js';

const SUP = { free: 'free', pin: 'hinge', rollerY: 'rollerY', rollerX: 'rollerX', fixed: 'fixed', guidedX: 'guidedX', guidedY: 'guidedY', inclined: 'inclined' };
const KIND = { px: 'px', py: 'py', m: 'm', wx: 'wx', wy: 'wy' };

export function stiffnessModel(md) {
  const joints = md.joints.map((jt, n) => {
    const rs = restraintOf(jt), held = rs === 'incl' ? [0, 0, 0] : rs;
    // a joint load in a held direction goes straight into the reaction: leave it out here (added back below)
    return { id: n + 1, x: jt.x, y: jt.y, support: SUP[jt.support], angle: jt.angle,
      FX: held[0] ? 0 : jt.FX, FY: held[1] ? 0 : jt.FY, M: held[2] ? 0 : jt.M };
  });
  const members = md.members.map((mm, k) => ({ id: k + 1, i: mm.i + 1, j: mm.j + 1, E: 1, A: 1e6, I: 1,
    release: mm.type === 'truss' || (mm.ri && mm.rj) ? 'both' : mm.ri ? 'i' : mm.rj ? 'j' : 'none' }));
  const items = {};
  md.members.forEach((mm, k) => {
    items[k + 1] = mm.items.map((it) => (it.k === 'm' ? { kind: 'm', a: it.a, M: it.C } : it.k === 'px' || it.k === 'py' ? { kind: KIND[it.k], a: it.a, P: it.P }
      : { kind: KIND[it.k], a: it.a, b: it.b, w1: it.w1, w2: it.w2 }));
  });
  return { kind: 'frame', joints, members, items };
}

// reac: the statics reactions { <joint id>: { Rx, Ry, M, R } }.
export function crossCheck(md, reac) {
  let res;
  try { res = analyse(stiffnessModel(md)); } catch (e) { return { ok: false, rel: NaN, error: e.message }; }
  if (!res || !res.ok) return { ok: false, rel: NaN, error: (res && res.errors && res.errors[0]) || 'not solved' };
  let big = 0, diff = 0;
  res.reactions.forEach((r) => {
    if (r.clamp) return;
    const jt = md.joints[r.joint - 1], t = reac[jt.id] || {}, rs = restraintOf(jt);
    let mine;
    if (r.normal) mine = t.R;
    else if (r.incl) mine = r.d === 0 ? t.Rx : t.Ry;
    else mine = r.d === 0 ? t.Rx : r.d === 1 ? t.Ry : t.M;
    if (mine == null) return;
    // the stiffness model left out joint loads in held directions: its reaction includes them
    if (rs !== 'incl' && !r.incl) mine += r.d === 0 ? jt.FX : r.d === 1 ? jt.FY : jt.M;
    big = Math.max(big, Math.abs(r.value), Math.abs(mine));
    diff = Math.max(diff, Math.abs(r.value - mine));
  });
  return { ok: true, rel: big ? diff / big : 0, res };
}
