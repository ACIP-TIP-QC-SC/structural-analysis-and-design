// Design mode helper shared by the calc files: the smallest value of one input (bolts per line, weld size,
// footing thickness, ...) for which every check of the module's own analysis passes. Pure.
import { S, dc, res, fail } from './steps.js';

// opts: { input, ctx, run, key, values: [...], name, q (quantity of the value), show(x) -> text, criteria, clause, hint,
//   lastRows (show only the last n values tried in the table, for long searches) }
export function designSize(opts) {
  const { input, ctx, run, key, values } = opts;
  const show = opts.show || ((x) => String(x));
  const tried = [];
  let best = null, lastErr = '';
  for (const x of values) {
    const r = run(Object.assign({}, input, { [key]: x }), ctx);
    if (!r.result.ok) { lastErr = r.result.errors[0] || ''; tried.push({ x, ok: false, why: lastErr }); continue; }
    const vd = r.result.verdict;
    tried.push({ x, ok: true, pass: !!(vd && vd.pass), gov: vd ? vd.governing : '', dc: vd ? vd.dc : NaN });
    if (vd && vd.pass) { best = x; break; }
  }
  if (best == null) {
    if (tried.length && tried.every((t) => !t.ok)) return { vals: { error: lastErr }, result: fail([lastErr]) };
    return { vals: { error: 'none pass' }, result: fail(['No ' + opts.name + ' up to ' + show(values[values.length - 1]) + ' passes every check. ' + (opts.hint || '')]) };
  }
  const fin = run(Object.assign({}, input, { [key]: best }), ctx), r = fin.result;
  const okRows = tried.filter((t) => t.ok);
  r.steps.unshift({
    title: 'Design: smallest ' + opts.name,
    formula: S`The problem is solved for ${opts.criteria || 'the loads given'} with increasing ${opts.name}; the first value that passes every check is used`,
    substitution: okRows.length ? [(opts.lastRows ? okRows.slice(-opts.lastRows) : okRows).map((t) => show(t.x) + ': D/C ' + (isFinite(t.dc) ? t.dc.toFixed(3) : '-') + (t.gov ? ' (' + t.gov + ')' : '')).join(';  ')] : null,
    result: S`Use ${opts.name} = ${show(best)}`,
    note: 'The steps below are the analysis with this value.', clause: opts.clause
  });
  r.results.unshift(res(opts.name.charAt(0).toUpperCase() + opts.name.slice(1), show(best), 'text'));
  r.diagram.tables = (r.diagram.tables || []).concat([{
    title: 'Values tried', head: [opts.name.charAt(0).toUpperCase() + opts.name.slice(1), 'Governing check', 'D/C', ''],
    note: opts.lastRows && tried.length > opts.lastRows ? 'Only the last ' + opts.lastRows + ' of the ' + tried.length + ' values tried are listed.' : undefined,
    rows: (opts.lastRows ? tried.slice(-opts.lastRows) : tried).map((t) => ({ hl: t.x === best, cells: [show(t.x), t.ok ? t.gov : t.why, t.ok && isFinite(t.dc) ? dc(t.dc) : t.ok ? 'very large' : '', t.x === best ? 'Used' : t.ok ? 'Not adequate' : 'Not valid'] }))
  }]);
  r.diagram.designInput = { [key]: best };
  Object.assign(fin.vals, { design: best, tried: tried.length });
  return fin;
}
