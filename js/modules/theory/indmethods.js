// Structural Theory: the methods for indeterminate structures (hand-off THEORY 6.9, 4.13). Pure.
// Force method (K 13), three-moment equation (K App. D), slope-deflection (K 15), moment distribution (K 16).
// Each method reaches its numbers by its own route; the calc compares them with the stiffness solve.
import { S, v, u } from '../../core/steps.js';
import { restraintOf } from './model.js';
import { determinacy } from './statics.js';
import { elasticSolve } from './elastic.js';
import { fixedEnd, resultants } from './loads.js';
import { segmentPoly, keyPoints, polyAt } from './sections.js';

const GP = [-0.9739065285171717, -0.8650633666889845, -0.6794095682990244, -0.4333953941292472, -0.1488743389816312, 0.1488743389816312, 0.4333953941292472, 0.6794095682990244, 0.8650633666889845, 0.9739065285171717];
const GW = [0.0666713443086881, 0.1494513491505806, 0.2190863625159820, 0.2692667193099963, 0.2955242247147529, 0.2955242247147529, 0.2692667193099963, 0.2190863625159820, 0.1494513491505806, 0.0666713443086881];
const gauss = (f, a, b) => { let s = 0; for (let g = 0; g < 10; g++) s += GW[g] * f(((b - a) / 2) * GP[g] + (a + b) / 2); return (s * (b - a)) / 2; };
const f4 = (x) => String(Number((Math.abs(x) < 1e-10 ? 0 : x).toPrecision(4))).replace(/^-/, '−');
const jid = (md, n) => md.joints[n].id;
const endKey = (md, m, end) => (end === 'i' ? jid(md, m.i) + jid(md, m.j) : jid(md, m.j) + jid(md, m.i));

// ---- linear algebra -----------------------------------------------------------------------------------------
function solveSq(A, b) {
  const n = b.length; if (!n) return [];
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (!(Math.abs(M[p][c]) > 1e-300)) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}
// Row-reduce C u = d: a particular solution (free variables 0) and a basis of the null space (one free variable 1).
function rref(C, d, nv) {
  const M = C.map((r, i) => [...r, d[i]]), piv = [];
  const big = Math.max(1e-30, ...C.flat().map(Math.abs));
  let row = 0;
  for (let c = 0; c < nv && row < M.length; c++) {
    let p = row; for (let r = row + 1; r < M.length; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-9 * big) continue;
    [M[row], M[p]] = [M[p], M[row]];
    const pv = M[row][c]; for (let k = 0; k <= nv; k++) M[row][k] /= pv;
    for (let r = 0; r < M.length; r++) if (r !== row && M[r][c]) { const f = M[r][c]; for (let k = 0; k <= nv; k++) M[r][k] -= f * M[row][k]; }
    piv.push(c); row++;
  }
  const free = []; for (let c = 0; c < nv; c++) if (!piv.includes(c)) free.push(c);
  const part = new Array(nv).fill(0); piv.forEach((c, r) => { part[c] = M[r][nv]; });
  const basis = free.map((fc) => { const x = new Array(nv).fill(0); x[fc] = 1; piv.forEach((c, r) => { x[c] = -M[r][fc]; }); return { free: fc, x }; });
  return { part, basis };
}

// ---- joint translations with inextensible members: the sway modes and the settlement movement ----------------
export function translations(md) {
  const nv = 2 * md.joints.length, C = [], d = [];
  md.joints.forEach((j, n) => {
    const r = restraintOf(j);
    if (r === 'incl') { const a = ((j.angle || 0) * Math.PI) / 180, row = new Array(nv).fill(0); row[2 * n] = -Math.sin(a); row[2 * n + 1] = Math.cos(a); C.push(row); d.push(0); return; }
    [0, 1].forEach((q) => { if (r[q]) { const row = new Array(nv).fill(0); row[2 * n + q] = 1; C.push(row); d.push(q ? j.dy || 0 : j.dx || 0); } });
  });
  md.members.forEach((m) => { const row = new Array(nv).fill(0); row[2 * m.i] = -m.c; row[2 * m.i + 1] = -m.s; row[2 * m.j] = m.c; row[2 * m.j + 1] = m.s; C.push(row); d.push(0); });
  const R = rref(C, d, nv);
  const name = (fc) => 'Δ' + (fc % 2 ? 'y' : 'x') + '_' + md.joints[Math.floor(fc / 2)].id;
  return { us: R.part, modes: R.basis.map((b) => ({ u: b.x, name: name(b.free) })) };
}
// chord rotation (counterclockwise +) of member m under joint translations w
export const chord = (m, w) => ((w[2 * m.j + 1] - w[2 * m.i + 1]) * m.c - (w[2 * m.j] - w[2 * m.i]) * m.s) / m.L;
// virtual work of the loads in a translation mode (joints translate, members move rigidly)
function loadWork(md, w) {
  let W = 0;
  md.joints.forEach((j, n) => { W += (j.FX || 0) * w[2 * n] + (j.FY || 0) * w[2 * n + 1]; });
  md.members.forEach((m) => {
    const psi = chord(m, w);
    m.items.forEach((it) => {
      const at = (x) => { const t = x / m.L; const gx = (1 - t) * w[2 * m.i] + t * w[2 * m.j], gy = (1 - t) * w[2 * m.i + 1] + t * w[2 * m.j + 1]; return [gx * m.c + gy * m.s, -gx * m.s + gy * m.c]; };
      if (it.k === 'm') { W += it.C * psi; return; }
      if (it.k === 'px' || it.k === 'py') { const d = at(it.a); W += it.P * (it.k === 'px' ? d[0] : d[1]); return; }
      const Wt = ((it.w1 + it.w2) / 2) * (it.b - it.a); if (!Wt) return;
      const xc = it.a + ((it.b - it.a) * (it.w1 + 2 * it.w2)) / (3 * (it.w1 + it.w2)), d = at(xc);
      W += Wt * (it.k === 'wx' ? d[0] : d[1]);
    });
  });
  return W;
}

