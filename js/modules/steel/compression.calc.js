// Steel compression members: flexural buckling. Pure calculation.
// Units: mm, mm², MPa, kN.
import { S, v, u, recorder, check, verdictOf, blank, fail, res, positive } from '../../core/steps.js';
import { gradeOf, available } from './common.js';
import { designShape } from './shapeSearch.js';
import { family, COMP_TYPES } from './fields.js';

const L = 'length_mm', A = 'area', ST = 'stress', F = 'force';
const cl = (ed, k) => ed.clauses[k].nscp;

// Local buckling class for uniform compression. Returns limits and whether an element is slender.
// p.family: 'I' (W, S: flange bf/2tf and web h/tw), 'box' (rectangular HSS: walls b/t and h/t) or 'round' (D/t in both).
export function compressionLocal(p, ed) {
  const L = ed.steel.local, r = Math.sqrt(ed.steel.E / p.Fy);
  const lim = p.family === 'box' ? [L.compHSS.lr * r, L.compHSS.lr * r] : p.family === 'round' ? [L.compRound.lr * ed.steel.E / p.Fy, L.compRound.lr * ed.steel.E / p.Fy] : [L.compFlange.lr * r, L.compWeb.lr * r];
  return { flangeLimit: lim[0], webLimit: lim[1], slender: p.bf2tf > lim[0] || p.htw > lim[1] };
}
// Flexural buckling strength. p: { Ag, rx, ry, Fy, Kx, Lx, Ky, Ly }. Pn in N.
export function compressiveStrength(p, ed) {
  const K = ed.steel.compression, E = ed.steel.E;
  const klrx = p.Kx * p.Lx / p.rx, klry = p.Ky * p.Ly / p.ry, axis = klrx > klry ? 'x' : 'y', klr = Math.max(klrx, klry);
  const limit = K.limit * Math.sqrt(E / p.Fy), Fe = Math.PI * Math.PI * E / (klr * klr), inelastic = klr <= limit;
  const Fcr = inelastic ? Math.pow(K.inelastic, p.Fy / Fe) * p.Fy : K.elastic * Fe;
  return { klrx, klry, klr, axis, limit, Fe, Fcr, inelastic, Pn: Fcr * p.Ag };
}

// Critical stress from an elastic buckling stress Fe, Eqs. 505.3-2 and 505.3-3 (the Fe ≥ 0.44 Fy form of the limit).
export function fcrOf(Fe, Fy, ed) {
  const K = ed.steel.compression, inelastic = Fe >= K.feRatio * Fy;
  return { Fcr: inelastic ? Math.pow(K.inelastic, Fy / Fe) * Fy : K.elastic * Fe, inelastic };
}
// Eq. 505.4-2 (and 505.4-5, the same form): the lower root for two buckling stresses a and b with the constant H.
export function ftbRoot(a, b, H, ed) {
  const T = ed.steel.torsional;
  return ((a + b) / (T.two * H)) * (1 - Math.sqrt(Math.max(0, 1 - (T.k * a * b * H) / ((a + b) * (a + b)))));
}
// Modified slenderness of a built-up double angle, Section 505.6.1. p: { klr0, a, ri, rib, h, conn }.
export function builtUpKlr(p, ed) {
  if (p.conn === 'welded') {
    const al = p.h / (2 * p.rib);
    return { alpha: al, klrm: Math.sqrt(p.klr0 * p.klr0 + ed.steel.builtUp.k * (al * al / (1 + al * al)) * Math.pow(p.a / p.rib, 2)) };
  }
  return { alpha: null, klrm: Math.sqrt(p.klr0 * p.klr0 + Math.pow(p.a / p.ri, 2)) };
}
// Effective slenderness of a single angle, Section 505.5. p: { L, rx, rz, bl, bs, legConn ('long' | 'short'), truss ('planar' | 'box') }.
// rx is about the geometric axis parallel to the connected leg.
export function angleKlr(p, ed) {
  const A = ed.steel.singleAngle, c = A[p.truss === 'box' ? 'box' : 'planar'], lr = p.L / p.rx;
  let klr = lr <= c.brk ? c.a0 + c.a1 * lr : Math.min(c.b0 + c.b1 * lr, A.max);
  const ratio = p.bl / p.bs, short = p.legConn === 'short' && ratio > 1 + 1e-9;
  let adj = 0, floor = null;
  if (short) { adj = c.adj * (ratio * ratio - 1); klr += adj; floor = c.min * p.L / p.rz; klr = Math.max(klr, floor); }
  return { lr, low: lr <= c.brk, klr, adj, floor, ratio, c };
}

