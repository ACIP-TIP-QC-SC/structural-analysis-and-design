// Steel beams: flexure with lateral-torsional buckling, shear and deflection. Pure calculation.
// Units: mm, mm³, mm⁴, MPa, kN, kN·m, kN/m.
import { S, v, u, dc, recorder, check, verdictOf, blank, fail, res, positive } from '../../core/steps.js';
import { gradeOf, available } from './common.js';
import { designShape, combine } from './shapeSearch.js';
import { I_TYPES, family } from './fields.js';

// Shape types offered by mode (BEAM_PICK) and searched in Design (BEAM_TYPES). Single angles in shear are analyzed
// but not searched: the search is for beam webs.
const OPEN_FLEX = ['C', 'MC', 'WT', 'MT', 'ST', '2L', 'L'];
export const BEAM_TYPES = { flexure: [...I_TYPES, ...OPEN_FLEX], shear: [...I_TYPES, 'C', 'MC'], concentrated: [...I_TYPES, 'C', 'MC'], deflection: [...I_TYPES, ...OPEN_FLEX] };
export const BEAM_PICK = Object.assign({}, BEAM_TYPES, { shear: [...I_TYPES, 'C', 'MC', 'L'] });

const L = 'length_mm', ST = 'stress', F = 'force', M = 'moment', Z = 'modulus3';
export const WEB_OUT = 'Sections with noncompact or slender webs are outside this calculator.';

// Lateral-torsional buckling modification factor (clause key steel.flex.Cb).
export function cbFactor(Mmax, MA, MB, MC, ed) {
  const c = ed.steel.flexure.cb, a = Math.abs;
  return Math.min(c.num * a(Mmax) / (c.max * a(Mmax) + c.a * a(MA) + c.b * a(MB) + c.c * a(MC)) * c.Rm, c.cap);
}
// Local buckling class in flexure.
export function flexureLocal(p, ed) {
  const r = Math.sqrt(ed.steel.E / p.Fy), Lc = ed.steel.local;
  const lpf = Lc.flexFlange.lp * r, lrf = Lc.flexFlange.lr * r, lpw = Lc.flexWeb.lp * r, lrw = Lc.flexWeb.lr * r;
  return { lpf, lrf, lpw, lrw, flange: p.bf2tf <= lpf ? 'compact' : p.bf2tf <= lrf ? 'noncompact' : 'slender', web: p.htw <= lpw ? 'compact' : p.htw <= lrw ? 'noncompact' : 'slender' };
}
// Limiting unbraced lengths Lp and Lr (c = 1 for doubly symmetric I-shapes, Eq. 506.2-8b for channels in p.c).
export function ltbLengths(p, ed) {
  const X = ed.steel.flexure, E = ed.steel.E, jc = p.J * (p.c || 1) / (p.Sx * p.ho), r7 = X.residual * p.Fy;
  return { Lp: X.lp * p.ry * Math.sqrt(E / p.Fy), Lr: X.lr * p.rts * (E / r7) * Math.sqrt(jc) * Math.sqrt(1 + Math.sqrt(1 + X.lrK * Math.pow(r7 / (E * jc), 2))) };
}
// Nominal flexural strength of a doubly symmetric I-shape about its major axis, N·mm.
// p: { Zx, Sx, ry, J, rts, ho, bf2tf, htw, Fy, Lb, Cb }.
export function flexuralStrengthI(p, ed) {
  const X = ed.steel.flexure, E = ed.steel.E, loc = flexureLocal(p, ed), Mp = p.Fy * p.Zx, Mr = X.residual * p.Fy * p.Sx, { Lp, Lr } = ltbLengths(p, ed);
  let zone, MnLtb, Fcr = null;
  if (p.Lb <= Lp) { zone = 'yielding'; MnLtb = Mp; }
  else if (p.Lb <= Lr) { zone = 'inelastic'; MnLtb = Math.min(p.Cb * (Mp - (Mp - Mr) * (p.Lb - Lp) / (Lr - Lp)), Mp); }
  else {
    zone = 'elastic';
    const sl = p.Lb / p.rts;
    Fcr = p.Cb * Math.PI * Math.PI * E / (sl * sl) * Math.sqrt(1 + X.fcrK * (p.J * (p.c || 1) / (p.Sx * p.ho)) * sl * sl);
    MnLtb = Math.min(Fcr * p.Sx, Mp);
  }
  const MnFlb = loc.flange === 'noncompact' ? Mp - (Mp - Mr) * (p.bf2tf - loc.lpf) / (loc.lrf - loc.lpf) : null;
  return { loc, Mp, Mr, Lp, Lr, zone, Fcr, MnLtb, MnFlb, Mn: MnFlb == null ? MnLtb : Math.min(MnLtb, MnFlb) };
}
// Channel factor c, Eq. 506.2-8b.
export const channelC = (ho, Iy, Cw) => (ho / 2) * Math.sqrt(Iy / Cw);
// Tees and double angles loaded in the plane of symmetry, Section 506.9. N·mm.
// p: { Fy, Zx, Sx, Ix, Iy, J, ybar, d, Lb, stem ('tension' | 'compression'), bf2tf (tees, else null) }.
export function flexuralStrengthTee(p, ed) {
  const T = ed.steel.tee, E = ed.steel.E, G = ed.steel.G, Lc = ed.steel.local.flexTee, r = Math.sqrt(E / p.Fy), tens = p.stem !== 'compression';
  const My = p.Fy * p.Sx, Mp = Math.min(p.Fy * p.Zx, tens ? T.tensionCap * My : My);
  const B = (tens ? 1 : -1) * T.B * (p.d / p.Lb) * Math.sqrt(p.Iy / p.J);
  const Mcr = (Math.PI * Math.sqrt(E * p.Iy * G * p.J) / p.Lb) * (B + Math.sqrt(1 + B * B));
  let flb = null;
  if (tens && p.bf2tf != null) {
    const lam = p.bf2tf, lp = Lc.lp * r, lr = Lc.lr * r, Sxc = p.Ix / p.ybar;
    const cls = lam <= lp ? 'compact' : lam <= lr ? 'noncompact' : 'slender';
    const Fcr = cls === 'noncompact' ? p.Fy * (T.flb.a - T.flb.b * lam * Math.sqrt(p.Fy / E)) : cls === 'slender' ? T.flb.slender * E / (lam * lam) : null;
    flb = { lam, lp, lr, cls, Sxc, Fcr, Mn: Fcr == null ? null : Fcr * Sxc };
  }
  const Mn = Math.min(Mp, Mcr, flb && flb.Mn != null ? flb.Mn : Infinity);
  return { tens, My, Mp, B, Mcr, flb, Mn };
}
// Single angles, Section 506.10 (equal legs). N·mm. p: { Fy, S (geometric Sx or Sw), b, t, Lb, Cb, axis, toe }.
// axis: 'geo' (geometric axis, no lateral-torsional restraint), 'geoR' (restraint at the point of maximum moment only),
// 'cont' (continuous lateral-torsional restraint), 'principal' (major principal axis). toe: 'compression' | 'tension'.
export function flexuralStrengthAngle(p, ed) {
  const A = ed.steel.angle, E = ed.steel.E, Lc = ed.steel.local.flexAngle, r = Math.sqrt(E / p.Fy), Cb = Math.min(p.Cb, A.cbMax);
  const geoFree = p.axis === 'geo', toeComp = p.axis === 'principal' || p.toe !== 'tension';
  const My = (geoFree ? A.geo.myFactor : 1) * p.Fy * p.S, Sc = (geoFree ? A.geo.myFactor : 1) * p.S, Mny = A.yieldK * My;
  let Me = null, Mltb = null;
  if (p.axis === 'principal') Me = A.principal.k * E * p.b * p.b * p.t * p.t * Cb / p.Lb;
  else if (p.axis !== 'cont') {
    const root = Math.sqrt(1 + A.geo.c * Math.pow(p.Lb * p.t / (p.b * p.b), 2));
    Me = (A.geo.k * E * Math.pow(p.b, 4) * p.t * Cb / (p.Lb * p.Lb)) * (toeComp ? root - 1 : root + 1) * (p.axis === 'geoR' ? A.geo.restrained : 1);
  }
  if (Me != null) Mltb = Me <= My ? (A.low.a - A.low.b * Me / My) * Me : Math.min((A.high.a - A.high.b * Math.sqrt(My / Me)) * My, Mny);
  let llb = null;
  if (toeComp) {
    const lam = p.b / p.t, lp = Lc.lp * r, lr = Lc.lr * r, cls = lam <= lp ? 'compact' : lam <= lr ? 'noncompact' : 'slender';
    const Mn = cls === 'noncompact' ? p.Fy * Sc * (A.llb.a - A.llb.b * lam * Math.sqrt(p.Fy / E)) : cls === 'slender' ? (A.llb.slender * E / (lam * lam)) * Sc : null;
    llb = { lam, lp, lr, cls, Sc, Mn };
  }
  const Mn = Math.min(Mny, Mltb == null ? Infinity : Mltb, llb && llb.Mn != null ? llb.Mn : Infinity);
  return { Cb, My, Sc, Mny, Me, Mltb, llb, toeComp, Mn };
}
// Minor axis flexure (clause key steel.flex.minor), N·mm.
export function flexuralStrengthMinor(p, ed) { return Math.min(p.Fy * p.Zy, ed.steel.flexure.minorCap * p.Fy * p.Sy); }
// Shear strength of the web, N. Returns the phi and omega pair that applies.
// p.notRolled: channels (507.2.1(2)); p.kv: 1.2 for single angles (507.4, with Aw = b t passed as dsec · tw).
export function shearStrengthI(p, ed) {
  const H = ed.steel.shear, E = ed.steel.E, Aw = p.dsec * p.tw, lim = H.rolled.limit * Math.sqrt(E / p.Fy), kv = p.kv || H.kv;
  if (!p.notRolled && p.htw <= lim) return { Aw, rolled: true, lim, Cv: H.rolled.Cv, pair: H.rolled, Vn: H.k * p.Fy * Aw * H.rolled.Cv };
  const a = H.c1 * Math.sqrt(kv * E / p.Fy), b = H.c2 * Math.sqrt(kv * E / p.Fy);
  const Cv = p.htw <= a ? 1.0 : p.htw <= b ? a / p.htw : H.c3 * E * kv / (p.htw * p.htw * p.Fy);
  return { Aw, rolled: false, lim, a, b, kv, Cv, pair: H.other, Vn: H.k * p.Fy * Aw * Cv };
}

