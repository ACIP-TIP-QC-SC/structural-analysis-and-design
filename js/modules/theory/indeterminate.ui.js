// Indeterminate structures (Structural Theory): module definition and drawings (hand-off THEORY 6.9, 7.3).
// Inputs in the site's units (E in GPa, I in 10⁶ mm⁴, A in mm², settlements and δ_fab in mm); the calc works in
// kN and m. Forces under loads need only the ratios of EI; settlements, temperature and fabrication need E and I.
import { solve as calcSolve, METHODS } from './indeterminate.calc.js';
import presetsFile from '../../../presets/theory-indeterminate.js';
import { h } from '../../ui/dom.js';
import { canvas, text, g } from '../../ui/drawing.js';
import { jointsField, membersField, signsCard } from './stui.js';
import { loadsField, presetToUI, uiToCalc } from './loadrows.js';
import { drawShearMoment } from './sdiagrams.js';
import { structureSvg } from './draw.js';

const blank = (x) => x === '' || x == null;
const scale = (x, f) => (blank(x) ? '' : Number(x) * f);
const PROPS = [['E', 1e-6], ['I', 1e6], ['A', 1e6]];
const state = { mside: 'compression' };
function toUI(p) {
  const beam = p.mode === 'beam';
  const q = presetToUI(p, beam), i = q.inputs;
  PROPS.forEach(([k, f]) => { i[k] = blank(i[k]) ? '' : scale(i[k], f); });   // a blank stays blank (never the tab's default)
  if (blank(i.alpha)) i.alpha = '';
  (i.members || []).forEach((m) => { PROPS.forEach(([k, f]) => { if (!blank(m[k])) m[k] = scale(m[k], f); }); if (!blank(m.dL)) m.dL = scale(m.dL, 1000); });
  (i.joints || []).forEach((j) => { ['dx', 'dy'].forEach((k) => { if (!blank(j[k])) j[k] = scale(j[k], 1000); }); if (j.hinge == null) j.hinge = false; });
  i.modified = !!i.modified; i.redundants = i.redundants || '';
  return q;
}
function toCalc(input) {
  const beam = input.mode === 'beam';
  const out = uiToCalc(input, beam);
  PROPS.forEach(([k, f]) => { out[k] = scale(input[k], 1 / f); });
  out.members = (input.members || []).map((m) => { const r = Object.assign({}, m); PROPS.forEach(([k, f]) => { r[k] = scale(m[k], 1 / f); }); r.dL = scale(m.dL, 1e-3); return r; });
  out.joints = (input.joints || []).map((j) => { const r = Object.assign({}, j); ['dx', 'dy'].forEach((k) => { r[k] = scale(j[k], 1e-3); }); return r; });
  if (beam && !(input.members || []).length) delete out.members;
  return out;
}
const presets = presetsFile.map(toUI);
const first = (mode) => (presets.find((p) => p.mode === mode) || { inputs: {} }).inputs;

function fields(mode, method, vals) {
  const beam = mode === 'beam', truss = mode === 'truss', d = first(mode);
  const meth = (vals && vals.method) || d.method || METHODS[mode][0][0];
  const f = [
    { key: 'method', type: 'select', step: 'Setup', label: 'Method', default: d.method || METHODS[mode][0][0], options: METHODS[mode].map(([value, label]) => ({ value, label })), wide: true, hint: 'The method changes the worked solution only; every method gives the same answers.' },
    { key: 'E', step: 'Setup', label: 'modulus of elasticity (blank: 1, enough for loads alone)', symbol: 'E', quantity: 'modulus', default: blank(d.E) ? '' : d.E, optional: true }
  ];
  if (!truss) f.push({ key: 'I', step: 'Setup', label: 'moment of inertia (blank: 1)', symbol: 'I', quantity: 'inertia6', default: blank(d.I) ? '' : d.I, optional: true });
  if (!beam) f.push({ key: 'A', step: 'Setup', label: truss ? 'area (blank: 1)' : 'area (frames: axial stiffness is taken very large unless given per member)', symbol: 'A', quantity: 'area', default: blank(d.A) ? '' : d.A, optional: true });
  if (truss) f.push({ key: 'alpha', step: 'Setup', label: 'coefficient of thermal expansion (temperature changes)', symbol: 'α', quantity: 'alpha', default: blank(d.alpha) ? '' : d.alpha, optional: true });
  if (meth === 'force') f.push({ key: 'redundants', type: 'text', step: 'Setup', label: 'Redundants (optional)', default: d.redundants || '', optional: true, wide: true, hint: 'For example B_y, D_x, M_A or F_BC (a truss member). Blank: interior support reactions of beams, the horizontal reaction at the right support of frames, then others, keeping the primary structure stable.' });
  if (meth === 'moment-distribution') f.push({ key: 'modified', type: 'check', step: 'Setup', label: 'Modified stiffness (3EI/L) for a member whose far end is a hinge, an end pin or a roller', default: !!d.modified });
  f.push(jointsField(mode, 'Structure', ['id', 'x', 'y', 'support', 'angle', 'hinge', 'dx', 'dy', 'rot'], { loads: true, settle: true, field: { default: d.joints, hint: 'Support settlements (mm, + up or right) and rotations (rad) go with the supports that hold them.' } }));
  const mf = membersField(beam ? 'frame' : mode, 'Structure', { field: { default: d.members || [], minRows: beam ? 0 : 1, optional: beam, label: beam ? 'Members (optional: only to give a span its own E or I)' : 'Members' } });
  if (beam) mf.columns = mf.columns.filter((c) => ['id', 'i', 'j'].includes(c.key));
  mf.columns.push({ key: 'E', label: 'E', quantity: 'modulus', optional: true, placeholder: '' });
  if (!truss) mf.columns.push({ key: 'I', label: 'I', quantity: 'inertia6', optional: true, placeholder: '' });
  if (!beam) mf.columns.push({ key: 'A', label: 'A', quantity: 'area', optional: true, placeholder: '' });
  if (truss) mf.columns.push({ key: 'dT', label: 'ΔT', quantity: 'tempdiff', optional: true, placeholder: '0' }, { key: 'dL', label: 'δ_fab', quantity: 'disp', optional: true, placeholder: '0' });
  f.push(mf);
  f.push(jointsField(mode, 'Loads', ['id', 'FX', 'FY'].concat(truss ? [] : ['M']), { loads: true, field: { label: 'Joint loads', minRows: 2, hint: 'FX + right, FY + up, M + counterclockwise. Blank means 0.' } }));
  if (!truss) f.push(loadsField(beam, 'Loads', { default: d.loads || [] }));
  return f;
}

