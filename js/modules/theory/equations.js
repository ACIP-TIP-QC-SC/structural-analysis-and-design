// Structural Theory engine: the textbook equations of the worked solution of statics (hand-off THEORY 4.8).
// The numbers come from the determinate solve (statics.js); this file writes them the way the books do: reactions
// one unknown at a time (Kassimali 3.5), the method of joints (4.5) and the method of sections (4.6). Pure.
import { v, u } from '../../core/steps.js';
import { restraintOf } from './model.js';
import { triangleParts } from './loads.js';
import { solveLinear } from './statics.js';

const DEG = Math.PI / 180;
const EPS = 1e-9;

// ---- loads as global forces with their points (for equilibrium equations of any free body)
// Returns [{ fx, fy, x, y, m, label, member, joint, dist: { w, L } }] (m: a couple, counterclockwise +).
export function globalLoads(md) {
  const out = [];
  md.joints.forEach((jt, n) => {
    if (jt.FX) out.push({ fx: jt.FX, fy: 0, x: jt.x, y: jt.y, joint: n, label: 'P' });
    if (jt.FY) out.push({ fx: 0, fy: jt.FY, x: jt.x, y: jt.y, joint: n, label: 'P' });
    if (jt.M) out.push({ fx: 0, fy: 0, x: jt.x, y: jt.y, m: jt.M, joint: n, label: 'M' });
  });
  md.members.forEach((mm, k) => {
    const A = md.joints[mm.i], at = (a) => [A.x + mm.c * a, A.y + mm.s * a];
    const g = (px, py) => [px * mm.c - py * mm.s, px * mm.s + py * mm.c];
    // pair the x and y components of the same source load at the same point
    const pts = new Map();
    mm.items.forEach((it) => {
      if (it.k === 'm') { const [x, y] = at(it.a); out.push({ fx: 0, fy: 0, x, y, m: it.C, member: k, label: 'C' }); return; }
      if (it.k === 'px' || it.k === 'py') {
        const key = it.src + ':' + it.a, o = pts.get(key) || { px: 0, py: 0, a: it.a, src: it.src };
        if (it.k === 'px') o.px += it.P; else o.py += it.P;
        pts.set(key, o); return;
      }
      // distributed: one resultant at the centroid of the load diagram (rectangle and triangle when the load
      // changes sign, where the centroid does not exist)
      const W = ((it.w1 + it.w2) / 2) * (it.b - it.a), sameSign = it.w1 * it.w2 >= 0 && Math.abs(it.w1 + it.w2) > 1e-15;
      const parts = sameSign ? [[W, it.a + ((it.b - it.a) * (it.w1 + 2 * it.w2)) / (3 * (it.w1 + it.w2))]] : triangleParts(it.a, it.b, it.w1, it.w2);
      parts.forEach(([w, p], part) => {
        if (Math.abs(w) < 1e-15) return;
        const key = it.src + ':d' + part + ':' + p.toPrecision(12), o = pts.get(key) || { px: 0, py: 0, a: p, src: it.src, dist: { len: it.b - it.a } };
        if (it.k === 'wx') o.px += w; else o.py += w;
        pts.set(key, o);
      });
    });
    pts.forEach((o) => { const [x, y] = at(o.a), [fx, fy] = g(o.px, o.py); if (Math.abs(fx) + Math.abs(fy) > 1e-15) out.push({ fx, fy, x, y, member: k, label: o.dist ? 'W' : 'P', dist: o.dist || null }); });
  });
  return out;
}

// Unknown reactions with their unit action: { joint, dir, name, ux, uy, um, x, y }.
export function reactionUnknowns(md) {
  const out = [];
  md.joints.forEach((jt, n) => {
    const rs = restraintOf(jt);
    if (rs === 'incl') { const a = jt.angle * DEG; out.push({ joint: n, dir: 'R', name: 'R_' + jt.id, ux: -Math.sin(a), uy: Math.cos(a), um: 0, x: jt.x, y: jt.y }); return; }
    if (rs[0]) out.push({ joint: n, dir: 'Rx', name: jt.id + '_x', ux: 1, uy: 0, um: 0, x: jt.x, y: jt.y });
    if (rs[1]) out.push({ joint: n, dir: 'Ry', name: jt.id + '_y', ux: 0, uy: 1, um: 0, x: jt.x, y: jt.y });
    if (rs[2]) out.push({ joint: n, dir: 'M', name: 'M_' + jt.id, ux: 0, uy: 0, um: 1, x: jt.x, y: jt.y });
  });
  return out;
}
const valueOf = (reac, md, r) => { const t = reac[md.joints[r.joint].id] || {}; return r.dir === 'R' ? t.R : t[r.dir]; };

