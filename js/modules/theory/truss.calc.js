// Trusses: method of joints and method of sections (Structural Theory, hand-off THEORY 6.4). Pure calculation.
// Kassimali 4.5 (joints, zero-force members), 4.6 (sections); Hibbeler 3.4 to 3.6.
import { u, recorder, verdictOf, fail } from '../../core/steps.js';
import { determinateRun, determinacyStep, staticsChecks, theoryVerdict } from './common.js';
import { shapeData } from './common.js';
import { writeReactions, writeJoints, writeSections, zeroForce, arrowOf, reactionUnknowns } from './equations.js';

export function compute(input) { return run(input).vals; }
export function solve(input) { return run(input).result; }

export function run(input) {
  const R0 = determinateRun(Object.assign({}, input, { mode: 'truss' }));
  if (R0.stop) return { vals: R0.vals, result: R0.stop };
  const { md, det, st, cc, out, vals, dia } = R0;
  const rec = recorder();
  determinacyStep(rec, md, det);
  const N = md.members.map((mm, k) => -st.ends[k][0]);
  vals.R = {}; Object.entries(st.reac).forEach(([id, r]) => { vals.R[id] = Object.assign({}, r); });
  vals.N = {}; md.members.forEach((mm, k) => { vals.N[mm.id] = N[k]; });
  const cutSpec = (input.sections || []).find((s) => s && Array.isArray(s.cut) && s.cut.length);
  const sectionsMode = input.mode === 'sections' || !!cutSpec;
  let where = {}, cut = null;
  if (sectionsMode) {
    if (!cutSpec) return { vals, result: fail(['Method of sections: pick the members the section cuts (two or three; four in a K truss).'], dia()) };
    // the reactions only when the kept part has supports: decided inside writeSections; write them first when needed
    const tmp = recorder(), sec = writeSections(tmp, md, N, st.reac, cutSpec.cut.map(String), cutSpec.keep);
    if (!sec.ok) return { vals, result: fail([sec.error], dia()) };
    if ([...sec.joints].some((n) => md.joints[n].support !== 'free')) writeReactions(rec, md, st.reac);
    tmp.steps.forEach((s) => rec.steps.push(s));
    cut = { members: sec.cut.map((k) => md.members[k].id), keep: [...sec.joints].map((n) => md.joints[n].id) };
    sec.cut.forEach((k) => { where[k] = 'section'; });
  } else {
    writeReactions(rec, md, st.reac);
    where = writeJoints(rec, md, N, st.reac);
  }
  staticsChecks(out, md, st, cc);
  out.verdict = theoryVerdict(out.checks);
  const big = Math.max(1e-12, ...N.map(Math.abs)), tc = (x) => (Math.abs(x) <= 1e-9 * big ? '0' : x > 0 ? 'T' : 'C');
  const zf = new Set(zeroForce(md).map((z) => z.member));
  out.results = reactionUnknowns(md).map((r) => { const val = (st.reac[md.joints[r.joint].id] || {})[r.dir]; return { label: r.name + ' ' + arrowOf(r, val || 0), symbol: '', value: Math.abs(val || 0), q: 'force' }; });
  const show = cut ? md.members.map((m, k) => k).filter((k) => cut.members.includes(md.members[k].id)) : md.members.map((m, k) => k);
  out.diagram = Object.assign(dia(), {
    reac: st.reac, solved: true, N, cut, shape: shapeData(md, cc), zero: [...zf].map((k) => md.members[k].id),
    tables: [{ title: cut ? 'Forces in the cut members' : 'Member forces', head: ['Member', 'Force', '', 'Found at'], rows: show.map((k) => ({ cells: [md.members[k].id, u(Math.abs(N[k]), 'force'), tc(N[k]) === 'T' ? 'Tension' : tc(N[k]) === 'C' ? 'Compression' : 'Zero force', where[k] ? (where[k] === 'section' ? 'section' : 'joint ' + where[k]) : '–'] })),
      note: cut ? 'The other member forces follow from the method of joints (Method of joints tab).' : 'Tension positive; zero-force members found first are dashed in the drawing.' }],
    chips: [['m + r = ' + det.lhs + ', 2j = ' + det.rhs], [cut ? 'section through ' + cut.members.join(', ') : 'method of joints']]
  });
  out.steps = rec.steps;
  return { vals, result: out };
}
