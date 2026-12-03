// Influence lines and moving loads (Structural Theory): module definition (hand-off THEORY 6.7).
import { solve as calcSolve, FIND } from './influence.calc.js';
import presetsFile from '../../../presets/theory-influence.js';
import { h } from '../../ui/dom.js';
import { jointsField, membersField, signsCard } from './stui.js';
import { drawInfluence } from './idiagrams.js';

const blank = (x) => x === '' || x == null;
const r_ok = (x) => typeof x === 'number' && isFinite(x);
export const VEHICLES = [
  { value: 'hl93', label: 'HL-93 design truck: 35, 145, 145 kN at 4.3, 4.3 m', axles: [{ P: 35, d: '' }, { P: 145, d: 4.3 }, { P: 145, d: 4.3 }] },
  { value: 'hs20', label: 'AASHTO HS20-44 truck: 35.6, 142.3, 142.3 kN at 4.27, 4.27 m', axles: [{ P: 35.6, d: '' }, { P: 142.3, d: 4.27 }, { P: 142.3, d: 4.27 }] },
  { value: 'tandem', label: 'AASHTO design tandem: 111.2, 111.2 kN at 1.22 m', axles: [{ P: 111.2, d: '' }, { P: 111.2, d: 1.22 }] },
  { value: 'two', label: 'Two-axle truck: 40, 160 kN at 4.3 m', axles: [{ P: 40, d: '' }, { P: 160, d: 4.3 }] }
];
// presets: floor systems on the Floor system tab; "What to find" from the moving-load inputs
function toUI(p) {
  const i = JSON.parse(JSON.stringify(p.inputs));
  const mode = p.mode === 'truss' ? 'truss' : i.floor && i.floor.length ? 'floor' : 'beam';
  const mv = i.moving || {};
  i.find = i.absolute ? 'absolute' : mv.axles ? 'wheels' : !blank(mv.w) || !blank(mv.wDead) ? 'uniform' : !blank(mv.P) ? 'single' : 'lines';
  i.P = blank(mv.P) ? '' : mv.P; i.w = blank(mv.w) ? '' : mv.w; i.wDead = blank(mv.wDead) ? '' : mv.wDead;
  if (i.find === 'uniform' && !blank(mv.P)) i.Palso = mv.P;      // a concentrated load with the uniform one (K Ex. 9.3)
  i.axles = ((i.absolute && i.absolute.axles) || mv.axles || VEHICLES[0].axles).map((a) => ({ P: a.P, d: blank(a.d) ? '' : a.d }));
  i.both = !!mv.both;
  i.floorRows = (i.floor || []).map((x) => ({ x }));
  i.functions = (i.functions || []).map((f) => Object.assign({ label: '', kind: 'Ry', joint: '', x: '', side: 'right', member: '' }, f));
  i.points = (i.points || []).map((q) => Object.assign({ side: '' }, q));
  delete i.moving; delete i.absolute; delete i.floor;
  return Object.assign({}, p, { mode, inputs: i });
}
function toCalc(input) {
  const out = Object.assign({}, input, { mode: input.mode === 'truss' ? 'truss' : 'beam' });
  if (input.mode === 'floor') out.floor = (input.floorRows || []).map((r) => Number(r.x)).filter((x) => r_ok(x));
  const axles = (input.axles || []).filter((a) => !blank(a.P)).map((a, k) => (k ? { P: Number(a.P), d: Number(a.d) || 0 } : { P: Number(a.P) }));
  const f = input.find || 'lines';
  if (f === 'single') out.moving = { P: input.P };
  else if (f === 'uniform') out.moving = { w: input.w, wDead: input.wDead, P: input.Palso };
  else if (f === 'wheels') out.moving = { axles, both: !!input.both, wDead: input.wDead };
  else if (f === 'absolute') out.absolute = { axles };
  out.functions = (input.functions || []).map((r) => ({ label: r.label, kind: r.kind, joint: r.joint, x: r.x, side: r.side, member: r.member }));
  out.points = (input.points || []).filter((q) => !blank(q.x)).map((q) => ({ label: q.label, x: q.x, side: q.side || undefined }));
  return out;
}
const presets = presetsFile.map(toUI);
const first = (mode) => (presets.find((p) => p.mode === mode) || presets[0]).inputs;

