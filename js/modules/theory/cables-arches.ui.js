// Cables and arches (Structural Theory): module definition and drawings (hand-off THEORY 6.5).
import { solve as calcSolve } from './cables-arches.calc.js';
import presetsFile from '../../../presets/theory-cables-arches.js';
import { h } from '../../ui/dom.js';
import { canvas, line, circle, text, pline, poly } from '../../ui/drawing.js';
import { arrowEl, supportEl } from '../matrix/modelCanvas.js';
import { layout, placer } from './draw.js';
import { beamPanel } from './sdiagrams.js';
import { signsCard } from './stui.js';
import { fmt } from '../../core/format.js';

const blank = (x) => x === '' || x == null;
// presets: supports as [x, y] pairs -> separate fields
const presets = presetsFile.map((p) => {
  const i = JSON.parse(JSON.stringify(p.inputs));
  if (i.A) { i.xA = i.A[0]; i.yA = i.A[1]; i.xB = i.B[0]; i.yB = i.B[1]; delete i.A; delete i.B; }
  if (i.loads) { i.wArch = (i.loads.find((l) => l.type === 'uniform') || {}).w || ''; i.ptLoads = i.loads.filter((l) => l.type === 'point').map((l) => ({ x: l.x, P: l.P })); delete i.loads; }
  return Object.assign({}, p, { inputs: i });
});
const first = (mode) => (presets.find((p) => p.mode === mode) || { inputs: {} }).inputs;

function fields(mode) {
  const d = first(mode), f = [];
  if (mode !== 'arch') {
    f.push({ key: 'xA', step: 'Structure', label: 'support A, x', symbol: 'x_A', quantity: 'length_m', default: blank(d.xA) ? 0 : d.xA },
      { key: 'yA', step: 'Structure', label: 'support A, y', symbol: 'y_A', quantity: 'length_m', default: blank(d.yA) ? 0 : d.yA },
      { key: 'xB', step: 'Structure', label: 'support B, x', symbol: 'x_B', quantity: 'length_m', default: blank(d.xB) ? 10 : d.xB },
      { key: 'yB', step: 'Structure', label: 'support B, y', symbol: 'y_B', quantity: 'length_m', default: blank(d.yB) ? 0 : d.yB });
  }
  if (mode === 'cable-points') {
    f.push({ key: 'labelA', type: 'text', step: 'Structure', label: 'Label of support A', default: d.labelA || 'A' }, { key: 'labelB', type: 'text', step: 'Structure', label: 'Label of support B', default: d.labelB || 'B' },
      { key: 'points', type: 'list', step: 'Loads', label: 'Loads on the cable (give the elevation y of one of them: the known sag)', default: d.points || [], minRows: 1, lenient: true, scroll: true, indexLabel: 'Load',
        columns: [{ key: 'label', label: 'Label', type: 'text' }, { key: 'x', label: 'x', quantity: 'length_m' }, { key: 'P', label: 'P ↓', quantity: 'force' }, { key: 'y', label: 'y (known)', quantity: 'length_m', optional: true, placeholder: '' }],
        newRow: (rows) => ({ label: String.fromCharCode(66 + rows.length), x: 1, P: 10, y: '' }) });
  } else if (mode === 'cable-uniform') {
    f.push({ key: 'w', step: 'Loads', label: 'uniform load per horizontal length', symbol: 'w', quantity: 'lineload', default: blank(d.w) ? 10 : d.w },
      { key: 'ylow', step: 'Loads', label: 'elevation of the lowest point (or leave blank and give the sag)', symbol: 'y_low', quantity: 'length_m', default: blank(d.ylow) ? '' : d.ylow, optional: true },
      { key: 'sag', step: 'Loads', label: 'sag at midspan below the chord', symbol: 'f', quantity: 'length_m', default: blank(d.sag) ? '' : d.sag, optional: true });
  } else {
    f.push({ key: 'shape', type: 'select', step: 'Structure', label: 'Shape', default: d.shape || 'parabolic', options: [{ value: 'parabolic', label: 'Parabolic, y = 4fx(L − x)/L²' }, { value: 'circular', label: 'Circular' }], wide: true },
      { key: 'L', step: 'Structure', label: 'span (supports A and C at the same level)', symbol: 'L', quantity: 'length_m', default: blank(d.L) ? 20 : d.L },
      { key: 'rise', step: 'Structure', label: 'rise', symbol: 'f', quantity: 'length_m', default: blank(d.rise) ? 5 : d.rise },
      { key: 'xc', step: 'Structure', label: 'crown hinge B at x (blank: midspan)', symbol: 'x_B', quantity: 'length_m', default: '', optional: true },
      { key: 'wArch', step: 'Loads', label: 'uniform load per horizontal length (optional)', symbol: 'w', quantity: 'lineload', default: blank(d.wArch) ? '' : d.wArch, optional: true },
      { key: 'ptLoads', type: 'list', step: 'Loads', label: 'Point loads (optional)', default: d.ptLoads || [], minRows: 0, optional: true, lenient: true, scroll: true, indexLabel: 'Load', columns: [{ key: 'x', label: 'x', quantity: 'length_m' }, { key: 'P', label: 'P ↓', quantity: 'force' }], newRow: () => ({ x: 5, P: 50 }) },
      { key: 'sections', type: 'list', step: 'Loads', label: 'Sections (N, V, M reported)', default: d.sections || [], minRows: 0, optional: true, lenient: true, scroll: true, indexLabel: 'Section', columns: [{ key: 'label', label: 'Label', type: 'text' }, { key: 'x', label: 'x', quantity: 'length_m' }], newRow: (rows) => ({ label: String.fromCharCode(68 + rows.length), x: 5 }) });
  }
  return f;
}
function toCalc(input) {
  const out = Object.assign({}, input);
  if (input.mode !== 'arch') { out.A = [Number(input.xA), Number(input.yA)]; out.B = [Number(input.xB), Number(input.yB)]; }
  else out.loads = (blank(input.wArch) || !Number(input.wArch) ? [] : [{ type: 'uniform', w: Number(input.wArch) }]).concat((input.ptLoads || []).filter((l) => !blank(l.x) && !blank(l.P)).map((l) => ({ type: 'point', x: Number(l.x), P: Number(l.P) })));
  return out;
}

