// Influence lines and moving loads (Structural Theory, hand-off THEORY 6.7). Pure calculation.
// Kassimali 8.1 to 8.5 (influence lines for beams, floor systems and trusses by equilibrium; Müller-Breslau),
// 9.1 to 9.5 (largest response to a concentrated load, a uniform live load and a series of wheel loads;
// absolute maximum of a simple beam). Hibbeler 6.1 to 6.9.
import { S, v, u, recorder, check, verdictOf, blank, fail } from '../../core/steps.js';
import { buildModel } from './model.js';
import { determinacy } from './statics.js';
import { structureDiagram } from './determinacy.calc.js';
import { INDETERMINATE, theoryVerdict, structureLinks } from './common.js';
import { influenceLines, ordinate, wheelSeries, absoluteMax, axleOffsets, makeSolver, deck } from './influence.js';
import { elasticSolve, memberCurve, stationsOf } from './elastic.js';
import { internal } from './sections.js';

export const FIND = [
  { value: 'lines', label: 'Influence lines' }, { value: 'single', label: 'Single moving load' }, { value: 'uniform', label: 'Uniform live load' },
  { value: 'wheels', label: 'Series of wheel loads' }, { value: 'absolute', label: 'Absolute maximum (simple beam)' }
];
const num = (x, d = 0) => (x === '' || x == null || !isFinite(Number(x)) ? d : Number(x));
const qOf = (f) => (f.kind === 'M' || f.kind === 'Mr' ? 'moment' : 'force');
const unitOf = (f) => (f.kind === 'M' || f.kind === 'Mr' ? 'm' : '');      // ordinates of a moment line are in m
const nameOf = (f) => ({ Ry: 'vertical reaction at ' + f.joint, Rx: 'horizontal reaction at ' + f.joint, Mr: 'moment reaction at ' + f.joint, V: 'shear at x = ' + f.x, M: 'bending moment at x = ' + f.x, N: 'force in member ' + f.member }[f.kind] || f.label);

export function compute(input) { return run(input).vals; }
export function solve(input) { return run(input).result; }

// Which analyses the input asks for (presets carry moving/absolute directly; the UI sets find).
function wants(input) {
  const mv = input.moving || {};
  const find = input.find;
  return {
    P: find ? find === 'single' || (find === 'uniform' && num(mv.P) !== 0) : num(mv.P) !== 0,
    w: find ? find === 'uniform' : num(mv.w) !== 0 || num(mv.wDead) !== 0,
    wheels: find ? find === 'wheels' : Array.isArray(mv.axles) && mv.axles.length > 0,
    absolute: find ? find === 'absolute' : !!(input.absolute && input.absolute.axles && input.absolute.axles.length)
  };
}