const KINDS = {
  beam: [{ value: 'Ry', label: 'Vertical reaction' }, { value: 'Mr', label: 'Moment reaction (fixed support)' }, { value: 'V', label: 'Shear at x' }, { value: 'M', label: 'Bending moment at x' }],
  truss: [{ value: 'Ry', label: 'Vertical reaction' }, { value: 'Rx', label: 'Horizontal reaction' }, { value: 'N', label: 'Member force' }]
};
function fields(mode, method, vals) {
  const truss = mode === 'truss', d = first(mode), find = (vals && vals.find) || d.find || 'lines';
  const finds = FIND.filter((x) => x.value !== 'absolute' || mode === 'beam');
  const f = [
    { key: 'find', type: 'select', step: 'Setup', label: 'What to find', default: d.find || 'lines', options: finds, wide: true, hint: 'The influence lines are always drawn, with the Müller-Breslau shape.' },
    jointsField(truss ? 'truss' : 'beam', 'Structure', truss ? ['id', 'x', 'y', 'support', 'angle'] : ['id', 'x', 'support', 'hinge'], { field: { default: d.joints, hint: mode === 'floor' ? 'The girder: its supports (and hinges). The floor beams are listed below.' : truss ? 'Joint letters as in the book.' : 'Supports, internal hinges and the ends of the beam.' } })
  ];
  if (truss) f.push(membersField('truss', 'Structure', { field: { default: d.members } }),
    { key: 'deckY', step: 'Structure', label: 'level of the loaded chord (deck)', symbol: 'y_deck', quantity: 'length_m', default: blank(d.deckY) ? 0 : d.deckY, hint: 'The load moves along the chord at this y and reaches its panel joints.' });
  if (mode === 'floor') f.push({ key: 'floorRows', type: 'list', step: 'Structure', label: 'Floor beams', default: d.floorRows || [{ x: 0 }, { x: 6 }, { x: 12 }, { x: 18 }], minRows: 2, lenient: true, scroll: true, indexLabel: 'Floor beam',
    columns: [{ key: 'x', label: 'x', quantity: 'length_m' }], newRow: (rows) => ({ x: rows.length ? (Number(rows[rows.length - 1].x) || 0) + 6 : 0 }), hint: 'Positions of the floor beams on the girder; the stringers span between them.' });
  f.push({ key: 'functions', type: 'list', step: 'Functions', label: 'Influence lines of', default: d.functions, minRows: find === 'absolute' ? 0 : 1, lenient: true, scroll: true, indexLabel: 'Line',
    columns: [
      { key: 'label', label: 'Label', type: 'text' },
      { key: 'kind', label: 'Function', type: 'select', options: KINDS[truss ? 'truss' : 'beam'], structural: true },
      { key: 'joint', label: 'Joint', type: 'text', enabledIf: (r) => ['Ry', 'Rx', 'Mr'].includes(r.kind) },
      truss ? { key: 'member', label: 'Member', type: 'text', enabledIf: (r) => r.kind === 'N' } : { key: 'x', label: 'x', quantity: 'length_m', optional: true, enabledIf: (r) => r.kind === 'V' || r.kind === 'M' },
      ...(truss ? [] : [{ key: 'side', label: 'Side', type: 'select', options: [{ value: 'right', label: 'Just right' }, { value: 'left', label: 'Just left' }], enabledIf: (r) => r.kind === 'V' || r.kind === 'M' }])
    ],
    newRow: (rows) => ({ label: 'F' + (rows.length + 1), kind: truss ? 'N' : 'M', joint: '', x: 0, side: 'right', member: '' }) });
  f.push({ key: 'points', type: 'list', step: 'Functions', label: 'Ordinates wanted at (optional)', default: d.points || [], minRows: 0, optional: true, lenient: true, scroll: true, indexLabel: 'Point',
    columns: [{ key: 'label', label: 'Label', type: 'text' }, { key: 'x', label: 'x of the load', quantity: 'length_m' }, { key: 'side', label: 'Side', type: 'select', options: [{ value: '', label: 'At x' }, { value: 'left', label: 'Just left' }, { value: 'right', label: 'Just right' }] }],
    newRow: (rows) => ({ label: String.fromCharCode(65 + rows.length), x: 0, side: '' }) });
  if (find === 'single') f.push({ key: 'P', step: 'Loads', label: 'concentrated live load', symbol: 'P', quantity: 'force', default: blank(d.P) ? 50 : d.P });
  if (find === 'uniform') f.push(
    { key: 'w', step: 'Loads', label: 'uniform live load', symbol: 'w', quantity: 'lineload', default: blank(d.w) ? 10 : d.w },
    { key: 'Palso', step: 'Loads', label: 'with a concentrated live load (optional)', symbol: 'P', quantity: 'force', default: blank(d.Palso) ? '' : d.Palso, optional: true });
  if (find === 'uniform' || find === 'wheels') f.push({ key: 'wDead', step: 'Loads', label: 'dead load over the whole deck (optional)', symbol: 'w_D', quantity: 'lineload', default: blank(d.wDead) ? '' : d.wDead, optional: true });
  if (find === 'wheels' || find === 'absolute') f.push(
    ...VEHICLES.map((vh) => ({ key: 'vehicle_' + vh.value, type: 'action', step: 'Loads', label: 'Fill with the ' + vh.label, run: () => ({ axles: vh.axles.map((a) => Object.assign({}, a)) }) })),
    { key: 'axles', type: 'list', step: 'Loads', label: 'Axle loads of your truck: one row per axle, d = spacing from the previous axle', default: d.axles, minRows: 1, lenient: true, scroll: true, paste: true, indexLabel: 'Axle', hint: 'Type any number of axles, or fill a standard truck above and edit it. Paste rows from a spreadsheet (P, d). The series is taken with axle 1 on the left; tick Both directions to also try it reversed.',
      columns: [{ key: 'P', label: 'P', quantity: 'force' }, { key: 'd', label: 'd from the previous axle', quantity: 'length_m', optional: true, placeholder: '–' }],
      newRow: () => ({ P: 100, d: 4.3 }) });
  if (find === 'wheels') f.push({ key: 'both', type: 'check', step: 'Loads', label: 'Both directions (also try the series reversed)', default: !!d.both });
  return f;
}

