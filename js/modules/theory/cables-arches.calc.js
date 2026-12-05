// Cables and arches (Structural Theory, hand-off THEORY 6.5). Pure calculation.
// Hibbeler 5.2, 5.3 (cables), 5.4, 5.5 (three-hinged arches); Kassimali 5. Loads vertical, downward positive.
import { theoryVerdict } from './common.js';
import { S, u, recorder, check, verdictOf, blank, fail } from '../../core/steps.js';
import { cablePoints, cableUniform, arch } from './cables.js';

export function compute(input) { return run(input).vals; }
export function solve(input) { return run(input).result; }
const f4 = (x) => String(Number((Math.abs(x) < 1e-9 ? 0 : x).toPrecision(4))).replace(/^-/, '−');

export function run(input) {
  const mode = ['cable-points', 'cable-uniform', 'arch'].includes(input.mode) ? input.mode : 'arch';
  const vals = {}, out = blank(), rec = recorder();
  if (mode === 'cable-points') {
    const r = cablePoints(input);
    if (r.error) return { vals: { error: r.error }, result: fail([r.error], { kind: 'points' }) };
    vals.cab = { H: r.H, Tmax: r.Tmax, T: {}, y: {} };
    r.segs.forEach((s) => { vals.cab.T[s.a + s.b] = s.T; });
    r.nodes.forEach((n) => { vals.cab.y[n.label] = n.y; });
    const A = r.nodes[0], B = r.nodes[r.nodes.length - 1], k = r.known;
    rec.add('Horizontal component of the tension', ['ΣM about ' + B.label + ' for the whole cable gives the vertical reaction at ' + A.label + ' as a simple beam; ΣM about ' + k.label + ' for the part ' + A.label + '…' + k.label + ': H × (chord − y) = M_simple'],
      S`M at ${k.label} as a simple beam = ${u(r.Mk, 'moment')}; chord − y = ${u(r.dk, 'length_m')}`, S`H = ${u(r.H, 'force')}`, 'theory.st.cables');
    rec.add('Shape of the cable', ['y(x) = chord(x) − M(x)/H at every load point'], [], r.nodes.slice(1, -1).map((n) => 'y_' + n.label + ' = ' + f4(n.y) + ' m').join('; '), 'theory.st.cables');
    rec.add('Tension in each segment', ['T = H √(1 + slope²) (the horizontal component H is the same in every segment)'], [], r.segs.map((s) => 'T_' + s.a + s.b + ' = ' + f4(s.T) + ' kN (' + f4(Math.abs(s.angle)) + '°)').join('; '), 'theory.st.cables');
    out.results.push({ label: 'H', symbol: '', value: r.H, q: 'force' }, { label: 'Largest tension', symbol: 'T max', value: r.Tmax, q: 'force' });
    out.diagram = { kind: 'points', nodes: r.nodes, segs: r.segs, H: r.H, solved: true, tables: [{ title: 'Cable segments', head: ['Segment', 'Slope', 'Tension'], rows: r.segs.map((s) => ({ cells: [s.a + s.b, f4(s.slope), u(s.T, 'force')] })) }] };
  } else if (mode === 'cable-uniform') {
    const r = cableUniform(input);
    if (r.error) return { vals: { error: r.error }, result: fail([r.error], { kind: 'uniform' }) };
    vals.cab = { H: r.H, x0: r.x0, Tmax: r.Tmax, T: { A: r.TA, B: r.TB, low: r.Tlow }, length: r.length };
    rec.add('Shape of the cable', ['a uniform load per horizontal length gives a parabola: y = y_low + w (x − x₀)² / (2H), vertex at the lowest point'], [input.ylow !== '' && input.ylow != null ? 'both supports on the parabola: (x₀ − x_A)/(x_B − x₀) = √((y_A − y_low)/(y_B − y_low))' : 'sag f at midspan below the chord: H = wL²/(8f)'],
      S`x₀ = ${u(r.x0, 'length_m')}, H = ${u(r.H, 'force')}`, 'theory.st.cables');
    rec.add('Tensions', ['T = √(H² + (w × horizontal distance from the lowest point)²); the lowest point carries H only'], [], S`T_A = ${u(r.TA, 'force')}, T_B = ${u(r.TB, 'force')}, T_low = ${u(r.Tlow, 'force')}`, 'theory.st.cables');
    rec.add('Length of the cable', ['∫ √(1 + (dy/dx)²) dx between the supports'], [], S`${u(r.length, 'length_m')}`, 'theory.st.cables');
    out.results.push({ label: 'H (at the lowest point)', symbol: '', value: r.H, q: 'force' }, { label: 'Largest tension', symbol: 'T max', value: r.Tmax, q: 'force' }, { label: 'Lowest point at x', symbol: '', value: r.x0, q: 'length_m' });
    const xs = []; for (let n = 0; n <= 60; n++) xs.push(input.A[0] + ((input.B[0] - input.A[0]) * n) / 60);
    out.diagram = { kind: 'uniform', A: input.A.map(Number), B: input.B.map(Number), x0: r.x0, ylow: r.ylow, H: r.H, w: r.w, TA: r.TA, TB: r.TB, curve: xs.map((x) => [x, r.y(x)]), solved: true };
  } else {
    const r = arch(input);
    if (r.error) return { vals: { error: r.error }, result: fail([r.error], { kind: 'arch' }) };
    vals.R = { A: { Rx: r.H, Ry: r.Ay }, C: { Rx: -r.H, Ry: r.Cy } };
    vals.sec = {}; r.secs.forEach((s) => { vals.sec[s.label] = { N: s.N, V: s.V, M: s.M }; });
    rec.add('Vertical reactions', ['ΣM about each support for the whole arch (the arch acts as a simple beam for vertical loads)'], [], S`A_y = ${u(r.Ay, 'force')} ↑, C_y = ${u(r.Cy, 'force')} ↑`, 'theory.st.arches');
    rec.add('Horizontal thrust', ['ΣM about the crown hinge B for the part on its left: H × y_B = moment of the simple beam at B'], S`y_B = ${u(r.yc, 'length_m')}, M_simple = ${u(r.Mc, 'moment')}`, S`H = A_x = ${u(r.H, 'force')} →, C_x = ${u(r.H, 'force')} ←`, 'theory.st.arches');
    r.secs.forEach((s) => rec.add('Section ' + s.label + ' at x = ' + f4(s.x) + ' m', ['M = M_simple − H y ; N and V from H and the simple-beam shear resolved along and across the tangent'],
      S`y = ${u(s.y, 'length_m')}, tangent ${f4((Math.atan(r.dy(s.x)) * 180) / Math.PI)}°, simple-beam V = ${u(s.Vs, 'force')}`, S`N = ${u(s.N, 'force')}, V = ${u(s.V, 'force')}, M = ${u(s.M, 'moment')}`, 'theory.st.arches'));
    const uni = !r.pts.length && r.w > 0 && !r.circ;
    if (uni) out.notes.push('A parabolic three-hinged arch under a uniform load per horizontal length has M = 0 and V = 0 everywhere: the thrust line follows the arch (Hibbeler Ex. 5.4).');
    out.results.push({ label: 'A_y', symbol: '', value: r.Ay, q: 'force' }, { label: 'C_y', symbol: '', value: r.Cy, q: 'force' }, { label: 'H', symbol: '', value: r.H, q: 'force' });
    r.secs.forEach((s) => out.results.push({ label: s.label + ': M', symbol: '', value: s.M, q: 'moment' }));
    const xs = []; for (let n = 0; n <= 80; n++) xs.push((r.L * n) / 80);
    const st = xs.map((x) => r.at(x));
    out.diagram = { kind: 'arch', L: r.L, f: r.f, xc: r.xc, H: r.H, Ay: r.Ay, Cy: r.Cy, curve: st.map((p) => [p.x, p.y]), thrust: xs.map((x) => [x, r.thrust(x)]), st: st.map((p) => [p.x, p.N, p.V, p.M]), secs: r.secs, w: r.w, pts: r.pts, solved: true,
      tables: [{ title: 'Sections', head: ['Section', 'x', 'N', 'V', 'M'], rows: r.secs.map((s) => ({ cells: [s.label, u(s.x, 'length_m'), u(s.N, 'force'), u(s.V, 'force'), u(s.M, 'moment')] })), note: 'N tension +; V and M as for frames (sagging +).' }] };
    // check: the whole arch in equilibrium
    const tot = r.pts.reduce((a, p) => a + p.P, 0) + r.w * r.L, res = Math.abs(r.Ay + r.Cy - tot) / Math.max(1e-9, tot);
    out.checks.push(check('Equilibrium of the whole arch (ΣFy)', ['residual, relative', res, 'ratio'], ['allowed', 1e-6, 'ratio'], res / 1e-6, 'theory.st.equilibrium'));
  }
  if (mode !== 'arch') {
    const T = vals.cab;
    out.checks.push(check('Cable in tension everywhere', ['largest tension', T.Tmax, 'force'], ['H > 0', T.H, 'force'], T.H > 0 ? 0 : 2, 'theory.st.cables'));
  }
  out.verdict = theoryVerdict(out.checks);
  out.steps = rec.steps;
  out.diagram.chips = [[mode === 'arch' ? 'Three-hinged arch' : 'Cable']];
  return { vals, result: out };
}
