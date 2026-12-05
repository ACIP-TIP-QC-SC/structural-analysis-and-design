// Presets for steel/tension. Section properties are stored as numbers so results never depend on the shape list.
export const meta = { module: 'steel/tension', calc: 'js/modules/steel/tension.calc.js' };
const mem = { shape: 'W250x67', Ag: 8581, dsec: 257, bf: 204, rmin: 51.1, grade: 'A36', Fy: 248, Fu: 400, conn: 'bolted', bolt: 20, nHoles: 4, t: 15.7, nGauge: 0, sStag: 75, gStag: 75,
  Ucase: 'case7f', Utyped: 0.85, xbar: 25, Lconn: 150, Lweld: 200, wPlate: 150, P: 1500, Lmem: null };
const blk = { grade: 'A36', Fy: 248, Fu: 400, bsFrom: 'pattern', lines: 2, nPerLine: 3, pitch: 75, end: 40, gauge: 75, t: 12, bolt: 20, Agv: 4560, Anv: 3120, Ant: 612, Ubs: 1.0, P: 600 };
const M = (o) => Object.assign({}, mem, o), B = (o) => Object.assign({}, blk, o);
const t1 = { An: 7073.8, U: 0.90, Ae: 6366.4, PnYield: 2128.1, PnRupture: 2546.6, yLRFD: 1915.3, rLRFD: 1909.9, yASD: 1274.3, rASD: 1273.3, governing: 'rupture', holeWidth: 24 };
const t2 = { Agv: 4560, Anv: 3120, Ant: 612, rupturePath: 993.6, yieldPath: 923.33, Rn: 923.33, LRFD: 692.5, ASD: 461.66 };
// Staggered hole layout (hand-checked). Ellis's class problem (instructor's solution, 2026-12-04): A36 channel,
// Ag = 5545 mm², d = 360, tw = 8.4, tf = 12.6, bf = 90, 22 mm holes (+ 2 mm = 24 mm). Flange holes 60 mm from the back
// of the web; web holes 100, 180, 260 mm from the back of the top flange. Flange-to-web gauge = 100 + 60 − 12.6/2 − 8.4/2
// = 149.5; s² t / 4g across flange and web uses t = (12.6 + 8.4)/2 = 10.5. Critical A-C-E-F-H:
// An = 5545 − 2(24)(12.6) − 3(24)(8.4) + 2[20²/(4·149.5)]·10.5 + 2[30²/(4·80)]·8.4 = 4396.697 mm²; Pa = 400·4396.697/2 = 879.34 kN.
const H = (rows) => rows.map(([id, part, y, x]) => ({ id, part, y, x }));
const chHoles = H([['A', 'ftop', 60, 0], ['B', 'ftop', 60, 100], ['C', 'web', 100, 20], ['D', 'web', 100, 90], ['E', 'web', 180, 50], ['F', 'web', 260, 20], ['G', 'web', 260, 90], ['H', 'fbot', 60, 0], ['I', 'fbot', 60, 100]]);
const plHoles = H([['A', 'flange', 0, 0], ['B', 'flange', 0, 100], ['C', 'web', 149.5, 20], ['D', 'web', 149.5, 90], ['E', 'web', 229.5, 50], ['F', 'web', 309.5, 20], ['G', 'web', 309.5, 90], ['H', 'flange', 459, 0], ['I', 'flange', 459, 100]]);
const lay = (o) => M(Object.assign({ shape: 'custom', Ag: 5545, dsec: 360, bf: 90, tf: 12.6, tw: 8.4, rmin: null, holeLayout: 'layout', layShape: 'channel', holes: chHoles, holeFrom: 'typed', dHole: 22, holeW: 'plus2', tStag: 'mean', splicePl: false, Ucase: 'typed', Utyped: 1, P: 800 }, o));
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
  { id: 'td4', test: 'ST-TD4', name: 'Test: design, lightest WT, 4 M20 holes in the flange, Case 2 with x̄ = y from the table, ℓ = 150 mm, Pu = 800 kN, L = 4 m', mode: 'member', method: 'LRFD', inputs: M({ task: 'design', searchType: 'WT', nHoles: 4, Ucase: 'case2', Lconn: 150, P: 800, Lmem: 4000 }), expect: { shape: 'WT125x36.5', passing: 187 }, pass: true },
  { id: 'tl1', test: 'ST-TL1', name: 'Test: staggered channel (class example), 22 + 2 mm holes, t = (tf + tw)/2 across flange and web (ASD)', mode: 'member', method: 'ASD', inputs: lay({}),
    expect: { An: 4396.697, critPath: 'A-C-E-F-H', nPaths: 161, 'An_B-D-E-G-I': 4422.912, 'An_B-D-G-I': 4540.512, 'An_A-C-F-H': 4551.047, Ae: 4396.697, PnRupture: 1758.679, rASD: 879.34, holeWidth: 24 }, pass: true },
  { id: 'tl2', test: 'ST-TL2', name: 'Test: same channel typed as an equivalent plate (gauges 149.5, 80, 80, 149.5) (LRFD)', mode: 'member', method: 'LRFD', inputs: lay({ layShape: 'plate', holes: plHoles, P: 1200 }),
    expect: { An: 4396.697, critPath: 'A-C-E-F-H', 'An_B-D-E-G-I': 4422.912, holeWidth: 24, PnRupture: 1758.679, rLRFD: 1319.009, yLRFD: 1237.662 }, pass: true },
  { id: 'tl3', test: 'ST-TL3', name: 'Test: same channel, thinner part (tw) in s² t / (4g) across flange and web (ASD)', mode: 'member', method: 'ASD', inputs: lay({ tStag: 'thin' }),
    expect: { An: 4393.887, critPath: 'A-C-E-F-H' }, pass: true },
  { id: 'tl3a', test: 'ST-TL3a', name: 'Test: same channel, 22 mm used as the hole width (ASD)', mode: 'member', method: 'ASD', inputs: lay({ holeW: 'asis' }),
    expect: { An: 4497.497, critPath: 'A-C-E-F-H', holeWidth: 22 }, pass: true },
  { id: 'tl4', test: 'ST-TL4', name: 'Test: channel unfolded from its own gauges (d = 300, tf = 10, tw = 8), M20 (LRFD)', mode: 'member', method: 'LRFD',
    inputs: lay({ Ag: 4000, dsec: 300, bf: 90, tf: 10, tw: 8, layShape: 'channel', holeFrom: 'bolt', bolt: 20, holes: H([['A', 'ftop', 50, 0], ['B', 'web', 80, 40], ['C', 'web', 220, 40], ['D', 'fbot', 50, 0]]), P: 500 }),
    expect: { An: 3195.504, critPath: 'A-B-C-D', 'An_A-D': 3520, 'An_A-B-D': 3371.546, holeWidth: 24 }, pass: true },
  { id: 'tl5', test: 'ST-TL5', name: 'Test: angle, holes in both legs, gauge across the heel gA + gB − t (LRFD)', mode: 'member', method: 'LRFD',
    inputs: lay({ Ag: 3060, dsec: 152, bf: 102, t: 12.7, layShape: 'angle', holeFrom: 'bolt', bolt: 20, holes: H([['a', 'legA', 60, 0], ['b', 'legB', 64, 40]]), P: 500 }),
    expect: { An: 2496.042, critPath: 'a-b', 'An_a': 2755.2 }, pass: true },
  { id: 'tl6', test: 'ST-TL6', name: 'Test: I-shape, flange holes 50 mm each side of the web, web hole staggered 40 mm (LRFD)', mode: 'member', method: 'LRFD',
    inputs: lay({ Ag: 8000, dsec: 300, bf: 200, tf: 12, tw: 8, layShape: 'ishape', holeFrom: 'bolt', bolt: 20, holes: H([['A', 'ftop', 50, 0], ['W', 'web', 150, 40], ['B', 'fbot', 50, 0]]), P: 1000 }),
    expect: { An: 6738.474, critPath: 'A-W-B', 'An_A-B': 6848 }, pass: true }
];
