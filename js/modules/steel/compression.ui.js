// Compression members: module definition and live drawing.
import { solve } from './compression.calc.js';
import presets from '../../../presets/steel-compression.js';
import { num, sel, prop, gradeFields, iProps, estimatePatch, W250x73, MEMBER_TASKS, isDesign, searchFields, DESIGN_HELP, COMP_TYPES, family } from './fields.js';
import { estimateI } from '../../core/shapes.js';
import { canvas, fit, line, text, cap, path, iShape, hatch, arrow } from '../../ui/drawing.js';

const KEYS = ['Ag', 'rx', 'ry', 'bf2tf', 'htw', 'dsec', 'bf', 'tf', 'tw'];

// Properties of the open sections, by family (table columns as in data/steel-shapes.csv).
const P = {
  Ag: () => prop('Ag', 'A', 'gross area', 'Ag', 'area', null), rx: () => prop('rx', 'rx', 'radius of gyration, x axis', 'rx', 'length_mm', null),
  ry: () => prop('ry', 'ry', 'radius of gyration, y axis', 'ry', 'length_mm', null), J: () => prop('J', 'J', 'torsional constant', 'J', 'inertia', null),
  ro: () => prop('ro', 'ro', 'polar radius of gyration about the shear centre', 'r̄o', 'length_mm', null), H: () => prop('H', 'H', 'flexural constant', 'H', 'ratio', null)
};
function openProps(fam) {
  if (fam === 'C') return [P.Ag(), P.rx(), P.ry(), prop('bf2tf', 'bf_2tf', 'flange slenderness', 'b/t', 'ratio', null), prop('htw', 'h_tw', 'web slenderness', 'h/tw', 'ratio', null), P.J(),
    prop('Cw', 'Cw', 'warping constant', 'Cw', 'warping', null), P.ro(), P.H(), prop('dsec', 'd', 'depth', 'd', 'length_mm', null, { optional: true }), prop('bf', 'bf', 'flange width', 'bf', 'length_mm', null, { optional: true })];
  if (fam === 'T') return [P.Ag(), P.rx(), P.ry(), prop('bf2tf', 'bf_2tf', 'flange slenderness', 'bf/2tf', 'ratio', null), prop('htw', 'h_tw', 'stem slenderness', 'd/tw', 'ratio', null), P.J(), P.ro(), P.H(),
    prop('dsec', 'd', 'depth', 'd', 'length_mm', null, { optional: true }), prop('bf', 'bf', 'flange width', 'bf', 'length_mm', null, { optional: true })];
  if (fam === '2L') return [P.Ag(), P.rx(), P.ry(), prop('bf2tf', 'bf_2tf', 'leg slenderness', 'b/t', 'ratio', null), P.J(), P.ro(), P.H(),
    prop('ri', 'ri', 'least radius of gyration of one angle', 'ri', 'length_mm', null), prop('rib', 'rib', 'radius of gyration of one angle, axis parallel to the connected leg', 'rib', 'length_mm', null),
    prop('xs', 'x', 'centroid of one angle from the back of the connected leg', 'x̄', 'length_mm', null), prop('gap', 'gap', 'spacing between the angles', 's', 'length_mm', null, { optional: true })];
  return [P.Ag(), P.rx(), P.ry(), prop('rz', 'rz', 'radius of gyration, minor principal axis', 'rz', 'length_mm', null), prop('legL', 'b', 'longer leg', 'bl', 'length_mm', null),
    prop('legS', 'd', 'shorter leg', 'bs', 'length_mm', null), prop('tleg', 't', 'leg thickness', 't', 'length_mm', null)];
}