// The moment-distribution table as a step player (7.3): ⏮ ◀ ▶ ⏯ ⏭; each step highlights the row being written and
// shows the end moments summed so far.
function mdPlayer(T, o) {
  const run = T.runs[0], keys = T.keys, rows = run.rows, cw = Math.max(54, Math.min(78, 520 / keys.length)), W = 110 + cw * keys.length, rh = 18;
  const Hh = 64 + rh * (rows.length + 2) + 30;
  const svg = canvas(Math.max(640, W + 20), Hh, 'Moment distribution, step by step', o);
  svg.classList.add('mxc', 'thc');
  svg.add(text(10, 17, 'Moment distribution, step by step (' + run.title.toLowerCase() + '); counterclockwise +', 'start', 'mx-ttl'));
  const x0 = 10, y0 = 40, fmtv = (x) => (x == null || Math.abs(x) < 1e-9 ? '' : String(Number(x.toPrecision(4))));
  svg.add(text(x0, y0, 'Row', 'start', 'mx-dtx th-small'));
  keys.forEach((k, i) => svg.add(text(x0 + 110 + cw * i + cw / 2, y0, k, 'middle', 'mx-dtx th-small')));
  svg.add(text(x0, y0 + rh, 'DF', 'start', 'mx-dtx'));
  T.DF.forEach((x, i) => svg.add(text(x0 + 110 + cw * i + cw / 2, y0 + rh, fmtv(x), 'middle', 'mx-dtx')));
  const cells = [], hi = g('th-mdhi');
  svg.add(hi);
  rows.forEach((r, n) => {
    const y = y0 + rh * (n + 2);
    const lab = text(x0, y, r.label, 'start', 'mx-dtx'), vals = r.vals.map((x, i) => text(x0 + 110 + cw * i + cw / 2, y, fmtv(x), 'middle', 'mx-dtx'));
    svg.add(lab); vals.forEach((t) => svg.add(t));
    cells.push([lab].concat(vals));
  });
  const sumY = y0 + rh * (rows.length + 2) + 8;
  svg.add(text(x0, sumY, 'Sum so far', 'start', 'mx-dtx'));
  const sums = keys.map((k, i) => { const t = text(x0 + 110 + cw * i + cw / 2, sumY, '', 'middle', 'mx-dtx'); svg.add(t); return t; });
  let k = rows.length - 1, timer = null;
  const show = () => {
    cells.forEach((row, n) => row.forEach((t) => t.setAttribute('opacity', n <= k ? '1' : '0.15')));
    while (hi.firstChild) hi.removeChild(hi.firstChild);
    if (typeof document !== 'undefined') {
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      r.setAttribute('x', String(x0 - 4)); r.setAttribute('y', String(y0 + rh * (k + 2) - 13)); r.setAttribute('width', String(110 + cw * keys.length + 8)); r.setAttribute('height', '17'); r.setAttribute('class', 'th-mdrow');
      hi.appendChild(r);
    }
    keys.forEach((key, i) => { let s = 0; for (let n = 0; n <= Math.min(k, rows.length - 1); n++) if (rows[n].label !== 'Final') s += rows[n].vals[i] || 0; sums[i].textContent = fmtv(rows[k].label === 'Final' ? rows[k].vals[i] : s); });
  };
  if (typeof document !== 'undefined') {
    const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
    const btn = (n, label, title, act) => {
      const b = g('th-pbtn'); b.setAttribute('role', 'button'); b.setAttribute('tabindex', '0'); b.setAttribute('aria-label', title);
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); r.setAttribute('x', String(10 + n * 34)); r.setAttribute('y', String(Hh - 24)); r.setAttribute('width', '30'); r.setAttribute('height', '18'); r.setAttribute('rx', '3');
      b.appendChild(r); b.appendChild(text(10 + n * 34 + 15, Hh - 11, label, 'middle', 'th-pbt'));
      const go = (e) => { if (e) e.preventDefault(); act(); };
      b.addEventListener('click', go); b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') go(e); });
      svg.add(b);
    };
    btn(0, '⏮', 'First row', () => { stop(); k = 0; show(); });
    btn(1, '◀', 'Previous row', () => { stop(); k = Math.max(0, k - 1); show(); });
    btn(2, '⏯', 'Play the distribution', () => { if (timer) return stop(); if (k >= rows.length - 1) k = 0; timer = setInterval(() => { if (!svg.isConnected) return stop(); if (k >= rows.length - 1) return stop(); k++; show(); }, 600); });
    btn(3, '▶', 'Next row', () => { stop(); k = Math.min(rows.length - 1, k + 1); show(); });
    btn(4, '⏭', 'Final moments', () => { stop(); k = rows.length - 1; show(); });
  }
  show();
  return svg;
}

