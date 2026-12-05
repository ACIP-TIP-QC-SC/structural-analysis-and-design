// Approximate analysis of building frames (Structural Theory, hand-off THEORY 6.8, 4.12). Pure calculation.
// Kassimali 12.2 (vertical loads), 12.3 (portal method), 12.4 (cantilever method); Hibbeler 7.
import { theoryVerdict } from './common.js';
import { S, u, recorder, check, verdictOf, blank, fail } from '../../core/steps.js';
import { buildModel } from './model.js';
import { structureDiagram } from './determinacy.calc.js';
import { loadDrawItems } from './draw.js';
import { approximate, originalEnds } from './approx.js';
import { internal, keyPoints, extremes, inflections } from './sections.js';
import { stations } from './shear-moment.calc.js';

export function compute(input) { return run(input).vals; }
export function solve(input) { return run(input).result; }
const f4 = (x) => String(Number((Math.abs(x) < 1e-9 ? 0 : x).toPrecision(4))).replace(/^-/, '−');

export function run(input) {
  const method = ['vertical', 'portal', 'cantilever'].includes(input.method) ? input.method : input.mode === 'portal' || input.mode === 'cantilever' || input.mode === 'vertical' ? input.mode : 'portal';
  const inp = Object.assign({}, input, { mode: 'frame' });
  const md0 = buildModel(inp), vals = {};
  const dia0 = () => Object.assign(structureDiagram(md0), { loadDraw: md0.errors.length ? [] : loadDrawItems(md0) });
  if (md0.errors.length) return { vals: { error: md0.errors[0] }, result: fail(md0.errors, dia0()) };
  if (md0.members.some((m) => m.type !== 'truss' && Math.abs(m.c) > 1e-9 && Math.abs(m.s) > 1e-9)) return { vals: { error: 'not a building frame' }, result: fail(['Approximate analysis is for building frames: vertical columns and horizontal girders (sloping members only as truss members of a trussed portal).'], dia0()) };
  const res = approximate(inp, method);
  if (res.error) return { vals: { error: res.error }, result: fail([res.error], dia0()) };
  const out = blank(), rec = recorder();
  out.warnings.push(...md0.warnings);
  vals.end = {}; vals.mem = {}; vals.R = {};
  const mem = [];
  if (method === 'vertical') {
    rec.add('Assumptions', ['each girder has inflection points at 0.1 L from its ends: the middle 0.8 L is a simple beam carried by two cantilevers'], [Object.keys(res.girders).join(', ')], [], 'theory.st.approximate');
    Object.entries(res.girders).forEach(([id, gr]) => {
      const e = originalEnds(res, gr.md, gr.r, { [id]: gr.parts }, id);
      vals.end[id] = e;
      const mx = Math.max(...gr.md.members.map((m, k) => extremes(m, gr.r.ends[k]).Mmax));
      vals.mem[id] = { Mmax: mx };
      const m = md0.members[md0.mid.get(id)], Lm = 0.8 * m.L;
      rec.add('Girder ' + id, ['simple beam of 0.8L = ' + f4(Lm) + ' m between the inflection points; cantilevers of 0.1L = ' + f4(0.1 * m.L) + ' m'],
        S`end shears ${u(e.Vi, 'force')} and ${u(e.Vj, 'force')}; end moments ${u(e.Mi, 'moment')} and ${u(e.Mj, 'moment')}`, S`M_max = ${u(mx, 'moment')} (midspan of the simple part)`, 'theory.st.approximate');
      out.results.push({ label: id + ': end moment', symbol: '', value: e.Mi, q: 'moment' }, { label: id + ': largest positive moment', symbol: '', value: mx, q: 'moment' });
    });
    // drawing: the frame with the girders' diagrams (columns carry nothing in this method's picture)
    md0.members.forEach((m, k) => {
      const gr = res.girders[m.id];
      if (!gr) { mem.push({ id: m.id, L: m.L, kp: [0, m.L], st: [[0, 0, 0, 0], [m.L, 0, 0, 0]], ex: { zeroV: [] }, infl: [], zeroV: [] }); return; }
      const st = []; let x0 = 0;
      gr.md.members.forEach((pm, q) => { const d = { mm: pm, q: gr.r.ends[q], kp: keyPoints(pm), ex: extremes(pm, gr.r.ends[q]) }; stations(d).forEach((r) => st.push([r[0] + x0, r[1], r[2], r[3]])); x0 += pm.L; });
      mem.push({ id: m.id, L: m.L, kp: [0, 0.1 * m.L, 0.9 * m.L, m.L], st, ex: { zeroV: [] }, infl: [0.1 * m.L, 0.9 * m.L], zeroV: [0.5 * m.L] });
    });
  } else {
    const { md, r, parts, storeys } = res;
    rec.add('Assumptions', [method === 'portal' ? 'hinges at the middle of every column and girder; in each storey the interior columns take twice the shear of the exterior columns'
      : 'hinges at the middle of every column and girder; in each storey the column axial forces are in proportion to their distance from the centroid of the column areas'], [res.words.join('; ')], [], 'theory.st.approximate');
    // storey shears by sections through the hinges of each storey
    storeys.forEach((s) => {
      const above = md0.joints.filter((j) => j.y > s.y0 + 1e-9).reduce((a, j) => a + (j.FX || 0), 0);
      const shears = s.cols.map(({ m }) => { const e = originalEnds(res, md, r, parts, m.id); return { id: m.id, V: md0.joints[m.i].y < md0.joints[m.j].y ? e.Vi : -e.Vi, N: e.Ni }; });
      rec.add('Storey ' + f4(s.y0) + ' to ' + f4(s.y1) + ' m', [method === 'portal' ? 'ΣFx of the part above a section through the column hinges: storey shear = Σ lateral loads above; exterior V, interior 2V' : 'ΣM about the centroid of the column areas of the part above the section: axial forces in proportion to the distance; then the column shears from the girders'],
        S`storey shear ${u(Math.abs(above), 'force')}`, shears.map((c) => c.id + ': V = ' + f4(c.V) + ' kN, N = ' + f4(c.N) + ' kN').join('; '), 'theory.st.approximate');
    });
    rec.add('Column moments, then girders joint by joint', ['column end moment = column shear × half the storey height; girder moments and shears from the moment and force equilibrium of each joint, left to right; axial forces from the joints'], [], [], 'theory.st.approximate');
    md0.members.forEach((m) => { vals.end[m.id] = originalEnds(res, md, r, parts, m.id); });
    Object.entries(r.reac).forEach(([id, x]) => { vals.R[id] = { Rx: x.Rx || 0, Ry: x.Ry || 0, M: x.M || 0 }; });
    out.checks.push(check('The method\'s assumptions are consistent with equilibrium', ['largest residual of the equations, relative', r.residual, 'ratio'], ['allowed', 1e-8, 'ratio'], r.residual / 1e-8, 'theory.st.approximate'));
    md0.members.forEach((m) => {
      const ps = parts[m.id], st = [], kp = [0]; let x0 = 0;
      ps.forEach((p) => { const k = md.mid.get(p.id), pm = md.members[k]; const d = { mm: pm, q: r.ends[k], kp: keyPoints(pm), ex: extremes(pm, r.ends[k]) }; stations(d).forEach((q) => st.push([q[0] + x0, q[1], q[2], q[3]])); x0 += pm.L; kp.push(x0); });
      mem.push({ id: m.id, L: m.L, kp, st, ex: { zeroV: [] }, infl: [m.L / 2], zeroV: [] });
      const e = vals.end[m.id];
      vals.mem[m.id] = { Mmax: Math.max(e.Mi, e.Mj), Mmin: Math.min(e.Mi, e.Mj) };
    });
    Object.entries(vals.R).forEach(([id, x]) => { out.results.push({ label: id + ': Rx', symbol: '', value: x.Rx, q: 'force' }, { label: id + ': Ry', symbol: '', value: x.Ry, q: 'force' }, { label: id + ': M', symbol: '', value: x.M, q: 'moment' }); });
  }
  out.verdict = theoryVerdict(out.checks);
  out.steps = rec.steps;
  const rows = Object.entries(vals.end).map(([id, e]) => ({ cells: [id, u(e.Ni, 'force'), u(e.Vi, 'force'), u(e.Mi, 'moment'), u(e.Nj, 'force'), u(e.Vj, 'force'), u(e.Mj, 'moment')] }));
  const reac = {}; Object.entries(vals.R).forEach(([id, x]) => { reac[id] = Object.assign({}, x); });
  out.diagram = Object.assign(dia0(), {
    solved: true, reac: method === 'vertical' ? null : reac, mem, method, hingeMarks: method === 'vertical' ? Object.keys(res.girders).flatMap((id) => { const m = md0.members[md0.mid.get(id)], A = md0.joints[m.i], B = md0.joints[m.j]; return [0.1, 0.9].map((t) => [A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t]); }) : res.md.joints.filter((j) => j.hinge).map((j) => [j.x, j.y]),
    tables: [{ title: 'Member end forces', head: ['Member', 'N at i', 'V at i', 'M at i', 'N at j', 'V at j', 'M at j'], rows, note: 'N tension +; V and M with the beam convention (sagging +) of each member from its end i.' }],
    chips: [[method === 'vertical' ? 'Vertical loads' : method === 'portal' ? 'Portal method' : 'Cantilever method'], ['approximate']]
  });
  return { vals, result: out };
}
export { internal, inflections };