function fields(mode, method, val, ed) {
  const fam = isDesign(val) ? null : family(val.shape);
  const open = fam && fam !== 'I' && fam !== 'box' && fam !== 'round';
  const f = isDesign(val) ? searchFields(COMP_TYPES, 'Section', 'W') : [{ type: 'shape', key: 'shape', label: 'Section', step: 'Section', default: 'W250x73', types: COMP_TYPES,
    props: open ? openProps(fam) : iProps(KEYS, W250x73, ['dsec', 'bf', 'tf', 'tw']) }];
  if (!isDesign(val) && val.shape === 'custom') f.push({ type: 'action', key: 'estimate', step: 'Section', label: 'Estimate properties', hint: 'Fills the properties from d, bf, tf and tw, ignoring fillets (estimated).',
    run: (si) => (si.dsec > 0 && si.bf > 0 && si.tf > 0 && si.tw > 0 ? estimatePatch(estimateI(si.dsec, si.bf, si.tf, si.tw), KEYS) : null) });
  f.push(...gradeFields(ed, val, 'Material', 'A992', false));
  const st = isDesign(val) ? val.searchType : null, anyL = fam === 'L' || st === 'L' || st === 'all', any2L = fam === '2L' || st === '2L' || st === 'all', anyC = fam === 'C' || st === 'C' || st === 'MC' || st === 'all';
  if (fam !== 'L' || isDesign(val)) f.push(num('Kx', 'effective length factor, x axis', 'Kx', 'ratio', 'Lengths', 1), num('Lx', 'unbraced length, x axis', 'Lx', 'length_mm', 'Lengths', 4500),
    num('Ky', 'effective length factor, y axis', 'Ky', 'ratio', 'Lengths', 1), num('Ly', 'unbraced length, y axis', 'Ly', 'length_mm', 'Lengths', 4500));
  if (anyC) f.push(num('Kz', 'effective length factor for torsional buckling (channels)', 'Kz', 'ratio', 'Lengths', 1), num('Lz', 'torsional unbraced length (channels; blank = Ly)', 'Lz', 'length_mm', 'Lengths', null, { optional: true }));
  if (any2L) {
    f.push(sel('conn', 'Intermediate connectors (double angles)', 'Lengths', 'snug', [{ value: 'snug', label: 'Snug-tight bolted (Eq. 505.6-1)' }, { value: 'welded', label: 'Welded or pretensioned bolted (Eq. 505.6-2)' }, { value: 'none', label: 'None given (no modification)' }], { wide: true }));
    if (val.conn !== 'none') f.push(num('a', 'spacing of the intermediate connectors', 'a', 'length_mm', 'Lengths', 600));
  }
  if (anyL) f.push(num('Lsa', 'single angles: length between work points', 'L', 'length_mm', 'Lengths', 3000),
    sel('legConn', 'Single angles: connected leg', 'Lengths', 'long', [{ value: 'long', label: 'Longer leg (or equal legs)' }, { value: 'short', label: 'Shorter leg' }]),
    sel('truss', 'Single angles: member type', 'Lengths', 'planar', [{ value: 'planar', label: 'Individual member or planar truss web (505.5(1))' }, { value: 'box', label: 'Web of a box or space truss (505.5(2))' }], { wide: true }));
  f.push(num('P', 'required compressive strength (' + (method || 'LRFD') + ')', method === 'ASD' ? 'Pa' : 'Pu', 'force', 'Loads', 1600));
  return f;
}

function draw(result, o) {
  const D = result.diagram || {};
  const svg = canvas(520, 240, 'Column elevation with the buckled shape and the cross-section', o);
  svg.add(line(140, 30, 140, 190, 'ax'), hatch(120, 164, 190), line(118, 190, 162, 190, 'ax'), line(118, 30, 162, 30, 'ax'));
  svg.add(path('M140,30 Q190,110 140,190', 'markline'), arrow(140, 4, 140, 28), text(148, 14, 'P'));
  if (D.klr) svg.add(text(176, 106, 'buckles about the ' + D.axis + ' axis'), text(176, 122, 'KL/r = ' + o.fq(D.klr, 'ratio')));
  svg.add(cap(140, 232, 'Elevation'));
  if (D.dsec > 0 && D.bf > 0 && D.tf > 0 && D.tw > 0) {
    const F = fit(D.bf, D.dsec, 360, 50, 120, 120), k = F.k;
    svg.add(iShape(F.x(D.bf / 2), F.y(0), D.dsec * k, D.bf * k, Math.max(D.tf * k, 2), Math.max(D.tw * k, 1.5)));
    svg.add(line(F.x(0) - 12, F.y(D.dsec / 2), F.x(D.bf) + 12, F.y(D.dsec / 2), 'dash'), text(F.x(D.bf) + 15, F.y(D.dsec / 2) + 4, 'x'), line(F.x(D.bf / 2), F.y(0) - 12, F.x(D.bf / 2), F.y(D.dsec) + 12, 'dash'), text(F.x(D.bf / 2) - 3, F.y(0) - 15, 'y'));
    svg.add(cap(F.x(D.bf / 2), 232, 'Section'));
  }
  return svg;
}

export default {
  id: 'steel/compression', group: 'steel', title: 'Compression members',
  methods: ['LRFD', 'ASD'],
  modes: [{ id: 'buckling', label: 'Buckling', icon: 'ishape' }],
  tasks: () => MEMBER_TASKS,
  shapeSearch: true,
  steps: ['Setup', 'Section', 'Material', 'Lengths', 'Loads', 'Results'],
  fields, presets, solve, draw,
  stepHelp: (step, mode, method, val) => (step === 'Section' && isDesign(val) ? DESIGN_HELP + ' Channels, tees and double angles are checked for flexural-torsional buckling (Section 505.4); single angles use the effective slenderness of Section 505.5.'
    : step === 'Lengths' ? 'KL is the effective length about each axis. Use different lengths when the weak axis is braced at mid-height. Double angles: the connectors make the angles act together (Section 505.6). Single angles: KL/r comes from L/r of the connected leg (Section 505.5).' : '')
};
