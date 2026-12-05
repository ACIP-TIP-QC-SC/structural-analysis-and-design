// Structural Theory engine unit tests (hand-off THEORY 11.2 item 3). Run by tests/run.mjs; exports theoryTests().
import { readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const imp = (p) => import(pathToFileURL(join(root, p)));

export async function theoryTests() {
  const out = [];
  const t = (name, ok, detail) => out.push({ name, ok: !!ok, detail: detail || '' });
  const { buildModel } = await imp('js/modules/theory/model.js');
  const { determinacy, solveStatics } = await imp('js/modules/theory/statics.js');
  const { crossCheck } = await imp('js/modules/theory/crosscheck.js');
  const { internal } = await imp('js/modules/theory/sections.js');

  // T0: a simple beam (pin + roller) has a 3 x 3 nonsingular equilibrium matrix; three rollers are unstable.
  const sb = buildModel({ mode: 'beam', joints: [{ id: 'A', x: 0, support: 'pin' }, { id: 'B', x: 6, support: 'rollerY' }] });
  const d1 = determinacy(sb);
  // The hand-off's "3 x 3" is the system of the three reactions and the three equations of the whole beam; the
  // joint form of 4.5 adds the member's N, Mi and Mj and the second joint's three equations: 6 x 6, square, full rank.
  t('simple beam: 3 reactions, square nonsingular equilibrium matrix', d1.r === 3 && d1.equations === d1.unknowns && d1.rank === d1.equations && d1.status === 'determinate', 'r = ' + d1.r + ', ' + d1.equations + ' x ' + d1.unknowns + ', rank ' + d1.rank);
  const rr = buildModel({ mode: 'beam', joints: [{ id: 'A', x: 0, support: 'rollerY' }, { id: 'B', x: 4, support: 'rollerY' }, { id: 'C', x: 8, support: 'rollerY' }] });
  const d2 = determinacy(rr);
  t('beam on three rollers: unstable (reactions parallel)', d2.status === 'unstable' && d2.geometric && /parallel/.test(d2.reason), d2.status + ', ' + d2.reason);

  // T1 (once the presets exist): statics and the stiffness method agree; V is the derivative of M.
  const files = readdirSync(join(root, 'presets')).filter((f) => f.startsWith('theory-'));
  let agreed = 0, tried = 0, worst = 0;
  for (const f of files.filter((f) => f === 'theory-shear-moment.js')) {
    const P = await imp('presets/' + f);
    for (const p of P.default.filter((x) => /^(RX|FR)-/.test(x.test || ''))) {
      const md = buildModel(Object.assign({ mode: p.mode }, p.inputs)), det = determinacy(md);
      if (det.status !== 'determinate') continue;
      const st = solveStatics(md, det), cc = crossCheck(md, st.reac);
      tried++; if (cc.ok && cc.rel <= 1e-6) agreed++; worst = Math.max(worst, cc.rel || 1);
    }
    t('statics and Matrix Analysis agree on RX and FR presets (1e-6)', tried > 0 && agreed === tried, agreed + ' of ' + tried + ', worst ' + worst.toExponential(2));
    let dmax = 0, n = 0;
    for (const p of P.default.filter((x) => x.test === 'SM-4' || x.test === 'SM-5')) {
      const md = buildModel(Object.assign({ mode: p.mode }, p.inputs)), det = determinacy(md), st = solveStatics(md, det);
      md.members.forEach((mm, k) => {
        for (let s = 1; s < 20; s++) {
          const x = (mm.L * (s + 0.37)) / 21, h = 1e-5 * mm.L, q = st.ends[k];
          const dM = (internal(mm, q, x + h).M - internal(mm, q, x - h).M) / (2 * h), V = internal(mm, q, x).V;
          if (mm.items.some((it) => Math.abs(it.a - x) < 2 * h || (it.b != null && Math.abs(it.b - x) < 2 * h))) continue;
          dmax = Math.max(dmax, Math.abs(dM - V) / Math.max(1, Math.abs(V))); n++;
        }
      });
    }
    t('V(x) = dM/dx at sample points of SM-4 and SM-5 (1e-6)', n > 0 && dmax < 1e-6, n + ' points, worst ' + dmax.toExponential(2));
  }
  // T2: every deflection preset through every method of its mode gives the same final numbers (4.13, 11.2).
  const defl = await imp('js/modules/theory/deflection.calc.js');
  const dp = (await imp('presets/theory-deflection.js')).default;
  dp.forEach((p) => {
    const base = defl.run(Object.assign({ mode: p.mode }, p.inputs)).vals;
    defl.METHODS[p.mode].forEach(([meth]) => {
      const r = defl.run(Object.assign({ mode: p.mode }, p.inputs, { method: meth }));
      const agree = r.result.checks.find((c) => /agrees with the stiffness method/.test(c.name));
      const conj = meth === 'conjugate-beam' && r.result.warnings.some((w) => /conjugate beam/.test(w));
      const same = JSON.stringify(r.vals.d) === JSON.stringify(base.d);
      t(p.test + ' ' + meth + ': same answers, method agrees', same && (agree ? agree.dc < 1 : conj), agree ? 'D/C ' + agree.dc : r.result.warnings.join(' '));
    });
  });
  // T3: every influence preset: the ordinate at each kink equals the determinate solve with the unit load there,
  // and the area of each line equals the response to a unit uniform load over the whole deck (11.2).
  const IL = await imp('js/modules/theory/influence.js');
  const ip = (await imp('presets/theory-influence.js')).default;
  ip.forEach((p) => {
    const inp = Object.assign({ mode: p.mode }, p.inputs), fns = inp.functions || [];
    if (!fns.length) return;
    const R = IL.influenceLines(inp, fns);
    let worst = 0, worstA = 0;
    fns.forEach((f) => {
      const ln = R.lines[f.label], big = Math.max(1, ...ln.pts.map((q) => Math.abs(q.yr)));
      R.kinks.forEach((x) => { const d = R.solver.response(fns, [[x, 1]])[f.label]; worst = Math.max(worst, Math.abs(IL.ordinate(ln, x, 0) - d) / big); });
      const uni = R.solver.uniform(fns);
      worstA = Math.max(worstA, Math.abs(ln.net - uni[f.label]) / Math.max(1, Math.abs(uni[f.label])));
    });
    t(p.test + ': ordinates at the kinks = direct solves', worst < 1e-9, 'largest difference ' + worst.toExponential(2));
    t(p.test + ': area = response to a unit uniform load', worstA < 1e-6, 'largest difference ' + worstA.toExponential(2));
  });
  // T4: every indeterminate preset through every method of its mode: the method's answer agrees with the
  // stiffness solve (4.13, 11.2)
  const ind = await imp('js/modules/theory/indeterminate.calc.js');
  const inp4 = (await imp('presets/theory-indeterminate.js')).default;
  inp4.forEach((p) => {
    ind.METHODS[p.mode].forEach(([meth]) => {
      const r = ind.run(Object.assign({ mode: p.mode }, p.inputs, { method: meth }));
      const ag = r.result.checks.find((c) => /agrees with the stiffness method/.test(c.name));
      t(p.test + ' ' + meth + ': the method agrees with the stiffness method', ag && ag.dc < 1, ag ? 'D/C ' + ag.dc : r.result.warnings.join(' '));
    });
  });
  // Every theory preset, loaded in the page (merged over the tab's field defaults), gives the same results as the
  // preset alone: no blank input (for example E and I of DF-14, answers in 1/EI) is filled from another preset.
  for (const id of ['determinacy', 'shear-moment', 'truss', 'deflection', 'influence', 'indeterminate', 'approximate', 'cables-arches']) {
    const def = (await imp('js/modules/theory/' + id + '.ui.js')).default;
    def.presets.forEach((p) => {
      const defaults = {};
      def.fields(p.mode, null, p.inputs).forEach((f) => { if (f.key && f.type !== 'action' && !(f.key in defaults)) defaults[f.key] = f.default; });
      const key = (r) => JSON.stringify((r.results || []).map((x) => [x.label, typeof x.value === 'number' ? Number(x.value.toPrecision(6)) : String(x.value)])) + (r.errors || []).join();
      const a = def.solve(Object.assign({ mode: p.mode }, p.inputs), {}), b = def.solve(Object.assign({ mode: p.mode }, defaults, p.inputs), {});
      t(id + ' ' + p.test + ': preset unchanged by the field defaults', key(a) === key(b));
    });
  }
  // T5: a trussed portal (K 12.3): fixed bases, columns 6 m, knee braces from 4.5 m, a triangulated truss between
  // the knees and the column tops, 40 kN at the top. By hand: each column takes 20 kN; M at the knee = 20 × 2.25 = 45;
  // the axial forces from the overturning about the hinge level: 40 × 3.75 / 12 = 12.5 kN.
  {
    const ap = await imp('js/modules/theory/approximate.calc.js');
    const J = (id, x, y, s, FX) => ({ id, x, y, support: s || 'free', FX: FX || '' });
    const tp = { mode: 'frame', method: 'portal', trussed: true,
      joints: [J('A', 0, 0, 'fixed'), J('B', 12, 0, 'fixed'), J('C', 0, 4.5), J('P', 4, 4.5), J('Q', 8, 4.5), J('D', 12, 4.5), J('E', 0, 6, null, 40), J('G', 4, 6), J('H', 8, 6), J('F', 12, 6)],
      members: [['AC', 'A', 'C', 'frame'], ['CE', 'C', 'E', 'frame'], ['BD', 'B', 'D', 'frame'], ['DF', 'D', 'F', 'frame'], ['CP', 'C', 'P', 'truss'], ['PQ', 'P', 'Q', 'truss'], ['QD', 'Q', 'D', 'truss'],
        ['EG', 'E', 'G', 'truss'], ['GH', 'G', 'H', 'truss'], ['HF', 'H', 'F', 'truss'], ['PG', 'P', 'G', 'truss'], ['QH', 'Q', 'H', 'truss'], ['EP', 'E', 'P', 'truss'], ['GQ', 'G', 'Q', 'truss'], ['QF', 'Q', 'F', 'truss']].map(([id, i, j, type]) => ({ id, i, j, type })) };
    const r = ap.run(tp), e = r.vals.end || {};
    const near = (a, b) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));
    t('trussed portal: column shears 20 kN, knee moment 45 kN·m, axial ±12.5 kN', r.result.ok !== false && near(e.AC.Vi, 20) && near(e.BD.Vi, 20) && near(e.AC.Mj, 45) && near(e.AC.Ni, 12.5) && near(e.BD.Ni, -12.5) && near(r.vals.R.A.M, 45));
    // a redundant member left in the truss: the method cannot fix every force and says so
    const tp2 = Object.assign({}, tp, { members: tp.members.concat([{ id: 'CG', i: 'C', j: 'G', type: 'truss' }]) });
    t('trussed portal with a redundant member stops', ap.run(tp2).result.ok === false);
  }
  // Review 2026-12-06 N5, N6: a truss member force from moving loads says T or C; equal segments are one range
  {
    const IC = await imp('js/modules/theory/influence.calc.js'), IP = (await imp('presets/theory-influence.js')).default;
    const run1 = (id) => { const p = IP.find((x) => x.id === id); return IC.solve(Object.assign({ mode: p.mode }, p.inputs)); };
    const ml5 = run1('ml-5'), bc = ml5.results.find((r) => /^BC max/.test(r.label));
    t('ML-5: BC max is labelled tension', bc && bc.label === 'BC max (T)' && Math.abs(bc.value - 222.5) < 0.05, bc ? bc.label + ' = ' + bc.value : 'missing');
    const il1 = run1('il-1'), st = il1.steps.find((s) => /Influence line of Ay/.test(s.title)), n = st ? st.substitution.filter((x) => x === 'Ay = ').length : 0;
    t('IL-1: the line of Ay is one range', n === 1, n + ' range(s)');
  }
  return out;
}
