// Steel beams: module definition and live drawing.
import { solve, BEAM_TYPES, BEAM_PICK } from './beams.calc.js';
import presets from '../../../presets/steel-beams.js';
import { num, sel, gradeFields, iProps, estimatePatch, W250x45, MEMBER_TASKS, isDesign, searchFields, DESIGN_HELP, I_TYPES, family } from './fields.js';
import { estimateI } from '../../core/shapes.js';
import { canvas, fit, rect, line, text, cap, path, iShape, arrow, lineChart, hatch, poly, dimH } from '../../ui/drawing.js';
import { fromSI } from '../../core/units.js';

const DIMS = ['dsec', 'bf', 'tf', 'tw'];
const PROPS = { flexure: ['Zx', 'Sx', 'ry', 'J', 'rts', 'ho', 'bf2tf', 'htw', 'Zy', 'Sy'], shear: ['dsec', 'tw', 'htw'], deflection: ['Ix'], concentrated: ['dsec', 'tw', 'tf', 'kdes'] };

// Property keys of the open sections by mode (required, then optional).
const OPEN_PROPS = {
  C: { flexure: [['Zx', 'Sx', 'ry', 'J', 'rts', 'ho', 'bf2tf', 'htw', 'Iy', 'Cw', 'Zy', 'Sy'], ['kdes', 'dsec', 'bf', 'tf', 'tw']], shear: [['dsec', 'tw', 'htw'], ['bf', 'tf']], concentrated: [['dsec', 'tw', 'tf', 'kdes'], ['bf']] },
  T: { flexure: [['Zx', 'Sx', 'Ix', 'Iy', 'J', 'dsec', 'bf2tf', 'ybar'], ['bf', 'tf', 'tw']] },
  '2L': { flexure: [['Zx', 'Sx', 'Ix', 'Iy', 'J', 'dsec'], ['ybar']] },
  L: { flexure: [['legL', 'legS', 'tleg', 'Sx', 'Sw'], []], shear: [['legL', 'tleg'], []] }
};
function fields(mode, method, val, ed) {
  const design = isDesign(val), fam = design ? 'I' : family(val.shape), st = design ? val.searchType || 'W' : null;
  const famOf = (t) => (t.includes('+') ? 'I' : family(t + '1'));
  const has = (...types) => types.some((t) => (design ? st === 'all' || famOf(st) === famOf(t) : famOf(t) === fam));
  // k is needed by the web checks: required in Concentrated forces, optional in Flexure (support check).
  const extra = mode === 'deflection' ? ['Ag'] : mode === 'flexure' ? ['kdes'] : [], opt = extra.concat(DIMS.filter((k) => !PROPS[mode].includes(k)));
  let keys = PROPS[mode].concat(opt), optional = opt;
  const op = mode !== 'deflection' && OPEN_PROPS[fam] && OPEN_PROPS[fam][mode];
  if (op) { keys = op[0].concat(op[1]); optional = op[1]; }
  const f = design ? searchFields(BEAM_TYPES[mode], 'Section', 'W') : [{ type: 'shape', key: 'shape', label: 'Section', step: 'Section', default: 'W250x45', types: BEAM_PICK[mode], props: iProps(keys, W250x45, optional) }];
  if (!design && val.shape === 'custom') f.push({ type: 'action', key: 'estimate', step: 'Section', label: 'Estimate properties', hint: 'Fills the properties from d, bf, tf and tw, ignoring fillets (estimated).',
    run: (si) => (si.dsec > 0 && si.bf > 0 && si.tf > 0 && si.tw > 0 ? estimatePatch(estimateI(si.dsec, si.bf, si.tf, si.tw), keys) : null) });
  if (mode === 'deflection') {
    const T = ed.theory.deflection, point = T[val.defCase || 'simpleUniform'].point;
    f.push(sel('defCase', 'Beam and load', 'Loading', 'simpleUniform', [{ value: 'simpleUniform', label: 'Simply supported, uniform load' }, { value: 'simplePoint', label: 'Simply supported, point load at midspan' },
      { value: 'cantileverUniform', label: 'Cantilever, uniform load' }, { value: 'cantileverPoint', label: 'Cantilever, point load at the end' }], { wide: true }),
      num('span', 'span', 'L', 'length_mm', 'Loading', 6000), point ? num('load', 'service point load', 'P', 'force', 'Loading', 12) : num('load', 'service uniform load', 'w', 'lineload', 'Loading', 12),
      num('limitRatio', 'limit ratio: Δ ≤ L divided by', '', 'ratio', 'Loading', ed.steel.deflection.limit),
      { key: 'addSelf', type: 'check', label: 'Add the self-weight of the beam (from Ag, ' + ed.steel.density + ' kg/m³)', step: 'Loading', default: false });
    return f;
  }
  f.push(...gradeFields(ed, val, 'Material', 'A992', false));
  if (mode === 'shear') { f.push(num('V', 'required shear strength (' + (method || 'LRFD') + ')', method === 'ASD' ? 'Va' : 'Vu', 'force', 'Loads', 250)); return f; }
  if (mode === 'concentrated') {
    f.push(sel('loc', 'Force', 'Loads', 'reaction', [{ value: 'reaction', label: 'Reaction at the member end' }, { value: 'load', label: 'Concentrated load along the span' }], { wide: true }));
    if (val.loc === 'load') f.push(num('xEnd', 'distance from the member end to the force', 'x', 'length_mm', 'Loads', 1000, { min: 0 }));
    f.push(num('lb', 'bearing length (along the beam)', 'lb', 'length_mm', 'Loads', 100),
      num('Ru', 'required strength (' + (method || 'LRFD') + ')', method === 'ASD' ? 'Ra' : 'Ru', 'force', 'Loads', 150));
    return f;
  }
  const iLike = has('W', 'C'), teeLike = has('WT', '2L'), angle = has('L');
  if (iLike) f.push(sel('axis', 'Bending axis' + (design && st === 'all' ? ' (I-shapes and channels)' : ''), 'Bracing', 'major', [{ value: 'major', label: 'Major axis (x)' }, { value: 'minor', label: 'Minor axis (y)' }]));
  if (teeLike) f.push(sel('stem', 'Stem of the tee (vertical legs of double angles)', 'Bracing', 'tension', [{ value: 'tension', label: 'In tension (flange in compression)' }, { value: 'compression', label: 'In compression somewhere along Lb' }], { wide: true }));
  if (angle) {
    f.push(sel('angleAxis', 'Single angle bending (equal legs)', 'Bracing', 'geo', [{ value: 'geo', label: 'Geometric axis, no lateral-torsional restraint' }, { value: 'geoR', label: 'Geometric axis, restraint at the point of maximum moment only' },
      { value: 'cont', label: 'Geometric axis, continuous lateral-torsional restraint' }, { value: 'principal', label: 'Major principal axis' }], { wide: true }));
    if (val.angleAxis !== 'principal') f.push(sel('toe', 'Toe of the vertical leg', 'Bracing', 'compression', [{ value: 'compression', label: 'In compression' }, { value: 'tension', label: 'In tension' }]));
  }
  const needCb = (iLike && val.axis !== 'minor') || angle;
  if (needCb || teeLike) f.push(num('Lb', 'unbraced length', 'Lb', 'length_mm', 'Bracing', 1200));
  if (needCb) {
    f.push(sel('cbFrom', 'Cb', 'Bracing', 'typed', [{ value: 'typed', label: 'Typed value' }, { value: 'moments', label: 'From Mmax, MA, MB, MC' }]));
    if (val.cbFrom === 'moments') f.push(num('Mmax', 'largest moment in the segment', 'Mmax', 'moment', 'Bracing', 100), num('MA', 'moment at the quarter point', 'MA', 'moment', 'Bracing', 75), num('MB', 'moment at the centre', 'MB', 'moment', 'Bracing', 100), num('MC', 'moment at the three-quarter point', 'MC', 'moment', 'Bracing', 75));
    else f.push(num('Cb', 'lateral-torsional buckling factor', 'Cb', 'ratio', 'Bracing', 1.0, { min: 1, max: 3 }));
  }
  f.push(num('Mreq', 'required flexural strength (' + (method || 'LRFD') + ')', method === 'ASD' ? 'Ma' : 'Mu', 'moment', 'Loads', 120));
  if (iLike) f.push(num('Vd', 'required shear strength, the end reaction (optional, checked too)', method === 'ASD' ? 'Va' : 'Vu', 'force', 'Loads', null, { optional: true }));
  if (iLike && val.axis !== 'minor') f.push(num('lbSup', 'bearing length at the supports (optional: checks web yielding and crippling over the supports)', 'lb', 'length_mm', 'Loads', null, { optional: true }));
  return f;
}