// Web local yielding and web crippling under a concentrated force or reaction (Section 510.10), N.
// p: { d, tw, tf, k, lb, Fy, x } with x the distance from the member end to the force.
export function webStrength(p, ed) {
  const C = ed.steel.concentrated, Y = C.yielding, K = C.crippling, E = ed.steel.E;
  const endY = p.x <= Y.endWithin * p.d, endC = p.x < K.endWithin * p.d;
  const RnY = p.Fy * p.tw * ((endY ? Y.end : Y.interior) * p.k + p.lb);
  const lbd = p.lb / p.d, ratio = Math.pow(p.tw / p.tf, K.exp), root = Math.sqrt(E * p.Fy * p.tf / p.tw);
  const longEnd = endC && lbd > K.lbdLimit;
  const bracket = longEnd ? 1 + (K.longA * lbd - K.longB) * ratio : 1 + K.a * lbd * ratio;
  const c = endC ? K.end : K.interior;
  return { endY, endC, lbd, longEnd, bracket, c, ratio, root, RnY, RnC: c * p.tw * p.tw * bracket * root };
}

export function compute(input, ctx) { return main(input, ctx).vals; }
export function solve(input, ctx) { return main(input, ctx).result; }

// Design: the lightest I-shape (W, M, S or HP) for the mode's check. In Flexure an optional required shear is checked too.
// In Flexure an optional required shear (the end reaction) is checked too, and with a bearing length at the supports
// the webs over the supports are checked for local yielding and crippling (Section 510.10).
function main(input, ctx) {
  const withShear = input.mode === 'flexure' && input.Vd > 0, withSup = withShear && input.lbSup > 0;
  const both = (p, c) => {
    const list = [run(p, c)];
    if (withShear) list.push(run(Object.assign({}, p, { mode: 'shear', V: input.Vd }), c));
    if (withSup) list.push(run(Object.assign({}, p, { mode: 'concentrated', Ru: input.Vd, lb: input.lbSup, loc: 'reaction', support: true }), c));
    const sup = withSup ? list[list.length - 1].result : null, out = combine(list, ['shear', 'at the supports']);
    if (sup && out.result.ok) out.result.diagram.support = { lb: input.lbSup, k: p.kdes, stiffen: !sup.verdict.pass, RnY: sup.diagram.RnY, RnC: sup.diagram.RnC };
    return out;
  };
  if (input.task !== 'design') return input.mode === 'flexure' ? both(input, ctx) : run(input, ctx);
  const what = input.mode === 'deflection' ? 'the deflection limit' : input.mode === 'shear' ? 'the required shear strength'
    : input.mode === 'concentrated' ? 'web local yielding and web crippling under the concentrated force, without stiffeners'
      : 'the required flexural strength' + (withShear ? ' and shear strength' : '') + (withSup ? ', with the webs over the supports unstiffened' : '');
  const clause = input.mode === 'deflection' ? 'steel.deflection' : input.mode === 'shear' ? 'steel.shear' : input.mode === 'concentrated' ? 'steel.webYield' : 'steel.flex.yield';
  return designShape({ input, ctx, run: both, types: input.searchType ? BEAM_TYPES[input.mode] || I_TYPES : I_TYPES, criteria: what, clause });
}