export function compute(input, ctx) { return main(input, ctx).vals; }
export function solve(input, ctx) { return main(input, ctx).result; }

// Design: the lightest I-shape (W, M, S, HP), HSS or pipe with Pn ≥ the required strength and KL/r within the preferred maximum.
function main(input, ctx) {
  if (input.task !== 'design') return run(input, ctx);
  const K = ctx.edition.steel.compression;
  return designShape({ input, ctx, run, types: input.searchType ? COMP_TYPES : ['W', 'S'], clause: 'steel.comp.Fcr', criteria: 'the required compressive strength, with KL/r ≤ ' + K.klrMax,
    accept: (vals) => (vals.klr > K.klrMax ? 'slender' : '') });
}

function run(input, ctx) {
  const ed = ctx.edition, SE = ed.steel, K = SE.compression, method = ctx.method === 'ASD' ? 'ASD' : 'LRFD';
  const vals = {}, out = blank(), rec = recorder();
  const stop = (msg) => ({ vals: Object.assign(vals, { error: msg }), result: fail([msg], out.diagram) });
  const { Fy, label } = gradeOf(input, ed);
  const fam0 = family(input.shape);
  const need = fam0 === 'L' ? ['Ag', 'rx', 'ry', 'rz', 'legL', 'legS', 'tleg', 'Lsa'] : fam0 === '2L' ? ['Ag', 'rx', 'ry', 'bf2tf', 'J', 'ro', 'H', 'Kx', 'Lx', 'Ky', 'Ly'] : ['Ag', 'rx', 'ry', 'bf2tf', 'htw', 'Kx', 'Lx', 'Ky', 'Ly'];
  if (!(Fy > 0) || !positive(input, need) || !(input.P >= 0)) return stop('Every section property, length and load needs a positive number.');
  const fam = family(input.shape);
  if (OPEN.includes(fam)) return runOpen(input, ctx, fam, { Fy, label, vals, out, rec, stop, method });
  const { Ag, rx, ry, bf2tf, htw, Kx, Lx, Ky, Ly, P } = input;
  out.diagram = { dsec: input.dsec, bf: input.bf, tf: input.tf, tw: input.tw, chips: [[label + ': '].concat(S`Fy = ${u(Fy, ST)}`), S`KLx = ${u(Kx * Lx, L)}, KLy = ${u(Ky * Ly, L)}`] };
  const loc = compressionLocal({ Fy, bf2tf, htw, family: fam }, ed);
  Object.assign(vals, { flangeLimit: loc.flangeLimit, webLimit: loc.webLimit, slender: loc.slender, family: fam });
  const verdictText = [loc.slender ? 'The section has slender elements.' : 'No slender elements: the full section is effective.'];
  if (fam === 'box') rec.add('Local buckling check (HSS walls)', S`b / t ≤ ${SE.local.compHSS.lr} √(E / Fy) and h / t ≤ ${SE.local.compHSS.lr} √(E / Fy), with b = B − 3t, h = H − 3t`,
    S`b / t = ${bf2tf}, h / t = ${htw} against ${loc.flangeLimit}`, verdictText, 'steel.local');
  else if (fam === 'round') rec.add('Local buckling check (round section)', S`D / t ≤ ${SE.local.compRound.lr} E / Fy`, S`D / t = ${htw} against ${loc.webLimit}`, verdictText, 'steel.local');
  else rec.add('Local buckling check', S`flange: bf / 2tf ≤ ${SE.local.compFlange.lr} √(E / Fy);  web: h / tw ≤ ${SE.local.compWeb.lr} √(E / Fy)`,
    S`flange: ${bf2tf} against ${loc.flangeLimit};  web: ${htw} against ${loc.webLimit}`, verdictText, 'steel.local');
  if (loc.slender) return stop(K.slenderMessage);
  const s = compressiveStrength({ Ag, rx, ry, Fy, Kx, Lx, Ky, Ly }, ed), Pn = s.Pn / 1e3, Pa = available(Pn, K, method);
  rec.add('Slenderness ratios', S`KL / r about each axis`, S`x: ${Kx} · ${v(Lx, L)} / ${v(rx, L)} = ${s.klrx};  y: ${Ky} · ${v(Ly, L)} / ${v(ry, L)} = ${s.klry}`, S`KL / r = ${s.klr} (${s.axis} axis governs)`, 'steel.comp.slenderness');
  if (s.klr > K.klrMax) out.notes.push('KL/r is above ' + K.klrMax + ', the preferred maximum for compression members (' + ed.clauses['steel.comp.slenderness'].nscp + ').');
  rec.add('Elastic buckling stress', S`Fe = π² E / (KL / r)²`, S`Fe = π² · ${v(SE.E, ST)} / ${s.klr}²`, S`Fe = ${u(s.Fe, ST)}`, 'steel.comp.Fcr');
  rec.add('Critical stress', s.inelastic ? S`KL / r ≤ ${K.limit} √(E / Fy): Fcr = ${K.inelastic}^(Fy / Fe) · Fy` : S`KL / r > ${K.limit} √(E / Fy): Fcr = ${K.elastic} Fe`,
    s.inelastic ? S`${s.klr} ≤ ${s.limit};  Fcr = ${K.inelastic}^(${v(Fy, ST)} / ${v(s.Fe, ST)}) · ${v(Fy, ST)}` : S`${s.klr} > ${s.limit};  Fcr = ${K.elastic} · ${v(s.Fe, ST)}`,
    S`Fcr = ${u(s.Fcr, ST)}`, 'steel.comp.Fcr', s.inelastic ? 'Inelastic buckling.' : 'Elastic buckling.');
  rec.add('Compressive strength', S`Pn = Fcr · Ag`, S`Pn = ${v(s.Fcr, ST)} · ${v(Ag, A)}`, method === 'ASD' ? S`Pn = ${u(Pn, F)};  Pn / Ω = ${v(Pn, F)} / ${K.omega} = ${u(Pa, F)}` : S`Pn = ${u(Pn, F)};  φPn = ${K.phi} · ${v(Pn, F)} = ${u(Pa, F)}`, 'steel.comp.Fcr');
  Object.assign(vals, { klrx: s.klrx, klry: s.klry, klr: s.klr, axis: s.axis, limit: s.limit, Fe: s.Fe, Fcr: s.Fcr, inelastic: s.inelastic, Pn, LRFD: K.phi * Pn, ASD: Pn / K.omega, avail: Pa });
  out.checks.push(check('Compressive strength', [method === 'ASD' ? 'Pa' : 'Pu', P, F], [method === 'ASD' ? 'Pn/Ω' : 'φPn', Pa, F], P / Pa, 'steel.comp.Fcr'));
  out.results = [res('KL/r, x', s.klrx), res('KL/r, y', s.klry), res('Fe', s.Fe, ST), res('Fcr', s.Fcr, ST), res('Pn', Pn, F), res('Available strength', Pa, F)];
  Object.assign(out.diagram, { axis: s.axis, klr: s.klr });
  out.steps = rec.steps; out.verdict = verdictOf(out.checks);
  return { vals, result: out };
}

