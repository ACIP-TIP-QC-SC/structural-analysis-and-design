// Reactions, shear and moment (Structural Theory): module definition and drawings (hand-off THEORY 6.3).
import { solve as calcSolve } from './shear-moment.calc.js';
import presetsFile from '../../../presets/theory-shear-moment.js';
import { h } from '../../ui/dom.js';
import { jointsField, membersField, signsCard } from './stui.js';
import { loadsField, sectionsField, presetToUI, uiToCalc } from './loadrows.js';
import { drawShearMoment } from './sdiagrams.js';

const state = { mside: 'compression' };
const presets = presetsFile.map((p) => presetToUI(p, p.mode === 'beam'));
const first = (mode) => (presets.find((p) => p.mode === mode) || { inputs: {} }).inputs;

function fields(mode) {
  const beam = mode === 'beam', d = first(mode);
  const f = [jointsField(mode, 'Structure', ['id', 'x', 'y', 'support', 'angle', 'hinge'], { loads: true, field: { default: d.joints, hint: beam ? 'List the supports, internal hinges and free ends; the spans run between consecutive joints. Loads need no joint.' : 'Joint letters as in the book.' } })];
  if (!beam) f.push(membersField(mode, 'Structure', { field: { default: d.members } }));
  f.push(jointsField(mode, 'Loads', ['id', 'FX', 'FY', 'M'], { loads: true, field: { label: 'Joint loads', minRows: 2, hint: 'FX + right, FY + up, M + counterclockwise. Blank means 0.' } }));
  f.push(loadsField(beam, 'Loads', { default: d.loads, hint: beam ? 'Point loads and couples at x; distributed loads from x1 to x2 (w2 blank: uniform). Magnitudes positive in the chosen direction; a couple + counterclockwise.' : 'a and b from joint i of the member. Perpendicular loads act at right angles to the member; Angle… is counterclockwise from +X. Distributed loads per member length unless per projected length.' }));
  f.push(sectionsField(beam, 'Loads', { default: d.sections || [] }));
  return f;
}

export default {
  id: 'theory/shear-moment', group: 'theory', title: 'Reactions, shear and moment',
  methods: [],
  modes: [{ id: 'beam', label: 'Beam', icon: 'beam' }, { id: 'frame', label: 'Frame', icon: 'frame' }],
  steps: ['Setup', 'Structure', 'Loads', 'Results'],
  fields, presets,
  solve: (input, ctx) => calcSolve(uiToCalc(input, input.mode === 'beam'), ctx),
  draw: (result, o) => drawShearMoment(result, o, state),
  drawOptions: [{ key: 'loads', label: 'Loads' }, { key: 'reactions', label: 'Reactions' }],
  setupExtra: () => h('div', null, signsCard('frame'),
    h('label', { class: 'opt', style: 'margin-top:8px;display:inline-flex;gap:6px' }, h('input', { type: 'checkbox', checked: state.mside === 'tension', onChange: (e) => { state.mside = e.target.checked ? 'tension' : 'compression'; } }), ' Frames: draw the moment diagram on the tension side')),
  setupNote: 'Reactions by the equations of equilibrium and condition (Kassimali 3.5), internal forces by sections and the shear and moment diagrams by the area method (Kassimali 5.1 to 5.6). The numbers are checked by the stiffness method of Matrix Analysis.',
  stepHelp: (step, mode) => (step === 'Loads' ? 'Sections (optional) report N, V and M at a point; Just left gives the value before a jump.' : step === 'Structure' && mode === 'frame' ? 'Type: a truss member carries axial force only. Release: hinges at member ends.' : '')
};