function run(input, ctx) {
  const ed = ctx.edition, SE = ed.steel, X = SE.flexure, method = ctx.method === 'ASD' ? 'ASD' : 'LRFD', asd = method === 'ASD';
  const vals = {}, out = blank(), rec = recorder();
  const stop = (msg) => ({ vals: Object.assign(vals, { error: msg }), result: fail([msg], out.diagram) });
  const done = () => { out.steps = rec.steps; out.verdict = verdictOf(out.checks); return { vals, result: out }; };
  const sec = { dsec: input.dsec, bf: input.bf, tf: input.tf, tw: input.tw };

  if (input.mode === 'deflection') {
    if (!positive(input, ['span', 'Ix', 'limitRatio']) || !(input.load > 0)) return stop('The span, the load, Ix and the limit ratio need positive numbers.');
    const TD = ed.theory.deflection, T = TD[input.defCase] || TD.simpleUniform, E = SE.E, Ls = input.span;
    let delta = T.point ? T.k * input.load * 1e3 * Math.pow(Ls, 3) / (E * input.Ix) : T.k * input.load * Math.pow(Ls, 4) / (E * input.Ix);
    if (input.addSelf) {
      // Self-weight of the shape, a uniform load added to the load typed (superposed for a point load).
      if (!(input.Ag > 0)) return stop('Give the area Ag of the section to add its self-weight.');
      const ws = SE.density * SE.g * input.Ag * 1e-9, TU = /^cantilever/.test(input.defCase) ? TD.cantileverUniform : TD.simpleUniform, dS = TU.k * ws * Math.pow(Ls, 4) / (E * input.Ix);
      rec.add('Self-weight of the beam', S`w = ρ g Ag (ρ = ${SE.density} kg/m³);  Δ = ${TU.label}`, S`w = ${SE.density} · ${SE.g} · ${v(input.Ag, 'area')} × 10⁻⁹`, S`w = ${u(ws, 'lineload')};  Δ (self-weight) = ${u(dS, L)}`, 'basic.statics',
        T.point ? 'Added to the point load deflection below.' : 'Added to the uniform load typed.');
      Object.assign(vals, { wSelf: ws, deltaSelf: dS });
      delta += dS;
    }
    const limit = Ls / input.limitRatio;
    rec.add('Deflection', ['Δ = ' + T.label + (input.addSelf ? ' + Δ (self-weight)' : '')], T.point ? S`P = ${u(input.load, F)}, L = ${u(Ls, L)}, E = ${u(E, ST)}, I = ${u(input.Ix, 'inertia')}` : S`w = ${u(input.load, 'lineload')}, L = ${u(Ls, L)}, E = ${u(E, ST)}, I = ${u(input.Ix, 'inertia')}`, S`Δ = ${u(delta, L)}`, 'theory.mechanics');
    rec.add('Deflection limit', S`Δ,limit = L / ${input.limitRatio}`, S`${v(Ls, L)} / ${input.limitRatio}`, S`Δ,limit = ${u(limit, L)};  Δ / Δ,limit = ${dc(delta / limit)}`, 'steel.deflection');
    out.notes.push(SE.deflection.note);
    out.checks.push(check('Deflection', ['Δ', delta, L], ['L/' + input.limitRatio, limit, L], delta / limit, 'steel.deflection'));
    out.results = [res('Δ', delta, L), res('Limit', limit, L), res('L / Δ', Ls / delta)];
    Object.assign(vals, { delta, limit });
    out.diagram = { kind: 'deflection', cantilever: /^cantilever/.test(input.defCase), point: T.point, delta, span: Ls, chips: [S`L = ${u(Ls, L)}`, S`Ix = ${u(input.Ix, 'inertia')}`] };
    return done();
  }

  const { Fy, label } = gradeOf(input, ed);
  if (!(Fy > 0)) return stop('Fy needs a positive number.');
  const fam = family(input.shape);

  if (input.mode === 'shear' && fam === 'L') {
    if (!positive(input, ['legL', 'tleg']) || !(input.V >= 0)) return stop('The leg width b, the thickness t and the shear need positive numbers.');
    const H = SE.shear, bt = input.legL / input.tleg, s = shearStrengthI({ dsec: input.legL, tw: input.tleg, htw: bt, Fy, notRolled: true, kv: H.angleKv }, ed), Vn = s.Vn / 1e3, Va = available(Vn, s.pair, method);
    out.diagram = { kind: 'shear', family: fam, chips: [[label + ': '].concat(S`Fy = ${u(Fy, ST)}`), S`b = ${u(input.legL, L)}, t = ${u(input.tleg, L)}`] };
    rec.add('Shear area of the leg', S`Aw = b · t (leg parallel to the shear)`, S`Aw = ${v(input.legL, L)} · ${v(input.tleg, L)}`, S`Aw = ${u(s.Aw, 'area')}`, 'steel.shear.angle');
    rec.add('Shear coefficient', S`h / tw = b / t with kv = ${H.angleKv}: Cv = 1.0 when b / t ≤ ${H.c1} √(kv E / Fy)`, S`b / t = ${bt} against ${s.a}`, S`Cv = ${s.Cv}`, 'steel.shearCv');
    rec.add('Shear strength', S`Vn = ${H.k} · Fy · Aw · Cv`, S`Vn = ${H.k} · ${v(Fy, ST)} · ${v(s.Aw, 'area')} · ${s.Cv}`, asd ? S`Vn = ${u(Vn, F)};  Vn / Ω = ${v(Vn, F)} / ${s.pair.omega} = ${u(Va, F)}` : S`Vn = ${u(Vn, F)};  φVn = ${s.pair.phi} · ${v(Vn, F)} = ${u(Va, F)}`, 'steel.shear.angle');
    out.checks.push(check('Shear strength', [asd ? 'Va' : 'Vu', input.V, F], [asd ? 'Vn/Ω' : 'φVn', Va, F], input.V / Va, 'steel.shear.angle'));
    out.results = [res('Aw', s.Aw, 'area'), res('Cv', s.Cv), res('Vn', Vn, F), res('Available strength', Va, F)];
    Object.assign(vals, { Aw: s.Aw, Cv: s.Cv, Vn, LRFD: s.pair.phi * Vn, ASD: Vn / s.pair.omega, avail: Va });
    return done();
  }
  if ((input.mode === 'shear' || input.mode === 'concentrated') && (fam === 'T' || fam === '2L' || (fam === 'L' && input.mode === 'concentrated'))) {
    return stop(input.mode === 'shear' ? 'Shear of tees and double angles is outside this calculator (W, M, S, HP, channels and single angles are covered).' : 'Web yielding and crippling apply to I-shapes and channels only.');
  }

  if (input.mode === 'shear') {
    if (!positive(input, ['dsec', 'tw', 'htw']) || !(input.V >= 0)) return stop('d, tw, h/tw and the shear need positive numbers.');
    if (input.htw >= SE.shear.htwMax) return stop('h/tw must be below ' + SE.shear.htwMax + ' for an unstiffened web.');
    const s = shearStrengthI({ dsec: input.dsec, tw: input.tw, htw: input.htw, Fy, notRolled: fam === 'C' }, ed), Vn = s.Vn / 1e3, Va = available(Vn, s.pair, method);
    out.diagram = Object.assign({ kind: 'shear', chips: [[label + ': '].concat(S`Fy = ${u(Fy, ST)}`), S`d = ${u(input.dsec, L)}, tw = ${u(input.tw, L)}`] }, sec);
    rec.add('Web area', S`Aw = d · tw`, S`Aw = ${v(input.dsec, L)} · ${v(input.tw, L)}`, S`Aw = ${u(s.Aw, 'area')}`, 'steel.shear');
    rec.add('Web shear coefficient', S`h / tw against ${SE.shear.rolled.limit} √(E / Fy)`, S`${input.htw} against ${s.lim}`, S`Cv = ${s.Cv}`, 'steel.shear',
      s.rolled ? 'Rolled I-shape web within the limit: Cv = 1.0 with φ = ' + SE.shear.rolled.phi + ' (Ω = ' + SE.shear.rolled.omega + ').' : (fam === 'C' ? 'Channel web (507.2.1(2))' : 'Web beyond the rolled I-shape limit') + ': kv = ' + SE.shear.kv + ' and Cv from ' + ed.clauses['steel.shearCv'].nscp + ', with φ = ' + SE.shear.other.phi + ' (Ω = ' + SE.shear.other.omega + ').');
    rec.add('Shear strength', S`Vn = ${SE.shear.k} · Fy · Aw · Cv`, S`Vn = ${SE.shear.k} · ${v(Fy, ST)} · ${v(s.Aw, 'area')} · ${s.Cv}`, asd ? S`Vn = ${u(Vn, F)};  Vn / Ω = ${v(Vn, F)} / ${s.pair.omega} = ${u(Va, F)}` : S`Vn = ${u(Vn, F)};  φVn = ${s.pair.phi} · ${v(Vn, F)} = ${u(Va, F)}`, 'steel.shear');
    out.checks.push(check('Shear strength', [asd ? 'Va' : 'Vu', input.V, F], [asd ? 'Vn/Ω' : 'φVn', Va, F], input.V / Va, 'steel.shear'));
    out.results = [res('Aw', s.Aw, 'area'), res('Cv', s.Cv), res('Vn', Vn, F), res('Available strength', Va, F)];
    Object.assign(vals, { Aw: s.Aw, shearLimit: s.lim, Cv: s.Cv, Vn, LRFD: s.pair.phi * Vn, ASD: Vn / s.pair.omega, avail: Va });
    return done();
  }

  if (input.mode === 'concentrated') {
    const C = SE.concentrated, Y = C.yielding, K = C.crippling, E = SE.E;
    if (!positive(input, ['dsec', 'tw', 'tf', 'kdes', 'lb']) || !(input.Ru >= 0)) return stop('d, tw, tf, k, the bearing length lb and the force need positive numbers.');
    const reaction = input.loc !== 'load', x = reaction ? 0 : input.xEnd;
    if (!(x >= 0)) return stop('Give the distance from the member end to the force (0 or more).');
    if (input.kdes <= input.tf || input.kdes >= input.dsec / 2) return stop('k must be more than tf and less than d / 2.');
    const d = input.dsec, tw = input.tw, tf = input.tf, k = input.kdes, lb = input.lb, Ru = input.Ru;
    const w = webStrength({ d, tw, tf, k, lb, Fy, x }, ed), dem = asd ? 'Ra' : 'Ru';
    const aY = available(w.RnY / 1e3, Y, method), aC = available(w.RnC / 1e3, K, method);
    const where = reaction ? (input.support ? 'Reaction at the support (at the member end)' : 'Reaction at the member end') : 'Force at x from the member end';
    out.diagram = Object.assign({ kind: 'concentrated', asd, reaction, x, lb, k, Ru, endY: w.endY, endC: w.endC, RnY: aY, RnC: aC, chips: [[label + ': '].concat(S`Fy = ${u(Fy, ST)}`), S`lb = ${u(lb, L)}, k = ${u(k, L)}`] }, sec);
    rec.add('Position of the force', S`end case for local yielding when x ≤ d;  end case for crippling when x < d / 2`,
      S`x = ${u(x, L)}, d = ${u(d, L)}`, [where + ': ' + (w.endY ? 'end' : 'interior') + ' case for yielding, ' + (w.endC ? 'end' : 'interior') + ' case for crippling.'], 'steel.webYield');
    const kY = w.endY ? Y.end : Y.interior;
    rec.add('Web local yielding', S`Rn = Fy · tw · (${kY} k + lb)`, S`Rn = ${v(Fy, ST)} · ${v(tw, L)} · (${kY} · ${v(k, L)} + ${v(lb, L)})`,
      asd ? S`Rn = ${u(w.RnY / 1e3, F)};  Rn / Ω = ${v(w.RnY / 1e3, F)} / ${Y.omega} = ${u(aY, F)}` : S`Rn = ${u(w.RnY / 1e3, F)};  φRn = ${Y.phi} · ${v(w.RnY / 1e3, F)} = ${u(aY, F)}`, 'steel.webYield',
      'The force spreads through the flange and fillet at 2.5 to 1 to the toe of the fillet (the k line).');
    const br = w.longEnd ? S`[1 + (${K.longA} lb / d − ${K.longB}) (tw / tf)^${K.exp}]` : S`[1 + ${K.a} (lb / d) (tw / tf)^${K.exp}]`;
    rec.add('Web crippling', S`Rn = ${w.c} tw² ${br} √(E Fy tf / tw)`,
      S`lb / d = ${w.lbd};  (tw / tf)^${K.exp} = ${w.ratio};  Rn = ${w.c} · ${v(tw, L)}² · ${w.bracket} · √(${v(E, ST)} · ${v(Fy, ST)} · ${v(tf, L)} / ${v(tw, L)})`,
      asd ? S`Rn = ${u(w.RnC / 1e3, F)};  Rn / Ω = ${v(w.RnC / 1e3, F)} / ${K.omega} = ${u(aC, F)}` : S`Rn = ${u(w.RnC / 1e3, F)};  φRn = ${K.phi} · ${v(w.RnC / 1e3, F)} = ${u(aC, F)}`, 'steel.webCrippling',
      w.endC ? (w.longEnd ? 'Near the end with lb / d > ' + K.lbdLimit + '.' : 'Near the end with lb / d ≤ ' + K.lbdLimit + '.') : 'At least d / 2 from the end.');
    const gov = Math.min(aY, aC);
    if (Ru > gov) rec.add('Stiffeners', S`${dem} > the lesser available strength: bearing stiffeners are required`, S`${dem} = ${u(Ru, F)}, lesser available strength = ${u(gov, F)}`,
      S`stiffeners carry at least ${u(Ru - gov, F)}`, 'steel.bearingStiffener', 'Full-depth bearing stiffeners on both sides of the web, fitted or welded to the loaded flange. Their design (as a column of web and stiffeners) is not part of this calculator.');
    out.checks.push(check('Web local yielding' + (input.support ? ' at the supports' : ''), [dem, Ru, F], [asd ? 'Rn/Ω' : 'φRn', aY, F], Ru / aY, 'steel.webYield'));
    out.checks.push(check('Web crippling' + (input.support ? ' at the supports' : ''), [dem, Ru, F], [asd ? 'Rn/Ω' : 'φRn', aC, F], Ru / aC, 'steel.webCrippling'));
    out.results = [res('Rn, web local yielding', w.RnY / 1e3, F), res('Available, web local yielding', aY, F), res('Rn, web crippling', w.RnC / 1e3, F), res('Available, web crippling', aC, F),
      res('Stiffeners', Ru > gov ? 'required' : 'not required', 'text')];
    Object.assign(vals, { endY: w.endY, endC: w.endC, lbd: w.lbd, RnY: w.RnY / 1e3, RnC: w.RnC / 1e3, availY: aY, availC: aC, LRFDY: Y.phi * w.RnY / 1e3, ASDY: w.RnY / 1e3 / Y.omega, LRFDC: K.phi * w.RnC / 1e3, ASDC: w.RnC / 1e3 / K.omega, stiffen: Ru > gov });
    return done();
  }

  // Flexure
  if (fam === 'T' || fam === '2L') return flexTee(input, ctx, { Fy, label, vals, out, rec, stop, done, method });
  if (fam === 'L') return flexAngle(input, ctx, { Fy, label, vals, out, rec, stop, done, method });
  const minor = input.axis === 'minor';
  const need = minor ? ['Zy', 'Sy', 'bf2tf', 'htw'] : ['Zx', 'Sx', 'ry', 'J', 'rts', 'ho', 'bf2tf', 'htw', 'Lb'];
  if (!positive(input, need) || !(input.Mreq >= 0)) return stop('Every section property, length and moment needs a positive number.');
  out.diagram = Object.assign({ kind: 'flexure', chips: [[label + ': '].concat(S`Fy = ${u(Fy, ST)}`)] }, sec);
  const loc = flexureLocal({ Fy, bf2tf: input.bf2tf, htw: input.htw }, ed);
  Object.assign(vals, { flangeLp: loc.lpf, flangeLr: loc.lrf, webLp: loc.lpw, flange: loc.flange, web: loc.web });
  rec.add('Local buckling class', S`flange: λp = ${SE.local.flexFlange.lp} √(E / Fy), λr = ${SE.local.flexFlange.lr} √(E / Fy);  web: λp = ${SE.local.flexWeb.lp} √(E / Fy), λr = ${SE.local.flexWeb.lr} √(E / Fy)`,
    S`flange: ${input.bf2tf} against ${loc.lpf} and ${loc.lrf};  web: ${input.htw} against ${loc.lpw} and ${loc.lrw}`, ['Flange is ' + loc.flange + ', web is ' + loc.web + '.'], 'steel.local');
  if (loc.web !== 'compact') return stop(WEB_OUT);
  if (loc.flange === 'slender') return stop('Sections with slender flanges are outside this calculator.');
  const cap = asd ? 'Mn/Ω' : 'φMn', dem = asd ? 'Ma' : 'Mu';
  const fin = (MnNmm) => {
    const Mn = MnNmm / 1e6, Ma = available(Mn, X, method);
    rec.add('Available flexural strength', asd ? S`Mn / Ω` : S`φMn`, asd ? S`${v(Mn, M)} / ${X.omega}` : S`${X.phi} · ${v(Mn, M)}`, S`${cap} = ${u(Ma, M)}`, minor ? 'steel.flex.minor' : 'steel.flex.yield');
    Object.assign(vals, { Mn, LRFD: X.phi * Mn, ASD: Mn / X.omega, avail: Ma });
    out.checks.push(check('Flexural strength', [dem, input.Mreq, M], [cap, Ma, M], input.Mreq / Ma, minor ? 'steel.flex.minor' : 'steel.flex.ltb'));
    return Ma;
  };
  if (minor) {
    if (loc.flange !== 'compact') return stop('Minor axis bending of sections with noncompact flanges is outside this calculator.');
    const Mn = flexuralStrengthMinor({ Fy, Zy: input.Zy, Sy: input.Sy }, ed);
    rec.add('Minor axis strength', S`Mn = Fy · Zy ≤ ${X.minorCap} · Fy · Sy`, S`Mn = lesser of ${v(Fy, ST)} · ${v(input.Zy, Z)} and ${X.minorCap} · ${v(Fy, ST)} · ${v(input.Sy, Z)}`, S`Mn = ${u(Mn / 1e6, M)}`, 'steel.flex.minor', 'Lateral-torsional buckling does not apply to bending about the minor axis.');
    const Ma = fin(Mn);
    out.results = [res('Mn', Mn / 1e6, M), res('Available strength', Ma, M)];
    out.diagram.minor = true;
    return done();
  }
  let Cb = input.Cb;
  if (input.cbFrom === 'moments') {
    if (!positive(input, ['Mmax']) || !(input.MA >= 0 || input.MA < 0)) return stop('Give the moments Mmax, MA, MB and MC for Cb.');
    Cb = cbFactor(input.Mmax, input.MA, input.MB, input.MC, ed);
    rec.add('Lateral-torsional buckling modification factor', S`Cb = ${X.cb.num} Mmax / (${X.cb.max} Mmax + ${X.cb.a} MA + ${X.cb.b} MB + ${X.cb.c} MC) · Rm ≤ ${X.cb.cap}`,
      S`Cb = ${X.cb.num} · ${v(Math.abs(input.Mmax), M)} / (${X.cb.max} · ${v(Math.abs(input.Mmax), M)} + ${X.cb.a} · ${v(Math.abs(input.MA), M)} + ${X.cb.b} · ${v(Math.abs(input.MB), M)} + ${X.cb.c} · ${v(Math.abs(input.MC), M)}) · ${X.cb.Rm}`, S`Cb = ${Cb}`, 'steel.flex.Cb', 'Absolute values of the moments at the quarter, centre and three-quarter points of the unbraced segment.');
  }
  if (!(Cb > 0)) return stop('Cb needs a positive number.');
  let c = 1;
  if (fam === 'C') {
    if (!positive(input, ['Iy', 'Cw'])) return stop('Give Iy and Cw of the channel for the factor c.');
    c = channelC(input.ho, input.Iy, input.Cw);
    rec.add('Channel factor c', S`c = (ho / 2) √(Iy / Cw)`, S`c = (${v(input.ho, L)} / 2) · √(${v(input.Iy, 'inertia')} / ${v(input.Cw, 'warping')})`, S`c = ${c}`, 'steel.flex.channel');
    vals.c = c;
  }
  const p = { Zx: input.Zx, Sx: input.Sx, ry: input.ry, J: input.J, rts: input.rts, ho: input.ho, bf2tf: input.bf2tf, htw: input.htw, Fy, Lb: input.Lb, Cb, c };
  const s = flexuralStrengthI(p, ed), E = SE.E;
  rec.add('Plastic moment', S`Mp = Fy · Zx`, S`Mp = ${v(Fy, ST)} · ${v(input.Zx, Z)}`, S`Mp = ${u(s.Mp / 1e6, M)}`, 'steel.flex.yield');
  rec.add('Limiting unbraced lengths', S`Lp = ${X.lp} ry √(E / Fy);  Lr = ${X.lr} rts (E / (${X.residual} Fy)) √(J c / (Sx ho)) √(1 + √(1 + ${X.lrK} (${X.residual} Fy Sx ho / (E J c))²))`,
    S`ry = ${u(input.ry, L)}, rts = ${u(input.rts, L)}, J = ${u(input.J, 'inertia')}, Sx = ${u(input.Sx, Z)}, ho = ${u(input.ho, L)}, c = ${c}`, S`Lp = ${u(s.Lp, L)},  Lr = ${u(s.Lr, L)}`, 'steel.flex.ltb');
  if (s.zone === 'yielding') rec.add('Lateral-torsional buckling', S`Lb ≤ Lp: Mn = Mp`, S`Lb = ${u(input.Lb, L)} ≤ Lp = ${u(s.Lp, L)}`, S`Mn = ${u(s.MnLtb / 1e6, M)}`, 'steel.flex.yield', 'Yielding governs; lateral-torsional buckling does not apply.');
  else if (s.zone === 'inelastic') rec.add('Lateral-torsional buckling', S`Lp < Lb ≤ Lr: Mn = Cb [Mp − (Mp − ${X.residual} Fy Sx)(Lb − Lp) / (Lr − Lp)] ≤ Mp`,
    S`Mn = ${Cb} [${v(s.Mp / 1e6, M)} − (${v(s.Mp / 1e6, M)} − ${v(s.Mr / 1e6, M)})(${v(input.Lb, L)} − ${v(s.Lp, L)}) / (${v(s.Lr, L)} − ${v(s.Lp, L)})]`, S`Mn = ${u(s.MnLtb / 1e6, M)}`, 'steel.flex.ltb', 'Inelastic lateral-torsional buckling.' + (s.MnLtb >= s.Mp ? ' Limited by Mp.' : ''));
  else rec.add('Lateral-torsional buckling', S`Lb > Lr: Mn = Fcr Sx ≤ Mp;  Fcr = (Cb π² E / (Lb / rts)²) √(1 + ${X.fcrK} (J c / (Sx ho)) (Lb / rts)²)`,
    S`Lb / rts = ${input.Lb / input.rts};  Fcr = ${u(s.Fcr, ST)}`, S`Mn = ${v(s.Fcr, ST)} · ${v(input.Sx, Z)} = ${u(s.MnLtb / 1e6, M)}`, 'steel.flex.ltb', 'Elastic lateral-torsional buckling.' + (s.MnLtb >= s.Mp ? ' Limited by Mp.' : ''));
  if (s.MnFlb != null) rec.add('Flange local buckling', S`Mn = Mp − (Mp − ${X.residual} Fy Sx)(λ − λpf) / (λrf − λpf)`, S`Mn = ${v(s.Mp / 1e6, M)} − (${v(s.Mp / 1e6, M)} − ${v(s.Mr / 1e6, M)})(${input.bf2tf} − ${loc.lpf}) / (${loc.lrf} − ${loc.lpf})`, S`Mn = ${u(s.MnFlb / 1e6, M)};  governing Mn = ${u(s.Mn / 1e6, M)}`, 'steel.flex.flb', 'Noncompact flange: the lower of lateral-torsional buckling and flange local buckling governs.');
  const Ma = fin(s.Mn);
  Object.assign(vals, { Mp: s.Mp / 1e6, Lp: s.Lp, Lr: s.Lr, zone: s.zone, Cb, MnLtb: s.MnLtb / 1e6 });
  out.results = [res('Mp', s.Mp / 1e6, M), res('Lp', s.Lp, L), res('Lr', s.Lr, L), res('Cb', Cb), res('Mn', s.Mn / 1e6, M), res('Available strength', Ma, M)];
  // Curve of available moment against unbraced length, for the chart.
  const top = Math.max(1.6 * s.Lr, 1.25 * input.Lb), curve = [];
  for (let i = 0; i <= 60; i++) { const Lb = top * i / 60; curve.push([Lb, available(flexuralStrengthI(Object.assign({}, p, { Lb }), ed).Mn / 1e6, X, method)]); }
  Object.assign(out.diagram, { curve, Lp: s.Lp, Lr: s.Lr, Lb: input.Lb, avail: Ma, Mreq: input.Mreq });
  out.diagram.chips.push(S`Lb = ${u(input.Lb, L)}, Cb = ${Cb}`);
  return done();
}

