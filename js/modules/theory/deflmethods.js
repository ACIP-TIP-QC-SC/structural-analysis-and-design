// Structural Theory: the deflection methods (hand-off THEORY 6.6, 4.13). Each writes its numbered steps and returns
// the numbers it obtained by its own route; the calc compares them with the stiffness solve (elastic.js).
// Beams: double integration (K 6.3), moment-area (K 6.4), conjugate beam (K 6.6). Beams, frames and trusses:
// virtual work (K 7.3 to 7.5) and Castigliano's second theorem (K 7.7). Pure.
import { S, v, u } from '../../core/steps.js';
import { segmentPoly, keyPoints, polyAt, internal } from './sections.js';
import { elasticSolve } from './elastic.js';
import { buildModel, restraintOf } from './model.js';
import { determinacy, solveStatics } from './statics.js';

const GP = [-0.9739065285171717, -0.8650633666889845, -0.6794095682990244, -0.4333953941292472, -0.1488743389816312, 0.1488743389816312, 0.4333953941292472, 0.6794095682990244, 0.8650633666889845, 0.9739065285171717];
const GW = [0.0666713443086881, 0.1494513491505806, 0.2190863625159820, 0.2692667193099963, 0.2955242247147529, 0.2955242247147529, 0.2692667193099963, 0.2190863625159820, 0.1494513491505806, 0.0666713443086881];
const gauss = (f, a, b) => { let s = 0; for (let g = 0; g < 10; g++) s += GW[g] * f(((b - a) / 2) * GP[g] + (a + b) / 2); return (s * (b - a)) / 2; };
const tiny = (x, ref = 1) => Math.abs(x) <= 1e-9 * Math.max(1, Math.abs(ref));
const pint = (c) => [0, ...c.map((ck, k) => ck / (k + 1))];
// p(x) with x = X − x0, as coefficients in X
function shift(c, x0) {
  const out = new Array(c.length).fill(0);
  const C = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return r; };
  c.forEach((ck, k) => { for (let i = 0; i <= k; i++) out[i] += ck * C(k, i) * (-x0) ** (k - i); });
  return out;
}
// polynomial as tokens in X
export function polyTok(c, xs = 'x', q = 'ratio') {
  const out = [], pw = (k) => (k === 0 ? '' : k === 1 ? xs : xs + ['', '', '²', '³', '⁴', '⁵', '⁶'][k]);
  let first = true;
  // rounding noise (a term a millionth of the largest, or any term below 1e−8) is not printed; 1 is not printed as
  // a coefficient (m = x, not m = 1x)
  const big = Math.max(1e-30, ...c.map(Math.abs));
  c.forEach((ck, k) => {
    if (Math.abs(ck) < 1e-6 * big || Math.abs(ck) < 1e-8) return;
    out.push(ck < 0 ? (first ? '−' : ' − ') : first ? '' : ' + ');
    first = false;
    if (k === 0 || Math.abs(Math.abs(ck) - 1) > 1e-6) out.push(v(Math.abs(ck), q));
    out.push(pw(k));
  });
  if (first) out.push('0');
  return out;
}
const sgnTok = (x) => (x < 0 ? ' − ' : ' + ');

// ---- beam segments on one x axis -------------------------------------------------------------------------
// [{ X0, X1, member, M (coefficients in X), EI }] from the real end forces q.
function beamSegments(md, el, q) {
  const segs = [];
  md.members.slice().map((m, k) => [m, k]).sort((a, b) => md.joints[a[0].i].x - md.joints[b[0].i].x).forEach(([m, k]) => {
    const Xi = md.joints[m.i].x, kp = keyPoints(m);
    for (let n = 0; n + 1 < kp.length; n++) {
      const a = kp[n], b = kp[n + 1];
      if (b - a < 1e-12) continue;
      const Mc = segmentPoly(m, q[k], a, b).M;
      segs.push({ X0: Xi + a, X1: Xi + b, member: k, M: shift(Mc, Xi), EI: el.P[k].EI });
    }
  });
  return segs;
}
const xOfJoint = (md, n) => md.joints[n].x;