function section(svg, D, x, y, w, hh, shear) {
  if (!(D.dsec > 0 && D.bf > 0 && D.tf > 0 && D.tw > 0)) return;
  const F = fit(D.bf, D.dsec, x, y, w, hh), k = F.k;
  svg.add(iShape(F.x(D.bf / 2), F.y(0), D.dsec * k, D.bf * k, Math.max(D.tf * k, 2), Math.max(D.tw * k, 1.5)));
  if (shear) svg.add(rect(F.x(D.bf / 2) - Math.max(D.tw * k, 1.5) / 2, F.y(0), Math.max(D.tw * k, 1.5), D.dsec * k, 'comp'));
  svg.add(cap(F.x(D.bf / 2), y + hh + 34, 'Section'));
}

// Elevation of the web at the force: flanges, the fillet toe (k line), the bearing plate lb and the 2.5 : 1 spread of
// the force through the flange to the k line (one side at the member end).
function drawConcentrated(D, o) {
  const svg = canvas(520, 250, 'Web elevation at the concentrated force with the bearing length and the 2.5 to 1 spread', o);
  const len = Math.max(3 * D.dsec, D.lb + 6 * D.k + 2 * D.dsec), F = fit(len, D.dsec, 40, 40, 300, 110), k = F.k;
  const top = F.y(0), bot = F.y(D.dsec), x0 = F.x(0), x1 = F.x(len), tf = Math.max(D.tf * k, 2), kk = D.k * k;
  const xs = D.reaction ? x0 : F.x(Math.min(Math.max(D.dsec, len / 2 - D.lb / 2), len - D.lb - D.dsec / 2));
  svg.add(rect(x0, top, x1 - x0, bot - top, 'conc'), line(x0, top + tf, x1, top + tf, 'ax'), line(x0, bot - tf, x1, bot - tf, 'ax'));
  svg.add(line(x0, bot - kk, x1, bot - kk, 'dash'), text(x1 + 6, bot - kk + 4, 'k line'));
  if (D.reaction) svg.add(line(x0, top - 10, x0, bot + 10, 'ax'), text(x0 - 4, top - 14, 'end', 'end'));
  const pl = D.lb * k;
  svg.add(rect(xs, bot, pl, 7, 'steel'), hatch(xs - 6, xs + pl + 6, bot + 7));
  const lx = D.endY ? xs : xs - 2.5 * kk, rx = xs + pl + 2.5 * kk;
  svg.add(poly([[xs, bot], [xs + pl, bot], [rx, bot - kk], [lx, bot - kk]], 'comp'));
  svg.add(arrow(xs + pl / 2, bot + 62, xs + pl / 2, bot + 9), text(xs + pl / 2 + 6, bot + 56, D.reaction ? 'R' : 'P'));
  svg.add(dimH(lx, rx, bot + 24, (D.endY ? '2.5k + lb = ' : '5k + lb = ') + o.fq((D.endY ? 2.5 : 5) * D.k + D.lb, 'length_mm'), true));
  svg.add(text(360, 70, 'Web local yielding:'), text(360, 86, (D.asd ? 'Rn/Ω = ' : 'φRn = ') + o.fq(D.RnY, 'force')), text(360, 110, 'Web crippling:'), text(360, 126, (D.asd ? 'Rn/Ω = ' : 'φRn = ') + o.fq(D.RnC, 'force')));
  svg.add(text(360, 150, D.Ru > Math.min(D.RnY, D.RnC) ? 'Bearing stiffeners required' : 'No stiffeners required'));
  svg.add(cap(200, 240, 'Web at the ' + (D.reaction ? 'end reaction' : 'concentrated load') + ' (lb = ' + o.fq(D.lb, 'length_mm') + ')'));
  return svg;
}

