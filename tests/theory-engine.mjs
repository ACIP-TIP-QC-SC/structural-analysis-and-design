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
  return out;
}