// a truss member force: (T) tension, (C) compression, as in the Trusses module
const tcOf = (f, x) => (f.kind !== 'N' || Math.abs(x) < 1e-9 ? '' : x > 0 ? ' (T)' : ' (C)');
export function run(input) {
  const mode = input.mode === 'truss' ? 'truss' : 'beam';
  const inp = Object.assign({}, input, { mode });
  const md = buildModel(Object.assign({}, inp, { loads: [] })), vals = {};
  const dia = () => structureDiagram(md);
  if (md.errors.length) return { vals: { error: md.errors[0] }, result: fail(md.errors, dia()) };
  const det = determinacy(md);
  if (det.status === 'unstable') { const r = fail(['The structure is unstable: ' + det.reason], Object.assign(dia(), { mechanism: det.mechanism })); r.send = structureLinks(input, md.truss ? 'truss' : 'beam', ['determinacy']); r.stopTitle = 'Unstable. '; return { vals: { error: 'unstable' }, result: r }; }
  if (det.status === 'indeterminate') {
    const r = fail([INDETERMINATE(det.degree)], dia());
    r.send = structureLinks(input, md.truss ? 'truss' : 'beam', ['indeterminate', 'matrix'], { loads: false }); r.stopTitle = 'Another module solves this. ';
    return { vals, result: r };
  }
  const W = wants(inp);
  const fns = (inp.functions || []).filter((f) => f && f.kind).map((f, k) => Object.assign({}, f, { label: String(f.label || f.kind + (k + 1)) }));
  const errs = [];
  fns.forEach((f) => {
    if ((f.kind === 'V' || f.kind === 'M') && mode === 'truss') errs.push('Function ' + f.label + ': shear and moment at a point are for beams; a truss takes member forces and reactions.');
    if ((f.kind === 'Ry' || f.kind === 'Rx' || f.kind === 'Mr') && !md.jidx.has(String(f.joint))) errs.push('Function ' + f.label + ': joint ' + f.joint + ' is not in the joint table.');
    if (f.kind === 'N' && !md.mid.has(String(f.member))) errs.push('Function ' + f.label + ': member ' + f.member + ' is not in the member table.');
  });
  if (!fns.length && !W.absolute) errs.push('List at least one function (a reaction, a shear or moment at a point, or a member force).');
  if (errs.length) return { vals: { error: errs[0] }, result: fail(errs, dia()) };

  const out = blank(), rec = recorder();
  out.warnings.push(...md.warnings);
  rec.add('Determinacy', [md.truss ? 'm + r = 2j' : '3m + r = 3j + ec'], [md.truss ? det.m + ' + ' + det.r + ' = ' + det.lhs + ' = 2(' + det.j + ')' : '3(' + det.m + ') + ' + det.r + ' = ' + det.lhs + ' = 3(' + det.j + ') + ' + det.ec], ['statically determinate: every ordinate comes from the equations of equilibrium'], 'theory.st.determinacy');
  let IL = null;
  if (fns.length) {
    IL = influenceLines(inp, fns);
    if (IL.error) return { vals: { error: IL.error }, result: fail(['The influence lines could not be found: ' + IL.error], dia()) };
    const dk = IL.deck;
    rec.add('Path of the unit load', [dk.panels ? (mode === 'truss' ? 'the deck on the chord at y = ' + num(inp.deckY) + ': a unit load between two panel joints reaches them in proportion (simply supported stringers)' : 'floor system: stringers simply supported on floor beams at x = ' + dk.panels.join(', ') + '; the girder takes the stringer reactions') : 'a unit load (1 kN ↓) moving along the beam'],
      S`from x = ${u(dk.x0, 'length_m')} to x = ${u(dk.x1, 'length_m')}; the lines are straight between the kinks x = ${IL.kinks.map((x) => Number(x.toPrecision(6))).join(', ')}`, [], 'theory.st.influence');
    // per function: the equations segment by segment
    fns.forEach((f) => {
      const ln = IL.lines[f.label];
      // consecutive segments on the same straight line are one range
      const segs = ln.segs.filter((s) => s.x1 - s.x0 > 1e-9).reduce((acc, s) => {
        const p = acc[acc.length - 1], tol = 1e-9 * Math.max(1, Math.abs(s.a), Math.abs(s.b));
        if (p && Math.abs(p.x1 - s.x0) < 1e-9 && Math.abs(p.a - s.a) <= tol && Math.abs(p.b - s.b) <= tol) acc[acc.length - 1] = Object.assign({}, p, { x1: s.x1, y1: s.y1 });
        else acc.push(s);
        return acc;
      }, []);
      rec.add('Influence line of ' + f.label + ' (' + nameOf(f) + ')', ['unit load at x; ' + f.label + ' from the equations of equilibrium' + (f.kind === 'V' || f.kind === 'M' ? ' of the part on one side of the section' : f.kind === 'N' ? ' (method of sections or joints)' : '')],
        segs.flatMap((s, n) => [n ? '; ' : '', f.label + ' = ', ...lineTok(s.a, s.b), ', ', v(s.x0, 'length_m'), ' ≤ x ', n + 1 < segs.length ? '<' : '≤', ' ', v(s.x1, 'length_m')]),
        S`ordinates at the kinks: ${ln.pts.map((p) => Number(p.x.toPrecision(6)) + ': ' + (Math.abs(p.yl - p.yr) > 1e-9 ? fmt4(p.yl) + ' / ' + fmt4(p.yr) : fmt4(p.yr))).join('; ')}${unitOf(f) ? ' (m)' : ''}`, 'theory.st.influence');
    });
    // ordinates at the points asked
    const pts = (inp.points || []).filter((p) => p && p.label != null && p.x !== '' && p.x != null);
    vals.il = {};
    fns.forEach((f) => { vals.il[f.label] = {}; });
    pts.forEach((p) => {
      const sd = p.side === 'left' ? -1 : p.side === 'right' ? 1 : 0;
      fns.forEach((f) => { vals.il[f.label][p.label] = ordinate(IL.lines[f.label], num(p.x), sd); });
    });
    if (pts.length) rec.add('Ordinates at the points asked', ['read from the lines (just left or just right of a jump when asked)'], [],
      pts.flatMap((p, i) => [i ? '; ' : '', p.label + (p.side ? ' (' + (p.side === 'left' ? 'just left' : 'just right') + ')' : '') + ': ', fns.map((f) => f.label + ' = ' + fmt4(vals.il[f.label][p.label])).join(', ')]), 'theory.st.influence');
    // check: the area of each line equals the response to a unit uniform load over the whole deck
    const uni = IL.solver.uniform(fns);
    if (uni) {
      let rel = 0; fns.forEach((f) => { const a = IL.lines[f.label].net, b = uni[f.label]; rel = Math.max(rel, Math.abs(a - b) / Math.max(1, Math.abs(b), ...IL.lines[f.label].pts.map((q) => Math.abs(q.yr)))); });
      out.checks.push(check('Area of each line = response to a unit uniform load (independent solve)', ['largest difference, relative', rel, 'ratio'], ['allowed', 1e-6, 'ratio'], rel / 1e-6, 'theory.st.influence'));
    }
  }

  // moving loads
  const mv = inp.moving || {};
  const tables = [];
  if (IL && (W.P || W.w || W.wheels)) {
    vals.mv = {};
    const P = num(mv.P), w = num(mv.w), wd = num(mv.wDead);
    fns.forEach((f) => {
      const ln = IL.lines[f.label], q = qOf(f);
      let mx = 0, mn = 0;
      const lines = [];
      if (W.wheels) {
        const ws = wheelSeries(ln, mv.axles, IL.kinks, !!mv.both);
        mx = ws.max.value; mn = ws.min.value;
        const rows = ws.positions.filter((p) => p.side > 0 || ws.positions.every((r) => r.side > 0)).map((p) => p);
        tables.push({ title: 'Wheel loads on the influence line of ' + f.label + ' (each axle on each kink)', head: ['Position', 'Axle on kink', 'x of axle 1', f.label],
          rows: dedupe(ws.positions).map((p, n) => ({ cells: [String(n + 1), 'axle ' + p.axle + ' at x = ' + Number(p.at.toPrecision(6)) + (p.side < 0 ? ' (just left)' : ' (just right)') + (p.rev ? ', reversed' : ''), u(p.s, 'length_m'), u(p.value, q)] })) });
        lines.push(...S`wheel series: largest ${u(mx, q)} (axle ${ws.max.axle} at x = ${u(ws.max.at, 'length_m')}), smallest ${u(mn, q)} (axle ${ws.min.axle} at x = ${u(ws.min.at, 'length_m')})`);
        vals.mv[f.label] = { max: mx + wd * ln.net, min: mn + wd * ln.net };
        out.diagram_ws = out.diagram_ws || {}; out.diagram_ws[f.label] = { max: ws.max, min: ws.min, positions: dedupe(ws.positions) };
        void rows;
      } else {
        if (W.P && P) { mx += P * Math.max(0, ln.ymax); mn += P * Math.min(0, ln.ymin); lines.push(...S`P y: ${u(P, 'force')} × ${v(Math.max(0, ln.ymax), 'ratio')} = ${u(P * Math.max(0, ln.ymax), q)} (load at x = ${u(ln.xmax, 'length_m')}); ${u(P, 'force')} × ${v(Math.min(0, ln.ymin), 'ratio')} = ${u(P * Math.min(0, ln.ymin), q)} (at x = ${u(ln.xmin, 'length_m')})`); }
        if (w) { mx += w * ln.pos; mn += w * ln.neg; lines.push(...S`${lines.length ? '; ' : ''}w × area: ${u(w, 'lineload')} × ${v(ln.pos, 'ratio')} = ${u(w * ln.pos, q)} (positive part); ${u(w, 'lineload')} × ${v(ln.neg, 'ratio')} = ${u(w * ln.neg, q)} (negative part)`); }
        vals.mv[f.label] = { max: mx + wd * ln.net, min: mn + wd * ln.net };
      }
      if (wd) lines.push(...S`; dead load over the whole deck: ${u(wd, 'lineload')} × ${v(ln.net, 'ratio')} = ${u(wd * ln.net, q)}`);
      rec.add('Largest values of ' + f.label, [W.wheels ? 'each axle placed on each kink of the line in turn (loading positions); Σ P y' : 'live load where the ordinates have one sign' + (wd ? '; dead load everywhere' : '')], lines,
        S`${f.label}max = ${u(vals.mv[f.label].max, q)}${tcOf(f, vals.mv[f.label].max)} ; ${f.label}min = ${u(vals.mv[f.label].min, q)}${tcOf(f, vals.mv[f.label].min)}`, 'theory.st.movingLoads');
      out.results.push({ label: f.label + ' max' + tcOf(f, vals.mv[f.label].max), symbol: '', value: vals.mv[f.label].max, q }, { label: f.label + ' min' + tcOf(f, vals.mv[f.label].min), symbol: '', value: vals.mv[f.label].min, q });
    });
  }
  // absolute maximum of a simple beam
  let AB = null;
  if (W.absolute) {
    const sup = md.joints.filter((j) => j.support !== 'free');
    const simple = md.beam && md.joints.length >= 2 && sup.length === 2 && md.joints.every((j) => !j.hinge) && Math.abs(Math.min(...md.joints.map((j) => j.x)) - Math.min(...sup.map((j) => j.x))) < 1e-9 && Math.abs(Math.max(...md.joints.map((j) => j.x)) - Math.max(...sup.map((j) => j.x))) < 1e-9 && !sup.some((j) => j.support === 'fixed');
    const axles = (inp.absolute && inp.absolute.axles) || mv.axles || [];
    if (!simple) out.warnings.push('Absolute maximum: written for a simple beam (supports at both ends, no hinge).');
    else if (!axles.length) out.warnings.push('Absolute maximum: give the axle loads.');
    else {
      const x0 = Math.min(...md.joints.map((j) => j.x)), L = Math.max(...md.joints.map((j) => j.x)) - x0;
      AB = absoluteMax(L, axles);
      vals.abs = { Mmax: AB.M, xM: AB.xM + x0, Vmax: AB.V };
      const offs = axleOffsets(axles), Pw = axles.map((a) => num(a.P));
      const xw = AB.s + offs[AB.wheel - 1], e = AB.xR - offs[AB.wheel - 1];
      rec.add('Resultant of the axle loads', ['R = ΣP ; its distance from axle 1: x̄ = ΣP d / R'], S`R = ${Pw.map((p) => Number(p.toPrecision(6))).join(' + ')} = ${u(AB.R, 'force')}`, S`x̄ = ${u(AB.xR, 'length_m')} from axle 1`, 'theory.st.movingLoads');
      rec.add('Absolute maximum moment', ['the largest moment is under a heavy wheel when that wheel and the resultant are equally far from midspan (every wheel tried)'],
        S`axle ${AB.wheel} at x = ${u(xw + x0, 'length_m')}: the resultant is ${u(Math.abs(e), 'length_m')} ${e >= 0 ? 'right' : 'left'} of it, both ${u(Math.abs(e) / 2, 'length_m')} from midspan (L/2 = ${u(L / 2, 'length_m')})`,
        S`M_abs = ${u(AB.M, 'moment')} at x = ${u(AB.xM + x0, 'length_m')}`, 'theory.st.movingLoads');
      rec.add('Absolute maximum shear', ['the largest end reaction: a heavy wheel just at a support'], [], S`V_abs = ${u(AB.V, 'force')} (support ${AB.endV === 'A' ? 'left' : 'right'})`, 'theory.st.movingLoads');
      // check against a fine scan of positions
      let scan = 0;
      for (let n = 0; n <= 4000; n++) {
        const s = -offs[offs.length - 1] + ((L + offs[offs.length - 1]) * n) / 4000;
        const on = Pw.map((p, j) => [p, s + offs[j]]).filter(([, x]) => x >= 0 && x <= L);
        const Ra = on.reduce((a, [p, x]) => a + (p * (L - x)) / L, 0);
        on.forEach(([, xi]) => { scan = Math.max(scan, Ra * xi - on.filter(([, x]) => x < xi).reduce((a, [p, x]) => a + p * (xi - x), 0)); });
      }
      const rel = Math.max(0, (scan - AB.M) / Math.max(1e-9, AB.M));
      out.checks.push(check('Absolute maximum not exceeded by any scanned position', ['largest scanned moment above it, relative', rel, 'ratio'], ['allowed', 1e-9, 'ratio'], rel / 1e-9, 'theory.st.movingLoads'));
      out.results.push({ label: 'M_abs at x = ' + Number((AB.xM + x0).toPrecision(4)) + ' m', symbol: '', value: AB.M, q: 'moment' }, { label: 'V_abs', symbol: '', value: AB.V, q: 'force' });
    }
  }
  if (IL && !out.results.length) {
    fns.forEach((f) => { const ln = IL.lines[f.label]; out.results.push({ label: f.label + ': largest ordinate' + (unitOf(f) ? ' (m)' : ''), symbol: '', value: ln.ymax, q: 'ratio' }, { label: f.label + ': smallest ordinate' + (unitOf(f) ? ' (m)' : ''), symbol: '', value: ln.ymin, q: 'ratio' }); });
  }
  if (IL) tables.unshift({ title: 'Ordinates of the influence lines', head: ['x (m)'].concat(fns.map((f) => f.label + (unitOf(f) ? ' (m)' : ''))),
    rows: IL.kinks.map((x) => ({ cells: [String(Number(x.toPrecision(6)))].concat(fns.map((f) => { const p = IL.lines[f.label].pts.find((q) => Math.abs(q.x - x) < 1e-9); return Math.abs(p.yl - p.yr) > 1e-9 ? fmt4(p.yl) + ' / ' + fmt4(p.yr) : fmt4(p.yr); })) })),
    note: 'Ordinates for a unit load (1 kN ↓) at x; two values at a jump: just left / just right. Moment lines are in m (kN·m per kN).' });
  out.verdict = theoryVerdict(out.checks);
  out.steps = rec.steps;
  out.diagram = Object.assign(dia(), {
    solved: true, mode: inp.floor && inp.floor.length ? 'floor' : mode, floor: IL && IL.deck.panels && mode !== 'truss' ? IL.deck.panels : null, deckY: num(inp.deckY), deck: IL ? IL.deck : null,
    fns: fns.map((f) => ({ f, pts: IL.lines[f.label].pts, pos: IL.lines[f.label].pos, neg: IL.lines[f.label].neg, ymax: IL.lines[f.label].ymax, ymin: IL.lines[f.label].ymin, xmax: IL.lines[f.label].xmax, xmin: IL.lines[f.label].xmin })),
    moving: IL && (W.P || W.w || W.wheels) ? { P: W.P ? num(mv.P) : 0, w: W.w ? num(mv.w) : 0, wDead: num(mv.wDead), axles: W.wheels ? mv.axles : null, ws: out.diagram_ws || null } : null,
    abs: AB ? Object.assign({ x0: Math.min(...md.joints.map((j) => j.x)), L: Math.max(...md.joints.map((j) => j.x)) - Math.min(...md.joints.map((j) => j.x)) }, AB) : null,
    vehicle: W.wheels ? mv.axles : W.absolute ? ((inp.absolute && inp.absolute.axles) || null) : null,
    tables, chips: [[inp.floor && inp.floor.length ? 'Floor system' : mode === 'truss' ? 'Truss' : 'Beam'], [(FIND.find((x) => x.value === (inp.find || (W.absolute ? 'absolute' : W.wheels ? 'wheels' : W.w ? 'uniform' : W.P ? 'single' : 'lines'))) || FIND[0]).label]]
  });
  delete out.diagram_ws;
  out.diagram.travel = travel(inp, md, W, mv, IL);
  out.results.forEach((r) => { if (Math.abs(r.value) < 1e-12) r.value = 0; });
  return { vals, result: out };
}

