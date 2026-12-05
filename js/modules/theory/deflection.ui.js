// Deflections (Structural Theory): module definition and drawings (hand-off THEORY 6.6).
// Inputs in the site's units (E in GPa, I in 10⁶ mm⁴, A in mm², δ_fab and settlements in mm); the calc works in
// kN and m. A blank E, I or A gives the answers as multiples of 1/EI (or 1/EA).
import { solve as calcSolve, METHODS } from './deflection.calc.js';
import presetsFile from '../../../presets/theory-deflection.js';
import { h } from '../../ui/dom.js';
import { jointsField, membersField, signsCard } from './stui.js';
import { loadsField, presetToUI, uiToCalc } from './loadrows.js';
import { drawDeflection } from './ddiagrams.js';

const blank = (x) => x === '' || x == null;
const scale = (x, f) => (blank(x) ? '' : Number(x) * f);
// calc units <-> UI units
const PROPS = [['E', 1e-6], ['I', 1e6], ['A', 1e6]];
function toUI(p) {
  const beam = p.mode === 'beam';
  const q = presetToUI(p, beam), i = q.inputs;
  PROPS.forEach(([k, f]) => { i[k] = blank(i[k]) ? '' : scale(i[k], f); });   // a blank stays blank (never the tab's default)
  if (blank(i.alpha)) i.alpha = '';
  (i.members || []).forEach((m) => { PROPS.forEach(([k, f]) => { if (!blank(m[k])) m[k] = scale(m[k], f); }); if (!blank(m.dL)) m.dL = scale(m.dL, 1000); });
  (i.joints || []).forEach((j) => { ['dx', 'dy'].forEach((k) => { if (!blank(j[k])) j[k] = scale(j[k], 1000); }); });
  i.points = (i.points || []).map((pt) => Object.assign({ label: pt.label }, beam ? { x: blank(pt.x) ? '' : pt.x } : { joint: pt.joint || pt.label }));
  i.max = !!i.max; i.axial = !!i.axial;
  return q;
}
function toCalc(input) {
  const beam = input.mode === 'beam';
  const out = uiToCalc(input, beam);
  PROPS.forEach(([k, f]) => { out[k] = scale(input[k], 1 / f); });
  out.members = (input.members || []).map((m) => { const r = Object.assign({}, m); PROPS.forEach(([k, f]) => { r[k] = scale(m[k], 1 / f); }); r.dL = scale(m.dL, 1e-3); return r; });
  out.joints = (input.joints || []).map((j) => { const r = Object.assign({}, j); ['dx', 'dy'].forEach((k) => { r[k] = scale(j[k], 1e-3); }); return r; });
  if (beam && !(input.members || []).length) delete out.members;
  // E = 1 and I = 1 (A = 1 for a truss) typed in the boxes: E and I are treated as constants, the same as blank
  // (answers in multiples of 1/EI), with a note
  const truss = input.mode === 'truss', ones = Number(input.E) === 1 && (truss ? Number(input.A) === 1 : Number(input.I) === 1);
  const perMember = (input.members || []).some((m) => !blank(m.E) || !blank(m.I) || !blank(m.A));
  if (ones && !perMember) { out.E = ''; if (truss) out.A = ''; else out.I = ''; out.unitProps = true; }
  return out;
}
const presets = presetsFile.map(toUI);
const first = (mode) => (presets.find((p) => p.mode === mode) || { inputs: {} }).inputs;

