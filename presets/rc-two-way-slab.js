// Presets for rc/two-way-slab.
export const meta = { module: 'rc/two-way-slab', calc: 'js/modules/rc/two-way-slab.calc.js' };
const th = { system: 'flat', fy: 420, ln: 5600, panel: 'extNoEdge', drop: false, afm: 1.2, beta: 1.25, h: null };
const mo = { l1: 6.0, l2: 5.0, c1: 500, c2: 500, h: 200, d: 160, fc: 28, fy: 420, db: 12, wD: 6.0, wL: 3.0, addSelf: false, span: 'interior', edge: 'noEdgeBeam', af1: 0, bt: 0, threeSpans: true, spansSimilar: true };
const pu = { c1: 500, c2: 500, d: 160, fc: 28, lambda: 1, location: 'interior', vuFrom: 'panel', Vu: 350, qu: 12, l1: 6.0, l2: 5.0, Msc: null };
const T = (o) => Object.assign({}, th, o), Mo = (o) => Object.assign({}, mo, o), P = (o) => Object.assign({}, pu, o);
export default [
  { id: 't1', test: 'TW-1', name: 'Test: flat plate thickness, fy 420, ℓn 5.6 m', mode: 'thickness', method: 'USD', inputs: T({}), expect: { extNoEdge: 186.67, extEdge: 169.7, interior: 169.7, hmin: 186.67, hUse: 190 }, pass: null },
  { id: 't1i', test: 'TW-1i', name: 'Test: same slab, interior panel', mode: 'thickness', method: 'USD', inputs: T({ panel: 'interior', h: 180 }), expect: { hmin: 169.7, hUse: 170 }, pass: true },
  { id: 't1b', test: 'TW-1b', name: 'Test: beams on all sides, αfm 1.2, β 1.25', mode: 'thickness', method: 'USD', inputs: T({ system: 'beams' }), expect: { hmin: 145.8 }, pass: null },
  { id: 't1c', test: 'TW-1c', name: 'Test: beams on all sides, αfm 2.5, β 1.25', mode: 'thickness', method: 'USD', inputs: T({ system: 'beams', afm: 2.5 }), expect: { hmin: 130.37 }, pass: null },
  { id: 't1d', name: 'Example: 150 mm slab, exterior panel (fails on purpose)', mode: 'thickness', method: 'USD', inputs: T({ h: 150 }) },
  { id: 'm1', test: 'TW-2', name: 'Test: flat plate 6 × 5 m, interior span', mode: 'moments', method: 'USD', inputs: Mo({}),
    expect: { qu: 12.0, ln: 5.5, Mo: 226.88, 'M.neg': 147.47, 'M.pos': 79.406, 'cs.neg': 110.6, 'cs.pos': 47.644, 'ms.neg': 36.867, 'ms.pos': 31.762, csWidth: 2.5, csIntNegAs: 1909.1, AsMin: 900, sMax: 400 }, pass: null },
  { id: 'm2', test: 'TW-2b', name: 'Test: the same panel as an end span without edge beam', mode: 'moments', method: 'USD', inputs: Mo({ span: 'end' }),
    expect: { 'M.extNeg': 58.988, 'M.pos': 117.98, 'M.intNeg': 158.81, 'cs.extNeg': 58.988, 'cs.pos': 70.785, 'cs.intNeg': 119.11 }, pass: null },
  { id: 'm1h', test: 'TW-2h', name: 'Test: TW-2 with h blank (h = 160 + 20 + 12 = 192)', mode: 'moments', method: 'USD', inputs: Mo({ h: null }),
    expect: { hAssumed: 192, qu: 12.0, Mo: 226.88, csIntNegAs: 1909.1, AsMin: 864, sMax: 384 }, pass: null },
  { id: 'm1d', test: 'TW-2d', name: 'Test: TW-2 with d blank (d = 200 − 20 − 12 = 168)', mode: 'moments', method: 'USD', inputs: Mo({ d: null }),
    expect: { dAssumed: 168, qu: 12.0, Mo: 226.88, AsMin: 900, sMax: 400 }, pass: null },
  { id: 'm3', name: 'Example: slab with beams, αf1 = 1.5, end span with edge beam', mode: 'moments', method: 'USD', inputs: Mo({ span: 'end', edge: 'allBeams', af1: 1.5, bt: 2.5, h: 180, d: 145, wD: 5.5 }) },
  { id: 'p1', test: 'TW-3', name: 'Test: punching at an interior column, 500 × 500', mode: 'punching', method: 'USD', inputs: P({}),
    expect: { Vu: 354.77, bo: 2640, vc: 1.7462, phiVc: 1.3096, vu: 0.8399, dc: 0.64132 }, status: { 'Punching shear': 'OK' }, pass: true },
  { id: 'p2', test: 'TW-3b', name: 'Test: the same column with Msc = 40 kN·m', mode: 'punching', method: 'USD', inputs: P({ Msc: 40 }),
    expect: { gammaF: 0.6, gammaV: 0.4, Jc: 3.1117e10, vuMax: 1.0096, dcM: 0.77088 }, dc: { 'Punching shear': 0.77088 }, pass: true },
  { id: 'p3', name: 'Example: edge column 400 × 400 with Vu = 340 kN (fails on purpose)', mode: 'punching', method: 'USD', inputs: P({ c1: 400, c2: 400, location: 'edge', vuFrom: 'typed', Vu: 340 }) }
];
