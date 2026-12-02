// Presets for steel/tension. Section properties are stored as numbers so results never depend on the shape list.
export const meta = { module: 'steel/tension', calc: 'js/modules/steel/tension.calc.js' };
const mem = { shape: 'W250x67', Ag: 8581, dsec: 257, bf: 204, rmin: 51.1, grade: 'A36', Fy: 248, Fu: 400, conn: 'bolted', bolt: 20, nHoles: 4, t: 15.7, nGauge: 0, sStag: 75, gStag: 75,
  Ucase: 'case7f', Utyped: 0.85, xbar: 25, Lconn: 150, Lweld: 200, wPlate: 150, P: 1500, Lmem: null };
const blk = { grade: 'A36', Fy: 248, Fu: 400, bsFrom: 'pattern', lines: 2, nPerLine: 3, pitch: 75, end: 40, gauge: 75, t: 12, bolt: 20, Agv: 4560, Anv: 3120, Ant: 612, Ubs: 1.0, P: 600 };
const M = (o) => Object.assign({}, mem, o), B = (o) => Object.assign({}, blk, o);
const t1 = { An: 7073.8, U: 0.90, Ae: 6366.4, PnYield: 2128.1, PnRupture: 2546.6, yLRFD: 1915.3, rLRFD: 1909.9, yASD: 1274.3, rASD: 1273.3, governing: 'rupture', holeWidth: 24 };
const t2 = { Agv: 4560, Anv: 3120, Ant: 612, rupturePath: 993.6, yieldPath: 923.33, Rn: 923.33, LRFD: 692.5, ASD: 461.66 };
export default [
  { id: 't1', test: 'ST-T1', name: 'Test: W250x67, A36, M20 bolts in the flanges (LRFD)', mode: 'member', method: 'LRFD', inputs: M({}), expect: Object.assign({ availRupture: 1909.9 }, t1), pass: true, governing: 'Rupture' },
  { id: 't1a', test: 'ST-T1a', name: 'Test: W250x67, A36, M20 bolts in the flanges (ASD)', mode: 'member', method: 'ASD', inputs: M({ P: 1000 }), expect: Object.assign({ availRupture: 1273.3, availYield: 1274.3 }, t1), pass: true },
  { id: 't3', name: 'Example: welded plate 150 × 12, longitudinal welds', mode: 'member', method: 'LRFD', inputs: M({ shape: 'custom', Ag: 1800, dsec: 150, bf: 12, rmin: 3.46, conn: 'welded', Ucase: 'case4', Lweld: 250, wPlate: 150, P: 350 }) },
  { id: 'b1', test: 'ST-T2', name: 'Test: block shear, 12 mm plate, 2 lines of 3 M20 bolts (LRFD)', mode: 'block', method: 'LRFD', inputs: B({}), expect: Object.assign({ avail: 692.5 }, t2), pass: true },
  { id: 'b1a', test: 'ST-T2a', name: 'Test: block shear, same plate (ASD)', mode: 'block', method: 'ASD', inputs: B({ P: 400 }), expect: Object.assign({ avail: 461.66 }, t2), pass: true },
  { id: 'b2', name: 'Example: block shear from typed areas', mode: 'block', method: 'LRFD', inputs: B({ bsFrom: 'typed', Agv: 3000, Anv: 2100, Ant: 500, Ubs: 1.0, P: 450 }) },
  { id: 'td1', test: 'ST-TD1', name: 'Test: design, lightest W tension member, 4 M20 holes, Pu = 1500 kN, L = 6 m', mode: 'member', method: 'LRFD', inputs: M({ task: 'design', searchType: 'W', P: 1500, Lmem: 6000 }), expect: { shape: 'W350x57', passing: 247 }, pass: true },
  { id: 'td2', test: 'ST-TD2', name: 'Test: design, lightest single angle, 1 M20 hole, Case 8 (U = 0.80), Pu = 400 kN', mode: 'member', method: 'LRFD', inputs: M({ task: 'design', searchType: 'L', nHoles: 1, Ucase: 'case8a', P: 400, Lmem: 3000 }), expect: { shape: 'L153x89x8', passing: 77 }, pass: true },
  { id: 't4', test: 'ST-T3', name: 'Test: double angle 2L102x102x10x9 (2L4X4X3/8X3/8), 2 M20 holes, Case 2 with x̄ = 28.7 mm, ℓ = 150 mm (LRFD)', mode: 'member', method: 'LRFD',
    inputs: M({ shape: '2L102x102x10x9', Ag: 3690, dsec: 102, bf: null, rmin: 31.2, nHoles: 2, t: 9.53, Ucase: 'case2', xbar: 28.7, Lconn: 150, P: 700 }),
    expect: { An: 3232.56, U: 0.80867, Ae: 2614.06, PnYield: 915.12, PnRupture: 1045.63, yLRFD: 823.61, rLRFD: 784.22, governing: 'rupture', holeWidth: 24 }, pass: true, governing: 'Rupture' },
  { id: 'td3', test: 'ST-TD3', name: 'Test: design, lightest double angle, 2 M20 holes (one per angle), Case 2 with x̄ from the table, ℓ = 150 mm, Pu = 600 kN, L = 4 m', mode: 'member', method: 'LRFD', inputs: M({ task: 'design', searchType: '2L', nHoles: 2, Ucase: 'case2', Lconn: 150, P: 600, Lmem: 4000 }), expect: { shape: '2L89x64x10LLBB', passing: 441 }, pass: true },
  { id: 'td4', test: 'ST-TD4', name: 'Test: design, lightest WT, 4 M20 holes in the flange, Case 2 with x̄ = y from the table, ℓ = 150 mm, Pu = 800 kN, L = 4 m', mode: 'member', method: 'LRFD', inputs: M({ task: 'design', searchType: 'WT', nHoles: 4, Ucase: 'case2', Lconn: 150, P: 800, Lmem: 4000 }), expect: { shape: 'WT125x36.5', passing: 187 }, pass: true }
];
