// Prestressed beams, Design mode. Pure calculation.
// Stresses: required section moduli from the permissible stresses of Sec. 424.5, the Magnel diagram (the four
// stress conditions at midspan as straight lines in e and 1/Pi), the least prestress force and its eccentricity,
// Aps from fpi, and the tendon limit zone along the span. The chosen design is then analyzed by the Stresses mode.
// Flexure: the fewest strands for φMn ≥ Mu and the minimum strength of Sec. 409.6.2.
// Units: mm, mm², N internally for the Magnel lines; kN, kN·m in the results. Compression negative, e positive below the centroid.
import { S, v, u, dc, fail, res, positive } from '../../core/steps.js';
import { designSize } from '../steel/shapeSearch.js';
import { fmt } from '../../core/format.js';

const L = 'length_mm', LM = 'length_m', A = 'area', ST = 'stress', F = 'force', M = 'moment', MOD = 'modulus3';
const rectI = (b, h) => b * h * h * h / 12;

// The stress conditions as linear inequalities a·e + b·x ≤ c in e (mm) and x = 1/Pi (1/N).
// Each one is P·k(e) ≤ rhs with k(e) = k0 + k1 e, written as k1 e − rhs x ≤ −k0.
export function magnelLines(sec, R, lim, Mg, Ms, Mt) {
  const { A: Ar, St, Sb } = sec, row = (name, key, k0, k1, rhs) => ({ name, key, k0, k1, rhs, a: k1, b: -rhs, c: -k0 });
  return [
    row('I: top tension at transfer', 'ps.transferTens', -1 / Ar, 1 / St, lim.fti + Mg / St),
    row('II: bottom compression at transfer', 'ps.transferComp', 1 / Ar, 1 / Sb, lim.fci + Mg / Sb),
    row('III: top compression, total service load', 'ps.serviceComp', R / Ar, -R / St, lim.fcs - Mt / St),
    row('IIIa: top compression, sustained load', 'ps.serviceComp', R / Ar, -R / St, lim.fcsSus - Ms / St),
    row('IV: bottom tension, total service load', 'ps.class', -R / Ar, -R / Sb, lim.ft - Mt / Sb)
  ];
}
// The bound each line puts on x = 1/Pi at eccentricity e: { lower } or { upper } (x in 1/N).
export function boundAt(l, e) {
  const k = l.k0 + l.k1 * e;
  if (l.rhs > 0) return { lower: k / l.rhs };
  if (l.rhs < 0) return { upper: k / l.rhs };
  return k <= 0 ? {} : { upper: -Infinity };
}
// Range of e allowed by the lines for a given force P (N): k(e) P ≤ rhs.
export function eRange(lines, P, eLo, eHi) {
  let lo = eLo, hi = eHi;
  lines.forEach((l) => {
    const k1P = l.k1 * P, r = l.rhs - l.k0 * P;   // k1 P e ≤ r
    if (Math.abs(k1P) < 1e-15) { if (r < 0) { lo = Infinity; } return; }
    if (k1P > 0) hi = Math.min(hi, r / k1P); else lo = Math.max(lo, r / k1P);
  });
  return { lo, hi };
}
// Largest x = 1/Pi (least force) over the feasible region, by checking every vertex.
function bestVertex(cons) {
  let best = null;
  for (let i = 0; i < cons.length; i++) for (let j = i + 1; j < cons.length; j++) {
    const p = cons[i], q = cons[j], det = p.a * q.b - q.a * p.b;
    if (Math.abs(det) < 1e-18) continue;
    const e = (p.c * q.b - q.c * p.b) / det, x = (p.a * q.c - q.a * p.c) / det;
    if (!isFinite(e) || !isFinite(x)) continue;
    if (cons.every((r) => r.a * e + r.b * x <= r.c + 1e-9 * (Math.abs(r.c) + Math.abs(r.a * e) + Math.abs(r.b * x) + 1e-12))) {
      if (!best || x > best.x * (1 + 1e-12) || (Math.abs(x - best.x) <= 1e-12 * best.x && e > best.e)) best = { e, x };
    }
  }
  return best;
}

