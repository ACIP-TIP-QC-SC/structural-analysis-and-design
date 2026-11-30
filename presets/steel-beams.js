// Presets for steel/beams. W250x45 properties are stored as numbers.
export const meta = { module: 'steel/beams', calc: 'js/modules/steel/beams.calc.js' };
const sec = { shape: 'W250x45', Ag: 5703, Zx: 599.8e3, Sx: 530.9e3, ry: 34.8, J: 258.9e3, rts: 40.6, ho: 253.7, dsec: 267, tw: 7.6, bf: 148, tf: 13.0, bf2tf: 5.70, htw: 29.5, Ix: 70.759e6, Zy: 144.9e3, Sy: 94.23e3, kdes: 20.6, grade: 'A992', Fy: 345 };
const flex = Object.assign({}, sec, { axis: 'major', Lb: 1200, cbFrom: 'typed', Cb: 1.0, Mmax: 100, MA: 75, MB: 100, MC: 75, Mreq: 120 });
const shr = Object.assign({}, sec, { V: 250 });
const cf = (o) => Object.assign({}, sec, { loc: 'reaction', xEnd: 0, lb: 100, Ru: 150 }, o);
const w300 = { shape: 'W300x39', dsec: 310, tw: 5.8, tf: 9.7, kdes: 17.3, bf: 165 };
const dfl = Object.assign({}, sec, { defCase: 'simpleUniform', span: 6000, load: 12, limitRatio: 360 });
const X = (o) => Object.assign({}, flex, o);
const common = { Mp: 206.93, Lp: 1474.7, Lr: 4907.9 };
export default [
  { id: 'b1', test: 'ST-B1', name: 'Test: W250x45, Lb = 1.2 m (yielding)', mode: 'flexure', method: 'LRFD', inputs: X({}), expect: Object.assign({ zone: 'yielding', Mn: 206.93, LRFD: 186.24, ASD: 123.91, flangeLp: 9.1493, webLp: 90.53, flange: 'compact', web: 'compact' }, common), pass: true },
  { id: 'b2', test: 'ST-B2', name: 'Test: W250x45, Lb = 3 m (inelastic LTB)', mode: 'flexure', method: 'LRFD', inputs: X({ Lb: 3000 }), expect: Object.assign({ zone: 'inelastic', Mn: 171.96, LRFD: 154.76, ASD: 102.97, avail: 154.76 }, common), pass: true },
  { id: 'b3', test: 'ST-B3', name: 'Test: W250x45, Lb = 7 m (elastic LTB)', mode: 'flexure', method: 'ASD', inputs: X({ Lb: 7000, Mreq: 40 }), expect: Object.assign({ zone: 'elastic', Mn: 82.352, LRFD: 74.117, ASD: 49.312, avail: 49.312 }, common), pass: true },
  { id: 'b4', test: 'ST-B4', name: 'Test: W250x45, Lb = 3 m, Cb = 1.14', mode: 'flexure', method: 'LRFD', inputs: X({ Lb: 3000, Cb: 1.14 }), expect: { Mn: 196.03, LRFD: 176.43, ASD: 117.38 }, pass: true },
  { id: 'b7', name: 'Example: Cb from the moment diagram, Lb = 4 m', mode: 'flexure', method: 'LRFD', inputs: X({ Lb: 4000, cbFrom: 'moments', Mmax: 150, MA: 112.5, MB: 150, MC: 112.5, Mreq: 150 }) },
  { id: 'b5', test: 'ST-B5', name: 'Test: W250x45 shear strength (LRFD)', mode: 'shear', method: 'LRFD', inputs: shr, expect: { shearLimit: 53.93, Cv: 1.0, Vn: 420.04, LRFD: 420.04, ASD: 280.03, avail: 420.04 }, pass: true },
  { id: 'b5a', test: 'ST-B5a', name: 'Test: W250x45 shear strength (ASD)', mode: 'shear', method: 'ASD', inputs: Object.assign({}, shr, { V: 170 }), expect: { Vn: 420.04, avail: 280.03 }, pass: true },
  { id: 'b6', test: 'ST-B6', name: 'Test: deflection, 6 m simple span, 12 kN/m live load', mode: 'deflection', method: 'LRFD', inputs: dfl, expect: { delta: 14.309, limit: 16.667 }, pass: true, status: { Deflection: 'OK' } },
  { id: 'b6w', test: 'ST-B6w', name: 'Test: ST-B6 plus the W250x45 self-weight (0.439 kN/m)', mode: 'deflection', method: 'LRFD', inputs: Object.assign({}, dfl, { addSelf: true }), expect: { wSelf: 0.43918, deltaSelf: 0.52369, delta: 14.833, limit: 16.667 }, pass: true },
  { id: 'b6p', test: 'ST-B6p', name: 'Test: cantilever 2 m, 15 kN end load plus self-weight', mode: 'deflection', method: 'LRFD', inputs: Object.assign({}, dfl, { defCase: 'cantileverPoint', span: 2000, load: 15, limitRatio: 180, addSelf: true }), expect: { deltaSelf: 0.062067, delta: 2.8886 } },
  { id: 'b8', name: 'Example: cantilever 2 m with a 15 kN end load', mode: 'deflection', method: 'LRFD', inputs: Object.assign({}, dfl, { defCase: 'cantileverPoint', span: 2000, load: 15, limitRatio: 180 }) },
  // Concentrated forces (Section 510.10). Expected values from tools/web_concentrated_check.py.
  { id: 'c1', test: 'ST-WC1', name: 'Test: W250x45, end reaction, lb = 100 mm (lb/d > 0.2)', mode: 'concentrated', method: 'LRFD', inputs: cf({}), expect: { RnY: 397.233, RnC: 396.648, LRFDY: 397.233, LRFDC: 297.486, ASDY: 264.822, ASDC: 198.324 }, pass: true },
  { id: 'c2', test: 'ST-WC2', name: 'Test: W250x45, load 1 m from the end, lb = 100 mm', mode: 'concentrated', method: 'LRFD', inputs: cf({ loc: 'load', xEnd: 1000, Ru: 300 }), expect: { RnY: 532.266, RnC: 754.132, LRFDY: 532.266, LRFDC: 565.599, ASDY: 354.844, ASDC: 377.066 }, pass: true },
  { id: 'c3', test: 'ST-WC3', name: 'Test: W250x45, end reaction, lb = 40 mm (lb/d <= 0.2)', mode: 'concentrated', method: 'LRFD', inputs: cf({ lb: 40 }), expect: { RnY: 239.913, RnC: 301.427, LRFDY: 239.913, LRFDC: 226.071, ASDY: 159.942, ASDC: 150.714 }, pass: true },
  { id: 'c4', test: 'ST-WC4', name: 'Test: W300x39, end reaction 250 kN on 50 mm: stiffeners needed', mode: 'concentrated', method: 'LRFD', inputs: cf(Object.assign({}, w300, { lb: 50, Ru: 250 })), expect: { RnY: 186.593, RnC: 176.887, LRFDY: 186.593, LRFDC: 132.665, ASDY: 124.396, ASDC: 88.444 }, pass: false },
  { id: 'c5', test: 'ST-WC5', name: 'Test: ST-B1 with Vu = 200 kN and an 80 mm bearing length at the supports', mode: 'flexure', method: 'LRFD', inputs: X({ Vd: 200, lbSup: 80 }), expect: { Mn: 206.93, LRFD: 186.24, RnY: 344.793, LRFDC: 272.273 }, pass: true },
  { id: 'bd1', test: 'ST-BD1', name: 'Test: design, lightest W beam for Mu = 300 kN·m (Lb 3 m, Cb 1.14) and Vu = 200 kN', mode: 'flexure', method: 'LRFD', inputs: X({ task: 'design', searchType: 'all', Lb: 3000, Cb: 1.14, Mreq: 300, Vd: 200 }), expect: { shape: 'W400x54', passing: 249 }, pass: true },
  { id: 'bd2', test: 'ST-BD2', name: 'Test: design, lightest beam for L/360 under 20 kN/m on 8 m', mode: 'deflection', inputs: Object.assign({}, dfl, { task: 'design', searchType: 'all', span: 8000, load: 20 }), expect: { shape: 'W450x60', passing: 229 }, pass: true },
  { id: 'bd3', test: 'ST-BD3', name: 'Test: design, A36 beam web for Vu = 600 kN', mode: 'shear', method: 'LRFD', inputs: Object.assign({}, shr, { task: 'design', searchType: 'all', grade: 'A36', Fy: 248, V: 600 }), expect: { shape: 'W525x66', passing: 224 }, pass: true }
];
