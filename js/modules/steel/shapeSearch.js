// Design mode of the steel member modules: search the shape table for the lightest shape that
// passes every check of the module's own analysis. Pure: the shape rows arrive in ctx.shapes.
import { shapeValue } from '../../core/shapes.js';
import { S, u, dc, res, fail, verdictOf } from '../../core/steps.js';

// Field keys used by the steel calc files, and the shape table column each one comes from.
const COLS = {
  Ag: 'A', dsec: 'd', bf: 'bf', tf: 'tf', tw: 'tw', bf2tf: 'bf_2tf', htw: 'h_tw', Ix: 'Ix', Zx: 'Zx', Sx: 'Sx', rx: 'rx',
  Iy: 'Iy', Zy: 'Zy', Sy: 'Sy', ry: 'ry', J: 'J', rts: 'rts', ho: 'ho'
};
export const TYPE_NAMES = { W: 'W', S: 'S', C: 'C', L: 'L' };

// Section properties of one table row in mm-based SI, keyed as the calc files expect.
export function shapePatch(shape) {
  const o = {};
  Object.keys(COLS).forEach((k) => { const x = shapeValue(shape, COLS[k]); if (typeof x === 'number' && isFinite(x)) o[k] = x; });
  const rs = ['rx', 'ry', 'rz'].map((c) => shapeValue(shape, c)).filter((x) => typeof x === 'number' && x > 0);
  if (rs.length) o.rmin = Math.min(...rs);
  return o;
}

// Search-type select options for a module that accepts the listed types.
export function searchOptions(types) {
  const o = types.map((t) => ({ value: t, label: TYPE_NAMES[t] + ' shapes' }));
  return types.length > 1 ? o.concat([{ value: 'all', label: 'All of ' + types.join(', ') }]) : o;
}

// Combine the analysis of the main check with extra analyses of the same shape (for example shear
// with flexure). Each item is { vals, result }. The first carries the diagram. tags label the extra key results.
export function combine(list, tags = []) {
  const main = list[0];
  if (list.length === 1) return main;
  const r = main.result;
  list.slice(1).forEach((x, i) => {
    if (!x.result.ok) { r.ok = false; r.errors.push(...x.result.errors); return; }
    const tag = tags[i] ? ' (' + tags[i] + ')' : '';
    r.checks.push(...x.result.checks); r.steps.push(...x.result.steps); r.results.push(...x.result.results.map((y) => Object.assign({}, y, { label: y.label + tag })));
    r.notes.push(...x.result.notes); r.warnings.push(...x.result.warnings);
  });
  r.verdict = verdictOf(r.checks);
  return { vals: Object.assign({}, ...list.slice(1).map((x) => x.vals), main.vals), result: r };
}

// opts: {
//   input, ctx,
//   run(input, ctx) -> { vals, result }   the module's analysis
//   types: ['W', 'S']                     shape types the module accepts
//   patch(shape, p) -> object             extra input keys that depend on the shape (optional)
//   accept(vals, result, shape) -> string reason the shape is rejected although its checks pass (optional)
//   criteria: token line                  what the design must satisfy (for the first step)
//   clause                                clause key of the first step
// }
export function designShape(opts) {
  const { input, ctx, run } = opts;
  const shapes = ctx.shapes;
  if (!Array.isArray(shapes) || !shapes.length) return { vals: { error: 'no shapes' }, result: fail(['The shape table is still loading. The design appears as soon as it has loaded.']) };
  const types = input.searchType && input.searchType !== 'all' && opts.types.includes(input.searchType) ? [input.searchType] : opts.types;
  const maxD = input.maxDepth > 0 ? input.maxDepth : null;
  const pool = shapes.filter((s) => types.includes(s.type) && typeof s.W === 'number' && (!maxD || shapeValue(s, 'd') <= maxD + 1e-9));
  if (!pool.length) return { vals: { error: 'no shapes' }, result: fail(['No ' + types.join(', ') + ' shape in the table is within the depth limit. Raise or clear the depth limit.']) };
  const inputOf = (s) => Object.assign({}, input, shapePatch(s), opts.patch ? opts.patch(s, input) : null, { shape: s.designation, task: 'analyze' });
  const cands = [], errs = {};
  let rejected = 0;
  pool.forEach((s) => {
    const r = run(inputOf(s), ctx);
    if (!r.result.ok) { const e = r.result.errors[0] || ''; errs[e] = (errs[e] || 0) + 1; return; }
    if (!r.result.verdict || !r.result.verdict.pass) return;
    const why = opts.accept ? opts.accept(r.vals, r.result, s) : '';
    if (why) { rejected++; return; }
    cands.push({ s, gov: r.result.verdict.governing, dc: r.result.verdict.dc });
  });
  if (!cands.length) {
    const keys = Object.keys(errs);
    // Every shape stopped with the same message: that is an input problem, not a size problem.
    if (keys.length === 1 && errs[keys[0]] === pool.length) return { vals: { error: keys[0] }, result: fail([keys[0]]) };
    return { vals: { error: 'none pass', searched: pool.length, passing: 0 }, result: fail(['No ' + types.join(', ') + ' shape in the table passes every check' + (maxD ? ' within the depth limit' : '') + '. Shorten the unbraced length, ' + (maxD ? 'raise the depth limit, ' : '') + 'use a higher grade or search another shape type.']) };
  }
  cands.sort((a, b) => a.s.W - b.s.W || shapeValue(a.s, 'd') - shapeValue(b.s, 'd'));
  const best = cands[0], bestIn = inputOf(best.s), fin = run(bestIn, ctx), r = fin.result, M = 'mass_per_m', L = 'length_mm';
  const first = {
    title: 'Shape search',
    formula: S`Every ${types.join(' or ')} shape in the table${maxD ? S` with d ≤ ${u(maxD, L)}` : ''} is analyzed for ${opts.criteria || 'the loads given'}; the lightest shape that passes every check is chosen`,
    substitution: S`${pool.length} shapes analyzed, ${cands.length} pass${rejected ? ', ' + rejected + ' rejected on the design limits' : ''}`,
    result: S`Use ${best.s.designation}${best.s.us_name ? ' (' + best.s.us_name + ')' : ''}, ${u(best.s.W, M)}: A = ${u(bestIn.Ag, 'area')}, d = ${u(bestIn.dsec, L)}`,
    note: 'The steps below are the analysis of the chosen shape.', clause: opts.clause
  };
  r.steps.unshift(first);
  r.diagram.designInput = Object.assign(shapePatch(best.s), opts.patch ? opts.patch(best.s, input) : null, { shape: best.s.designation });
  r.results.unshift(res('Selected shape', best.s.designation, 'text'), res('Mass', best.s.W, M));
  const shown = cands.slice(0, 8);
  r.diagram.tables = (r.diagram.tables || []).concat([{
    title: 'Lightest passing shapes',
    head: ['Shape', 'Mass', 'Depth', 'Governing check', 'D/C', ''],
    rows: shown.map((c) => ({ hl: c === best, cells: [c.s.designation, u(c.s.W, M), u(shapeValue(c.s, 'd'), L), c.gov, dc(c.dc), c === best ? 'Chosen' : ''] })),
    note: pool.length + ' shapes analyzed, ' + cands.length + ' pass. Listed from the lightest. A deeper shape of the same mass is often stiffer; check deflection and depth limits.'
  }]);
  r.notes.unshift('Design mode: ' + best.s.designation + ' is the lightest ' + types.join(' or ') + ' shape that passes. Switch to Analyze and pick it to see the same solution with editable properties.');
  Object.assign(fin.vals, { shape: best.s.designation, mass: best.s.W, searched: pool.length, passing: cands.length });
  return fin;
}