// The parts of a structure on each side of an internal hinge (cut the member ends released at the joint).
function hingeParts(md, n) {
  const ends = [];
  md.members.forEach((mm, k) => { if (mm.type !== 'frame') return; if (mm.i === n && mm.ri) ends.push(k); if (mm.j === n && mm.rj) ends.push(k); });
  if (ends.length < 2) return [];
  // connected components of the members, with the hinge joint shared but not connecting
  const comp = new Array(md.members.length).fill(-1);
  let c = 0;
  md.members.forEach((m0, k0) => {
    if (comp[k0] >= 0) return;
    const stack = [k0]; comp[k0] = c;
    while (stack.length) {
      const k = stack.pop(), mm = md.members[k];
      [mm.i, mm.j].forEach((jn) => {
        if (jn === n) return;
        md.members.forEach((q, kq) => { if (comp[kq] < 0 && (q.i === jn || q.j === jn)) { comp[kq] = c; stack.push(kq); } });
      });
    }
    c++;
  });
  const parts = [];
  for (let p = 0; p < c; p++) {
    const mems = comp.map((x, k) => (x === p ? k : -1)).filter((k) => k >= 0);
    if (!mems.some((k) => ends.includes(k))) continue;
    const joints = new Set(); mems.forEach((k) => { joints.add(md.members[k].i); joints.add(md.members[k].j); });
    if (joints.size < 2) continue;
    parts.push({ mems, joints });
  }
  return parts.length >= 2 ? parts : [];
}

// One equation: coefficients of the unknowns and the load term (Σ load contribution), with its written terms.
function equation(kind, md, unknowns, loads, O, part) {
  const inPart = (r) => !part || part.joints.has(r.joint);
  const loadIn = (l) => !part || (l.member != null ? part.mems.includes(l.member) : part.joints.has(l.joint));
  const coef = unknowns.map((r) => {
    if (!inPart(r)) return 0;
    if (kind === 'Fx') return r.ux;
    if (kind === 'Fy') return r.uy;
    return r.um + (r.x - O[0]) * r.uy - (r.y - O[1]) * r.ux;       // moment about O (counterclockwise +)
  });
  let c = 0;
  const lterms = [];
  loads.forEach((l) => {
    if (!loadIn(l)) return;
    let t;
    if (kind === 'Fx') t = l.fx; else if (kind === 'Fy') t = l.fy;
    else t = (l.m || 0) + (l.x - O[0]) * l.fy - (l.y - O[1]) * l.fx;
    if (Math.abs(t) > 1e-12) { c += t; lterms.push({ l, t, arms: O ? [l.x - O[0], l.y - O[1]] : [0, 0] }); }
  });
  return { kind, O: O || { label: '' }, part, coef, c, lterms };
}

// Tokens of one equation: Σ ... = term + term ... = 0 (moments: force × arm with the sign of its turning).
function eqTokens(e, unknowns, md, label) {
  const toks = [label + ':  '];
  let first = true;
  const sign = (x) => { const s = x < 0 ? (first ? '−' : ' − ') : first ? '' : ' + '; first = false; return s; };
  e.coef.forEach((cf, k) => {
    if (Math.abs(cf) < EPS) return;
    const r = unknowns[k], mag = Math.abs(cf);
    if (e.kind === 'M' && r.dir !== 'M') {
      toks.push(sign(cf), r.name, '(', v(mag, 'length_m'), ')');
    } else if (Math.abs(mag - 1) < 1e-12) toks.push(sign(cf), r.name);
    else toks.push(sign(cf), v(mag, 'ratio'), r.name);
  });
  e.lterms.forEach(({ l, t, arms }) => {
    if (e.kind !== 'M') { toks.push(sign(t), v(Math.abs(t), 'force')); return; }
    if (l.m && Math.abs(l.fx) + Math.abs(l.fy) < 1e-15) { toks.push(sign(t), v(Math.abs(l.m), 'moment')); return; }
    // a force: its two components times their arms
    const a = arms[0] * l.fy, b = -arms[1] * l.fx;
    [[a, l.fy, arms[0]], [b, l.fx, arms[1]]].forEach(([mo, f, arm]) => {
      if (Math.abs(mo) < 1e-12) return;
      toks.push(sign(mo), v(Math.abs(f), 'force'), '(', v(Math.abs(arm), 'length_m'), ')');
    });
  });
  if (first) toks.push('0');
  toks.push(' = 0');
  return toks;
}
const sym = (kind, O, md, part, hingeId) => (kind === 'Fx' ? 'ΣFx = 0' : kind === 'Fy' ? 'ΣFy = 0' : part ? 'ΣM' + hingeId + ' (' + [...part.joints].map((n) => md.joints[n].id).join('') + ') = 0' : 'ΣM about ' + O.label + ' = 0');

