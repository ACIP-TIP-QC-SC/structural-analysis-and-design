// Helpers shared by the footing calc files. Pure.
import { sqrtFc } from '../rc/shear-torsion.calc.js';
import { rhoFromRn, fillDepth } from '../rc/common.js';
import { designSize } from '../../core/design.js';
import { S, v, u } from '../../core/steps.js';

// Net allowable soil pressure, kPa. h in mm, Df in m.
export function netAllowable(p) {
  if (p.qaNet) return { qe: p.qa, wc: 0, ws: 0 };
  const hm = p.h / 1000, wc = p.gammaC * hm, ws = p.gammaS * (p.Df - hm);
  return { qe: p.qa - wc - ws, wc, ws };
}
// Two-way shear stress of concrete, MPa (clause key found.twoWayVc). Returns the three values and the least.
export function twoWayVc(fc, betaCol, alphaS, d, bo, lambda, ed) {
  const T = ed.concrete.twoWay, rt = lambda * sqrtFc(fc, ed);
  const a = T.a * rt, b = T.b * (1 + 2 / betaCol) * rt, c = T.c * (2 + alphaS * d / bo) * rt, vc = Math.min(a, b, c);
  return { a, b, c, vc, governs: vc === a ? 'a' : vc === b ? 'b' : 'c' };
}
// Flexural steel of a footing strip. Mu in kN·m, width, d, h in mm. Returns areas in mm².
export function footingSteel(Mu, width, d, h, fc, fy, ed) {
  const C = ed.concrete, phi = C.designAssume.phi, Rn = Mu * 1e6 / (phi * width * d * d), rho = rhoFromRn(Rn, fc, fy, C.sb);
  const ratio = C.AsMinSlabRatio(fy), AsMin = ratio * width * h, As = rho * width * d;
  return { phi, Rn, rho, ratio, As, AsMin, AsUse: Math.max(As, AsMin), ok: isFinite(rho) };
}

// Thickness h and effective depth d of a footing. Textbook problems give either h (with the cover) or d alone.
// input.dFrom 'typed' takes d as given (h may be blank: assumed d + cover + bar term); otherwise d = h − cover − bar term.
// barTerm: [label, mm], e.g. ['db', 20] for two layers (average depth) or ['db / 2', 8] for one layer.
// Returns { h, d, cover, typed } or { error }. The effective depth step is recorded by depthStep().
export function footingDepth(input, ed, barTerm, rec, out, vals) {
  const C = ed.concrete, cover = input.cover > 0 ? input.cover : C.cover.ground, typed = input.dFrom === 'typed';
  if (cover < C.cover.ground) out.warnings.push('Cover ' + cover + ' mm is less than the ' + C.cover.ground + ' mm required for concrete cast against and permanently in contact with ground (' + ed.clauses['found.cover'].nscp + ').');
  if (!typed) return input.h > 0 ? { h: input.h, d: input.h - cover - barTerm[1], cover, typed } : { error: 'Give the footing thickness h, or choose "Typed d" for the effective depth.' };
  if (!(input.d > 0)) return { error: 'Give the effective depth d.' };
  const fd = fillDepth(input.h, input.d, [['cover', cover], [barTerm[0], barTerm[1]]], rec, out);
  if (fd.assumed) vals.hAssumed = fd.h;
  if (!(fd.d < fd.h)) return { error: 'The effective depth d must be less than the footing thickness h.' };
  return { h: fd.h, d: fd.d, cover, typed };
}
// The effective depth step for footingDepth(): the formula when d comes from h, or the given value.
export function depthStep(dep, barTerm, note, rec) {
  const C = 'found.minEffDepth';
  if (dep.typed) rec.add('Effective depth', S`d (given)`, null, S`d = ${u(dep.d, 'length_mm')}`, C);
  else rec.add('Effective depth', S`d = h − cover − ${barTerm[0]}${note ? '  (' + note + ')' : ''}`, S`d = ${v(dep.h, 'length_mm')} − ${v(dep.cover, 'length_mm')} − ${v(barTerm[1], 'length_mm')}`, S`d = ${u(dep.d, 'length_mm')}`, C,
    'Cover of ' + dep.cover + ' mm for concrete cast against and permanently in contact with ground.');
}

// Design: the least footing thickness h (in steps of ed.found.design.hStep) for which every check passes,
// starting from the minimum effective depth of 413.3.1.2 plus cover and bars. run(input, ctx) is the module's analysis.
export function findThickness(input, ctx, run, barMm, criteria) {
  const ed = ctx.edition, C = ed.concrete, st = ed.found.design.hStep, cover = input.cover > 0 ? input.cover : C.cover.ground;
  const h0 = Math.ceil((C.footing.dMin + cover + barMm) / st - 1e-9) * st, values = [];
  for (let h = h0; h <= ed.found.design.hMax; h += st) values.push(h);
  return designSize({ input: Object.assign({}, input, { dFrom: 'h' }), ctx, run, key: 'h', values, name: 'footing thickness h', clause: 'found.minEffDepth',
    criteria: criteria || 'one-way and two-way shear and flexure', show: (x) => x + ' mm', hint: 'Use a larger plan size or a stronger concrete.' });
}