function fields(mode) {
  const beam = mode === 'beam', truss = mode === 'truss', d = first(mode);
  const f = [
    { key: 'method', type: 'select', step: 'Setup', label: 'Method', default: METHODS[mode][0][0], options: METHODS[mode].map(([value, label]) => ({ value, label })), wide: true,
      hint: 'The method changes the worked solution only; every method gives the same answers.' },
    { key: 'E', step: 'Setup', label: 'modulus of elasticity (blank: answers in 1/E…)', symbol: 'E', quantity: 'modulus', default: blank(d.E) ? '' : d.E, optional: true }
  ];
  if (!truss) f.push({ key: 'I', step: 'Setup', label: 'moment of inertia (blank: answers in 1/I)', symbol: 'I', quantity: 'inertia6', default: blank(d.I) ? '' : d.I, optional: true });
  if (truss || mode === 'frame') f.push({ key: 'A', step: 'Setup', label: truss ? 'area (blank: answers in 1/A)' : 'area (used with axial deformation)', symbol: 'A', quantity: 'area', default: blank(d.A) ? '' : d.A, optional: true });
  if (mode === 'frame') f.push({ key: 'axial', type: 'check', step: 'Setup', label: 'Include axial deformation (Σ n N L/EA)', default: !!d.axial });
  if (truss) f.push({ key: 'alpha', step: 'Setup', label: 'coefficient of thermal expansion (temperature changes)', symbol: 'α', quantity: 'alpha', default: blank(d.alpha) ? '' : d.alpha, optional: true });
  f.push(jointsField(mode, 'Structure', ['id', 'x', 'y', 'support', 'angle', 'hinge'], { loads: true, field: { default: d.joints, hint: beam ? 'Supports, internal hinges and free ends; the spans run between consecutive joints.' : 'Joint letters as in the book.' } }));
  // members: properties per member (blank: the Setup value), temperature and fabrication for trusses
  const mf = membersField(beam ? 'frame' : mode, 'Structure', { field: { default: d.members || [], minRows: beam ? 0 : 1, optional: beam, label: beam ? 'Members (optional: only to give a part its own E or I)' : 'Members' } });
  if (beam) mf.columns = mf.columns.filter((c) => ['id', 'i', 'j'].includes(c.key));
  mf.columns.push({ key: 'E', label: 'E', quantity: 'modulus', optional: true, placeholder: '' });
  if (!truss) mf.columns.push({ key: 'I', label: 'I', quantity: 'inertia6', optional: true, placeholder: '' });
  if (truss || mode === 'frame') mf.columns.push({ key: 'A', label: 'A', quantity: 'area', optional: true, placeholder: '' });
  if (truss) mf.columns.push({ key: 'dT', label: 'ΔT', quantity: 'tempdiff', optional: true, placeholder: '0', title: 'Temperature change (+ warmer)' }, { key: 'dL', label: 'δ_fab', quantity: 'disp', optional: true, placeholder: '0', title: 'Fabrication error (+ too long)' });
  f.push(mf);
  f.push(jointsField(mode, 'Loads', ['id', 'FX', 'FY'].concat(truss ? [] : ['M']), { loads: true, field: { label: 'Joint loads', minRows: 2, hint: 'FX + right, FY + up, M + counterclockwise. Blank means 0.' } }));
  if (!truss) f.push(loadsField(beam, 'Loads', { default: d.loads || [] }));
  const pcols = [{ key: 'label', label: 'Label', type: 'text' }].concat(beam ? [{ key: 'x', label: 'x', quantity: 'length_m', title: 'Distance from the left end' }] : [{ key: 'joint', label: 'Joint', type: 'text' }]);
  f.push({ key: 'points', type: 'list', step: 'Points', label: 'Points where the slope and deflection are wanted', columns: pcols, default: d.points || [], minRows: beam ? 0 : 1, lenient: true, scroll: true, indexLabel: 'Point',
    newRow: (rows) => Object.assign({ label: String.fromCharCode(80 + (rows.length % 10)) }, beam ? { x: 0 } : { joint: '' }) });
  if (beam) f.push({ key: 'max', type: 'check', step: 'Points', label: 'Find the maximum deflection and where it occurs', default: !!d.max });
  return f;
}

export default {
  id: 'theory/deflection', group: 'theory', title: 'Deflections',
  methods: [],
  modes: [{ id: 'beam', label: 'Beam', icon: 'beam' }, { id: 'frame', label: 'Frame', icon: 'frame' }, { id: 'truss', label: 'Truss', icon: 'truss' }],
  steps: ['Setup', 'Structure', 'Loads', 'Points', 'Results'],
  fields, presets,
  solve: (input, ctx) => calcSolve(toCalc(input), ctx),
  draw: (result, o) => drawDeflection(result, o),
  drawOptions: [{ key: 'loads', label: 'Loads' }, { key: 'reactions', label: 'Reactions' }],
  setupExtra: () => h('div', null, signsCard('frame')),
  setupNote: 'Slopes and deflections by double integration, moment-area or the conjugate beam (Kassimali 6.3 to 6.6), or by virtual work and Castigliano\'s second theorem (Kassimali 7.3 to 7.7). Every method is checked by the stiffness method; E, I or A left blank gives the answers as multiples of 1/EI.',
  stepHelp: (step, mode) => (step === 'Points' ? (mode === 'beam' ? 'A point between joints becomes a joint of the beam (the span keeps its E and I).' : 'Give the joints whose movements you want.') : step === 'Structure' && mode === 'truss' ? 'ΔT and δ_fab per member for temperature changes and fabrication errors.' : '')
};