function draw(result, o) {
  const D = result.diagram || {};
  if (D.truss || !D.mem) {
    const big = D.N ? Math.max(1e-12, ...D.N.map(Math.abs)) : 1;
    return structureSvg(D, o, { title: 'Truss, loads and reactions; member forces (T tension, C compression)', reactions: D.solved ? D.reac : null,
      memberClass: (m, k) => (D.N ? 'mx-mem' + (Math.abs(D.N[k]) <= 1e-9 * big ? ' mx-zero' : D.N[k] > 0 ? ' mx-ten' : ' mx-com') : 'mx-mem'),
      memberLabel: (m, k) => (D.N ? m.id + ' ' + (Math.abs(D.N[k]) <= 1e-9 * big ? '0' : o.fq(Math.abs(D.N[k]), 'force', false) + (D.N[k] > 0 ? ' T' : ' C')) : m.id) });
  }
  const main = drawShearMoment(result, o, state);
  if (!D.md || !D.md.runs || !D.md.runs.length) return main;
  // stack the step player under the diagrams
  const pl = mdPlayer(D.md, o), vb = main.getAttribute('viewBox').split(' ').map(Number), pv = pl.getAttribute('viewBox').split(' ').map(Number);
  const wrap = canvas(Math.max(vb[2], pv[2]), vb[3] + pv[3], 'Indeterminate structure', o);
  [main, pl].forEach((p, n) => { const v = p.getAttribute('viewBox').split(' ').map(Number); p.setAttribute('x', '0'); p.setAttribute('y', String(n ? vb[3] : 0)); p.setAttribute('width', String(v[2])); p.setAttribute('height', String(v[3])); wrap.appendChild(p); });
  wrap.setAttribute('viewBox', '0 0 ' + Math.max(vb[2], pv[2]) + ' ' + (vb[3] + pv[3]));
  wrap.classList.add('mxc', 'thc');
  return wrap;
}

export default {
  id: 'theory/indeterminate', group: 'theory', title: 'Indeterminate structures',
  methods: [],
  modes: [{ id: 'beam', label: 'Beam', icon: 'beam' }, { id: 'frame', label: 'Frame', icon: 'frame' }, { id: 'truss', label: 'Truss', icon: 'truss' }],
  steps: ['Setup', 'Structure', 'Loads', 'Results'],
  fields, presets,
  solve: (input, ctx) => calcSolve(toCalc(input), ctx),
  draw,
  drawOptions: [{ key: 'loads', label: 'Loads' }, { key: 'reactions', label: 'Reactions' }],
  setupExtra: () => h('div', null, signsCard('frame'),
    h('p', { class: 'muted small', style: 'margin:8px 0 0' }, 'End moments M_nf (slope-deflection, moment distribution): counterclockwise on the member positive. Support moments of the three-moment equation: sagging positive.')),
  setupNote: 'Indeterminate beams, frames and trusses by the force method (Kassimali 13), the three-moment equation (App. D), slope-deflection (15) or moment distribution (16), including support settlements; each method is checked by the stiffness method.',
  stepHelp: (step, mode) => (step === 'Structure' ? (mode === 'truss' ? 'ΔT and δ_fab per member for temperature changes and fabrication errors.' : 'Settlements: type them on the supports (mm, a settlement downward is negative).') : '')
};