// ---- Tees and double angles in the plane of symmetry (506.9) and single angles (506.10).
function finishOpen(input, ctx, o, Mn, curveFn, clause, extra) {
  const { vals, out, rec, done, method } = o, X = ctx.edition.steel.flexure, asd = method === 'ASD', cap = asd ? 'Mn/Ω' : 'φMn', dem = asd ? 'Ma' : 'Mu';
  const Mk = Mn / 1e6, Ma = available(Mk, X, method);
  rec.add('Available flexural strength', asd ? S`Mn / Ω` : S`φMn`, asd ? S`${v(Mk, M)} / ${X.omega}` : S`${X.phi} · ${v(Mk, M)}`, S`${cap} = ${u(Ma, M)}`, clause);
  Object.assign(vals, { Mn: Mk, LRFD: X.phi * Mk, ASD: Mk / X.omega, avail: Ma });
  out.checks.push(check('Flexural strength', [dem, input.Mreq, M], [cap, Ma, M], input.Mreq / Ma, clause));
  out.results = extra.concat([res('Mn', Mk, M), res('Available strength', Ma, M)]);
  const top = 2.5 * input.Lb, curve = [];
  for (let i = 1; i <= 60; i++) { const Lb = top * i / 60; curve.push([Lb, available(curveFn(Lb) / 1e6, X, method)]); }
  Object.assign(out.diagram, { curve, Lb: input.Lb, avail: Ma, Mreq: input.Mreq });
  return done();
}
function flexTee(input, ctx, o) {
  const { Fy, label, vals, out, rec, stop } = o, ed = ctx.edition, SE = ed.steel, T = SE.tee, E = SE.E, G = SE.G, fam = family(input.shape);
  if (!positive(input, ['Zx', 'Sx', 'Ix', 'Iy', 'J', 'dsec', 'Lb']) || !(input.Mreq >= 0)) return stop('Every section property, length and moment needs a positive number.');
  const tee = fam === 'T';
  if (tee && input.stem !== 'compression' && !positive(input, ['bf2tf', 'ybar'])) return stop('Give bf/2tf and y (flange face to centroid) for flange local buckling.');
  const p = { Fy, Zx: input.Zx, Sx: input.Sx, Ix: input.Ix, Iy: input.Iy, J: input.J, ybar: input.ybar, d: input.dsec, Lb: input.Lb, stem: input.stem, bf2tf: tee ? input.bf2tf : null };
  const s = flexuralStrengthTee(p, ed), tens = s.tens;
  out.diagram = { kind: 'flexure', family: fam, stem: tens ? 'tension' : 'compression', dsec: input.dsec, bf: input.bf, chips: [[label + ': '].concat(S`Fy = ${u(Fy, ST)}`), S`Lb = ${u(input.Lb, L)}, stem in ${tens ? 'tension' : 'compression'}`] };
  rec.add('Yielding', tens ? S`Mn = Mp = Fy Zx ≤ ${T.tensionCap} My, My = Fy Sx (stem in tension)` : S`Mn = Mp = Fy Zx ≤ My, My = Fy Sx (stem in compression)`,
    S`Fy Zx = ${v(Fy, ST)} · ${v(input.Zx, Z)} = ${u(Fy * input.Zx / 1e6, M)};  My = ${v(Fy, ST)} · ${v(input.Sx, Z)} = ${u(s.My / 1e6, M)}`, S`Mp = ${u(s.Mp / 1e6, M)}`, 'steel.flex.tee');
  rec.add('Lateral-torsional buckling', S`Mcr = (π √(E Iy G J) / Lb) [B + √(1 + B²)];  B = ${tens ? '+' : '−'}${T.B} (d / Lb) √(Iy / J)`,
    S`B = ${tens ? '' : '−'}${T.B} · (${v(input.dsec, L)} / ${v(input.Lb, L)}) · √(${v(input.Iy, 'inertia')} / ${v(input.J, 'inertia')}) = ${s.B};  G = ${G} MPa`, S`Mcr = ${u(s.Mcr / 1e6, M)}`, 'steel.flex.tee',
    tens ? 'Plus sign: the stem is in tension. If the stem tip is in compression anywhere along Lb, choose stem in compression.' : 'Minus sign: the stem is in compression.');
  if (s.flb) {
    const f = s.flb;
    rec.add('Flange local buckling', f.cls === 'compact' ? S`bf / 2tf ≤ ${SE.local.flexTee.lp} √(E / Fy): compact, the limit state does not apply` : f.cls === 'noncompact' ? S`Mn = Fcr Sxc;  Fcr = Fy [${T.flb.a} − ${T.flb.b} (bf / 2tf) √(Fy / E)];  Sxc = Ix / y` : S`Mn = Fcr Sxc;  Fcr = ${T.flb.slender} E / (bf / 2tf)²;  Sxc = Ix / y`,
      S`bf / 2tf = ${f.lam} against λp = ${f.lp}, λr = ${f.lr}` .concat(f.Mn != null ? S`;  Sxc = ${u(f.Sxc, Z)};  Fcr = ${u(f.Fcr, ST)}` : []), f.Mn != null ? S`Mn = ${u(f.Mn / 1e6, M)}` : [f.cls === 'compact' ? 'Compact flange.' : ''], 'steel.flex.tee');
  } else if (!tens) out.notes.push('With the stem in compression, Section ' + ed.clauses['steel.flex.tee'].nscp + ' checks yielding (Mp ≤ My) and lateral-torsional buckling; stem local buckling is not a limit state of this section.');
  else out.notes.push('Section ' + ed.clauses['steel.flex.tee'].nscp + ' gives flange local buckling for tees only; the outstanding legs of double angles are not checked for local buckling here.');
  Object.assign(vals, { family: fam, My: s.My / 1e6, Mp: s.Mp / 1e6, B: s.B, Mcr: s.Mcr / 1e6, flb: s.flb ? s.flb.cls : null, MnFlb: s.flb && s.flb.Mn != null ? s.flb.Mn / 1e6 : null });
  return finishOpen(input, ctx, o, s.Mn, (Lb) => flexuralStrengthTee(Object.assign({}, p, { Lb }), ed).Mn, 'steel.flex.tee',
    [res('Mp', s.Mp / 1e6, M), res('B', s.B), res('Mcr', s.Mcr / 1e6, M)]);
}
function flexAngle(input, ctx, o) {
  const { Fy, label, vals, out, rec, stop } = o, ed = ctx.edition, SE = ed.steel, A = SE.angle, E = SE.E;
  if (!positive(input, ['legL', 'legS', 'tleg', 'Lb']) || !(input.Mreq >= 0)) return stop('The legs, the thickness, the length and the moment need positive numbers.');
  if (Math.abs(input.legL - input.legS) > 0.01 * input.legL) return stop('Unequal-leg single angles bend about their principal axes with the property βw (Section ' + ed.clauses['steel.flex.angle'].nscp + '), which the shape table does not give. Only equal-leg angles are covered.');
  const axis = input.angleAxis || 'geo', principal = axis === 'principal';
  if (!positive(input, [principal ? 'Sw' : 'Sx'])) return stop(principal ? 'Give Sw, the section modulus about the major principal axis.' : 'Give Sx, the geometric axis section modulus.');
  let Cb = input.Cb > 0 ? input.Cb : 1;
  if (input.cbFrom === 'moments') {
    if (!positive(input, ['Mmax'])) return stop('Give the moments Mmax, MA, MB and MC for Cb.');
    Cb = cbFactor(input.Mmax, input.MA, input.MB, input.MC, ed);
  }
  const S0 = principal ? input.Sw : input.Sx, b = input.legL, t = input.tleg;
  const p = { Fy, S: S0, b, t, Lb: input.Lb, Cb, axis, toe: input.toe };
  const s = flexuralStrengthAngle(p, ed);
  const what = { geo: 'geometric axis, no lateral-torsional restraint', geoR: 'geometric axis, lateral-torsional restraint at the point of maximum moment only', cont: 'geometric axis, continuous lateral-torsional restraint', principal: 'major principal axis' }[axis];
  out.diagram = { kind: 'flexure', family: 'L', chips: [[label + ': '].concat(S`Fy = ${u(Fy, ST)}`), [what]] };
  rec.add('Yield moment', axis === 'geo' ? S`My = ${A.geo.myFactor} Fy S (geometric section modulus);  Mn = ${A.yieldK} My` : S`My = Fy S${principal ? 'w' : ''};  Mn = ${A.yieldK} My`,
    S`My = ${axis === 'geo' ? A.geo.myFactor + ' · ' : ''}${v(Fy, ST)} · ${v(S0, Z)}`, S`My = ${u(s.My / 1e6, M)};  ${A.yieldK} My = ${u(s.Mny / 1e6, M)}`, 'steel.flex.angle', what[0].toUpperCase() + what.slice(1) + '.');
  if (s.Me != null) {
    rec.add('Elastic lateral-torsional buckling moment', principal ? S`Me = ${A.principal.k} E b² t² Cb / L` : S`Me = (${A.geo.k} E b⁴ t Cb / L²) [√(1 + ${A.geo.c} (L t / b²)²) ${s.toeComp ? '− 1' : '+ 1'}]${axis === 'geoR' ? ' × ' + A.geo.restrained : ''}`,
      S`b = ${u(b, L)}, t = ${u(t, L)}, L = ${u(input.Lb, L)}, Cb = ${s.Cb}${input.Cb > A.cbMax ? ' (at most ' + A.cbMax + ')' : ''}`, S`Me = ${u(s.Me / 1e6, M)}`, 'steel.flex.angle',
      principal ? '' : (s.toeComp ? 'Maximum compression at the toe (Eq. ' + ed.clauses['steel.flex.angle'].nscp + '-4a).' : 'Maximum tension at the toe (Eq. ' + ed.clauses['steel.flex.angle'].nscp + '-4b, with the square on L t / b² as in AISC 360-05 Eq. F10-4b; NSCP 2015 prints it without the square).'));
    rec.add('Lateral-torsional buckling', s.Me <= s.My ? S`Me ≤ My: Mn = (${A.low.a} − ${A.low.b} Me / My) Me` : S`Me > My: Mn = (${A.high.a} − ${A.high.b} √(My / Me)) My ≤ ${A.yieldK} My`,
      S`Me / My = ${s.Me / s.My}`, S`Mn = ${u(s.Mltb / 1e6, M)}`, 'steel.flex.angle');
  } else rec.add('Lateral-torsional buckling', null, null, ['Continuous lateral-torsional restraint: the limit state does not apply.'], 'steel.flex.angle');
  if (s.llb) {
    const f = s.llb;
    rec.add('Leg local buckling', f.cls === 'compact' ? S`b / t ≤ ${SE.local.flexAngle.lp} √(E / Fy): compact, the limit state does not apply` : f.cls === 'noncompact' ? S`Mn = Fy Sc [${A.llb.a} − ${A.llb.b} (b / t) √(Fy / E)]` : S`Mn = Fcr Sc;  Fcr = ${A.llb.slender} E / (b / t)²`,
      S`b / t = ${f.lam} against λp = ${f.lp}, λr = ${f.lr};  Sc = ${u(f.Sc, Z)}`, f.Mn != null ? S`Mn = ${u(f.Mn / 1e6, M)}` : ['Compact legs.'], 'steel.flex.angle', 'Toe of the leg in compression.');
  } else out.notes.push('Toe in tension: leg local buckling does not apply.');
  Object.assign(vals, { My: s.My / 1e6, Mny: s.Mny / 1e6, Me: s.Me == null ? null : s.Me / 1e6, MnLtb: s.Mltb == null ? null : s.Mltb / 1e6, llb: s.llb ? s.llb.cls : null, MnLlb: s.llb && s.llb.Mn != null ? s.llb.Mn / 1e6 : null, Cb: s.Cb });
  return finishOpen(input, ctx, o, s.Mn, (Lb) => flexuralStrengthAngle(Object.assign({}, p, { Lb }), ed).Mn, 'steel.flex.angle', [res('My', s.My / 1e6, M)].concat(s.Me != null ? [res('Me', s.Me / 1e6, M)] : []));
}