export default {
  id: 'theory/influence', group: 'theory', title: 'Influence lines and moving loads',
  methods: [],
  modes: [{ id: 'beam', label: 'Beam', icon: 'beam' }, { id: 'floor', label: 'Floor system', icon: 'beam' }, { id: 'truss', label: 'Truss', icon: 'truss' }],
  steps: ['Setup', 'Structure', 'Functions', 'Loads', 'Results'],
  fields, presets,
  solve: (input, ctx) => calcSolve(toCalc(input), ctx),
  draw: (result, o) => drawInfluence(result, o),
  drawOptions: [],
  setupExtra: () => h('div', null, signsCard('frame')),
  setupNote: 'Influence lines by equilibrium (Kassimali 8.1 to 8.5), drawn with the Müller-Breslau shape; the largest response to a concentrated load, a uniform live load or a series of wheel loads, and the absolute maximum of a simple beam (Kassimali 9.1 to 9.5). A 3D truck crosses the structure in Play.',
  stepHelp: (step, mode, method, vals) => (step === 'Functions' ? 'Reactions + up; shear and moment with the beam convention; member forces tension +. Ordinates are for a 1 kN load moving down.' : step === 'Loads' && (!vals || !vals.find || vals.find === 'lines') ? 'Influence lines only: choose a moving load under What to find (Setup) to enter it here.' : '')
};