const fmt4 = (x) => String(Number((Math.abs(x) < 1e-12 ? 0 : x).toPrecision(4))).replace(/^-/, '−');
function lineTok(a, b) {
  const A = Math.abs(a) < 1e-12 ? 0 : a, B = Math.abs(b) < 1e-12 ? 0 : b;
  if (!B) return [fmt4(A)];
  const bx = (Math.abs(Math.abs(B) - 1) < 1e-12 ? '' : fmt4(Math.abs(B))) + 'x';
  if (!A) return [(B < 0 ? '−' : '') + bx];
  return [fmt4(A) + (B < 0 ? ' − ' : ' + ') + bx];
}
// one row per distinct loading position
function dedupe(ps) {
  const seen = new Map();
  ps.forEach((p) => { const k = p.s.toFixed(9) + (p.rev ? 'r' : '') + ':' + p.value.toFixed(9); if (!seen.has(k)) seen.set(k, p); });
  return [...seen.values()].sort((a, b) => (a.rev - b.rev) || a.s - b.s);
}
// The vehicle of the Play view and the deflected shapes under it (EI and EA constant, exaggerated in the view).
// axles: [{ P, off }] with off measured back from the front axle; the vehicle drives along +x and leaves.
function travel(inp, md, W, mv, IL) {
  let axles, kind = 'truck', loaded = 0;
  const ax = W.wheels ? mv.axles : W.absolute ? ((inp.absolute && inp.absolute.axles) || []) : null;
  if (ax && ax.length) { const offs = axleOffsets(ax); axles = ax.map((a, j) => ({ P: num(a.P), off: offs[j] })); }
  else if (W.w && num(mv.w)) {
    kind = 'flatbed';
    const F = IL && Object.values(IL.lines)[0];
    loaded = F ? Math.max(1e-3, F.segs.reduce((a, sg) => a + (sg.y0 > 0 || sg.y1 > 0 ? (sg.x1 - sg.x0) * (sg.y0 > 0 && sg.y1 > 0 ? 1 : 0.5) : 0), 0)) : 4;
    const n = 8; axles = Array.from({ length: n + 1 }, (_, j) => ({ P: (num(mv.w) * loaded) / n / (j === 0 || j === n ? 2 : 1), off: (loaded * j) / n }));
  } else { kind = W.P ? 'cart' : 'weight'; axles = [{ P: W.P ? num(mv.P) : 1, off: 0 }]; }
  const len = axles[axles.length - 1].off;
  const dk = deck(inp), S = makeSolver(inp), n = 36, xs = [], shapes = [];
  let big = 0;
  for (let k = 0; k <= n; k++) {
    const front = dk.x0 + ((dk.x1 - dk.x0 + len) * k) / n;
    xs.push(front);
    const pl = axles.map((a) => [front - a.off, a.P]).filter(([x]) => x >= dk.x0 - 1e-9 && x <= dk.x1 + 1e-9);
    if (!pl.length) { shapes.push(null); continue; }
    const m2 = buildModel(S.loadedInput(pl));
    const el = m2.errors.length ? null : elasticSolve(m2, {});
    if (!el || !el.ok) { shapes.push(null); continue; }
    const st = stationsOf(m2, el, m2.members.map((m, q) => memberCurve(m2, el, q)), 16);
    st.forEach((sh) => sh.dy.forEach((d, i) => { big = Math.max(big, Math.hypot(d, sh.dx[i])); }));
    shapes.push(st);
  }
  // member forces with the vehicle at the middle of its trip (the static 3D view) for the Stress view
  let mid = null;
  const fMid = dk.x0 + (dk.x1 - dk.x0 + len) * 0.5, plm = axles.map((a) => [fMid - a.off, a.P]).filter(([x]) => x >= dk.x0 - 1e-9 && x <= dk.x1 + 1e-9);
  if (plm.length) {
    const s2 = S.solveWith(plm);
    if (!s2.error) mid = s2.md.members.map((m, k) => { const q = s2.st.ends[k], st = []; for (let n = 0; n <= 40; n++) { const x = (m.L * n) / 40, f = internal(m, q, x, n === 40 ? 'left' : 'right'); st.push([x, f.N, f.V, f.M]); } return st; });
  }
  // member forces along the whole trip (72 positions, the same parameter u as the shapes) for the Stress view in
  // Play: per position, per member, [x, N, V, M] at 21 stations; and the largest magnitudes for a fixed colour scale
  const nF = 72, forces = [], fmax = [0, 0, 0, 0];
  for (let k = 0; k <= nF; k++) {
    const front = dk.x0 + ((dk.x1 - dk.x0 + len) * k) / nF;
    const pl = axles.map((a) => [front - a.off, a.P]).filter(([x]) => x >= dk.x0 - 1e-9 && x <= dk.x1 + 1e-9);
    if (!pl.length) { forces.push(null); continue; }
    const s3 = S.solveWith(pl);
    if (s3.error) { forces.push(null); continue; }
    forces.push(s3.md.members.map((m, q) => { const e = s3.st.ends[q], st = []; for (let n = 0; n <= 20; n++) { const x = (m.L * n) / 20, f = internal(m, e, x, n === 20 ? 'left' : 'right'); st.push([x, f.N, f.V, f.M]); [1, 2, 3].forEach((c) => { fmax[c] = Math.max(fmax[c], Math.abs([0, f.N, f.V, f.M][c])); }); } return st; }));
  }
  return { kind, axles, len, loaded, xs, shapes, big, x0: dk.x0, x1: dk.x1, members: md.members.length, mid, forces, fmax };
}
export { v };