// ---- Channels, tees, double angles and single angles (Sections 505.4 to 505.6).
const OPEN = ['C', 'T', '2L', 'L'];
function runOpen(input, ctx, fam, o) {
  const { Fy, label, vals, out, rec, stop, method } = o;
  const ed = ctx.edition, SE = ed.steel, K = SE.compression, E = SE.E, G = SE.G, Lc = SE.local, r = Math.sqrt(E / Fy), P = input.P, Ag = input.Ag;
  const chip0 = [label + ': '].concat(S`Fy = ${u(Fy, ST)}`);
  out.diagram = { family: fam, dsec: input.dsec, bf: input.bf, tf: input.tf, tw: input.tw, chips: [chip0] };
  // Local buckling, Tables 502.4.1 and 502.4.2.
  let lims, text, ok;
  if (fam === 'C') {
    lims = [Lc.compFlange.lr * r, Lc.compOther.lr * r]; ok = input.bf2tf <= lims[0] && input.htw <= lims[1];
    text = S`flange b / t = ${input.bf2tf} against ${Lc.compFlange.lr} √(E / Fy) = ${lims[0]};  web h / tw = ${input.htw} against ${Lc.compOther.lr} √(E / Fy) = ${lims[1]}`;
  } else if (fam === 'T') {
    lims = [Lc.compFlange.lr * r, Lc.compStem.lr * r]; ok = input.bf2tf <= lims[0] && input.htw <= lims[1];
    text = S`flange bf / 2tf = ${input.bf2tf} against ${Lc.compFlange.lr} √(E / Fy) = ${lims[0]};  stem d / tw = ${input.htw} against ${Lc.compStem.lr} √(E / Fy) = ${lims[1]}`;
  } else if (fam === '2L') {
    const contact = !(input.gap > 0), c = contact ? Lc.compFlange.lr : Lc.compAngle.lr;
    lims = [c * r]; ok = input.bf2tf <= lims[0];
    text = S`legs b / t = ${input.bf2tf} against ${c} √(E / Fy) = ${lims[0]} (${contact ? 'angles in continuous contact, Case 3' : 'angles with separators, Case 5'})`;
  } else {
    const bt = Math.max(input.legL, input.legS) / input.tleg;
    lims = [Lc.compAngle.lr * r]; ok = bt <= lims[0]; vals.bt = bt;
    text = S`b / t = ${bt} (longer leg) against ${Lc.compAngle.lr} √(E / Fy) = ${lims[0]}`;
  }
  Object.assign(vals, { family: fam, flangeLimit: lims[0], webLimit: lims[1] == null ? null : lims[1], slender: !ok });
  rec.add('Local buckling check', null, text, [ok ? 'No slender elements: the full section is effective.' : 'The section has slender elements.'], 'steel.local');
  if (!ok) return stop(K.slenderMessage);
  const avail = (Pn) => available(Pn, K, method);
  const capLine = (Fcr, Pn, Pa) => (method === 'ASD' ? S`Pn = ${v(Fcr, ST)} · ${v(Ag, A)} = ${u(Pn, F)};  Pn / Ω = ${v(Pn, F)} / ${K.omega} = ${u(Pa, F)}` : S`Pn = ${v(Fcr, ST)} · ${v(Ag, A)} = ${u(Pn, F)};  φPn = ${K.phi} · ${v(Pn, F)} = ${u(Pa, F)}`);
  const flex = (klr) => { const Fe = Math.PI * Math.PI * E / (klr * klr); return Object.assign({ Fe }, fcrOf(Fe, Fy, ed)); };
  const fcrStep = (title, klrTxt, klr, f, clause) => rec.add(title, S`Fe = π² E / (KL / r)²;  Fcr = ${K.inelastic}^(Fy / Fe) Fy when Fe ≥ ${K.feRatio} Fy, else ${K.elastic} Fe`,
    S`${klrTxt};  Fe = π² · ${v(E, ST)} / ${klr}² = ${u(f.Fe, ST)}`, S`Fcr = ${u(f.Fcr, ST)}`, clause, f.inelastic ? 'Inelastic buckling.' : 'Elastic buckling.');
  let Fcr, klr, axis, gov;

  if (fam === 'L') {
    const long = input.legConn !== 'short', rxc = long ? input.ry : input.rx, a = angleKlr({ L: input.Lsa, rx: rxc, rz: input.rz, bl: Math.max(input.legL, input.legS), bs: Math.min(input.legL, input.legS), legConn: input.legConn, truss: input.truss }, ed);
    if (a.ratio > SE.singleAngle.ratioMax + 1e-9) return stop('Unequal-leg angles with a leg ratio above ' + SE.singleAngle.ratioMax + ' are designed for axial load and flexure (Sections ' + cl(ed, 'steel.comp.angle') + ' and ' + cl(ed, 'bc.interaction') + '), which is outside this calculator.');
    const c = a.c;
    rec.add('Effective slenderness of the single angle', a.low ? S`L / rx ≤ ${c.brk}: KL / r = ${c.a0} + ${c.a1} L / rx` : S`L / rx > ${c.brk}: KL / r = ${c.b0} + ${c.b1} L / rx ≤ ${SE.singleAngle.max}`,
      S`rx about the axis parallel to the ${long ? 'longer' : 'shorter'} (connected) leg = ${u(rxc, L)};  L / rx = ${v(input.Lsa, L)} / ${v(rxc, L)} = ${a.lr}` .concat(a.adj ? S`;  + ${c.adj} [(bl / bs)² − 1] = ${a.adj}, not less than ${c.min} L / rz = ${a.floor}` : []),
      S`KL / r = ${a.klr}`, 'steel.comp.angle', 'Valid when the angle is loaded at both ends through the same leg, by welds or at least two bolts, with no transverse load. ' + (input.truss === 'box' ? 'Web member of a box or space truss.' : 'Individual member or web member of a planar truss.'));
    klr = a.klr; axis = 'effective'; const f = flex(klr); Fcr = f.Fcr; gov = 'flexural buckling (Section ' + cl(ed, 'steel.comp.angle') + ')';
    fcrStep('Critical stress', S`KL / r = ${klr}`, klr, f, 'steel.comp.angle');
    Object.assign(vals, { Lrx: a.lr, klr, Fe: f.Fe, Fcr, inelastic: f.inelastic, adj: a.adj });
    out.diagram.chips.push(S`L = ${u(input.Lsa, L)}, ${long ? 'long' : 'short'} leg connected`);
  } else {
    const { Kx, Lx, Ky, Ly, rx, ry } = input;
    out.diagram.chips.push(S`KLx = ${u(Kx * Lx, L)}, KLy = ${u(Ky * Ly, L)}`);
    const klrx = Kx * Lx / rx, klry0 = Ky * Ly / ry;
    let klry = klry0;
    rec.add('Slenderness ratios', S`KL / r about each axis`, S`x: ${Kx} · ${v(Lx, L)} / ${v(rx, L)} = ${klrx};  y: ${Ky} · ${v(Ly, L)} / ${v(ry, L)} = ${klry0}`, null, 'steel.comp.slenderness');
    if (fam === '2L' && input.conn !== 'none') {
      if (!positive(input, ['a', 'ri', 'rib', 'xs'])) return stop('Give the connector spacing a and the single-angle properties ri, rib and x̄.');
      const h = 2 * input.xs + (input.gap || 0), m = builtUpKlr({ klr0: klry0, a: input.a, ri: input.ri, rib: input.rib, h, conn: input.conn }, ed);
      klry = m.klrm;
      if (input.conn === 'welded') rec.add('Modified slenderness of the built-up member', S`(KL / r)m = √((KL / r)o² + ${SE.builtUp.k} α² / (1 + α²) (a / rib)²);  α = h / (2 rib)`,
        S`h = 2 x̄ + gap = ${u(h, L)};  α = ${v(h, L)} / (2 · ${v(input.rib, L)}) = ${m.alpha};  (KL / r)m = √(${klry0}² + ${SE.builtUp.k} · ${m.alpha}² / (1 + ${m.alpha}²) · (${v(input.a, L)} / ${v(input.rib, L)})²)`,
        S`(KL / r)m = ${klry}`, 'steel.comp.builtUp', 'Welded or pretensioned bolted intermediate connectors (Eq. ' + cl(ed, 'steel.comp.builtUp') + '-2). Used for buckling about the y axis, where the angles act together.');
      else rec.add('Modified slenderness of the built-up member', S`(KL / r)m = √((KL / r)o² + (a / ri)²)`, S`(KL / r)m = √(${klry0}² + (${v(input.a, L)} / ${v(input.ri, L)})²)`,
        S`(KL / r)m = ${klry}`, 'steel.comp.builtUp', 'Snug-tight bolted intermediate connectors (Eq. ' + cl(ed, 'steel.comp.builtUp') + '-1). Used for buckling about the y axis, where the angles act together.');
      const aLim = SE.builtUp.aRatio * Math.max(klrx, klry);
      out.checks.push(check('Connector spacing (a / ri)', ['a/ri', input.a / input.ri, 'ratio'], [SE.builtUp.aRatio + '·KL/r', aLim, 'ratio'], (input.a / input.ri) / aLim, 'steel.comp.builtUp'));
      Object.assign(vals, { klrm: klry, alpha: m.alpha, aRatio: input.a / input.ri, aLimit: aLim });
    } else if (fam === '2L') out.notes.push('No intermediate connectors given: the angles are taken to act together without the modification of Section ' + cl(ed, 'steel.comp.builtUp') + '.');
    klr = Math.max(klrx, klry); axis = klrx > klry ? 'x' : 'y';
    if (klr > K.klrMax) out.notes.push('KL/r is above ' + K.klrMax + ', the preferred maximum for compression members (' + ed.clauses['steel.comp.slenderness'].nscp + ').');
    const H = input.H, ro = input.ro, J = input.J;
    if (fam === 'C') {
      // Channels: symmetric about x. Flexural buckling about y (505.3); flexural-torsional about x and z (505.4-5).
      if (!positive(input, ['Cw'])) return stop('Give the warping constant Cw of the channel.');
      const Kz = input.Kz > 0 ? input.Kz : 1, Lz = input.Lz > 0 ? input.Lz : Ly;
      const fy = flex(klry), Fex = Math.PI * Math.PI * E / (klrx * klrx);
      const Fez = (Math.PI * Math.PI * E * input.Cw / Math.pow(Kz * Lz, 2) + G * J) / (Ag * ro * ro), Fe = ftbRoot(Fex, Fez, H, ed), ft = Object.assign({ Fe }, fcrOf(Fe, Fy, ed));
      fcrStep('Flexural buckling about y', S`y: KL / r = ${klry}`, klry, fy, 'steel.comp.Fcr');
      rec.add('Flexural-torsional buckling (x axis of symmetry)', S`Fex = π² E / (KxLx / rx)²;  Fez = (π² E Cw / (Kz Lz)² + G J) / (Ag ro²);  Fe = (Fex + Fez) / (2H) [1 − √(1 − 4 Fex Fez H / (Fex + Fez)²)]`,
        S`Fex = ${u(Fex, ST)};  Fez = (π² · ${v(E, ST)} · ${v(input.Cw, 'warping')} / (${Kz} · ${v(Lz, L)})² + ${v(G, ST)} · ${v(J, 'inertia')}) / (${v(Ag, A)} · ${v(ro, L)}²) = ${u(Fez, ST)};  H = ${H}`,
        S`Fe = ${u(Fe, ST)};  Fcr = ${u(ft.Fcr, ST)}`, 'steel.comp.ftb', 'G = ' + G + ' MPa. ' + 'Fcr by Eq. ' + cl(ed, 'steel.comp.Fcr') + (ft.inelastic ? '-2.' : '-3.'));
      Fcr = Math.min(fy.Fcr, ft.Fcr); gov = ft.Fcr < fy.Fcr ? 'flexural-torsional buckling' : 'flexural buckling about y';
      Object.assign(vals, { klrx, klry, klr, Fcry: fy.Fcr, Fex, Fez, FeFT: Fe, FcrFT: ft.Fcr, Fcr, Kz, Lz });
    } else {
      // Tees and double angles: symmetric about y. Eq. 505.4-2 with Fcry from 505.3 and Fcrz = GJ / (Ag ro²); flexural buckling about x.
      const fy = flex(klry), fx = flex(klrx), Fcrz = G * J / (Ag * ro * ro), Fft = ftbRoot(fy.Fcr, Fcrz, H, ed);
      fcrStep('Flexural buckling about x', S`x: KL / r = ${klrx}`, klrx, fx, 'steel.comp.Fcr');
      fcrStep('Flexural buckling about y (Fcry)', S`y: KL / r = ${klry}`, klry, fy, 'steel.comp.ftb');
      rec.add('Flexural-torsional buckling', S`Fcrz = G J / (Ag ro²);  Fcr = (Fcry + Fcrz) / (2H) [1 − √(1 − 4 Fcry Fcrz H / (Fcry + Fcrz)²)]`,
        S`Fcrz = ${v(G, ST)} · ${v(J, 'inertia')} / (${v(Ag, A)} · ${v(ro, L)}²) = ${u(Fcrz, ST)};  H = ${H};  Fcry = ${u(fy.Fcr, ST)}`, S`Fcr = ${u(Fft, ST)}`, 'steel.comp.ftb',
        'G = ' + G + ' MPa. For tees and double angles the Cw term is omitted and xo = 0.');
      Fcr = Math.min(fx.Fcr, Fft); gov = Fft < fx.Fcr ? 'flexural-torsional buckling' : 'flexural buckling about x';
      Object.assign(vals, { klrx, klry, klr, Fcrx: fx.Fcr, Fcry: fy.Fcr, Fcrz, FcrFT: Fft, Fcr });
    }
  }
  const Pn = Fcr * Ag / 1e3, Pa = avail(Pn);
  rec.add('Compressive strength', S`Pn = Fcr · Ag (lowest Fcr: ${gov})`, null, capLine(Fcr, Pn, Pa), fam === 'L' ? 'steel.comp.angle' : 'steel.comp.ftb');
  Object.assign(vals, { klr, axis, Pn, LRFD: K.phi * Pn, ASD: Pn / K.omega, avail: Pa, governs: gov });
  out.checks.push(check('Compressive strength', [method === 'ASD' ? 'Pa' : 'Pu', P, F], [method === 'ASD' ? 'Pn/Ω' : 'φPn', Pa, F], P / Pa, fam === 'L' ? 'steel.comp.angle' : 'steel.comp.ftb'));
  out.results = [res('KL/r', klr), res('Fcr', Fcr, ST), res('Pn', Pn, F), res('Available strength', Pa, F), res('Governs', gov, 'text')];
  Object.assign(out.diagram, { axis, klr });
  out.steps = rec.steps; out.verdict = verdictOf(out.checks);
  return { vals, result: out };
}
