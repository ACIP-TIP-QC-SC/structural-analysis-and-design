// Trusses (Structural Theory): module definition, shapes helper and drawing (hand-off THEORY 6.4).
import { solve as calcSolve } from './truss.calc.js';
import presetsFile from '../../../presets/theory-truss.js';
import { h } from '../../ui/dom.js';
import { line, g } from '../../ui/drawing.js';
import { jointsField, membersField, signsCard } from './stui.js';
import { structureSvg } from './draw.js';
import { SHAPES, trussShape } from './trussShapes.js';

// Presets: TR-4 and TR-5 carry their cut; they belong to the Method of sections tab.
const presets = presetsFile.map((p) => {
  const cut = (p.inputs.sections || []).find((s) => s.cut);
  const inputs = Object.assign({}, p.inputs, { cut: cut ? cut.cut.join(', ') : '', keep: cut && cut.keep ? cut.keep : '' });
  delete inputs.sections;
  return Object.assign({}, p, { mode: cut ? 'sections' : 'truss', inputs });
});
const first = (mode) => (presets.find((p) => p.mode === mode) || presets[0]).inputs;

function fields(mode) {
  const d = first(mode);
  const f = [
    { key: 'shape', type: 'select', step: 'Structure', label: 'Standard shape (quick input)', default: 'pratt', options: SHAPES, wide: true },
    { key: 'nPanels', step: 'Structure', label: 'number of panels', symbol: 'n', quantity: 'count', default: 4, optional: true, min: 2 },
    { key: 'panel', step: 'Structure', label: 'panel length', symbol: 'p', quantity: 'length_m', default: 4, optional: true },
    { key: 'height', step: 'Structure', label: 'height (roof trusses: rise)', symbol: 'h', quantity: 'length_m', default: 3, optional: true },
    { key: 'makeShape', type: 'action', step: 'Structure', label: 'Fill the joint and member tables with this shape',
      hint: 'Replaces the tables: joints lettered left to right, bottom chord first; a pin at the left end and a roller at the right end.',
      run: (si) => ((typeof window === 'undefined' || window.confirm('Replace the joint and member tables with a ' + (SHAPES.find((x) => x.value === si.shape) || SHAPES[0]).label + ' truss?')) ? trussShape(si.shape, { n: si.nPanels, panel: si.panel, height: si.height }) : null) },
    jointsField('truss', 'Structure', ['id', 'x', 'y', 'support', 'angle'], { loads: true, field: { default: d.joints } }),
    membersField('truss', 'Structure', { field: { default: d.members } }),
    jointsField('truss', 'Loads', ['id', 'FX', 'FY'], { loads: true, field: { label: 'Joint loads', hint: 'FX + right, FY + up. Blank means 0. A truss takes joint loads only.' } })
  ];
  if (mode === 'sections') f.push(
    { key: 'cut', type: 'text', step: 'Section', label: 'Members the section cuts', default: d.cut || '', wide: true, hint: 'Two or three member labels, separated by commas (four in a K truss when two can be found from a moment).' },
    { key: 'keep', type: 'text', step: 'Section', label: 'A joint on the side to keep (optional)', default: d.keep || '', optional: true, hint: 'Blank: the side without supports, else the smaller side.' });
  return f;
}

function toCalc(input) {
  const out = Object.assign({}, input, { mode: input.mode });
  if (input.mode === 'sections') {
    const cut = String(input.cut || '').split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    out.sections = cut.length ? [{ cut, keep: input.keep || null }] : [];
  } else out.sections = [];
  return out;
}

function draw(result, o) {
  const D = result.diagram || {};
  const solved = !!(D.solved && D.N);
  const big = solved ? Math.max(1e-12, ...D.N.map(Math.abs)) : 1;
  const zero = new Set(D.zero || []), cutSet = new Set(D.cut ? D.cut.members : []);
  const svg = structureSvg(D, o, {
    title: 'Truss, loads and reactions (members to scale, arrows not)' + (D.cut ? '; dashed: the section' : ''),
    reactions: solved ? D.reac : null,
    memberClass: (m, k) => {
      if (!solved) return 'mx-mem';
      const N = D.N[k], st = Math.abs(N) <= 1e-9 * big ? 'zero' : N > 0 ? 'ten' : 'com';
      return 'mx-mem' + (st === 'ten' ? ' mx-ten' : st === 'com' ? ' mx-com' : ' mx-zero') + (zero.has(m.id) ? ' th-zf' : '') + (D.cut && !cutSet.has(m.id) && !D.cut.keep.includes(D.joints[m.i].id) ? ' th-off' : '');
    },
    memberLabel: (m, k) => (solved && (!D.cut || cutSet.has(m.id)) ? m.id + ' ' + (Math.abs(D.N[k]) <= 1e-9 * big ? '0' : o.fq(Math.abs(D.N[k]), 'force', false) + ' ' + (D.N[k] > 0 ? 'T' : 'C')) : m.id),
    extra: (s, ctx) => {
      if (!D.cut) return;
      // the section line: through the midpoints of the cut members, extended a little
      const pts = D.members.filter((m) => cutSet.has(m.id)).map((m) => { const a = D.joints[m.i], b = D.joints[m.j]; return [ctx.X((a.x + b.x) / 2), ctx.Y((a.y + b.y) / 2)]; }).sort((p, q) => p[1] - q[1]);
      if (pts.length < 2) return;
      const p0 = pts[0], p1 = pts[pts.length - 1], dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) || 1;
      s.add(line(p0[0] - (dx / L) * 30, p0[1] - (dy / L) * 30, p1[0] + (dx / L) * 30, p1[1] + (dy / L) * 30, 'mx-cut'));
      for (let t = -30; t <= L + 30; t += 8) ctx.P.block([p0[0] + (dx / L) * t - 4, p0[1] + (dy / L) * t - 4, 8, 8]);
      const e0 = [p0[0] - (dx / L) * 34, p0[1] - (dy / L) * 34], e1 = [p1[0] + (dx / L) * 34, p1[1] + (dy / L) * 34];
      const el = ctx.P.put([[e0[0] + 6, e0[1] - 4], [e0[0] - 6, e0[1] - 4, 'end'], [e1[0] + 6, e1[1] + 12], [e1[0] - 6, e1[1] + 12, 'end']], 'section', 'mx-dtx', true);
      if (el) s.add(el);
    }
  });
  return svg;
}

export default {
  id: 'theory/truss', group: 'theory', title: 'Trusses',
  methods: [],
  modes: [{ id: 'truss', label: 'Method of joints', icon: 'truss' }, { id: 'sections', label: 'Method of sections', icon: 'truss' }],
  steps: (mode) => (mode === 'sections' ? ['Setup', 'Structure', 'Loads', 'Section', 'Results'] : ['Setup', 'Structure', 'Loads', 'Results']),
  fields, presets,
  solve: (input, ctx) => calcSolve(toCalc(input), ctx),
  draw,
  drawOptions: [{ key: 'loads', label: 'Loads' }, { key: 'reactions', label: 'Reactions' }],
  setupExtra: () => h('div', null, signsCard('truss')),
  setupNote: 'Method of joints with the zero-force members found first (Kassimali 4.5) or the method of sections (Kassimali 4.6). Tension positive; the numbers are checked by the stiffness method of Matrix Analysis.',
  stepHelp: (step) => (step === 'Structure' ? 'A standard shape fills the tables; edit them afterwards. Supports: Pin, Roller (vertical or horizontal reaction), Inclined roller.' : step === 'Section' ? 'Cut the truss in two through the members whose forces you want.' : '')
};
export { g };
