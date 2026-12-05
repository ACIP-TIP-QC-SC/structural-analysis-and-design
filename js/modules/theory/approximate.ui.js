// Approximate analysis (Structural Theory): module definition (hand-off THEORY 6.8).
import { solve as calcSolve } from './approximate.calc.js';
import presetsFile from '../../../presets/theory-approximate.js';
import { h } from '../../ui/dom.js';
import { jointsField, membersField, signsCard } from './stui.js';
import { loadsField, presetToUI, uiToCalc } from './loadrows.js';
import { drawShearMoment } from './sdiagrams.js';

const state = { mside: 'compression' };
const letter = (k) => (k < 26 ? String.fromCharCode(65 + k) : String.fromCharCode(64 + Math.floor(k / 26)) + String.fromCharCode(65 + (k % 26)));
// presets carry the method; the tabs are the methods
const presets = presetsFile.map((p) => { const q = presetToUI(p, false); q.mode = p.inputs.method; q.inputs.girdersText = (p.inputs.girders || []).join(', '); return q; });
const first = (mode) => (presets.find((p) => p.mode === mode) || presets[0]).inputs;

// Building frame helper (6.1): bays and storeys, fixed bases, joints lettered bottom up, left to right.
function buildingFrame(si) {
  const nb = Math.max(1, Math.round(Number(si.nBays) || 2)), ns = Math.max(1, Math.round(Number(si.nStoreys) || 2));
  const bay = Number(si.bay) > 0 ? Number(si.bay) : 6, hs = Number(si.storey) > 0 ? Number(si.storey) : 4;
  const joints = [], members = [], id = (c, r) => letter(c * (ns + 1) + r);
  for (let c = 0; c <= nb; c++) for (let r = 0; r <= ns; r++) joints.push({ id: id(c, r), x: c * bay, y: r * hs, support: r === 0 ? 'fixed' : 'free', angle: '', hinge: false, FX: '', FY: '', M: '' });
  for (let c = 0; c <= nb; c++) for (let r = 0; r < ns; r++) members.push({ id: '', i: id(c, r), j: id(c, r + 1), type: 'frame', release: 'none' });
  for (let r = 1; r <= ns; r++) for (let c = 0; c < nb; c++) members.push({ id: '', i: id(c, r), j: id(c + 1, r), type: 'frame', release: 'none' });
  joints.sort((a, b) => a.y - b.y || a.x - b.x);
  return { joints, members };
}

// Trussed portal helper: one bay, columns of the storey height, a 3-panel truss of depth d_k at the top.
function trussedPortal(si) {
  const L = Number(si.bay) > 0 ? Number(si.bay) : 12, Hc = Number(si.storey) > 0 ? Number(si.storey) : 6, dk = Math.min(Number(si.knee) > 0 ? Number(si.knee) : 1.5, 0.6 * Hc), yk = Hc - dk;
  const J = (id, x, y, support) => ({ id, x, y, support: support || 'free', angle: '', hinge: false, FX: '', FY: '', M: '' });
  const joints = [J('A', 0, 0, 'fixed'), J('B', L, 0, 'fixed'), J('C', 0, yk), J('P', L / 3, yk), J('Q', (2 * L) / 3, yk), J('D', L, yk), J('E', 0, Hc), J('G', L / 3, Hc), J('H', (2 * L) / 3, Hc), J('F', L, Hc)];
  joints[6].FX = 40;
  const M = (i, j, type) => ({ id: '', i, j, type, release: 'none' });
  const members = [M('A', 'C', 'frame'), M('C', 'E', 'frame'), M('B', 'D', 'frame'), M('D', 'F', 'frame'), M('C', 'P', 'truss'), M('P', 'Q', 'truss'), M('Q', 'D', 'truss'), M('E', 'G', 'truss'), M('G', 'H', 'truss'), M('H', 'F', 'truss'), M('P', 'G', 'truss'), M('Q', 'H', 'truss'), M('E', 'P', 'truss'), M('G', 'Q', 'truss'), M('Q', 'F', 'truss')];
  return { joints, members };
}

