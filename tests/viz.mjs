// Checks the 3D / stress / animation models: node tests/viz.mjs   (no dependencies)
// For every preset, builds the model and evaluates its stress field and displacements
// at every geometry corner over the animation; all values must be finite.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '..');
const edition = (await import(pathToFileURL(join(root, 'js/codes/nscp2015.js')))).default;
const shapes = JSON.parse(readFileSync(join(root, 'data/steel-shapes.json'), 'utf8'));
const { buildModel, hasViz } = await import(pathToFileURL(join(root, 'js/ui/viz/models.js')));
const { geomPoints } = await import(pathToFileURL(join(root, 'js/ui/viz/geom.js')));
let n = 0, bad = 0, models = 0, fails = 0;
const problems = [];
for (const f of readdirSync(join(root, 'presets')).sort()) {
  const P = await import(pathToFileURL(join(root, 'presets', f)));
  if (!hasViz(P.meta.module)) continue;
  const calc = await import(pathToFileURL(join(root, P.meta.calc)));
  for (const p of P.default) {
    const input = Object.assign({}, p.inputs, { mode: p.mode });
    let r, model;
    try { r = calc.solve(input, { edition, method: p.method || null, shapes }); model = buildModel(P.meta.module, p.mode, input, r, { shapes }); }
    catch (e) { bad++; problems.push(P.meta.module + ' ' + p.id + ': threw ' + e.stack.split('\n').slice(0, 2).join(' ')); continue; }
    if (!model) continue;
    // Foundations: also every behaviour Play can animate (bending, punching, one-way shear).
    const variants = [model].concat((model.animModes || []).filter((k) => k !== 'auto').map((k) => buildModel(P.meta.module, p.mode, input, r, { shapes, anim: k })).filter(Boolean));
    for (const model of variants) {
    models++;
    if (model.fails) fails++;
    const check = (v, what) => { n++; if (!isFinite(v)) { bad++; if (problems.length < 40) problems.push(P.meta.module + ' ' + p.id + ': ' + what + ' = ' + v); } };
    check(model.lamEnd, 'lamEnd');
    model.bounds.flat().forEach((v) => check(v, 'bounds'));
    for (const part of model.parts) for (const g of part.geoms) {
      const pts = geomPoints(g);
      for (const q of pts) {
        // A field may return null for parts it does not apply to (drawn grey); every other value must be finite.
        if (part.stress !== false) for (const st of model.stresses || []) { const a = st.f(q[0], q[1], q[2], part, 1), b = st.f(q[0], q[1], q[2], part, model.lamEnd); if (a !== null) check(a, 'stress (' + (st.name || st.label) + ')'); if (b !== null) check(b, 'stress at failure'); }
        for (const [r, brk, t] of [[0.5, 0, 0], [1, 0, 0.5], [1, 0.5, 1], [1, 1, 0.25]]) model.disp(q[0], q[1], q[2], part, { lam: r * model.lamEnd, lamEnd: model.lamEnd, r, brk, t }).forEach((v) => check(v, 'disp'));
      }
    }
    for (const c of model.cracks || []) for (const q of c.pts) q.forEach((v) => check(v, 'crack point'));
    // Play frames of models that move parts (motion 'cycle'): finite at t = 0, 0.5, 1 (hand-off THEORY 7.5)
    if (typeof model.frame === 'function') for (const t of [0, 0.5, 1]) { const fr = model.frame({ lam: 1, lamEnd: 1, r: 1, brk: 0, t }) || {}; (fr.parts || []).forEach((p) => (p.translate || []).forEach((v) => check(v, 'frame'))); }
    // stress fields of cycle models: finite (or null) at the part points, static and in Play (s.t = 0.5)
    if (model.motion === 'cycle') (model.stresses || []).forEach((st) => model.parts.forEach((q) => q.geoms.forEach((g) => geomPoints(g).forEach((pt) => [null, { lam: 1, lamEnd: 1, r: 1, brk: 0, t: 0.5 }].forEach((sv) => {
      const v = st.f(pt[0], pt[1], pt[2], q, 1, sv); n++;
      if (v != null && !isFinite(v)) { bad++; problems.push(P.meta.module + ' ' + p.id + ': stress ' + st.label + ' not finite'); }
    })))));
    // the moving vehicle (theory/influence): inside the structure's x range at t = 0.5, with a sane triangle count
    const veh = model.parts.filter((q) => q.piece === 'veh');
    if (veh.length) {
      const xs = (model.parts.filter((q) => q.role === 'member').flatMap((q) => q.geoms.map((g) => g.o[0])));
      const lo = Math.min(...xs), hi = Math.max(...model.parts.filter((q) => q.role === 'deck').flatMap((q) => q.geoms.map((g) => (g.max ? g.max[0] : g.o[0] + g.len * g.ax[0]))));
      const pts = veh.flatMap((q) => q.geoms.map((g) => g.a || g.min || g.o || g.pts[0]));
      const inside = pts.some(([x, y, z]) => { const d = model.disp(x, y, z, veh[0], { lam: 1, lamEnd: 1, r: 1, brk: 0, t: 0.5 }); return x + d[0] >= lo - 1e-6 && x + d[0] <= hi + 1e-6; });
      n++; if (!inside) { bad++; problems.push(P.meta.module + ' ' + p.id + ': vehicle not on the structure at t = 0.5'); }
      const tris = veh.reduce((a, q) => a + q.geoms.reduce((b, g) => b + (g.type === 'cyl' ? 4 * (g.radial || 12) : 12), 0), 0);
      n++; if (tris > 60000) { bad++; problems.push(P.meta.module + ' ' + p.id + ': vehicle ' + tris + ' triangles'); }
    }
    if (typeof model.hud === 'function') for (const t of [0, 0.5, 1]) (model.hud({ lam: 1, lamEnd: 1, r: 1, brk: 0, t }) || []).forEach((l) => { n++; if (/NaN|undefined|Infinity/.test(l)) { bad++; problems.push(P.meta.module + ' ' + p.id + ': hud ' + l); } });
    }
  }
}
problems.forEach((x) => console.log('  ' + x));
console.log(models + ' models (' + fails + ' with a failure animation), ' + n + ' values checked, ' + bad + ' bad');
process.exit(bad ? 1 : 0);