// Supports of a beam as conditions: [{ x, kind: 'y' | 'th', value }].
function beamConditions(md) {
  const out = [];
  md.joints.forEach((j) => {
    const r = restraintOf(j);
    if (r === 'incl') { out.push({ x: j.x, kind: 'y', value: 0, j }); return; }
    if (r[1]) out.push({ x: j.x, kind: 'y', value: j.dy || 0, j });
    if (r[2]) out.push({ x: j.x, kind: 'th', value: j.rot || 0, j });
  });
  return out;
}
// least-squares solve of an overdetermined but consistent system (normal equations, scaled)
function lsq(A, b) {
  const n = A[0] ? A[0].length : 0; if (!n) return [];
  const sc = new Array(n).fill(0).map((_, j) => 1 / Math.max(1e-300, Math.sqrt(A.reduce((s, r) => s + r[j] * r[j], 0))));
  const As = A.map((r) => r.map((x, j) => x * sc[j]));
  const N = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => As.reduce((s, r) => s + r[i] * r[j], 0)));
  const y = Array.from({ length: n }, (_, i) => As.reduce((s, r, k) => s + r[i] * b[k], 0));
  const M = N.map((r, i) => [...r, y[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (!(Math.abs(M[c][c]) > 1e-14)) return null;
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x.map((xi, j) => xi * sc[j]);
}

// ---- double integration -----------------------------------------------------------------------------------
export function doubleIntegration(rec, md, el, pts, ctx) {
  const segs = beamSegments(md, el, el.q), hinges = new Set(md.joints.filter((j) => j.hinge).map((j) => j.x));
  rec.add('Bending moment equations', ['M(x) of each segment from the free-body diagram of the part to its left (x from the left end of the beam)'],
    segs.flatMap((s, n) => [n ? '; ' : ''].concat(S`Segment ${n + 1}, ${v(s.X0, 'length_m')} ≤ x ≤ ${v(s.X1, 'length_m')}: M = ${polyTok(s.M)}`)),
    ['M in kN·m, x in m'], 'theory.st.deflection');
  // EI y'' = M ; per segment EI θ = F1 + C1, EI y = F2 + C1 x + C2
  segs.forEach((s) => { s.F1 = pint(s.M); s.F2 = pint(s.F1); });
  rec.add('Integrate twice', ['EI θ = ∫M dx + C₁ ;  EI y = ∫∫M dx dx + C₁ x + C₂ (one pair of constants per segment)'],
    segs.flatMap((s, n) => [n ? '; ' : ''].concat(S`Segment ${n + 1}: EI${s.EI === segs[0].EI ? '' : '′'} θ = ${polyTok(s.F1)} + C${n * 2 + 1}, EI y = ${polyTok(s.F2)} + C${n * 2 + 1} x + C${n * 2 + 2}`)), [], 'theory.st.deflection');
  // conditions
  const nU = 2 * segs.length, A = [], b = [], rows = [];
  const th = (n, x) => { const r = new Array(nU).fill(0); r[2 * n] = 1 / segs[n].EI; return [r, polyAt(segs[n].F1, x) / segs[n].EI]; };
  const yy = (n, x) => { const r = new Array(nU).fill(0); r[2 * n] = x / segs[n].EI; r[2 * n + 1] = 1 / segs[n].EI; return [r, polyAt(segs[n].F2, x) / segs[n].EI]; };
  const segAt = (x) => { let n = segs.findIndex((s) => x >= s.X0 - 1e-9 && x <= s.X1 + 1e-9); return n < 0 ? (x < segs[0].X0 ? 0 : segs.length - 1) : n; };
  beamConditions(md).forEach((c) => {
    const n = segAt(c.x), [r, k] = c.kind === 'y' ? yy(n, c.x) : th(n, c.x);
    A.push(r); b.push(c.value - k); rows.push((c.kind === 'y' ? 'y' : 'θ') + ' = ' + (c.value ? c.value : 0) + ' at x = ' + Number(c.x.toPrecision(6)) + ' (support ' + c.j.id + ')');
  });
  for (let n = 0; n + 1 < segs.length; n++) {
    const x = segs[n].X1;
    const [r1, k1] = yy(n, x), [r2, k2] = yy(n + 1, x);
    A.push(r1.map((t, i) => t - r2[i])); b.push(k2 - k1); rows.push('y continuous at x = ' + Number(x.toPrecision(6)));
    if (!hinges.has(x)) { const [t1, l1] = th(n, x), [t2, l2] = th(n + 1, x); A.push(t1.map((t, i) => t - t2[i])); b.push(l2 - l1); rows.push('θ continuous at x = ' + Number(x.toPrecision(6))); }
    else rows.push('hinge at x = ' + Number(x.toPrecision(6)) + ': the slope may jump');
  }
  const C = lsq(A, b);
  if (!C) return { error: 'The constants of integration could not be found (check the supports).' };
  rec.add('Constants of integration', ['boundary and continuity conditions, ' + A.length + ' equations in ' + nU + ' unknowns'], [rows.join('; ')],
    C.flatMap((c, i) => S`${i ? ', ' : ''}C${i + 1} = ${v(c, 'ratio')}`), 'theory.st.deflection');
  const val = (x) => { const n = segAt(x), s = segs[n]; return { th: (polyAt(s.F1, x) + C[2 * n]) / s.EI, y: (polyAt(s.F2, x) + C[2 * n] * x + C[2 * n + 1]) / s.EI }; };
  return finishBeam(rec, md, pts, val, 'theory.st.deflection', ctx);
}

// Values at the points asked (beam methods): { label: { dy, rot } }; rotation omitted at hinges.
function finishBeam(rec, md, pts, val, clause, ctx) {
  const out = {};
  pts.forEach((p) => {
    const x = md.joints[p.joint].x, r = val(x);
    out[p.label] = { dy: r.y, rot: md.joints[p.joint].hinge ? null : r.th };
  });
  rec.add('Slope and deflection at the points asked', ['θ(x) and y(x) at each point'],
    pts.flatMap((p, i) => S`${i ? '; ' : ''}${p.label}: θ = ${ctx.dispTok(out[p.label].rot, 'rot')}, y = ${ctx.dispTok(out[p.label].dy, 'dy')}`), [], clause);
  return { values: out };
}

// ---- moment-area ------------------------------------------------------------------------------------------
export function momentArea(rec, md, el, pts, ctx) {
  const segs = beamSegments(md, el, el.q);
  // M/EI areas and centroids of the parts (one per segment)
  segs.forEach((s) => {
    s.A = gauss((x) => polyAt(s.M, x) / s.EI, s.X0, s.X1);
    const mom = gauss((x) => (x * polyAt(s.M, x)) / s.EI, s.X0, s.X1);
    s.xc = Math.abs(s.A) > 1e-14 ? mom / s.A : (s.X0 + s.X1) / 2; s.mom = mom;
  });
  rec.add('M/EI diagram by parts', ['area A = ∫ M/EI dx and its centroid x̄ for each part'],
    segs.flatMap((s, n) => S`${n ? '; ' : ''}part ${n + 1} (${v(s.X0, 'length_m')} to ${v(s.X1, 'length_m')}): A = ${v(s.A, 'ratio')}, x̄ = ${v(s.xc, 'length_m')}`), ['A in rad (kN·m²/EI when EI is blank), x̄ in m'], 'theory.st.deflection');
  const conds = beamConditions(md);
  const fixedC = conds.find((c) => c.kind === 'th');
  const ref = fixedC ? fixedC.j : conds.length ? conds[0].j : md.joints[0];
  const xr = ref.x, yr = conds.find((c) => c.kind === 'y' && c.j === ref) ? (ref.dy || 0) : 0;
  const hinges = md.joints.filter((j) => j.hinge).map((j) => j.x).sort((a, b) => a - b);
  // unknowns: θ_ref (unless fixed), slope jump at each hinge
  const names = [], thKnown = fixedC && fixedC.j === ref ? fixedC.value : null;
  if (thKnown == null) names.push('θ_' + ref.id);
  hinges.forEach((x) => names.push('Δθ at x = ' + Number(x.toPrecision(6))));
  // θ(x) and y(x) as constant + Σ coef × unknown
  const between = (x, s) => (x >= xr ? s.X0 >= xr - 1e-12 && s.X1 <= x + 1e-12 : s.X0 >= x - 1e-12 && s.X1 <= xr + 1e-12);
  const form = (x) => {
    const sg = x >= xr ? 1 : -1, thc = new Array(names.length).fill(0), yc = new Array(names.length).fill(0);
    let th0 = thKnown || 0, y0 = yr + (thKnown || 0) * (x - xr);
    if (thKnown == null) { thc[0] = 1; yc[0] = x - xr; }
    segs.forEach((s) => { if (between(x, s)) { th0 += sg * s.A; y0 += sg * s.A * (x - s.xc); } });
    hinges.forEach((h, n) => {
      const k = (thKnown == null ? 1 : 0) + n;
      if (x >= xr && h > xr + 1e-12 && h < x - 1e-12) { thc[k] += 1; yc[k] += x - h; }
      if (x < xr && h < xr - 1e-12 && h > x + 1e-12) { thc[k] -= 1; yc[k] -= x - h; }
    });
    return { th0, thc, y0, yc };
  };
  const A = [], b = [], rows = [];
  conds.forEach((c) => {
    if (c.j === ref && (c.kind === 'y' || thKnown != null)) return;
    const f = form(c.x);
    if (c.kind === 'y') { A.push(f.yc); b.push(c.value - f.y0); rows.push('y_' + c.j.id + ' = ' + c.value + ': deviation of ' + c.j.id + ' from the tangent at ' + ref.id + ', t = Σ A (x − x̄)'); }
    else { A.push(f.thc); b.push(c.value - f.th0); rows.push('θ_' + c.j.id + ' = ' + c.value + ': θ_' + c.j.id + ' − θ_' + ref.id + ' = Σ A'); }
  });
  let X = [];
  if (names.length) {
    X = lsq(A, b);
    if (!X) return { error: 'The reference tangent could not be fixed from the supports.' };
  }
  rec.add('Reference tangent', [thKnown != null ? 'the tangent at the fixed support ' + ref.id + ' is known (θ = ' + thKnown + ')' : 'tangent at support ' + ref.id + ', fixed by the tangential deviations of the other supports (second moment-area theorem)'],
    [rows.join('; ') || 'no other condition'], names.length ? names.flatMap((nm, i) => S`${i ? ', ' : ''}${nm} = ${v(X[i], 'ratio')}`) : ['θ_' + ref.id + ' = ' + (thKnown || 0)], 'theory.st.deflection');
  const val = (x) => { const f = form(x); return { th: f.th0 + f.thc.reduce((s, c, i) => s + c * X[i], 0), y: f.y0 + f.yc.reduce((s, c, i) => s + c * X[i], 0) }; };
  rec.add('Geometry of the elastic curve', ['θ_P = θ_' + ref.id + ' + Σ A (first theorem) ; y_P = y_' + ref.id + ' + θ_' + ref.id + ' (x_P − x_' + ref.id + ') + Σ A (x_P − x̄) (second theorem)'], [], [], 'theory.st.deflection');
  return finishBeam(rec, md, pts, val, 'theory.st.deflection', ctx);
}

// ---- conjugate beam ---------------------------------------------------------------------------------------
export function conjugateBeam(rec, md, el, pts, ctx) {
  if (md.joints.some((j) => j.settled)) return { error: 'The conjugate beam is written here for loads only; with support settlements use double integration or moment-area.' };
  const xs = md.joints.map((j) => j.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
  const conv = (j) => {
    const end = Math.abs(j.x - x0) < 1e-9 || Math.abs(j.x - x1) < 1e-9;
    if (j.support === 'fixed') return { support: 'free', hinge: false, word: 'fixed → free' };
    if (j.support === 'free') return j.hinge ? { support: 'rollerY', hinge: false, word: 'hinge → interior support' } : end ? { support: 'fixed', hinge: false, word: 'free end → fixed' } : { support: 'free', hinge: false, word: '' };
    return end ? { support: 'rollerY', hinge: false, word: 'end support stays' } : { support: 'free', hinge: true, word: 'interior support → hinge' };
  };
  const segs = beamSegments(md, el, el.q);
  const loads = [];
  segs.forEach((s) => {
    const A = gauss((x) => polyAt(s.M, x) / s.EI, s.X0, s.X1);
    if (Math.abs(A) < 1e-15) return;
    const xc = gauss((x) => (x * polyAt(s.M, x)) / s.EI, s.X0, s.X1) / A;
    loads.push({ type: 'point', x: xc, P: A, angle: 90, A, xc });
  });
  const cj = md.joints.map((j) => Object.assign({ id: j.id, x: j.x }, conv(j)));
  // the conjugate beam carries transverse loads only: one horizontal restraint, at its first end support
  if (!cj.some((j) => j.support === 'fixed')) { const e = cj.filter((j) => j.support === 'rollerY').sort((a, b) => a.x - b.x)[0]; if (e) e.support = 'pin'; }
  const cmd = buildModel({ mode: 'beam', joints: cj.map((j) => ({ id: j.id, x: j.x, support: j.support, hinge: j.hinge })), loads: loads.map((l) => ({ type: 'point', x: l.x, P: l.P, angle: 90 })) });
  const det = cmd.errors.length ? null : determinacy(cmd);
  if (!det || det.status !== 'determinate') return { error: 'The conjugate beam of this beam is not statically determinate (the real beam is indeterminate): use double integration or moment-area.' };
  const st = solveStatics(cmd, det);
  if (!st) return { error: 'The conjugate beam could not be solved.' };
  rec.add('Conjugate beam', ['supports converted (K Table 6.1): fixed ↔ free, end pin or roller stays, interior support ↔ hinge'], [cj.filter((j) => j.word).map((j) => j.id + ': ' + j.word).join('; ')], [], 'theory.st.deflection');
  rec.add('Loading of the conjugate beam', ['the M/EI diagram as the load, upward where M/EI is positive; each part as its resultant at its centroid'],
    loads.flatMap((l, i) => S`${i ? '; ' : ''}${v(Math.abs(l.A), 'ratio')} ${l.A > 0 ? '↑' : '↓'} at x = ${v(l.xc, 'length_m')}`), [], 'theory.st.deflection');
  rec.add('Reactions of the conjugate beam', ['equations of equilibrium (and of condition at its hinges)'], [],
    Object.entries(st.reac).flatMap(([id, r], i) => S`${i ? '; ' : ''}${id}: V̄ = ${v(r.Ry || 0, 'ratio')}${r.M ? ', M̄ = ' : ''}${r.M ? v(r.M, 'ratio') : ''}`), 'theory.st.deflection');
  // shear and moment of the conjugate beam at a joint: from the member starting there (or ending there)
  const val = (x) => {
    const n = cmd.joints.findIndex((j) => Math.abs(j.x - x) < 1e-9);
    let k = cmd.members.findIndex((m) => m.i === n), side = 'right', at = 0;
    if (k < 0) { k = cmd.members.findIndex((m) => m.j === n); side = 'left'; at = cmd.members[k].L; }
    const f = internal(cmd.members[k], st.ends[k], at, side);
    return { th: f.V, y: f.M };
  };
  rec.add('Slope = shear and deflection = moment of the conjugate beam', ['θ = V̄ ; y = M̄ at the points asked'], [], [], 'theory.st.deflection');
  return finishBeam(rec, md, pts, val, 'theory.st.deflection', ctx);
}

// ---- virtual work and Castigliano --------------------------------------------------------------------------
// Unit load (or couple) at joint n in direction comp ('dx', 'dy', 'rot'): the virtual system.
function virtualSystem(md, el, n, comp, opts) {
  const ld = { joint: n, FX: comp === 'dx' ? 1 : 0, FY: comp === 'dy' ? 1 : 0, M: comp === 'rot' ? 1 : 0 };
  return elasticSolve(md, Object.assign({}, opts, { noJointLoads: true, noMemberLoads: true, noElong: true, noSettle: true, extraLoads: [ld] }));
}
export function virtualWork(rec, md, el, pts, ctx, castigliano) {
  const clause = castigliano ? 'theory.st.castigliano' : 'theory.st.virtualWork';
  const bare = md.members.map((m) => Object.assign({}, m, { items: [] }));
  const out = {};
  const comps = md.beam ? ['rot', 'dy'] : md.truss ? ['dx', 'dy'] : ['dx', 'dy', 'rot'];
  const word = { dx: 'horizontal deflection', dy: 'vertical deflection', rot: 'rotation' };
  const unit = { dx: '1 kN →', dy: '1 kN ↑', rot: '1 kN·m ↺' };
  pts.forEach((p) => {
    out[p.label] = {};
    comps.forEach((comp) => {
      if (comp === 'rot' && md.joints[p.joint].hinge) { out[p.label].rot = null; return; }
      const vs = virtualSystem(md, el, p.joint, comp, ctx.opts);
      if (!vs.ok) { out[p.label][comp] = null; return; }
      let total = 0;
      const lines = [];
      if (md.truss || md.members.every((m) => m.type === 'truss')) {
        const rows = [];
        md.members.forEach((m, k) => {
          const F = el.N[k], Fv = vs.N[k], P = el.P[k];
          const t = Fv * ((F * m.L) / P.EA + P.d0);
          total += t;
          rows.push([m.id, m.L, F, Fv, (Fv * F * m.L) / P.EA, Fv * P.d0]);
        });
        ctx.tables.push({ title: (castigliano ? 'Castigliano: ' : 'Virtual work: ') + word[comp] + ' of ' + p.label, head: ['Member', 'L (m)', castigliano ? 'F (kN)' : 'F (kN)', castigliano ? '∂F/∂P' : 'F_v (kN)', castigliano ? 'F (∂F/∂P) L/AE' : 'F_v F L/AE', castigliano ? '(∂F/∂P) δ₀' : 'F_v (α ΔT L + δ_fab)'],
          rows: rows.map((r) => ({ cells: [r[0], u(r[1], 'length_m'), u(r[2], 'force'), u(r[3], 'ratio'), ctx.coefCell(r[4]), ctx.coefCell(r[5])] })) });
        lines.push(...S`Σ = ${ctx.dispTok(total, comp)}`);
      } else {
        md.members.forEach((m, k) => {
          const P = el.P[k], kp = keyPoints(m);
          let part = 0;
          for (let n = 0; n + 1 < kp.length; n++) {
            const a = kp[n], b = kp[n + 1]; if (b - a < 1e-12) continue;
            const Mr = segmentPoly(m, el.q[k], a, b), Mv = segmentPoly(bare[k], vs.q[k], a, b);
            let I = gauss((x) => polyAt(Mv.M, x) * polyAt(Mr.M, x), a, b) / P.EI;
            I += gauss((x) => polyAt(Mv.N, x) * polyAt(Mr.N, x), a, b) / P.EA;   // negligible unless axial is asked (EA very large)
            part += I;
            if (Math.abs(I) > 1e-14 || !tiny(polyAt(Mr.M, (a + b) / 2))) lines.push(...S`${lines.length ? '; ' : ''}${m.id} (x from ${md.joints[m.i].id}, ${v(a, 'length_m')} to ${v(b, 'length_m')}): M = ${polyTok(Mr.M)}, ${castigliano ? '∂M/∂P' : 'm'} = ${polyTok(Mv.M)}`);
          }
          // free elongations do virtual work with the virtual axial force
          part += vs.N[k] * P.d0;
          total += part;
        });
      }
      // support settlements: the virtual reactions do work on them
      let ext = 0;
      md.joints.forEach((j) => { const r = vs.reac[j.id]; if (r && j.settled) ext += (r.Rx || 0) * (j.dx || 0) + (r.Ry || 0) * (j.dy || 0) + (r.M || 0) * (j.rot || 0); });
      total -= ext;
      out[p.label][comp] = total;
      rec.add((castigliano ? 'Castigliano: ' : 'Virtual work: ') + word[comp] + ' of ' + p.label,
        castigliano ? ['fictitious ' + (comp === 'rot' ? 'couple' : 'force') + ' at ' + p.label + '; ' + (md.truss ? 'Δ = Σ F (∂F/∂P) L/AE' : 'Δ = Σ ∫ M (∂M/∂P) dx / EI') + ', then the fictitious load set to zero']
          : ['virtual ' + unit[comp] + ' at ' + p.label + '; ' + (md.truss ? '1 · Δ = Σ F_v F L/AE + Σ F_v (α ΔT L + δ_fab)' : '1 · Δ = Σ ∫ m M dx / EI' + (ctx.opts.axial ? ' + Σ ∫ n N dx / EA' : ''))],
        lines.length ? lines : ['table below'], S`${comp === 'rot' ? 'θ' : 'Δ'} = ${ctx.dispTok(total, comp)}${ext ? ' (including the settlements)' : ''}`, clause);
    });
  });
  return { values: out };
}
export const castigliano = (rec, md, el, pts, ctx) => virtualWork(rec, md, el, pts, ctx, true);
export { xOfJoint };