function fields(mode) {
  const d = first(mode);
  const f = [
    { key: 'nBays', step: 'Structure', label: 'bays', symbol: 'n_b', quantity: 'count', default: 2, optional: true, min: 1 },
    { key: 'bay', step: 'Structure', label: 'bay width', symbol: 'b', quantity: 'length_m', default: 8, optional: true },
    { key: 'nStoreys', step: 'Structure', label: 'storeys', symbol: 'n_s', quantity: 'count', default: 2, optional: true, min: 1 },
    { key: 'storey', step: 'Structure', label: 'storey height', symbol: 'h', quantity: 'length_m', default: 4, optional: true },
    { key: 'makeFrame', type: 'action', step: 'Structure', label: 'Fill the tables with this building frame', hint: 'Fixed bases; joints lettered from the bottom storey up, left to right.', run: (si) => ((typeof window === 'undefined' || window.confirm('Replace the joint and member tables with a ' + (si.nBays || 2) + '-bay, ' + (si.nStoreys || 2) + '-storey frame?')) ? buildingFrame(si) : null) },
    jointsField('frame', 'Structure', ['id', 'x', 'y', 'support'], { loads: true, field: { default: d.joints } })
  ];
  const mf = membersField('frame', 'Structure', { field: { default: d.members } });
  mf.columns = mf.columns.filter((c) => ['id', 'i', 'j'].includes(c.key));
  if (mode === 'cantilever') mf.columns.push({ key: 'A', label: 'Column area A', quantity: 'area', optional: true, placeholder: 'equal', title: 'Relative column areas (blank: all equal)' });
  if (mode === 'portal') {
    f.splice(5, 0, { key: 'knee', step: 'Structure', label: 'trussed portal: depth of the truss (column top to knee)', symbol: 'd_k', quantity: 'length_m', default: 1.5, optional: true },
      { key: 'makeTrussed', type: 'action', step: 'Structure', label: 'Fill the tables with a trussed portal (one bay, 3 truss panels)', hint: 'Uses the bay width and the storey height above as the span and the column height; fixed bases; a Pratt-type truss between the knees and the column tops.',
        run: (si) => ((typeof window === 'undefined' || window.confirm('Replace the joint and member tables with a trussed portal?')) ? Object.assign(trussedPortal(si), { trussed: true }) : null) });
    f.splice(0, 0, { key: 'trussed', type: 'check', step: 'Setup', label: 'Trussed portal (knee braces): hinges at mid-height of the columns below the knees; the bracing and the truss above act as a truss', default: false });
    mf.columns.push({ key: 'type', label: 'Type', type: 'select', options: [{ value: 'frame', label: 'Frame member' }, { value: 'truss', label: 'Truss member (braces, truss)' }], title: 'Knee braces and the members of the truss above are truss members' });
  }
  f.push(mf);
  if (mode === 'vertical') {
    f.push(loadsField(false, 'Loads', { default: d.loads || [] }),
      { key: 'girdersText', type: 'text', step: 'Loads', label: 'Girders to analyse (optional)', default: d.girdersText || '', optional: true, wide: true, hint: 'Member labels separated by commas; blank: every horizontal member.' });
  } else f.push(jointsField('frame', 'Loads', ['id', 'FX', 'FY'], { loads: true, field: { label: 'Lateral joint loads', minRows: 2, hint: 'FX + right (the wind or earthquake loads at the floor levels).' } }));
  return f;
}
function toCalc(input) {
  const out = uiToCalc(input, false);
  out.method = input.mode;
  out.girders = String(input.girdersText || '').split(/[,;\s]+/).filter(Boolean);
  if (input.mode !== 'cantilever') out.members = (input.members || []).map((m) => Object.assign({}, m, { A: '' }));
  if (!(input.mode === 'portal' && input.trussed)) { out.members = (out.members || []).map((m) => Object.assign({}, m, { type: 'frame' })); out.trussed = false; }
  return out;
}

export default {
  id: 'theory/approximate', group: 'theory', title: 'Approximate analysis',
  methods: [],
  modes: [{ id: 'vertical', label: 'Vertical loads', icon: 'frame' }, { id: 'portal', label: 'Portal method', icon: 'frame' }, { id: 'cantilever', label: 'Cantilever method', icon: 'frame' }],
  steps: ['Setup', 'Structure', 'Loads', 'Results'],
  fields, presets,
  solve: (input, ctx) => calcSolve(toCalc(input), ctx),
  draw: (result, o) => drawShearMoment(result, o, state),
  drawOptions: [{ key: 'loads', label: 'Loads' }, { key: 'reactions', label: 'Reactions' }],
  setupExtra: () => h('div', null, signsCard('frame')),
  setupNote: 'Approximate analysis of building frames (Kassimali 12): girders under vertical loads with inflection points at 0.1 L, and the portal and cantilever methods for lateral loads, with hinges at the middle of every member; the portal method also takes a trussed portal (knee braces). The assumed hinges are drawn as small circles.',
  stepHelp: (step) => (step === 'Structure' ? 'A regular building frame: vertical columns and horizontal girders. The helper fills the tables.' : '')
};