const fq = (o, x, q) => (o && o.fq ? o.fq(x, q, true) : fmt(x));
function draw(result, o) {
  const D = result.diagram || {};
  if (!D.solved) return canvas(640, 120, 'Cable or arch', o);
  // world points for the scale
  let pts = [];
  if (D.kind === 'points') pts = D.nodes.map((n) => [n.x, n.y]);
  else if (D.kind === 'uniform') pts = D.curve.concat([D.A, D.B]);
  else pts = D.curve;
  const L = layout({ joints: pts.map(([x, y]) => ({ x, y })), members: [] }, o, { bottom: 80, by: 80 });
  const svg = canvas(640, 430, 'Cable or arch', o);
  svg.classList.add('mxc', 'thc');
  const P = placer(); const put = (c, s, cls) => { const el = P.put(c, s, cls || 'mx-dtx', true); if (el) svg.add(el); };
  const { X, Y } = L;
  if (D.kind === 'points') {
    svg.add(text(10, 17, 'Cable, loads and tensions (to scale)', 'start', 'mx-ttl'));
    svg.add(pline(D.nodes.map((n) => [X(n.x), Y(n.y)]), 'mx-mem th-cable'));
    [D.nodes[0], D.nodes[D.nodes.length - 1]].forEach((n) => { svg.add(supportEl('pin', X(n.x), Y(n.y), 180)); put([[X(n.x), Y(n.y) - 12, 'middle']], n.label, 'th-jl'); });
    D.nodes.slice(1, -1).forEach((n) => { svg.add(circle(X(n.x), Y(n.y), 3, 'mx-jdot'), arrowEl(X(n.x), Y(n.y) + 8, X(n.x), Y(n.y) + 46, 'mx-pt')); put([[X(n.x) + 6, Y(n.y) + 44]], fq(o, n.P, 'force'), 'mx-ptx'); put([[X(n.x) - 8, Y(n.y) - 6, 'end'], [X(n.x) + 8, Y(n.y) - 6]], n.label + ' (y ' + fq(o, n.y, 'length_m') + ')', 'th-jl'); });
    D.segs.forEach((s, k) => { const a = D.nodes[k], b = D.nodes[k + 1]; put([[(X(a.x) + X(b.x)) / 2, (Y(a.y) + Y(b.y)) / 2 - 8, 'middle'], [(X(a.x) + X(b.x)) / 2, (Y(a.y) + Y(b.y)) / 2 + 16, 'middle']], 'T ' + fq(o, s.T, 'force')); });
    put([[10, 410]], 'H = ' + fq(o, D.H, 'force') + ' in every segment');
    return svg;
  }
  if (D.kind === 'uniform') {
    svg.add(text(10, 17, 'Cable under a uniform load per horizontal length (to scale)', 'start', 'mx-ttl'));
    svg.add(pline(D.curve.map(([x, y]) => [X(x), Y(y)]), 'mx-mem th-cable'));
    for (let n = 0; n <= 12; n++) { const x = D.A[0] + ((D.B[0] - D.A[0]) * n) / 12, yc = D.curve.reduce((a, p) => (Math.abs(p[0] - x) < Math.abs(a[0] - x) ? p : a))[1]; svg.add(arrowEl(X(x), Y(yc) - 30, X(x), Y(yc) - 4, 'mx-ds', 5)); }
    put([[X((D.A[0] + D.B[0]) / 2), 40, 'middle']], fq(o, D.w, 'lineload') + ' per horizontal length', 'mx-dstx');
    [['A', D.A, D.TA], ['B', D.B, D.TB]].forEach(([lab, p, T]) => { svg.add(supportEl('pin', X(p[0]), Y(p[1]), 180)); put([[X(p[0]) + (lab === 'A' ? -10 : 10), Y(p[1]) + 18, lab === 'A' ? 'end' : 'start']], lab + ': T = ' + fq(o, T, 'force'), 'mx-dtx'); });
    svg.add(circle(X(D.x0), Y(D.ylow), 4, 'mx-maxdot'));
    put([[X(D.x0), Y(D.ylow) + 18, 'middle']], 'lowest point x = ' + fq(o, D.x0, 'length_m') + ', T = H = ' + fq(o, D.H, 'force'));
    return svg;
  }
  // arch: the arch, hinges, loads, reactions, thrust line, then N and M along x
  svg.add(text(10, 17, 'Three-hinged arch (to scale); dashed: the thrust line', 'start', 'mx-ttl'));
  svg.add(pline(D.curve.map(([x, y]) => [X(x), Y(y)]), 'th-arch'));
  svg.add(pline(D.thrust.map(([x, y]) => [X(x), Y(y)]), 'th-mb'));
  [[0, 'A'], [D.L, 'C']].forEach(([x, lab]) => { svg.add(supportEl('pin', X(x), Y(0), 0)); put([[X(x), Y(0) - 12, 'middle']], lab, 'th-jl'); });
  const yc = D.curve.reduce((a, p) => (Math.abs(p[0] - D.xc) < Math.abs(a[0] - D.xc) ? p : a))[1];
  svg.add(circle(X(D.xc), Y(yc), 5.5, 'mx-hinge')); put([[X(D.xc), Y(yc) - 12, 'middle']], 'B', 'th-jl');
  if (D.w) { for (let n = 0; n <= 12; n++) { const x = (D.L * n) / 12, yy = D.curve.reduce((a, p) => (Math.abs(p[0] - x) < Math.abs(a[0] - x) ? p : a))[1]; svg.add(arrowEl(X(x), Y(yy) - 30, X(x), Y(yy) - 4, 'mx-ds', 5)); } put([[X(D.L / 2), Y(yc) - 40, 'middle']], fq(o, D.w, 'lineload'), 'mx-dstx'); }
  D.pts.forEach((p) => { const yy = D.curve.reduce((a, q) => (Math.abs(q[0] - p.x) < Math.abs(a[0] - p.x) ? q : a))[1]; svg.add(arrowEl(X(p.x), Y(yy) - 46, X(p.x), Y(yy) - 6, 'mx-pt')); put([[X(p.x) + 6, Y(yy) - 40]], fq(o, p.P, 'force'), 'mx-ptx'); });
  svg.add(arrowEl(X(0) - 60, Y(0) + 20, X(0) - 20, Y(0) + 20, 'mx-rx'), arrowEl(X(D.L) + 60, Y(0) + 20, X(D.L) + 20, Y(0) + 20, 'mx-rx'));
  svg.add(arrowEl(X(0), Y(0) + 70, X(0), Y(0) + 32, 'mx-rx'), arrowEl(X(D.L), Y(0) + 70, X(D.L), Y(0) + 32, 'mx-rx'));
  put([[X(0) - 62, Y(0) + 16, 'end']], 'H ' + fq(o, D.H, 'force'), 'mx-rxtx'); put([[X(D.L) + 62, Y(0) + 16]], 'H ' + fq(o, D.H, 'force'), 'mx-rxtx');
  put([[X(0) + 6, Y(0) + 66]], fq(o, D.Ay, 'force'), 'mx-rxtx'); put([[X(D.L) - 6, Y(0) + 66, 'end']], fq(o, D.Cy, 'force'), 'mx-rxtx');
  D.secs.forEach((s) => { svg.add(circle(X(s.x), Y(s.y), 3.5, 'mx-infl')); put([[X(s.x) + 6, Y(s.y) + 14]], s.label); });
  // N and M along the span (the arch's x scale)
  const Dl = { beam: true, joints: [{ x: 0, y: 0, support: 'free' }, { x: D.L, y: 0, support: 'free' }], members: [{ i: 0, j: 1, L: D.L }], mem: [{ st: D.st, kp: [...new Set([0, D.xc, D.L].concat(D.pts.map((p) => p.x), D.secs.map((q) => q.x)))].sort((a, b) => a - b), zeroV: [], infl: [] }] };
  const Lb = layout(Dl, o);
  const parts = [svg, beamPanel(Dl, o, Lb, 3, 'Bending moment M along the span (sagging +)'), beamPanel(Dl, o, Lb, 1, 'Normal force N along the span (tension +)', { areas: false })];
  const wrap = canvas(640, 10, 'Three-hinged arch', o);
  let y = 0;
  parts.forEach((p) => { const vb = p.getAttribute('viewBox').split(' ').map(Number); p.setAttribute('x', '0'); p.setAttribute('y', String(y)); p.setAttribute('width', String(vb[2])); p.setAttribute('height', String(vb[3])); p.setAttribute('class', 'mxc thc'); wrap.appendChild(p); y += vb[3]; });
  wrap.setAttribute('viewBox', '0 0 640 ' + y); wrap.classList.add('mxc', 'thc');
  void line; void poly;
  return wrap;
}

export default {
  id: 'theory/cables-arches', group: 'theory', title: 'Cables and arches',
  methods: [],
  modes: [{ id: 'cable-points', label: 'Cable, point loads', icon: 'beam' }, { id: 'cable-uniform', label: 'Cable, uniform load', icon: 'beam' }, { id: 'arch', label: 'Three-hinged arch', icon: 'beam' }],
  steps: ['Setup', 'Structure', 'Loads', 'Results'],
  fields, presets,
  solve: (input, ctx) => calcSolve(toCalc(input), ctx),
  draw,
  drawOptions: [],
  setupExtra: () => h('div', null, signsCard('frame')),
  setupNote: 'Cables under concentrated loads with one known sag, cables under a uniform load per horizontal length (parabolic), and three-hinged arches (Hibbeler 5; Kassimali 5). Loads are vertical and positive downward; y is up.',
  stepHelp: (step, mode) => (step === 'Loads' && mode === 'cable-points' ? 'Type the elevation y of the one point whose sag you know; the others follow.' : '')
};