// Direction words of a reaction value.
export function arrowOf(r, val) {
  if (!(Math.abs(val) > 1e-9)) return '';
  if (r.dir === 'M') return val >= 0 ? '↺' : '↻';
  if (r.dir === 'Rx') return val >= 0 ? '→' : '←';
  if (r.dir === 'Ry') return val >= 0 ? '↑' : '↓';
  const a = Math.atan2(r.uy * Math.sign(val || 1), r.ux * Math.sign(val || 1)) / DEG;
  const dirs = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];
  return dirs[(Math.round(((a + 360) % 360) / 45)) % 8];
}

// The reactions, one unknown at a time (Kassimali 3.5 procedure). rec: the step recorder; reac: the solved values.
export function writeReactions(rec, md, reac, clause = 'theory.st.equilibrium') {
  const unknowns = reactionUnknowns(md), loads = globalLoads(md);
  if (!unknowns.length) return;
  // candidate equations
  const cands = [];
  cands.push(equation('Fx', md, unknowns, loads), equation('Fy', md, unknowns, loads));
  const pts = [];
  md.joints.forEach((jt) => pts.push({ p: [jt.x, jt.y], label: jt.id }));
  // intersections of two reaction lines
  const forceR = unknowns.filter((r) => r.dir !== 'M');
  for (let a = 0; a < forceR.length; a++) for (let b = a + 1; b < forceR.length; b++) {
    const A = forceR[a], B = forceR[b], cr = A.ux * B.uy - A.uy * B.ux;
    if (Math.abs(cr) < 1e-9 || A.joint === B.joint) continue;
    const t = ((B.x - A.x) * B.uy - (B.y - A.y) * B.ux) / cr, P = [A.x + t * A.ux, A.y + t * A.uy];
    if (!pts.some((q) => Math.hypot(q.p[0] - P[0], q.p[1] - P[1]) < 1e-9)) pts.push({ p: P, label: 'the point where the lines of ' + A.name + ' and ' + B.name + ' meet' });
  }
  pts.forEach((q) => { const e = equation('M', md, unknowns, loads, q.p); e.O.label = q.label; cands.push(e); });
  const conds = [];
  md.joints.forEach((jt, n) => hingeParts(md, n).forEach((part) => { const e = equation('M', md, unknowns, loads, [jt.x, jt.y], part); e.hinge = jt.id; e.O.label = jt.id; conds.push(e); }));
  cands.push(...conds);
  // the solved values
  const val = unknowns.map((r) => valueOf(reac, md, r) || 0);
  const known = unknowns.map(() => false);
  const used = new Set();
  const nOpen = (e) => e.coef.filter((cf, k) => Math.abs(cf) > EPS && !known[k]).length;
  let guard = 0;
  while (known.some((x) => !x) && guard++ < 100) {
    // prefer a moment equation about the point where the most unknown reactions meet, then the force sums
    let best = null, bestScore = -Infinity;
    cands.forEach((e, idx) => {
      if (used.has(idx) || nOpen(e) !== 1) return;
      const meets = e.kind === 'M' ? unknowns.filter((r, k) => !known[k] && r.dir !== 'M' && Math.abs(e.coef[k]) < EPS).length : -1;
      const score = (e.kind === 'M' ? 100 : 0) + meets * 2 + (e.part ? 1 : 0);
      if (score > bestScore) { bestScore = score; best = idx; }
    });
    if (best == null) {
      // no single unknown: two equations in the same two open unknowns are solved together (Kassimali Ex. 3.11)
      const open = unknowns.map((r, k) => k).filter((k) => !known[k]);
      let pair = null;
      cands.forEach((e1, i1) => { if (pair || used.has(i1) || nOpen(e1) !== 2) return;
        const ks = open.filter((k) => Math.abs(e1.coef[k]) > EPS);
        cands.forEach((e2, i2) => { if (pair || i2 <= i1 || used.has(i2) || nOpen(e2) !== 2) return;
          if (!ks.every((k) => Math.abs(e2.coef[k]) > EPS)) return;
          const det2 = e1.coef[ks[0]] * e2.coef[ks[1]] - e1.coef[ks[1]] * e2.coef[ks[0]];
          if (Math.abs(det2) > 1e-9 * Math.max(1, Math.abs(e1.coef[ks[0]] * e2.coef[ks[1]]))) pair = [i1, i2, ks];
        }); });
      if (!pair) break;
      const [i1, i2, ks] = pair, e1 = cands[i1], e2 = cands[i2];
      used.add(i1); used.add(i2); ks.forEach((k) => { known[k] = true; });
      const l1 = sym(e1.kind, e1.O, md, e1.part, e1.hinge ? '_' + e1.hinge : ''), l2 = sym(e2.kind, e2.O, md, e2.part, e2.hinge ? '_' + e2.hinge : '');
      rec.add('Reactions ' + ks.map((k) => unknowns[k].name).join(' and ') + ' together', [l1 + ' and ' + l2 + ': no equation has a single unknown, so these two are solved together'],
        eqTokens(e1, unknowns, md, l1.replace(' = 0', '')).concat([';   '], eqTokens(e2, unknowns, md, l2.replace(' = 0', ''))),
        ks.flatMap((k, n) => [n ? ',  ' : '', unknowns[k].name + ' = ', u(Math.abs(val[k]), unknowns[k].dir === 'M' ? 'moment' : 'force'), ' ' + arrowOf(unknowns[k], val[k])]),
        e1.part || e2.part ? 'theory.st.condition' : clause);
      continue;
    }
    used.add(best);
    const e = cands[best], k = e.coef.findIndex((cf, kk) => Math.abs(cf) > EPS && !known[kk]);
    known[k] = true;
    const r = unknowns[k], lab = sym(e.kind, e.O, md, e.part, e.hinge ? '_' + e.hinge : '');
    rec.add('Reaction ' + r.name + (e.part ? ' (equation of condition at hinge ' + e.hinge + ')' : ''), [lab], eqTokens(e, unknowns, md, lab.replace(' = 0', '')),
      [r.name + ' = ', u(Math.abs(val[k]), r.dir === 'M' ? 'moment' : 'force'), ' ' + arrowOf(r, val[k])], e.part ? 'theory.st.condition' : clause,
      e.part ? 'The part ' + [...e.part.joints].map((n) => md.joints[n].id).join('') + ' turns freely about the hinge, so the moments of its forces about ' + e.hinge + ' add up to zero.' : '');
  }
  // remaining unknowns together
  if (known.some((x) => !x)) {
    const open = unknowns.map((r, k) => k).filter((k) => !known[k]);
    const sys = [];
    cands.forEach((e, idx) => { if (!used.has(idx) && open.some((k) => Math.abs(e.coef[k]) > EPS) && sys.length < open.length) {
      const A = sys.map((s) => open.map((k) => s.coef[k])).concat([open.map((k) => e.coef[k])]);
      if (rankSmall(A) === A.length) { sys.push(e); used.add(idx); }
    } });
    const lines = sys.map((e) => eqTokens(e, unknowns, md, sym(e.kind, e.O, md, e.part, e.hinge ? '_' + e.hinge : '').replace(' = 0', '')));
    const flat = []; lines.forEach((l, k) => { if (k) flat.push(';   '); flat.push(...l); });
    rec.add('Reactions ' + open.map((k) => unknowns[k].name).join(', ') + ' together', ['No equation has a single unknown left: the equations are solved together'], flat,
      open.flatMap((k, n) => [n ? ',  ' : '', unknowns[k].name + ' = ', u(Math.abs(val[k]), unknowns[k].dir === 'M' ? 'moment' : 'force'), ' ' + arrowOf(unknowns[k], val[k])]), clause);
    open.forEach((k) => { known[k] = true; });
  }
  // a check with an unused equation
  const chk = cands.find((e, idx) => !used.has(idx) && e.coef.some((cf) => Math.abs(cf) > EPS));
  if (chk) {
    const res = chk.coef.reduce((s, cf, k) => s + cf * val[k], 0) + chk.c;
    const lab = sym(chk.kind, chk.O, md, chk.part, chk.hinge ? '_' + chk.hinge : '');
    rec.add('Check', [lab], eqTokens(chk, unknowns, md, lab.replace(' = 0', '')), [lab.replace(' = 0', '') + ' = ', v(res, chk.kind === 'M' ? 'moment' : 'force'), Math.abs(res) < 1e-6 * Math.max(1, ...val.map(Math.abs)) ? ' ≈ 0 ✓' : ''], clause);
  }
}
function rankSmall(A) {
  const M = A.map((r) => r.slice()), n = M.length, m = n ? M[0].length : 0;
  let rank = 0;
  for (let c = 0; c < m && rank < n; c++) {
    let p = rank; for (let r = rank + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-9) continue;
    [M[rank], M[p]] = [M[p], M[rank]];
    for (let r = rank + 1; r < n; r++) { const f = M[r][c] / M[rank][c]; for (let k = c; k < m; k++) M[r][k] -= f * M[rank][k]; }
    rank++;
  }
  return rank;
}

