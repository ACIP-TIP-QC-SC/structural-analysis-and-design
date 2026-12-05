// Determinacy and stability (Structural Theory, hand-off THEORY 6.2). Pure calculation.
// Kassimali 3.4 (beams), 4.4 (trusses), 5.5 (frames); Hibbeler 2.4, 3.2.
import { S, recorder, check, verdictOf, blank, fail } from '../../core/steps.js';
import { buildModel } from './model.js';
import { theoryVerdict } from './common.js';
import { determinacy } from './statics.js';

export function compute(input) { return run(input).vals; }
export function solve(input) { return run(input).result; }

const WORD = { determinate: 'statically determinate', indeterminate: 'statically indeterminate', unstable: 'statically unstable' };

// Structure part of the diagram, shared by the group's drawings.
export function structureDiagram(md) {
  return {
    mode: md.mode, beam: md.beam, truss: md.truss,
    joints: md.joints.map((j) => ({ id: j.id, x: j.x, y: j.y, support: j.support, angle: j.angle, hinge: j.hinge, FX: j.FX, FY: j.FY, M: j.M })),
    members: md.members.map((m) => ({ id: m.id, i: m.i, j: m.j, type: m.type, ri: m.ri, rj: m.rj, L: m.L }))
  };
}

export function run(input) {
  const md = buildModel(input), vals = {};
  if (md.errors.length) return { vals: { error: md.errors[0] }, result: fail(md.errors, structureDiagram(md)) };
  const out = blank(), rec = recorder();
  out.warnings.push(...md.warnings);
  const det = determinacy(md);
  vals.det = { m: det.m, j: det.j, r: det.r, status: det.status, rank: det.rank, equations: det.equations, unknowns: det.unknowns };
  if ('ec' in det) vals.det.ec = det.ec;
  if (det.status !== 'unstable') vals.det.degree = det.degree;
  // unstable: geometric = true when the counts were satisfied (false otherwise, as the reference records it)
  if (det.status === 'unstable') vals.det.geometric = !!det.geometric;

  const cl = 'theory.st.determinacy';
  const rList = md.joints.filter((j) => j.support !== 'free').map((j) => j.id + ' ' + ({ pin: 2, rollerY: 1, rollerX: 1, fixed: 3, guidedX: 2, guidedY: 2, inclined: 1 }[j.support]));
  rec.add('Counts', ['m = number of members, j = number of joints, r = number of support reactions' + (md.truss ? '' : ', ec = number of equations of condition')],
    ['m = ' + det.m + ', j = ' + det.j + ', r = ' + det.r + (rList.length ? ' (' + rList.join(', ') + ')' : '') + (md.truss ? '' : ', ec = ' + det.ec + (det.ecAt && det.ecAt.length ? ' (' + det.ecAt.map((e) => e.joint + ' ' + e.ec).join(', ') + ')' : ''))],
    null, cl, md.truss ? 'An inclined roller counts as one reaction.' : 'At a joint where every one of k member ends is hinged and nothing holds the rotation, ec = k − 1; otherwise each hinged member end adds 1.');
  const lhs = det.lhs, rhs = det.rhs, cmp = lhs < rhs ? '<' : lhs === rhs ? '=' : '>';
  if (md.truss) rec.add('Count of unknowns and equations', ['compare m + r with 2j'], ['m + r = ' + det.m + ' + ' + det.r + ' = ' + lhs + ' ' + cmp + ' 2j = 2(' + det.j + ') = ' + rhs], null, cl);
  else {
    rec.add('Count of unknowns and equations', ['compare 3m + r with 3j + ec'], ['3m + r = 3(' + det.m + ') + ' + det.r + ' = ' + lhs + ' ' + cmp + ' 3j + ec = 3(' + det.j + ') + ' + det.ec + ' = ' + rhs], null, cl);
    if (md.beam) {
      const ie = det.r - (3 + det.ec);
      rec.add('Beam form (external)', ['compare r with 3 + ec'], ['r = ' + det.r + ' ' + (ie < 0 ? '<' : ie === 0 ? '=' : '>') + ' 3 + ec = ' + (3 + det.ec)], ['external degree ie = r − (3 + ec) = ' + ie], cl);
    }
  }
  const countWord = lhs < rhs ? 'statically unstable' : lhs === rhs ? 'statically determinate, if geometrically stable' : 'statically indeterminate to degree ' + (lhs - rhs) + ', if geometrically stable';
  rec.add('Classification by the counts', null, null, ['The counts say: ' + countWord + '.'], cl);
  rec.add('Geometric stability (rank of the equilibrium equations)',
    ['Write ΣFx = 0, ΣFy = 0' + (md.truss ? '' : ', ΣM = 0') + ' at every joint (moment equations at fully hinged joints are the equations of condition) and find how many are independent'],
    ['Equilibrium equations ' + det.equations + ', unknowns ' + det.unknowns + ', independent equations ' + det.rank],
    [det.rank < det.equations ? 'Only ' + det.rank + ' of the ' + det.equations + ' equations are independent: unstable.' : 'All ' + det.equations + ' equations are independent: stable.'],
    cl, 'A structure is stable when its equations of equilibrium can be satisfied for any loading.');
  let verdictLine;
  if (det.status === 'unstable') {
    verdictLine = det.geometric ? 'The counts are satisfied, but the arrangement is unstable: ' + det.reason : 'Statically unstable: ' + det.reason;
    rec.add('Conclusion', null, null, [verdictLine], cl, det.mechanism ? 'The dashed shape is a possible movement of the joints that no member or support resists.' : '');
  } else {
    verdictLine = det.status === 'determinate' ? 'Stable and statically determinate.' : 'Stable and statically indeterminate to degree ' + det.degree + '.';
    rec.add('Conclusion', null, null, [verdictLine, det.status === 'indeterminate' ? ' Degree i = ' + det.unknowns + ' − ' + det.equations + ' = ' + det.degree + '.' : ''], cl);
  }
  // Stable: every equation independent (ratio 0). Unstable: the dependent equations make it fail.
  out.checks.push(check('Stability (independent equations of equilibrium)', ['dependent equations', det.equations - det.rank, 'count'], ['allowed', 0, 'count'], det.status === 'unstable' ? 1 + det.equations - det.rank : 0, cl,
    { note: det.status === 'unstable' ? 'Unstable: the structure cannot carry every loading.' : WORD[det.status] + (det.status === 'indeterminate' ? ' to degree ' + det.degree : '') }));
  out.verdict = theoryVerdict(out.checks, ['STABLE', 'UNSTABLE'], verdictLine);
  out.results = [
    { label: 'Classification', symbol: '', value: det.status === 'unstable' ? (det.geometric ? 'Unstable (geometrically)' : 'Unstable') : det.status === 'determinate' ? 'Determinate' : 'Indeterminate', q: 'text' },
    { label: 'Degree of indeterminacy', symbol: 'i', value: det.status === 'unstable' ? '–' : String(det.degree), q: 'text' },
    { label: md.truss ? 'm + r' : '3m + r', symbol: '', value: String(lhs), q: 'text' },
    { label: md.truss ? '2j' : '3j + ec', symbol: '', value: String(rhs), q: 'text' }
  ];
  if (det.status === 'unstable') out.notes.push(verdictLine);
  out.steps = rec.steps;
  // for the Stress view of a stable structure: is each member needed for stability (removing it makes the structure
  // unstable) or redundant?
  const needed = det.status === 'unstable' ? null : md.members.map((mm, k) => {
    const md2 = Object.assign({}, md, { members: md.members.filter((q, n) => n !== k) });
    try { return determinacy(md2).status === 'unstable'; } catch (e) { return true; }
  });
  out.diagram = Object.assign(structureDiagram(md), { needed, det: { m: det.m, j: det.j, r: det.r, ec: det.ec, lhs, rhs, status: det.status, degree: det.degree, geometric: !!det.geometric, rank: det.rank, equations: det.equations, reason: det.reason || '' }, mechanism: det.mechanism || null,
    chips: [[md.truss ? 'm + r = ' + lhs + ', 2j = ' + rhs : '3m + r = ' + lhs + ', 3j + ec = ' + rhs], [verdictLine.split(':')[0].replace(/\.$/, '')]] });
  return { vals, result: out };
}
