// Determinacy and stability (Structural Theory): module definition and drawing (hand-off THEORY 6.2).
import { solve } from './determinacy.calc.js';
import presets from '../../../presets/theory-determinacy.js';
import { h } from '../../ui/dom.js';
import { text } from '../../ui/drawing.js';
import { jointsField, membersField, signsCard, presetDefaults } from './stui.js';
import { structureSvg } from './draw.js';

function fields(mode) {
  const d = presetDefaults(presets, mode);
  const f = [jointsField(mode, 'Structure', null, { field: { default: d.joints, hint: mode === 'beam' ? 'List the supports, internal hinges and free ends along the beam; the spans run between consecutive joints.' : 'Joint letters as in the book. Inclined roller: give the slope of its rolling surface.' } })];
  if (mode !== 'beam') f.push(membersField(mode, 'Structure', { field: { default: d.members, hint: mode === 'truss' ? 'Each member joins joints i and j.' : 'Type: a truss member carries axial force only. Release: hinges at member ends (an internal hinge at a joint releases every member end there).' } }));
  return f;
}

function draw(result, o) {
  const D = result.diagram || {};
  const det = D.det;
  const svg = structureSvg(D, o, { title: 'Structure (members to scale)' + (D.mechanism ? '; dashed: a possible movement' : ''), mechanism: D.mechanism, showLoads: false, aria: 'Structure with its supports, hinges and, if unstable, a possible movement' });
  if (det) {
    const ok = det.status !== 'unstable';
    svg.add(text(10, 34, det.status === 'unstable' ? (det.geometric ? 'Geometrically unstable' : 'Statically unstable') : det.status === 'determinate' ? 'Stable, statically determinate' : 'Stable, indeterminate to degree ' + det.degree, 'start', ok ? 'th-ok' : 'mx-badtx'));
  }
  return svg;
}

export default {
  id: 'theory/determinacy', group: 'theory', title: 'Determinacy and stability',
  methods: [],
  modes: [{ id: 'beam', label: 'Beams', icon: 'beam' }, { id: 'frame', label: 'Frames', icon: 'frame' }, { id: 'truss', label: 'Trusses', icon: 'truss' }],
  steps: ['Setup', 'Structure', 'Results'],
  fields, presets, solve, draw,
  drawOptions: [],
  setupExtra: () => h('div', null, signsCard()),
  setupNote: 'Counts of members, joints, reactions and equations of condition (Kassimali 3.4, 4.4, 5.5; Hibbeler 2.4, 3.2), checked by the rank of the equilibrium equations, which also finds geometric instability.',
  stepHelp: (step, mode) => (step === 'Structure' ? (mode === 'beam' ? 'Supports: Pin (two reactions), Roller (one), Fixed (three), Inclined roller (one, normal to its surface). A Yes in Internal hinge adds an equation of condition.' : 'A joint where every member end is hinged and nothing holds the rotation adds k − 1 equations of condition (k member ends).') : '')
};