// Member-end stiffness for moment distribution: [{ member, near, far, end, k, cof, mod, released }].
export function endStiffness(md, el, modified) {
  const out = [];
  md.members.forEach((m, k) => {
    if (m.type === 'truss') return;
    const EI = el.P[k].EI, L = m.L;
    [[m.i, m.j, 'i', m.ri, m.rj], [m.j, m.i, 'j', m.rj, m.ri]].forEach(([near, far, end, relN, relF]) => {
      if (relN) return;
      out.push({ member: k, near, far, end, k: (farHinged(md, m, far, relF, modified) ? 3 : 4) * EI / L, cof: farHinged(md, m, far, relF, modified) ? 0 : 0.5, mod: farHinged(md, m, far, relF, modified), released: !!relF });
    });
  });
  return out;
}
function farHinged(md, m, far, relF, modified) {
  if (relF) return true;
  if (!modified) return false;
  const fj = md.joints[far], r = restraintOf(fj);
  return fj.support !== 'free' && (r === 'incl' || !r[2]) && md.members.filter((q) => q.type !== 'truss' && (q.i === far || q.j === far)).length === 1;
}

// ---- force method ---------------------------------------------------------------------------------------------
const RELEASE = { pin: { 0: 'rollerY', 1: 'rollerX' }, rollerY: { 1: 'free' }, rollerX: { 0: 'free' }, fixed: { 0: 'guidedX', 1: 'guidedY', 2: 'pin' }, guidedX: { 2: 'rollerY' }, guidedY: { 2: 'rollerX' } };
const DIRN = ['Rx', 'Ry', 'M'];
function candidates(md) {
  const sup = md.joints.map((j, n) => [j, n]).filter(([j]) => j.support !== 'free' && RELEASE[j.support]);
  const xs = md.joints.map((j) => j.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
  const R = (n, d) => ({ kind: 'R', joint: n, dir: d });
  let out = [];
  if (md.beam) {
    sup.filter(([j]) => j.x > x0 + 1e-9 && j.x < x1 - 1e-9).sort((a, b) => a[0].x - b[0].x).forEach(([, n]) => out.push(R(n, 1)));
    sup.filter(([j]) => j.support === 'fixed').forEach(([, n]) => out.push(R(n, 2)));
    sup.sort((a, b) => b[0].x - a[0].x).forEach(([, n]) => out.push(R(n, 1), R(n, 0)));
  } else {
    const byRight = sup.slice().sort((a, b) => b[0].x - a[0].x);
    byRight.forEach(([, n]) => out.push(R(n, 0)));
    byRight.forEach(([, n]) => out.push(R(n, 2), R(n, 1)));
    md.members.forEach((m, k) => { if (m.type === 'truss') out.push({ kind: 'N', member: k }); });
  }
  return out.filter((c) => c.kind === 'N' || (RELEASE[md.joints[c.joint].support] || {})[c.dir] != null);
}
function release(md, list) {
  const joints = md.joints.map((j) => Object.assign({}, j));
  list.forEach((c) => { if (c.kind === 'R') { const j = joints[c.joint]; j.support = RELEASE[j.support][c.dir]; } });
  const drop = new Set(list.filter((c) => c.kind === 'N').map((c) => c.member));
  const members = md.members.filter((m, k) => !drop.has(k));
  return Object.assign({}, md, { joints, members, keep: md.members.map((m, k) => k).filter((k) => !drop.has(k)) });
}
const cName = (md, c) => (c.kind === 'N' ? 'F_' + md.members[c.member].id : (c.dir === 2 ? 'M_' : c.dir === 0 ? 'A_x'.replace('A', '') : '') + (c.dir === 2 ? md.joints[c.joint].id : md.joints[c.joint].id + (c.dir === 0 ? '_x' : '_y')));
function chooseRedundants(md, det, want) {
  const all = candidates(md);
  let chosen = [];
  if (want) {
    const names = String(want).split(/[,;\s]+/).filter(Boolean);
    names.forEach((nm) => { const c = all.find((q) => cName(md, q) === nm || cName(md, q).replace('_', '') === nm.replace('_', '')); if (c) chosen.push(c); });
    const p = release(md, chosen), d = determinacy(p);
    if (chosen.length === det.degree && d.status === 'determinate') return { list: chosen, prim: p };
    chosen = [];
  }
  let degree = det.degree;
  for (const c of all) {
    if (!degree) break;
    const p = release(md, chosen.concat([c])), d = determinacy(p);
    if (d.status === 'unstable' || d.degree !== degree - 1) continue;
    chosen.push(c); degree--;
  }
  if (degree) return null;
  return { list: chosen, prim: release(md, chosen) };
}
// ∫ m_a m_b / EI + n_a n_b / EA over the members of the primary (keys: primary member index)
function vwIntegral(prim, A, B, P, withItemsA) {
  let s = 0;
  prim.members.forEach((m, k) => {
    const p = P[k];
    if (m.type === 'truss') { s += ((-A.q[k][0]) * (-B.q[k][0]) * m.L) / p.EA; return; }
    const ma = withItemsA ? m : Object.assign({}, m, { items: [] }), mb = Object.assign({}, m, { items: [] });
    const kp = withItemsA ? keyPoints(m) : [0, m.L];
    for (let n = 0; n + 1 < kp.length; n++) {
      const a = kp[n], b = kp[n + 1]; if (b - a < 1e-12) continue;
      const pa = segmentPoly(ma, A.q[k], a, b), pb = segmentPoly(mb, B.q[k], a, b);
      s += gauss((x) => polyAt(pa.M, x) * polyAt(pb.M, x), a, b) / p.EI + gauss((x) => polyAt(pa.N, x) * polyAt(pb.N, x), a, b) / p.EA;
    }
  });
  return s;
}
export function forceMethod(rec, md, ctx) {
  const { det } = ctx;
  if (det.status !== 'indeterminate') return { error: 'The structure is statically determinate: no redundants (Reactions, shear and moment solves it).' };
  const ch = chooseRedundants(md, det, ctx.redundants);
  if (!ch) return { error: 'No set of redundants leaves a stable primary structure that the force method here can release (supports and truss members).' };
  const { list, prim } = ch;
  const names = list.map((c) => cName(md, c));
  rec.add('Redundants and primary structure', ['remove ' + det.degree + ' restraint' + (det.degree > 1 ? 's' : '') + ' so that the rest is stable and statically determinate'],
    [names.join(', ') + ' released: ' + list.map((c) => (c.kind === 'N' ? 'member ' + md.members[c.member].id + ' cut' : 'support ' + md.joints[c.joint].id + ' becomes ' + prim.joints[c.joint].support)).join('; ')], ['primary structure: statically determinate'], 'theory.st.forceMethod');
  // primary under the loads (with the settlements of the supports it keeps) and under each unit redundant
  const opts = ctx.opts || {};
  const P = prim.members.map((m) => ctx.el.P[md.members.indexOf(m)]);
  const primEl = (extra, base) => {
    const o = Object.assign({}, opts, base ? {} : { noJointLoads: true, noMemberLoads: true, noElong: true, noSettle: true }, { extraLoads: extra });
    return elasticSolve(prim, o);
  };
  const O = primEl([], true);
  if (!O.ok) return { error: 'The primary structure could not be solved.' };
  const unit = list.map((c) => {
    if (c.kind === 'R') return primEl([{ joint: c.joint, FX: c.dir === 0 ? 1 : 0, FY: c.dir === 1 ? 1 : 0, M: c.dir === 2 ? 1 : 0 }]);
    const m = md.members[c.member];
    return primEl([{ joint: m.i, FX: m.c, FY: m.s }, { joint: m.j, FX: -m.c, FY: -m.s }]);
  });
  if (unit.some((x) => !x.ok)) return { error: 'The primary structure could not be solved for a unit redundant.' };
  // settlements of the supports the primary keeps: the virtual reactions do work on them
  const settleWork = (U) => md.joints.reduce((a, j) => { const r = U.reac[j.id]; return a + (r && j.settled ? (r.Rx || 0) * (j.dx || 0) + (r.Ry || 0) * (j.dy || 0) + (r.M || 0) * (j.rot || 0) : 0); }, 0);
  const n = list.length, F = Array.from({ length: n }, () => new Array(n).fill(0)), D0 = new Array(n).fill(0), Dpres = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    // Δ_iO by virtual work: ∫ m_i M_O / EI (+ axial terms), elongations, minus the work on the settlements
    let d = vwIntegral(prim, O, unit[i], P, true);
    prim.members.forEach((m, k) => { d += -unit[i].q[k][0] * P[k].d0; });
    d -= settleWork(unit[i]);
    D0[i] = d;
    for (let j = 0; j < n; j++) F[i][j] = vwIntegral(prim, unit[i], unit[j], P, false);
    const c = list[i];
    if (c.kind === 'N') { const k = c.member, p = ctx.el.P[k]; F[i][i] += md.members[k].L / p.EA; Dpres[i] = -p.d0; }
    else { const j = md.joints[c.joint]; Dpres[i] = [j.dx || 0, j.dy || 0, j.rot || 0][c.dir]; }
  }
  rec.add('Deflections of the primary structure', ['virtual work: Δ_iO = Σ ∫ m_i M_O dx / EI + Σ n_i N_O L/EA' + (md.joints.some((j) => j.settled) ? ' − Σ r_i s (settlements)' : '') + ' ; f_ij = Σ ∫ m_i m_j dx / EI + Σ n_i n_j L/EA'],
    [names.map((nm, i) => 'Δ_' + nm + ',O = ' + f4(D0[i])).join('; ') + '; ' + names.map((a, i) => names.map((b, j) => 'f_' + a + ',' + b + ' = ' + f4(F[i][j])).join(', ')).join('; ')], [ctx.symD ? (md.truss ? 'multiples of 1/EA (E and A blank): Δ in kN·m/EA, f in m/EA' : 'multiples of 1/EI (E and I blank): Δ in kN·m³/EI, f in m³/EI (for a moment redundant: kN·m²/EI and m/EI)') : 'displacements in m (rotations in rad); f in m per kN (rad per kN·m) with E and I as given'], 'theory.st.forceMethod');
  const X = solveSq(F, D0.map((d, i) => Dpres[i] - d));
  if (!X) return { error: 'The compatibility equations are singular.' };
  rec.add('Compatibility equations', ['Δ_iO + Σ f_ij R_j = Δ_i (the movement the released restraint allows: 0, a settlement, or the member\'s own stretch)'],
    names.map((nm, i) => f4(D0[i]) + names.map((b, j) => ' + ' + f4(F[i][j]) + ' ' + b).join('') + ' = ' + f4(Dpres[i])).join('; '), names.map((nm, i) => nm + ' = ' + f4(X[i])).join('; '), 'theory.st.forceMethod');
  // superposition on the original structure
  const R = {}, N = {}, Mend = {};
  md.joints.forEach((j, nn) => {
    if (j.support === 'free') return;
    [0, 1, 2].forEach((d) => {
      let val = ((O.reac[j.id] || {})[DIRN[d]] || 0) + X.reduce((a, x, i) => a + x * ((unit[i].reac[j.id] || {})[DIRN[d]] || 0), 0);
      list.forEach((c, i) => { if (c.kind === 'R' && c.joint === nn && c.dir === d) val += X[i]; });
      R[j.id + '.' + DIRN[d]] = val;
    });
  });
  prim.members.forEach((m, k) => {
    const q = O.q[k].map((x, a) => x + X.reduce((s, xi, i) => s + xi * unit[i].q[k][a], 0));
    N[m.id] = -q[0];
    if (m.type !== 'truss') { Mend[endKey(md, m, 'i')] = q[2]; Mend[endKey(md, m, 'j')] = q[5]; }
  });
  list.forEach((c, i) => { if (c.kind === 'N') N[md.members[c.member].id] = X[i]; });
  rec.add('Reactions and member forces by superposition', ['final = primary under the loads + Σ redundant × primary under the unit redundant'], [],
    Object.entries(R).filter(([, x]) => Math.abs(x) > 1e-9).map(([k, x]) => k.replace('.', ' ') + ' = ' + f4(x)).join('; '), 'theory.st.forceMethod');
  return { R, N, Mend };
}