// Design mode of the connection modules: the smallest value of one input (bolts per line, weld size, ...)
// for which every check of the module's own analysis passes.
// opts: { input, ctx, run, key, values: [...], name, q (quantity of the value), show(x) -> text, criteria, clause, hint }
export function designSize(opts) {
  const { input, ctx, run, key, values } = opts;
  const show = opts.show || ((x) => String(x));
  const tried = [];
  let best = null, lastErr = '';
  for (const x of values) {
    const r = run(Object.assign({}, input, { [key]: x, task: 'analyze' }), ctx);
    if (!r.result.ok) { lastErr = r.result.errors[0] || ''; tried.push({ x, ok: false, why: lastErr }); continue; }
    const vd = r.result.verdict;
    tried.push({ x, ok: true, pass: !!(vd && vd.pass), gov: vd ? vd.governing : '', dc: vd ? vd.dc : NaN });
    if (vd && vd.pass) { best = x; break; }
  }
  if (best == null) {
    if (tried.length && tried.every((t) => !t.ok)) return { vals: { error: lastErr }, result: fail([lastErr]) };
    return { vals: { error: 'none pass' }, result: fail(['No ' + opts.name + ' up to ' + show(values[values.length - 1]) + ' passes every check. ' + (opts.hint || '')]) };
  }
  const fin = run(Object.assign({}, input, { [key]: best, task: 'analyze' }), ctx), r = fin.result;
  const okRows = tried.filter((t) => t.ok);
  r.steps.unshift({
    title: 'Design: smallest ' + opts.name,
    formula: S`The connection is analyzed for ${opts.criteria || 'the loads given'} with increasing ${opts.name}; the first value that passes every check is used`,
    substitution: okRows.length ? [okRows.map((t) => show(t.x) + ': D/C ' + (isFinite(t.dc) ? t.dc.toFixed(3) : '-') + (t.gov ? ' (' + t.gov + ')' : '')).join(';  ')] : null,
    result: S`Use ${opts.name} = ${show(best)}`,
    note: 'The steps below are the analysis with this value.', clause: opts.clause
  });
  r.results.unshift(res(opts.name.charAt(0).toUpperCase() + opts.name.slice(1), show(best), 'text'));
  r.diagram.tables = (r.diagram.tables || []).concat([{
    title: 'Values tried', head: [opts.name.charAt(0).toUpperCase() + opts.name.slice(1), 'Governing check', 'D/C', ''],
    rows: tried.map((t) => ({ hl: t.x === best, cells: [show(t.x), t.ok ? t.gov : t.why, t.ok ? dc(t.dc) : '', t.x === best ? 'Used' : t.ok ? 'Not adequate' : 'Not valid'] }))
  }]);
  r.diagram.designInput = { [key]: best };
  Object.assign(fin.vals, { design: best, tried: tried.length });
  return fin;
}