// ---- trusses
// Slope of a member from joint a as a small integer triangle where run and rise are whole multiples (3-4-5 ...).
export function slopeText(dx, dy) {
  const ax = Math.abs(dx), ay = Math.abs(dy), L = Math.hypot(ax, ay);
  if (ax < 1e-9 || ay < 1e-9) return null;
  for (let q = 1; q <= 24; q++) {
    const a = (ax / L) * q, b = (ay / L) * q, c = q;
    if (Math.abs(a - Math.round(a)) < 1e-6 && Math.abs(b - Math.round(b)) < 1e-6) return Math.round(a) + '–' + Math.round(b) + '–' + c;
  }
  return null;
}
const tcWord = (N, big) => (Math.abs(N) <= 1e-9 * big ? '0' : N > 0 ? 'T' : 'C');

// Zero-force members by the two rules (two non-collinear members at an unloaded joint; two collinear and a third
// at an unloaded joint), applied repeatedly. Returns [{ member, joint, rule }].
export function zeroForce(md) {
  const found = [], zero = new Set();
  const unloaded = (n) => { const jt = md.joints[n]; return !jt.FX && !jt.FY && restraintOf(jt) !== 'incl' && restraintOf(jt).every((x) => !x); };
  let changed = true;
  while (changed) {
    changed = false;
    md.joints.forEach((jt, n) => {
      if (!unloaded(n)) return;
      const ms = md.members.map((mm, k) => ({ mm, k })).filter(({ mm, k }) => (mm.i === n || mm.j === n) && !zero.has(k));
      const dir = ({ mm }) => { const o = mm.i === n ? mm.j : mm.i, d = [md.joints[o].x - jt.x, md.joints[o].y - jt.y], L = Math.hypot(...d); return [d[0] / L, d[1] / L]; };
      const coll = (a, b) => Math.abs(a[0] * b[1] - a[1] * b[0]) < 1e-9;
      if (ms.length === 2 && !coll(dir(ms[0]), dir(ms[1]))) {
        ms.forEach(({ k }) => { zero.add(k); found.push({ member: k, joint: n, rule: 1 }); }); changed = true;
      } else if (ms.length === 3) {
        const d = ms.map(dir);
        for (let a = 0; a < 3; a++) {
          const b = (a + 1) % 3, c = (a + 2) % 3;
          if (coll(d[a], d[b]) && !coll(d[a], d[c])) { zero.add(ms[c].k); found.push({ member: ms[c].k, joint: n, rule: 2 }); changed = true; break; }
        }
      }
    });
  }
  return found;
}