function draw(result, o) {
  const D = result.diagram || {};
  if (D.kind === 'deflection') {
    const svg = canvas(520, 200, 'Beam with its deflected shape', o), x0 = 70, x1 = 450, y = 80;
    svg.add(line(x0, y, x1, y, 'ax'));
    if (D.cantilever) svg.add(rect(x0 - 14, y - 34, 14, 68, 'conc'), path(`M${x0},${y} Q${(x0 + x1) / 2},${y} ${x1},${y + 46}`, 'markline'), text(x1 + 6, y + 50, 'Δ = ' + o.fq(D.delta, 'length_mm')));
    else svg.add(poly([[x0, y], [x0 - 9, y + 14], [x0 + 9, y + 14]], 'conc'), poly([[x1, y], [x1 - 9, y + 14], [x1 + 9, y + 14]], 'conc'), path(`M${x0},${y} Q${(x0 + x1) / 2},${y + 80} ${x1},${y}`, 'markline'), text((x0 + x1) / 2, y + 58, 'Δ = ' + o.fq(D.delta, 'length_mm'), 'middle'));
    if (D.point) { const xp = D.cantilever ? x1 : (x0 + x1) / 2; svg.add(arrow(xp, y - 44, xp, y - 3), text(xp + 6, y - 34, 'P')); }
    else { for (let x = x0; x <= x1 + 1; x += 38) svg.add(arrow(x, y - 30, x, y - 3)); svg.add(line(x0, y - 30, x1, y - 30, 'ax'), text(x1 + 6, y - 26, 'w')); }
    svg.add(cap(260, 190, 'Deflected shape (not to scale), L = ' + o.fq(D.span, 'length_mm')));
    return svg;
  }
  if (D.kind === 'concentrated') return drawConcentrated(D, o);
  if (D.kind === 'shear' || D.minor || !D.curve) {
    const svg = canvas(520, 240, 'Cross-section of the beam', o);
    section(svg, D, 190, 30, 140, 160, D.kind === 'shear');
    if (D.kind === 'shear') svg.add(text(350, 110, 'web area Aw = d · tw'));
    return svg;
  }
  const svg = canvas(520, 270, 'Section and chart of available moment against unbraced length', o);
  section(svg, D, 14, 60, 80, 120, false);
  svg.add(lineChart({ x: 170, y: 30, w: 320, h: 180, series: [{ pts: D.curve.map((p) => [fromSI(p[0] / 1000, 'length_m', o.sys), fromSI(p[1], 'moment', o.sys)]) }],
    xLabel: 'Unbraced length Lb, ' + (o.sys === 'US' ? 'ft' : 'm'), yLabel: 'Available moment, ' + (o.sys === 'US' ? 'kip·ft' : 'kN·m'),
    vlines: [{ x: fromSI(D.Lp / 1000, 'length_m', o.sys), label: 'Lp' }, { x: fromSI(D.Lr / 1000, 'length_m', o.sys), label: 'Lr' }],
    markers: [{ x: fromSI(D.Lb / 1000, 'length_m', o.sys), y: fromSI(D.avail, 'moment', o.sys), label: 'current Lb' }] }));
  return svg;
}