// ---- three-moment equation -----------------------------------------------------------------------------------
export function threeMoment(rec, md, ctx) {
  if (!md.beam) return { error: 'The three-moment equation is for continuous beams.' };
  if (md.joints.some((j) => j.hinge)) return { error: 'The three-moment equation is written for beams without internal hinges: use another method.' };
  if (md.joints.some((j) => j.support === 'inclined' || j.support === 'guidedX' || j.support === 'guidedY')) return { error: 'The three-moment equation here takes pins, rollers and fixed supports.' };
  const sup = md.joints.map((j, n) => [j, n]).filter(([j]) => j.support !== 'free').sort((a, b) => a[0].x - b[0].x);
  const xs = md.joints.map((j) => j.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
  // spans between consecutive supports: length, EI (must be constant), simple-span moment function
  const mems = md.members.map((m, k) => ({ m, k, a: md.joints[m.i].x, b: md.joints[m.j].x }));
  const spans = [];
  for (let s = 0; s + 1 < sup.length; s++) {
    const xa = sup[s][0].x, xb = sup[s + 1][0].x, inside = mems.filter((q) => q.a >= xa - 1e-9 && q.b <= xb + 1e-9);
    const EIs = inside.map((q) => ctx.el.P[q.k].EI);
    if (Math.max(...EIs) - Math.min(...EIs) > 1e-9 * Math.max(...EIs)) return { error: 'Span ' + sup[s][0].id + sup[s + 1][0].id + ' changes EI between supports: the three-moment equation here needs one EI per span.' };
    // point and distributed loads of the span in global x
    const loads = [];
    inside.forEach((q) => q.m.items.forEach((it) => {
      if (it.k === 'py') loads.push({ t: 'P', x: q.a + it.a, P: it.P });
      else if (it.k === 'm') loads.push({ t: 'C', x: q.a + it.a, C: it.C });
      else if (it.k === 'wy') loads.push({ t: 'w', a: q.a + it.a, b: q.a + it.b, w1: it.w1, w2: it.w2 });
    }));
    const L = xb - xa;
    // simple-span moment (sagging +): loads as their local +y components
    // resultants of the loads (upward +), for the left reaction; M(x) sagging + from the part on the left
    const resOf = (l, hi) => { const top = Math.min(l.b, hi); if (top <= l.a) return [0, l.a]; const wh = l.w1 + ((l.w2 - l.w1) * (top - l.a)) / (l.b - l.a), W = ((l.w1 + wh) / 2) * (top - l.a), xc = Math.abs(l.w1 + wh) > 1e-15 ? l.a + ((top - l.a) * (l.w1 + 2 * wh)) / (3 * (l.w1 + wh)) : (l.a + top) / 2; return [W, xc]; };
    let RA = 0;
    loads.forEach((l) => { if (l.t === 'P') RA += (l.x - xb) * l.P; else if (l.t === 'C') RA += l.C; else { const [W, xc] = resOf(l, xb); RA += (xc - xb) * W; } });
    RA /= L;
    const Ms = (x) => {
      let M = RA * (x - xa);
      loads.forEach((l) => {
        if (l.t === 'P') { if (l.x < x) M += l.P * (x - l.x); }
        else if (l.t === 'C') { if (l.x < x) M -= l.C; }
        else if (l.a < x) { if (Math.abs(l.w1 - l.w2) < 1e-15) { const top = Math.min(l.b, x); M += l.w1 * (top - l.a) * (x - (l.a + top) / 2); } else { const [W, xc] = resOf(l, x); M += W * (x - xc); } }
      });
      return M;
    };
    // A x̄ of the simple-span diagram from each end
    let A = 0, Axl = 0;
    const brk = [xa, xb, ...loads.flatMap((l) => (l.t === 'w' ? [l.a, l.b] : [l.x]))].filter((x) => x >= xa && x <= xb).sort((p, q) => p - q);
    for (let g = 0; g + 1 < brk.length; g++) { const p = brk[g], q = brk[g + 1]; if (q - p < 1e-12) continue; A += gauss(Ms, p, q); Axl += gauss((x) => Ms(x) * (x - xa), p, q); }
    spans.push({ a: sup[s][1], b: sup[s + 1][1], L, EI: EIs[0], A, xl: A ? Axl / A : L / 2, xr: A ? L - Axl / A : L / 2, Ms, loads, xa, xb, RA });
  }
  // support moments: unknown at interior supports and fixed ends; an end over an overhang known from statics
  const M = new Map(), unknown = [];
  sup.forEach(([j, n], s) => {
    const end = s === 0 || s === sup.length - 1;
    const over = (s === 0 && j.x > x0 + 1e-9) || (s === sup.length - 1 && j.x < x1 - 1e-9);
    if (over) {
      // moment from the overhang loads (sagging +)
      const left = s === 0;
      let Mo = 0;
      mems.filter((q) => (left ? q.b <= j.x + 1e-9 : q.a >= j.x - 1e-9)).forEach((q) => q.m.items.forEach((it) => {
        const xr = (it.k === 'wy') ? null : q.a + it.a;
        if (it.k === 'py') Mo += left ? it.P * (j.x - xr) : it.P * (xr - j.x);
        else if (it.k === 'm') Mo += left ? -it.C : it.C;
        else if (it.k === 'wy') { const W = ((it.w1 + it.w2) / 2) * (it.b - it.a), xc = q.a + it.a + ((it.b - it.a) * (it.w1 + 2 * it.w2)) / (3 * (it.w1 + it.w2 || 1)); Mo += left ? W * (j.x - xc) : W * (xc - j.x); }
      }));
      md.joints.forEach((jj) => { if (left ? jj.x < j.x - 1e-9 : jj.x > j.x + 1e-9) { if (jj.FY) Mo += left ? jj.FY * (j.x - jj.x) : jj.FY * (jj.x - j.x); if (jj.M) Mo += left ? -jj.M : jj.M; } });
      M.set(n, -(-Mo) * 1 === 0 ? 0 : Mo);
      return;
    }
    if (end && j.support !== 'fixed') { M.set(n, 0); return; }
    unknown.push(n);
  });
  if (md.joints.some((j) => j.support !== 'free' && (j.FY || j.M)) || md.joints.some((j) => j.support === 'free' && (j.FY || j.M) && sup.some(([s]) => s.x < j.x - 1e-9) && sup.some(([s]) => s.x > j.x + 1e-9))) {
    if (md.joints.some((j) => j.support === 'free' && (j.FY || j.M) && sup.some(([s]) => s.x < j.x - 1e-9) && sup.some(([s]) => s.x > j.x + 1e-9))) return { error: 'Joint loads inside a span: enter them as beam loads for the three-moment equation.' };
  }
  const yOf = (n) => md.joints[n].dy || 0;
  const rows = [], rhs = [], words = [];
  unknown.forEach((n) => {
    const row = new Array(unknown.length).fill(0), col = (q) => unknown.indexOf(q);
    const sl = spans.find((s) => s.b === n), sr = spans.find((s) => s.a === n);
    let b = 0, w = [];
    const addM = (q, c) => { if (col(q) >= 0) row[col(q)] += c; else b -= c * (M.get(q) || 0); };
    if (sl) { addM(sl.a, sl.L / sl.EI); addM(n, (2 * sl.L) / sl.EI); b += (-6 * sl.A * sl.xl) / (sl.EI * sl.L) + (6 * (yOf(sl.a) - yOf(n))) / sl.L; w.push('M_' + jid(md, sl.a) + ' L₁/EI₁'); }
    if (sr) { addM(sr.b, sr.L / sr.EI); addM(n, (2 * sr.L) / sr.EI); b += (-6 * sr.A * sr.xr) / (sr.EI * sr.L) + (6 * (yOf(sr.b) - yOf(n))) / sr.L; w.push('M_' + jid(md, sr.b) + ' L₂/EI₂'); }
    rows.push(row); rhs.push(b);
    words.push('at ' + jid(md, n) + ': ' + unknown.map((q, i) => (row[i] ? f4(row[i]) + ' M_' + jid(md, q) : '')).filter(Boolean).join(' + ') + ' = ' + f4(b));
  });
  rec.add('Simple-span moment diagrams', ['area A and centroid of each span\'s free moment diagram'], spans.map((s) => jid(md, s.a) + jid(md, s.b) + ': L = ' + f4(s.L) + ', A = ' + f4(s.A) + ', x̄ from ' + jid(md, s.a) + ' = ' + f4(s.xl) + ', from ' + jid(md, s.b) + ' = ' + f4(s.xr)).join('; '), [], 'theory.st.threeMoment');
  rec.add('Three-moment equations', ['M_a L₁/EI₁ + 2M_b (L₁/EI₁ + L₂/EI₂) + M_c L₂/EI₂ = −6A₁x̄₁/(EI₁L₁) − 6A₂x̄₂/(EI₂L₂) + 6(y_a − y_b)/L₁ + 6(y_c − y_b)/L₂ (a fixed end: an imaginary span of zero length)'], [words.join('; ')], [], 'theory.st.threeMoment');
  const X = solveSq(rows, rhs);
  if (!X) return { error: 'The three-moment equations are singular.' };
  unknown.forEach((n, i) => M.set(n, X[i]));
  const Msup = {}; sup.forEach(([j, n]) => { Msup[j.id] = M.get(n); });
  rec.add('Support moments', ['solve the equations (sagging +)'], [], Object.entries(Msup).map(([k, x]) => 'M_' + k + ' = ' + f4(x)).join('; '), 'theory.st.threeMoment');
  // reactions: each span as a simple beam with its end moments
  const R = {};
  sup.forEach(([j]) => { R[j.id + '.Ry'] = 0; });
  spans.forEach((s) => {
    const RA = s.RA;
    const tot = s.loads.reduce((a, l) => a + (l.t === 'P' ? l.P : l.t === 'w' ? ((l.w1 + l.w2) / 2) * (l.b - l.a) : 0), 0);
    const RB = -tot - RA;
    const dM = (M.get(s.b) - M.get(s.a)) / s.L;
    R[jid(md, s.a) + '.Ry'] += RA + dM; R[jid(md, s.b) + '.Ry'] += RB - dM;
  });
  // overhang loads go to the end supports
  rec.add('Reactions', ['each span as a simple beam plus (M_right − M_left)/L'], [], Object.entries(R).map(([k, x]) => k.replace('.', ' ') + ' = ' + f4(x)).join('; '), 'theory.st.threeMoment');
  const hasOver = sup.length && (sup[0][0].x > x0 + 1e-9 || sup[sup.length - 1][0].x < x1 - 1e-9);
  return hasOver ? { Msup, tol: 1e-3 } : { Msup, R, tol: 1e-3 };
}

// ---- slope-deflection -------------------------------------------------------------------------------------------
// The end moments as linear forms in the unknowns (joint rotations and sway translations).
function sdForms(md, ctx, modOn) {
  const el = ctx.el, T = translations(md), nj = md.joints.length;
  const thetaFree = md.joints.map((j) => { const r = restraintOf(j); return r === 'incl' || !r[2]; });
  const ends = [];        // { key, member, near, far, rel, mod }
  md.members.forEach((m, k) => {
    if (m.type === 'truss') return;
    [[m.i, m.j, 'i', m.ri, m.rj], [m.j, m.i, 'j', m.rj, m.ri]].forEach(([near, far, end, relN, relF]) => {
      ends.push({ key: endKey(md, m, end), member: k, near, far, end, relN: !!relN, mod: !relN && farHinged(md, m, far, relF, modOn), relF: !!relF });
    });
  });
  // a joint rotation is unknown when it is free and some rigid near end has it
  const thetaIdx = new Map();
  md.joints.forEach((j, n) => { if (thetaFree[n] && ends.some((e) => e.near === n && !e.relN && !(ends.find((q) => q.member === e.member && q.near === e.far) || {}).mod)) thetaIdx.set(n, thetaIdx.size); });
  // an end that is the hinged far end of a modified member carries no moment
  ends.forEach((e) => { const other = ends.find((q) => q.member === e.member && q.near === e.far); e.zero = e.relN || (other && other.mod && !e.mod); });
  const nT = thetaIdx.size, nS = T.modes.length, nU = nT + nS;
  const forms = new Map();
  ends.forEach((e) => {
    const m = md.members[e.member], EI = el.P[e.member].EI, L = m.L, coef = new Array(nU).fill(0);
    const fe = fixedEnd(L, m.items), femN = e.end === 'i' ? fe[2] : fe[5], femF = e.end === 'i' ? fe[5] : fe[2];
    const th = (n) => (thetaIdx.has(n) ? null : thetaFree[n] ? 0 : md.joints[n].rot || 0);
    const psiS = chord(m, T.us), psiK = T.modes.map((md2) => chord(m, md2.u));
    let c0 = 0;
    if (e.zero) { forms.set(e.key, { coef, c0: 0, e }); return; }
    if (e.mod) {
      // M = 3EI/L (θ_n − ψ) + FEM_nf − FEM_fn / 2
      const a = (3 * EI) / L;
      if (thetaIdx.has(e.near)) coef[thetaIdx.get(e.near)] += a; else c0 += a * th(e.near);
      c0 += -a * psiS; psiK.forEach((p, i) => { coef[nT + i] += -a * p; });
      c0 += femN - femF / 2;
    } else {
      const a = (2 * EI) / L;
      if (thetaIdx.has(e.near)) coef[thetaIdx.get(e.near)] += 2 * a; else c0 += 2 * a * th(e.near);
      if (thetaIdx.has(e.far)) coef[thetaIdx.get(e.far)] += a; else c0 += a * th(e.far);
      c0 += -3 * a * psiS; psiK.forEach((p, i) => { coef[nT + i] += -3 * a * p; });
      c0 += femN;
    }
    forms.set(e.key, { coef, c0, e });
  });
  return { T, ends, thetaIdx, nT, nS, nU, forms, nj };
}
export function slopeDeflection(rec, md, ctx) {
  if (md.truss) return { error: 'Slope-deflection is for beams and frames.' };
  const F = sdForms(md, ctx, true), { T, thetaIdx, nT, nS, nU, forms } = F;
  const names = [...thetaIdx.keys()].map((n) => 'θ_' + jid(md, n)).concat(T.modes.map((m) => m.name));
  rec.add('Unknown joint displacements', ['rotations of the joints free to rotate; independent joint translations (members do not change length)'],
    [names.join(', ') || 'none'], [nS ? nS + ' sidesway unknown' + (nS > 1 ? 's' : '') : 'no sidesway'], 'theory.st.slopeDeflection');
  const fems = md.members.map((m, k) => [m, k]).filter(([m]) => m.type !== 'truss').map(([m]) => { const fe = fixedEnd(m.L, m.items); return endKey(md, m, 'i') + ' = ' + f4(fe[2]) + ', ' + endKey(md, m, 'j') + ' = ' + f4(fe[5]); });
  rec.add('Fixed-end moments', ['FEM of the member loads with both ends clamped (counterclockwise +)'], [fems.join('; ')], [], 'theory.st.slopeDeflection');
  const psiTxt = md.members.filter((m) => m.type !== 'truss').map((m) => { const p0 = chord(m, T.us), pk = T.modes.map((q) => chord(m, q.u)); const parts = [Math.abs(p0) > 1e-12 ? f4(p0) : ''].concat(pk.map((p, i) => (Math.abs(p) > 1e-12 ? f4(p) + ' ' + T.modes[i].name : ''))).filter(Boolean); return parts.length ? 'ψ_' + m.id + ' = ' + parts.join(' + ') : ''; }).filter(Boolean);
  if (psiTxt.length) rec.add('Chord rotations', ['ψ = (relative movement across the member) / L, counterclockwise +'], [psiTxt.join('; ')], [], 'theory.st.slopeDeflection');
  const formTxt = (f) => { const t = f.coef.map((c, i) => (Math.abs(c) > 1e-12 ? (c < 0 ? ' − ' : ' + ') + f4(Math.abs(c)) + ' ' + names[i] : '')).join(''); return f4(f.c0) + t; };
  rec.add('Slope-deflection equations', ['M_nf = (2EI/L)(2θ_n + θ_f − 3ψ) + FEM_nf ; far end hinged: M_nf = (3EI/L)(θ_n − ψ) + FEM_nf − FEM_fn/2'],
    [[...forms.values()].map((f) => 'M_' + f.e.key + ' = ' + formTxt(f)).join('; ')], [], 'theory.st.slopeDeflection');
  // equations: joint moments, then sway (virtual work of the mechanism)
  const A = [], b = [], eqs = [];
  thetaIdx.forEach((i, n) => {
    const row = new Array(nU).fill(0); let c = 0;
    forms.forEach((f) => { if (f.e.near === n) { f.coef.forEach((x, q) => { row[q] += x; }); c += f.c0; } });
    A.push(row); b.push((md.joints[n].M || 0) - c); eqs.push('ΣM at ' + jid(md, n) + ' = ' + f4(md.joints[n].M || 0));
  });
  T.modes.forEach((mode, s) => {
    const row = new Array(nU).fill(0); let c = 0;
    forms.forEach((f) => { const psi = chord(md.members[f.e.member], mode.u); f.coef.forEach((x, q) => { row[q] += x * psi; }); c += f.c0 * psi; });
    A.push(row); b.push(-loadWork(md, mode.u) - c); eqs.push('shear (sway) equation for ' + mode.name + ': Σ(M_nf + M_fn) ψ + work of the loads = 0');
  });
  const X = solveSq(A, b);
  if (!X) return { error: 'The slope-deflection equations are singular.' };
  rec.add('Equilibrium equations', ['moment equilibrium of each joint; one shear equation per sidesway unknown'], [eqs.join('; ')], names.map((nm, i) => nm + ' = ' + f4(X[i]) + (ctx.symD ? (i < nT ? ' kN·m²/' + ctx.symD : ' kN·m³/' + ctx.symD) : i < nT ? ' rad' : ' m')).join('; ') || '–', 'theory.st.slopeDeflection');
  const Mend = {};
  forms.forEach((f) => { Mend[f.e.key] = f.c0 + f.coef.reduce((a, c, i) => a + c * X[i], 0); });
  rec.add('End moments', ['substitute back into the slope-deflection equations'], [], Object.entries(Mend).map(([k, x]) => 'M_' + k + ' = ' + f4(x)).join('; '), 'theory.st.slopeDeflection');
  return { Mend };
}

// ---- moment distribution ---------------------------------------------------------------------------------------
function distribute(md, ends, fem, balanced, tol, maxCycles) {
  const keys = ends.map((e) => e.key), M = new Map(keys.map((k) => [k, fem.get(k) || 0])), rows = [{ label: 'FEM', vals: new Map(M) }];
  const byJoint = new Map(); ends.forEach((e) => { if (!byJoint.has(e.near)) byJoint.set(e.near, []); byJoint.get(e.near).push(e); });
  let cycles = 0, last = Infinity;
  for (; cycles < maxCycles; cycles++) {
    const bal = new Map();
    let worst = 0;
    byJoint.forEach((list, n) => {
      if (!balanced.has(n)) return;
      const tot = list.filter((e) => !e.pinnedFar).reduce((a, e) => a + e.k, 0);
      if (!(tot > 0)) return;
      const unb = list.reduce((a, e) => a + (cycles === 0 ? M.get(e.key) : rows[rows.length - 1].vals.get(e.key) || 0), 0) - (md.joints[n].M || 0) * (cycles === 0 ? 1 : 0);
      worst = Math.max(worst, Math.abs(unb));
      list.forEach((e) => { if (!e.pinnedFar) bal.set(e.key, (-unb * e.k) / tot); });
    });
    last = worst;
    if (worst <= tol) break;
    rows.push({ label: 'Balance', vals: bal });
    bal.forEach((x, key) => M.set(key, M.get(key) + x));
    const co = new Map();
    ends.forEach((e) => { const x = bal.get(e.key); if (x && e.cof) { const other = ends.find((q) => q.member === e.member && q.near === e.far); if (other) co.set(other.key, (co.get(other.key) || 0) + x * e.cof); } });
    rows.push({ label: 'Carry-over', vals: co });
    co.forEach((x, key) => M.set(key, M.get(key) + x));
  }
  rows.push({ label: 'Final', vals: new Map(M) });
  return { M, rows, cycles, last };
}
export function momentDistribution(rec, md, ctx) {
  if (md.truss) return { error: 'Moment distribution is for beams and frames.' };
  const el = ctx.el, T = translations(md);
  const ks = endStiffness(md, el, ctx.modified);
  const ends = [];
  md.members.forEach((m, k) => {
    if (m.type === 'truss') return;
    ['i', 'j'].forEach((end) => {
      const near = end === 'i' ? m.i : m.j, far = end === 'i' ? m.j : m.i, s = ks.find((q) => q.member === k && q.near === near);
      const other = ks.find((q) => q.member === k && q.near === far);
      ends.push({ key: endKey(md, m, end), member: k, near, far, end, k: s ? s.k : 0, cof: s ? s.cof : 0, pinnedFar: !s || (other ? false : false), zero: !s || (other && other.mod && !(s && s.mod)) });
    });
  });
  ends.forEach((e) => { if (e.zero) { e.k = 0; e.cof = 0; } });
  // fixed-end moments: loads, the settlement movement of the joints, the rotation settlements; modified ends
  const femOf = (psiW, withLoads) => {
    const fem = new Map();
    md.members.forEach((m, k) => {
      if (m.type === 'truss') return;
      const EI = el.P[k].EI, L = m.L, fe = withLoads ? fixedEnd(L, m.items) : [0, 0, 0, 0, 0, 0], psi = chord(m, psiW);
      const rot = (n) => (withLoads && !(restraintOf(md.joints[n]) === 'incl' || !restraintOf(md.joints[n])[2]) ? md.joints[n].rot || 0 : 0);
      let a = fe[2] - (6 * EI / L) * psi + (4 * EI / L) * rot(m.i) + (2 * EI / L) * rot(m.j), b = fe[5] - (6 * EI / L) * psi + (2 * EI / L) * rot(m.i) + (4 * EI / L) * rot(m.j);
      const ei = ends.find((e) => e.member === k && e.end === 'i'), ej = ends.find((e) => e.member === k && e.end === 'j');
      if (ej.zero && !ei.zero) { a = a - b / 2; b = 0; } else if (ei.zero && !ej.zero) { b = b - a / 2; a = 0; } else if (ei.zero && ej.zero) { a = 0; b = 0; }
      fem.set(ei.key, a); fem.set(ej.key, b);
    });
    return fem;
  };
  const balanced = new Set();
  md.joints.forEach((j, n) => { const r = restraintOf(j); if ((r === 'incl' || !r[2]) && ends.some((e) => e.near === n && e.k > 0)) balanced.add(n); });
  const DF = new Map();
  balanced.forEach((n) => { const list = ends.filter((e) => e.near === n); const tot = list.reduce((a, e) => a + e.k, 0); list.forEach((e) => DF.set(e.key, tot ? e.k / tot : 0)); });
  rec.add('Distribution factors', ['relative stiffness ' + (ctx.modified ? '4EI/L (3EI/L with a hinged far end)' : '4EI/L (3EI/L only at a released member end)') + '; DF = k / Σk at the joint; carry-over ½ (0 to a hinged end)'],
    [[...DF.entries()].map(([k, x]) => 'DF_' + k + ' = ' + f4(x)).join('; ')], [], 'theory.st.momentDistribution');
  const fem0 = femOf(T.us, true);
  rec.add('Fixed-end moments', ['loads' + (md.joints.some((j) => j.settled) ? ' and support settlements (−6EIψ/L)' : '') + ', counterclockwise +'], [[...fem0.entries()].map(([k, x]) => 'FEM_' + k + ' = ' + f4(x)).join('; ')], [], 'theory.st.momentDistribution');
  const big = Math.max(1e-9, ...[...fem0.values()].map(Math.abs));
  const tol = 1e-3 * big;
  const D0 = distribute(md, ends, fem0, balanced, tol, 40);
  rec.add(T.modes.length ? 'Distribution with the sidesway prevented' : 'Moment distribution', ['balance every free joint, carry over, repeat until the unbalanced moments are below 0.1% of the largest FEM'],
    [D0.cycles + ' cycle' + (D0.cycles === 1 ? '' : 's') + ' (table below)'], [...D0.M.entries()].map(([k, x]) => 'M_' + k + ' = ' + f4(x)).join('; '), 'theory.st.momentDistribution');
  const tables = [], table = { keys: ends.map((e) => e.key), DF: ends.map((e) => DF.get(e.key)), runs: [{ title: T.modes.length ? 'Sidesway prevented' : 'Moment distribution', rows: D0.rows.map((r) => ({ label: r.label, vals: ends.map((e) => r.vals.get(e.key)) })) }] };
  let final = D0.M, sway = null;
  if (T.modes.length) {
    // restraint forces of the no-sway solution, a distribution per sway mode, superposition
    const res = (Mm, w) => { let s = 0; ends.forEach((e) => { s += (Mm.get(e.key) || 0) * chord(md.members[e.member], w); }); return s; };
    const R0 = T.modes.map((mode) => res(D0.M, mode.u) + loadWork(md, mode.u));
    const runs = T.modes.map((mode) => {
      const f = femOf(mode.u.map((x) => x), false);
      const mx = Math.max(1e-12, ...[...f.values()].map(Math.abs)), scale = 100 / mx;
      f.forEach((x, k) => f.set(k, x * scale));
      const D = distribute(md, ends, f, balanced, 1e-3 * 100, 40);
      table.runs.push({ title: 'Sidesway ' + mode.name + ' (arbitrary, FEM scaled to 100)', rows: D.rows.map((r) => ({ label: r.label, vals: ends.map((e) => r.vals.get(e.key)) })) });
      return { D, scale };
    });
    const K = T.modes.map((mi) => runs.map((r) => res(r.D.M, mi.u)));
    const c = solveSq(K, R0.map((x) => -x));
    if (!c) return { error: 'The sidesway correction could not be solved.' };
    final = new Map(D0.M); runs.forEach((r, i) => r.D.M.forEach((x, k) => final.set(k, final.get(k) + c[i] * x)));
    sway = { R0, c };
    rec.add('Sidesway correction', ['restraint force from the no-sway moments R (shear equation); a distribution for an arbitrary sway; M = M_no sway + c M_sway with R + c R′ = 0'],
      [T.modes.map((mode, i) => 'R for ' + mode.name + ' = ' + f4(R0[i]) + ', c = ' + f4(c[i])).join('; ')], [...final.entries()].map(([k, x]) => 'M_' + k + ' = ' + f4(x)).join('; '), 'theory.st.momentDistribution');
  }
  void tables;
  const Mend = {}; final.forEach((x, k) => { Mend[k] = x; });
  return { Mend, table, sway, tol: 5e-3 };
}
export { S, v, u, resultants, determinacy };