// Method of joints (Kassimali 4.5): zero-force members first, then joint by joint with at most two unknowns.
// N: member forces (tension +); reac: reactions. Returns the order { member: joint id where it was found }.
export function writeJoints(rec, md, N, reac) {
  const big = Math.max(1e-12, ...N.map(Math.abs));
  const known = new Array(md.members.length).fill(false), where = {};
  const zf = zeroForce(md);
  if (zf.length) {
    zf.forEach((z) => { known[z.member] = true; where[z.member] = md.joints[z.joint].id; });
    rec.add('Zero-force members', ['At an unloaded joint with two non-collinear members, both are zero-force members; at an unloaded joint with two collinear members and a third, the third is a zero-force member'],
      [zf.map((z) => md.members[z.member].id + ' (joint ' + md.joints[z.joint].id + ', rule ' + z.rule + ')').join(', ')], [zf.map((z) => 'F_' + md.members[z.member].id + ' = 0').join(', ')], 'theory.st.zeroForce');
  }
  const unknownAt = (n) => md.members.map((mm, k) => k).filter((k) => (md.members[k].i === n || md.members[k].j === n) && !known[k]);
  const dirFrom = (k, n) => { const mm = md.members[k], o = mm.i === n ? mm.j : mm.i, d = [md.joints[o].x - md.joints[n].x, md.joints[o].y - md.joints[n].y], L = Math.hypot(...d); return { d: [d[0] / L, d[1] / L], raw: d, o }; };
  const done = new Set();
  let guard = 0;
  while (known.some((x) => !x) && guard++ < 400) {
    let pick = -1;
    for (let n = 0; n < md.joints.length && pick < 0; n++) {
      if (done.has(n)) continue;
      const un = unknownAt(n);
      if (!un.length || un.length > 2) continue;
      if (un.length === 2) { const a = dirFrom(un[0], n).d, b = dirFrom(un[1], n).d; if (Math.abs(a[0] * b[1] - a[1] * b[0]) < 1e-9) continue; }
      pick = n;
    }
    if (pick < 0) break;
    done.add(pick);
    const jt = md.joints[pick], un = unknownAt(pick), r = reac[jt.id] || {};
    const terms = (axis) => {
      const toks = [];
      let first = true;
      const add = (val, name, comp) => { if (Math.abs(comp) < 1e-12) return; toks.push(comp < 0 ? (first ? '−' : ' − ') : first ? '' : ' + '); first = false; if (name) { toks.push(Math.abs(Math.abs(comp) - 1) < 1e-12 ? '' : v(Math.abs(comp), 'ratio'), name); } else toks.push(v(Math.abs(val * comp), 'force')); };
      md.members.forEach((mm, k) => {
        if (mm.i !== pick && mm.j !== pick) return;
        const { d } = dirFrom(k, pick), comp = axis ? d[1] : d[0];
        if (known[k] && !un.includes(k)) { if (Math.abs(N[k]) > 1e-9 * big) add(N[k], null, comp); }
        else add(0, 'F_' + mm.id, comp);
      });
      const load = axis ? jt.FY : jt.FX, rv = axis ? (r.Ry != null ? r.Ry : 0) : (r.Rx != null ? r.Rx : 0);
      if (load) add(load, null, 1);
      if (rv) add(rv, null, 1);
      if (first) toks.push('0');
      toks.push(' = 0');
      return toks;
    };
    const slopes = un.map((k) => { const { raw } = dirFrom(k, pick), st = slopeText(raw[0], raw[1]); return st ? md.members[k].id + ' ' + st : null; }).filter(Boolean);
    const res = [];
    un.forEach((k, n) => { known[k] = true; where[k] = jt.id; res.push(n ? ',  ' : '', 'F_' + md.members[k].id + ' = ', u(Math.abs(N[k]), 'force'), ' (' + tcWord(N[k], big) + ')'); });
    rec.add('Joint ' + jt.id, ['ΣFx = 0 and ΣFy = 0 at joint ' + jt.id + ' (member forces drawn as tension, away from the joint)' + (slopes.length ? '; slopes ' + slopes.join(', ') : '')],
      ['ΣFx:  '].concat(terms(0), ['   ΣFy:  '], terms(1)), res, 'theory.st.joints');
  }
  if (known.some((x) => !x)) {
    const rest = md.members.map((mm, k) => k).filter((k) => !known[k]);
    rec.add('Remaining members together', ['This truss has no joint with two unknowns; the joint equations were solved together'], [rest.map((k) => md.members[k].id).join(', ')],
      rest.flatMap((k, n) => [n ? ',  ' : '', 'F_' + md.members[k].id + ' = ', u(Math.abs(N[k]), 'force'), ' (' + tcWord(N[k], big) + ')']), 'theory.st.joints');
    rest.forEach((k) => { known[k] = true; where[k] = 'all joints'; });
  }
  return where;
}