export function designStresses(input, ed, analyze) {
  const PS = ed.concrete.prestress, out = { steps: [] }, vals = {};
  const stop = (msg) => ({ vals: { error: msg }, result: fail([msg]) });
  const rec = (title, formula, substitution, result, clause, note) => out.steps.push({ title, formula: formula || null, substitution: substitution || null, result: result || null, note: note || '', clause });
  const custom = input.section === 'custom';
  if (custom ? !positive(input, ['A', 'I', 'yt', 'yb', 'h']) : !positive(input, ['b', 'h'])) return stop(custom ? 'A, I, yt, yb and h need numbers above zero.' : 'b and h need numbers above zero.');
  if (!positive(input, ['span', 'fci', 'fc', 'fpi'])) return stop("The span, f'ci, f'c and fpi need numbers above zero.");
  if (!(input.losses >= 0 && input.losses < 100)) return stop('The losses need a percentage from 0 to below 100.');
  const sec = custom ? { A: input.A, I: input.I, yt: input.yt, yb: input.yb, h: input.h } : { A: input.b * input.h, I: rectI(input.b, input.h), yt: input.h / 2, yb: input.h / 2, h: input.h };
  sec.St = sec.I / sec.yt; sec.Sb = sec.I / sec.yb;
  const { fci, fc, span, fpi } = input, R = 1 - input.losses / 100, cls = input.targetClass === 'T' ? 'T' : 'U';
  const gammaC = input.gammaC > 0 ? input.gammaC : 0, wD = input.wD > 0 ? input.wD : 0, wL = input.wL > 0 ? input.wL : 0, sL = input.sustainedL > 0 ? Math.min(input.sustainedL, 1) : 0;
  const dT = input.dTendon > 0 ? input.dTendon : PS.design.tendonCover, eMax = sec.yb - dT, eMin = -(sec.yt - dT);
  if (!(eMax > 0)) return stop('The tendon cover leaves no room below the centroid. Reduce the distance from the bottom fibre to the tendon centroid.');
  const T = PS.transfer, SV = PS.service, CL = PS.classes;
  const lim = { fci: T.compMid * fci, fti: T.tensMid * Math.sqrt(fci), fcs: SV.total * fc, fcsSus: SV.sustained * fc, ft: CL[cls] * Math.sqrt(fc), ftEnd: T.tensEnd * Math.sqrt(fci), fciEnd: T.compEnd * fci };
  const wSelf = gammaC * sec.A / 1e6, mid = (w) => w * span * span / 8;
  const Mg = mid(wSelf), Ms = mid(wSelf + wD + sL * wL), Mt = mid(wSelf + wD + wL);
  rec('Section and moments', custom ? S`St = I / yt;  Sb = I / yb;  M = w L² / 8` : S`A = b h;  I = b h³ / 12;  St = Sb = I / (h / 2);  M = w L² / 8`,
    S`A = ${u(sec.A, A)},  St = ${u(sec.St, MOD)},  Sb = ${u(sec.Sb, MOD)};  wself = ${u(wSelf, 'lineload')},  L = ${u(span, LM)}`,
    S`Mg = ${u(Mg, M)} (self weight);  Msus = ${u(Ms, M)};  Mt = ${u(Mt, M)}`, 'theory.prestress');
  rec('Permissible stresses (magnitudes)', S`transfer: fci = ${T.compMid} f'ci, fti = ${T.tensMid} √f'ci;  service: fcs = ${SV.total} f'c (total), ${SV.sustained} f'c (sustained);  ft = ${CL[cls]} √f'c (Class ${cls})`,
    S`f'ci = ${u(fci, ST)},  f'c = ${u(fc, ST)}`, S`fci = ${u(lim.fci, ST)},  fti = ${u(lim.fti, ST)},  fcs = ${u(lim.fcs, ST)} / ${u(lim.fcsSus, ST)},  ft = ${u(lim.ft, ST)}`, 'ps.transferComp',
    'Class ' + cls + ' is the target class (' + ed.clauses['ps.class'].nscp + '). The midspan limits govern the design; the ends are checked in the analysis below.');
  // Required section moduli (variable eccentricity: the self weight acts at transfer).
  const dM = (Mt - R * Mg) * 1e6, dMs = (Ms - R * Mg) * 1e6;
  const StReq = Math.max(dM / (R * lim.fti + lim.fcs), dMs / (R * lim.fti + lim.fcsSus)), SbReq = dM / (lim.ft + R * lim.fci);
  rec('Required section moduli', S`St ≥ (Mt − R Mg) / (R fti + fcs);  Sb ≥ (Mt − R Mg) / (ft + R fci);  R = Pe / Pi = 1 − losses`,
    S`R = ${R};  Mt − R Mg = ${u(dM / 1e6, M)};  St,req = ${u(StReq, MOD)} (sustained load included);  Sb,req = ${u(SbReq, MOD)}`,
    S`St = ${u(sec.St, MOD)} ${sec.St >= StReq ? '≥' : '<'} St,req;  Sb = ${u(sec.Sb, MOD)} ${sec.Sb >= SbReq ? '≥' : '<'} Sb,req`, 'ps.serviceComp',
    'From the stress conditions of ' + ed.clauses['ps.transferComp'].nscp + ' to ' + ed.clauses['ps.serviceComp'].nscp + ' with the eccentricity free to vary.');
  Object.assign(vals, { St: sec.St, Sb: sec.Sb, StReq, SbReq, Mg, Ms, Mt, R });
  if (sec.St < StReq * (1 - 1e-9) || sec.Sb < SbReq * (1 - 1e-9)) return stop('The section is too small for these loads: St must be at least ' + fmt0(StReq / 1e3) + ' × 10³ mm³ and Sb at least ' + fmt0(SbReq / 1e3) + ' × 10³ mm³. Make the section deeper.');
  // Magnel diagram at midspan.
  const lines = magnelLines(sec, R, lim, Mg * 1e6, Ms * 1e6, Mt * 1e6);
  const cons = lines.map((l) => ({ a: l.a, b: l.b, c: l.c })).concat([{ a: 1, b: 0, c: eMax }, { a: -1, b: 0, c: -eMin }, { a: 0, b: -1, c: 0 }, { a: 0, b: 1, c: 1 }]);
  const vx = bestVertex(cons);
  if (!vx) return stop('No prestress force and eccentricity satisfy all four stress conditions within the section. Make the section deeper or allow Class T.');
  if (vx.x >= 1 - 1e-9) return stop('The loads are small enough that the stress limits do not need any prestress. Check the loads.');
  const PiMin = 1 / vx.x / 1e3, eOpt = vx.e;
  rec('Magnel diagram', S`each condition at midspan is a straight line in e and 1/Pi:  I  (e/St − 1/A) Pi ≤ fti + Mg/St;  II  (1/A + e/Sb) Pi ≤ fci + Mg/Sb;  III  R (1/A − e/St) Pi ≤ fcs − Mt/St;  IV  R (1/A + e/Sb) Pi ≥ Mt/Sb − ft`,
    S`e between ${u(eMin, L)} and emax = yb − ${u(dT, L)} = ${u(eMax, L)};  the feasible region is bounded above by line IV`,
    S`least force at e = ${u(eOpt, L)}:  Pi,min = ${u(PiMin, F)}`, 'theory.prestress', 'The largest 1/Pi in the feasible region gives the smallest force. It is usually at the largest eccentricity the section allows.');
  // Tendon area: strands, then the largest eccentricity that still works for the force provided.
  const aS = input.aStrand > 0 ? input.aStrand : null, ApsReq = PiMin * 1e3 / fpi;
  let n = aS ? Math.ceil(ApsReq / aS - 1e-9) : null, Aps = aS ? n * aS : ApsReq, Pi, range;
  for (let k = 0; k < 40; k++) {
    Pi = Aps * fpi / 1e3;
    range = eRange(lines, Pi * 1e3, eMin, eMax);
    if (range.lo <= range.hi + 1e-9 || !aS) break;
    n++; Aps = n * aS;
  }
  if (!(range.lo <= range.hi + 1e-9)) return stop('No eccentricity works with the rounded tendon area. Use a smaller strand size.');
  const eMid = Math.min(range.hi, eMax);
  rec('Tendon area and midspan eccentricity', S`Aps = Pi / fpi${aS ? S`, rounded up to whole strands of ${u(aS, A)}` : ''};  e = the largest eccentricity that satisfies I to IV for the force provided`,
    S`Aps,req = ${v(PiMin, F)} × 10³ / ${v(fpi, ST)} = ${u(ApsReq, A)}${aS ? S`;  ${n} strands` : ''}`,
    S`Aps = ${u(Aps, A)},  Pi = ${u(Pi, F)},  Pe = ${u(Pi * R, F)};  e between ${u(range.lo, L)} and ${u(range.hi, L)}: use e = ${u(eMid, L)}`, 'ps.losses');
  // Tendon limit zone along the span.
  const zone = [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((xi) => {
    const f = 4 * xi * (1 - xi), lz = magnelLines(sec, R, Object.assign({}, lim, xi === 0 ? { fti: lim.ftEnd, fci: lim.fciEnd } : {}), Mg * 1e6 * f, Ms * 1e6 * f, Mt * 1e6 * f);
    return Object.assign({ xi }, eRange(lz, Pi * 1e3, eMin, eMax));
  });
  const z0 = zone[0], eEnd = z0.lo <= 0 && 0 <= z0.hi ? 0 : z0.lo > 0 ? z0.lo : z0.hi;
  const prof = (xi) => eEnd + (eMid - eEnd) * 4 * xi * (1 - xi), inside = zone.every((z) => prof(z.xi) >= z.lo - 0.5 && prof(z.xi) <= z.hi + 0.5);
  rec('Tendon limit zone', S`at each section: e ≥ the lower limit from III and IV, e ≤ the upper limit from I and II, with M(x) = M,mid · 4 (x/L)(1 − x/L); at the ends the end limits of ${ed.clauses['ps.transferTens'].nscp} apply`,
    [zone.map((z) => 'x/L ' + z.xi + ': ' + fmt0(z.lo) + ' to ' + fmt0(z.hi)).join(';  ') + ' mm'],
    S`parabolic tendon, e = ${u(eEnd, L)} at the ends and ${u(eMid, L)} at midspan${inside ? ': inside the zone' : ': outside the zone in places (see the table)'}`, 'theory.prestress',
    eEnd === 0 ? 'The tendon is at the centroid at the supports.' : 'The ends need an eccentricity of ' + fmt0(eEnd) + ' mm to stay in the zone.');
  // Analysis of the design.
  const fin = analyze(Object.assign({}, input, { force: 'steel', Aps, eMid, eEnd, task: 'analyze' }), ed), r = fin.result;
  if (!r.ok) return fin;
  r.steps = out.steps.concat([{ title: 'Check of the design', formula: [ 'The stresses of the chosen design are computed below with the Stresses (analysis) mode.' ], substitution: null, result: null, note: '', clause: 'theory.prestress' }], r.steps);
  if (!inside) r.warnings.push('The parabolic tendon leaves the limit zone at some sections. Adjust the end eccentricity or use a harped profile.');
  r.results = [res('Pi,min', PiMin, F), res('Aps', Aps, A)].concat(aS ? [res('Strands', n + ' × ' + fmt(aS) + ' mm²', 'text')] : [], [res('e midspan', eMid, L), res('e ends', eEnd, L)], r.results);
  r.diagram.tables = [{
    title: 'Tendon limit zone (e below the centroid, mm)', head: ['x / L', 'Lower limit', 'Upper limit', 'Tendon', ''],
    rows: zone.map((z) => ({ hl: z.xi === 0.5, cells: [String(z.xi), u(z.lo, L), u(z.hi, L), u(prof(z.xi), L), prof(z.xi) >= z.lo - 0.5 && prof(z.xi) <= z.hi + 0.5 ? 'inside' : 'outside'] })),
    note: 'Lower limit from the service conditions (III, IV); upper limit from the transfer conditions (I, II), with the end limits at x/L = 0. Symmetric about midspan.'
  }, {
    title: 'Magnel conditions at e = ' + fmt0(eMid) + ' mm', head: ['Condition', 'Limit on Pi', 'Pi provided', ''],
    rows: lines.map((l) => { const bd = boundAt(l, eMid), lo = bd.upper != null, val = lo ? 1 / bd.upper / 1e3 : bd.lower != null ? 1 / bd.lower / 1e3 : NaN, okk = lo ? Pi >= val * (1 - 1e-6) : !(bd.lower > 0) || Pi <= val * (1 + 1e-6);
      return { cells: [l.name, bd.lower != null && !(bd.lower > 0) ? 'no limit' : [lo ? 'Pi ≥ ' : 'Pi ≤ ', u(val, F)], u(Pi, F), okk ? 'OK' : 'NG'] }; }),
    note: 'Lines I to III give an upper limit on Pi (a lower bound on 1/Pi); line IV gives the lower limit. The least force sits where line IV meets the largest eccentricity or another line.'
  }];
  r.diagram.design = { lines, eMin, eMax, x: 1 / (Pi * 1e3), e: eMid, xOpt: vx.x, eOpt, zone, eEnd };
  Object.assign(fin.vals, vals, { PiMin, ApsReq, Aps, strands: n, eMid, eEnd, eOpt, zoneInside: inside });
  return fin;
}

// Flexure: the fewest strands of the given size that pass φMn ≥ Mu and the minimum strength.
export function designFlexure(input, ed, analyze) {
  const PS = ed.concrete.prestress;
  if (!(input.Mu > 0)) return { vals: { error: 'Mu' }, result: fail(['Design needs the factored moment Mu.']) };
  const aS = input.aStrand > 0 ? input.aStrand : PS.design.strandArea;
  const run = (p) => analyze(Object.assign({}, p, { Aps: p.nStrands * aS }), ed);
  const fin = designSize({ input, ctx: { edition: ed }, run: (p) => run(p), key: 'nStrands', values: Array.from({ length: 80 }, (_, i) => i + 1), name: 'number of strands', clause: 'ps.phi',
    criteria: 'Mu and the minimum flexural strength', show: (x) => x + ' (Aps = ' + fmt0(x * aS) + ' mm²)',
    hint: input.bond === 'unbonded' ? 'Unbonded tendons also need bonded reinforcement As ≥ 0.004 Act: give As.' : 'Make the section deeper.' });
  if (fin.result.ok) fin.vals.Aps = fin.vals.design * aS;
  return fin;
}

function fmt0(x, sig) { if (!isFinite(x)) return '-'; return sig ? String(Number(x.toPrecision(sig))) : String(Math.round(x)); }