export default {
  id: 'steel/beams', group: 'steel', title: 'Beams',
  methods: ['LRFD', 'ASD'],
  modes: [{ id: 'flexure', label: 'Flexure', icon: 'ishape' }, { id: 'shear', label: 'Shear', icon: 'shearI' }, { id: 'concentrated', label: 'Concentrated forces', icon: 'shearI' }, { id: 'deflection', label: 'Deflection', icon: 'deflect' }],
  steps: (mode) => (mode === 'flexure' ? ['Setup', 'Section', 'Material', 'Bracing', 'Loads', 'Results'] : mode === 'shear' || mode === 'concentrated' ? ['Setup', 'Section', 'Material', 'Loads', 'Results'] : ['Setup', 'Section', 'Loading', 'Results']),
  tasks: () => MEMBER_TASKS,
  shapeSearch: true,
  fields, presets, solve, draw,
  stepHelp: (step, mode, method, val) => (step === 'Section' && isDesign(val) ? DESIGN_HELP + (mode === 'concentrated' ? ' The lightest shape whose web needs no stiffeners is chosen.' : '') :
    step === 'Loads' && mode === 'concentrated' ? 'lb is the length of the bearing plate or seat along the beam (at least k for an end reaction). The end case applies to web local yielding when the force is within d of the member end, and to web crippling within d / 2.' :
    step === 'Loads' && mode === 'flexure' ? 'Give the end reaction and the bearing length at the supports to check the webs over the supports for local yielding and crippling (Section 510.10). Both may be left blank.' : step === 'Bracing' ? 'Lb is the distance between points braced against lateral movement of the compression flange. Cb = 1.0 is conservative.' : step === 'Loading' ? 'Use service loads for deflection. Limits are set by the designer; L/360 is a common limit for live load.' : '')
};