// Method of sections (Kassimali 4.6). cut: member labels; side: optional joint label on the kept side.
// Returns { ok, error, keep (joint set), part } and writes the steps.
export function writeSections(rec, md, N, reac, cut, side) {
  const cutK = cut.map((id) => md.mid.get(String(id))).filter((k) => k != null);
  if (cutK.length !== cut.length) return { ok: false, error: 'The section cuts a member that is not in the member table.' };
  // the two parts
  const comp = new Array(md.joints.length).fill(-1);
  let c = 0;
  md.joints.forEach((j0, n0) => {
    if (comp[n0] >= 0) return;
    const stack = [n0]; comp[n0] = c;
    while (stack.length) { const n = stack.pop(); md.members.forEach((mm, k) => { if (cutK.includes(k)) return; const o = mm.i === n ? mm.j : mm.j === n ? mm.i : -1; if (o >= 0 && comp[o] < 0) { comp[o] = c; stack.push(o); } }); }
    c++;
  });
  if (c !== 2) return { ok: false, error: 'The section must cut the truss into exactly two parts (it makes ' + c + ').' };
  const hasSup = (p) => md.joints.some((jt, n) => comp[n] === p && jt.support !== 'free');
  let keep;
  if (side != null && md.jidx.has(String(side))) keep = comp[md.jidx.get(String(side))];
  else keep = !hasSup(0) && hasSup(1) ? 0 : !hasSup(1) && hasSup(0) ? 1 : comp.filter((x) => x === 0).length <= comp.filter((x) => x === 1).length ? 0 : 1;
  const joints = new Set(md.joints.map((j, n) => n).filter((n) => comp[n] === keep));
  const big = Math.max(1e-12, ...N.map(Math.abs));
  // forces on the kept part: loads and reactions at its joints, and the cut members (tension, away from the part)
  const ext = [];
  joints.forEach((n) => {
    const jt = md.joints[n], r = reac[jt.id] || {};
    if (jt.FX) ext.push({ fx: jt.FX, fy: 0, x: jt.x, y: jt.y, name: 'load at ' + jt.id });
    if (jt.FY) ext.push({ fx: 0, fy: jt.FY, x: jt.x, y: jt.y, name: 'load at ' + jt.id });
    if (r.Rx) ext.push({ fx: r.Rx, fy: 0, x: jt.x, y: jt.y, name: jt.id + '_x' });
    if (r.Ry) ext.push({ fx: 0, fy: r.Ry, x: jt.x, y: jt.y, name: jt.id + '_y' });
  });
  const lines = cutK.map((k) => {
    const mm = md.members[k], inner = joints.has(mm.i) ? mm.i : mm.j, outer = inner === mm.i ? mm.j : mm.i;
    const d = [md.joints[outer].x - md.joints[inner].x, md.joints[outer].y - md.joints[inner].y], L = Math.hypot(...d);
    return { k, p: [md.joints[inner].x, md.joints[inner].y], u: [d[0] / L, d[1] / L], name: 'F_' + mm.id };
  });
  const supIn = [...joints].filter((n) => md.joints[n].support !== 'free').map((n) => md.joints[n].id);
  rec.add('Section', ['Cut members ' + cutK.map((k) => md.members[k].id).join(', ') + '; keep the part with joints ' + [...joints].map((n) => md.joints[n].id).join(', ')],
    supIn.length ? ['The kept part has the supports ' + supIn.join(', ') + ': its reactions from the whole truss are used'] : ['The kept part has no supports, so the reactions are not needed'], null, 'theory.st.trussSections',
    'Each cut member force is drawn as tension, pulling away from the kept part.');
  const solved = new Set();
  const write = (title, kind, O, target) => {
    const toks = [kind === 'M' ? 'ΣM about ' + O.label + ':  ' : kind + ':  '];
    let first = true;
    const add = (val, name, f) => { if (Math.abs(f) < 1e-12) return; toks.push(f < 0 ? (first ? '−' : ' − ') : first ? '' : ' + '); first = false; if (name) toks.push(Math.abs(Math.abs(f) - 1) < 1e-12 ? '' : v(Math.abs(f), kind === 'M' ? 'length_m' : 'ratio'), name); else toks.push(v(Math.abs(f), kind === 'M' ? 'moment' : 'force')); };
    const along = O.dir;
    // a known force in moment form: its components times their arms, "P(arm)"
    const fa = (fx, fy, px, py) => {
      [[(px - O.p[0]) * fy, fy, px - O.p[0]], [-(py - O.p[1]) * fx, fx, py - O.p[1]]].forEach(([mo, f, arm]) => {
        if (Math.abs(mo) < 1e-12) return;
        toks.push(mo < 0 ? (first ? '−' : ' − ') : first ? '' : ' + '); first = false;
        toks.push(v(Math.abs(f), 'force'), '(', v(Math.abs(arm), 'length_m'), ')');
      });
    };
    lines.forEach((l) => {
      const coef = kind === 'M' ? (l.p[0] - O.p[0]) * l.u[1] - (l.p[1] - O.p[1]) * l.u[0] : l.u[0] * along[0] + l.u[1] * along[1];
      if (solved.has(l.k)) { if (Math.abs(N[l.k] * coef) > 1e-12 * big) { if (kind === 'M') fa(N[l.k] * l.u[0], N[l.k] * l.u[1], l.p[0], l.p[1]); else add(0, null, N[l.k] * coef); } }
      else add(0, l.name, coef);
    });
    ext.forEach((f) => { const t = kind === 'M' ? (f.x - O.p[0]) * f.fy - (f.y - O.p[1]) * f.fx : f.fx * along[0] + f.fy * along[1]; if (Math.abs(t) > 1e-12) { if (kind === 'M') fa(f.fx, f.fy, f.x, f.y); else add(0, null, t); } });
    if (first) toks.push('0');
    toks.push(' = 0');
    solved.add(target);
    rec.add(title, [kind === 'M' ? 'ΣM = 0 about ' + O.label + ', where the lines of the other cut members meet' : 'ΣF = 0 at right angles to the parallel cut members'], toks,
      ['F_' + md.members[target].id + ' = ', u(Math.abs(N[target]), 'force'), ' (' + tcWord(N[target], big) + ')'], 'theory.st.trussSections');
  };
  let guard = 0;
  while (lines.some((l) => !solved.has(l.k)) && guard++ < 10) {
    const open = lines.filter((l) => !solved.has(l.k));
    let did = false;
    for (const t of open) {
      const others = open.filter((l) => l !== t);
      if (others.length === 0) { const dir = [-t.u[1], t.u[0]]; write('Force in ' + md.members[t.k].id, 'ΣF', { dir: [t.u[0], t.u[1]], label: '' }, t.k); did = true; break; }
      if (others.length === 2) {
        const [A, B] = others, cr = A.u[0] * B.u[1] - A.u[1] * B.u[0];
        if (Math.abs(cr) > 1e-9) {
          const s = ((B.p[0] - A.p[0]) * B.u[1] - (B.p[1] - A.p[1]) * B.u[0]) / cr, P = [A.p[0] + s * A.u[0], A.p[1] + s * A.u[1]];
          const jn = md.joints.find((jt) => Math.hypot(jt.x - P[0], jt.y - P[1]) < 1e-9);
          write('Force in ' + md.members[t.k].id, 'M', { p: P, label: jn ? jn.id : 'the point (' + fmt4(P[0]) + ', ' + fmt4(P[1]) + ')' }, t.k); did = true; break;
        }
        // the other two are parallel: sum forces at right angles to them
        const perp = [-A.u[1], A.u[0]];
        write('Force in ' + md.members[t.k].id, 'ΣF⊥', { dir: perp, label: '' }, t.k); did = true; break;
      }
      if (others.length === 1) {
        const [A] = others, cr = A.u[0] * t.u[1] - A.u[1] * t.u[0];
        if (Math.abs(cr) > 1e-9) {
          // moment about any point on A's line: the joint of A on the kept side
          write('Force in ' + md.members[t.k].id, 'M', { p: A.p, label: md.joints.find((jt) => jt.x === A.p[0] && jt.y === A.p[1]).id }, t.k); did = true; break;
        }
      }
    }
    if (!did) break;
  }
  // check: a force sum not used
  return { ok: true, joints, cut: cutK };
}
const fmt4 = (x) => String(Number(x.toPrecision(4)));
