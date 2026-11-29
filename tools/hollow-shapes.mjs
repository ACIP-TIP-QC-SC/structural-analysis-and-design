// Section properties of rectangular HSS, round HSS and steel pipe from their dimensions.
// Usage:  node tools/hollow-shapes.mjs            prints CSV rows (columns of data/steel-shapes.csv)
//         node tools/hollow-shapes.mjs --check    compares with values printed in the AISC tables
//
// Conventions of the AISC Steel Construction Manual (Part 1):
//  - design wall thickness t = 0.93 x nominal thickness (ASTM A500 HSS and ASTM A53 pipe);
//  - rectangular HSS: outside corner radius 2t, inside corner radius t (properties use the rounded corners);
//  - flat widths for slenderness: b = B - 3t, h = H - 3t;
//  - torsional constant of a closed section: J = 4 Ap^2 t / p on the wall midline (Bredt), rectangular HSS
//    with midline corner radius 1.5t; round sections J = 2I;
//  - nominal mass from the nominal thickness and 7850 kg/m3.
// Units out: as data/steel-shapes.csv (A mm2, lengths mm, I 1e6 mm4, S and Z 1e3 mm3, J 1e3 mm4, W kg/m).
const IN = 25.4;
const frac = (s) => s.split('-').reduce((a, p) => a + (p.includes('/') ? Number(p.split('/')[0]) / Number(p.split('/')[1]) : Number(p)), 0);

// Rectangular HSS: H (depth, along y) x B (width) x t, inches. Integrates the width w(y) of the hollow section.
export function rectHSS(H, B, tn) {
  const t = 0.93 * tn, ro = 2 * t, ri = t;
  const width = (y, Hh, Bb, r) => { const a = Math.abs(y); if (a > Hh / 2) return 0; const c = Hh / 2 - r; if (a <= c) return Bb; const k = a - c; return Bb - 2 * (r - Math.sqrt(Math.max(0, r * r - k * k))); };
  const w = (y, HH, BB) => width(y, HH, BB, ro) - width(y, HH - 2 * t, BB - 2 * t, ri);
  const props = (HH, BB) => {
    const n = 4000, dy = HH / n; let A = 0, I = 0, Q = 0;
    for (let i = 0; i < n; i++) { const y = -HH / 2 + (i + 0.5) * dy, wy = w(y, HH, BB); A += wy * dy; I += wy * y * y * dy; if (y > 0) Q += wy * y * dy; }
    return { A, I, S: I / (HH / 2), Z: 2 * Q, r: Math.sqrt(I / A) };
  };
  const x = props(H, B), yy = props(B, H);
  const rm = 1.5 * t, Ap = (H - t) * (B - t) - (4 - Math.PI) * rm * rm, p = 2 * (H - t) + 2 * (B - t) - 2 * (4 - Math.PI) * rm;
  const J = (4 * Ap * Ap * t) / p;
  const Anom = (() => { const T = tn, o = 2 * T, i = T; const a = H * B - (4 - Math.PI) * o * o, b = (H - 2 * T) * (B - 2 * T) - (4 - Math.PI) * i * i; return a - b; })();
  return { t, A: x.A, Ix: x.I, Sx: x.S, Zx: x.Z, rx: x.r, Iy: yy.I, Sy: yy.S, Zy: yy.Z, ry: yy.r, J, b_t: (B - 3 * t) / t, h_t: (H - 3 * t) / t, Anom };
}
// Round HSS and pipe: outside diameter D and nominal wall tn, inches.
export function roundHSS(D, tn) {
  const t = 0.93 * tn, Di = D - 2 * t;
  const A = (Math.PI / 4) * (D * D - Di * Di), I = (Math.PI / 64) * (D ** 4 - Di ** 4), Z = (D ** 3 - Di ** 3) / 6;
  const Anom = (Math.PI / 4) * (D * D - (D - 2 * tn) ** 2);
  return { t, A, Ix: I, Sx: I / (D / 2), Zx: Z, rx: Math.sqrt(I / A), Iy: I, Sy: I / (D / 2), Zy: Z, ry: Math.sqrt(I / A), J: 2 * I, D_t: D / t, Anom };
}

// Sizes: square and rectangular HSS (H x B, wall thicknesses), round HSS, pipe (nominal size: OD, Std, XS, XXS walls).
const RECT = [
  ['3x3', '3/16 1/4'], ['3-1/2x3-1/2', '3/16 1/4 5/16'], ['4x4', '3/16 1/4 5/16 3/8 1/2'], ['5x5', '1/4 5/16 3/8 1/2'],
  ['6x6', '1/4 5/16 3/8 1/2 5/8'], ['7x7', '1/4 5/16 3/8 1/2 5/8'], ['8x8', '1/4 5/16 3/8 1/2 5/8'], ['9x9', '5/16 3/8 1/2 5/8'],
  ['10x10', '5/16 3/8 1/2 5/8'], ['12x12', '3/8 1/2 5/8'], ['14x14', '3/8 1/2 5/8'], ['16x16', '3/8 1/2 5/8'],
  ['4x2', '3/16 1/4'], ['5x3', '1/4 5/16 3/8 1/2'], ['6x3', '1/4 5/16 3/8 1/2'], ['6x4', '1/4 5/16 3/8 1/2'], ['8x4', '1/4 5/16 3/8 1/2'],
  ['8x6', '1/4 5/16 3/8 1/2'], ['10x4', '1/4 5/16 3/8 1/2'], ['10x6', '1/4 5/16 3/8 1/2 5/8'], ['10x8', '5/16 3/8 1/2 5/8'],
  ['12x6', '5/16 3/8 1/2 5/8'], ['12x8', '5/16 3/8 1/2 5/8'], ['14x6', '3/8 1/2 5/8'], ['14x10', '3/8 1/2 5/8'], ['16x8', '3/8 1/2 5/8'],
  ['16x12', '3/8 1/2 5/8'], ['20x12', '1/2 5/8']
];
const ROUND = [['4.500', '0.237'], ['5.563', '0.258'], ['6.625', '0.280 0.432'], ['8.625', '0.322 0.500'], ['10.750', '0.365 0.500'],
  ['12.750', '0.375 0.500'], ['14.000', '0.375 0.500'], ['16.000', '0.375 0.500'], ['18.000', '0.500'], ['20.000', '0.500']];
const PIPE = [ // nominal size, OD (in), Std, XS, XXS walls (in): ASME B36.10
  ['1/2', 0.840, 0.109, 0.147], ['3/4', 1.050, 0.113, 0.154], ['1', 1.315, 0.133, 0.179], ['1-1/4', 1.660, 0.140, 0.191],
  ['1-1/2', 1.900, 0.145, 0.200], ['2', 2.375, 0.154, 0.218, 0.436], ['2-1/2', 2.875, 0.203, 0.276, 0.552], ['3', 3.500, 0.216, 0.300, 0.600],
  ['3-1/2', 4.000, 0.226, 0.318], ['4', 4.500, 0.237, 0.337, 0.674], ['5', 5.563, 0.258, 0.375, 0.750], ['6', 6.625, 0.280, 0.432, 0.864],
  ['8', 8.625, 0.322, 0.500, 0.875], ['10', 10.750, 0.365, 0.500], ['12', 12.750, 0.375, 0.500]
];
const DN = { '1/2': 15, '3/4': 20, '1': 25, '1-1/4': 32, '1-1/2': 40, '2': 50, '2-1/2': 65, '3': 80, '3-1/2': 90, '4': 100, '5': 125, '6': 150, '8': 200, '10': 250, '12': 300 };

const HEAD = 'designation,type,us_name,W,A,d,bf,tw,tf,kdes,k1,bf_2tf,h_tw,Ix,Zx,Sx,rx,Iy,Zy,Sy,ry,J,Cw,rts,ho,x,eo,xp,b,t,y,yp,Iz,rz,Sz,tan_a'.split(',');
const r3 = (v, n = 4) => Number(v.toPrecision(n));
const mm = (inch) => Math.round(inch * IN * 10) / 10;
function row(o) { return HEAD.map((k) => (o[k] == null ? '' : o[k])).join(','); }
function siRow(designation, type, us, Dy, Bx, p) {
  return row({ designation, type, us_name: us, W: r3(p.Anom * IN * IN * 7.85e-3), A: Math.round(p.A * IN * IN), d: mm(Dy), bf: mm(Bx), tw: r3(p.t * IN, 3), tf: r3(p.t * IN, 3),
    bf_2tf: r3(p.b_t != null ? p.b_t : p.D_t, 3), h_tw: r3(p.h_t != null ? p.h_t : p.D_t, 3),
    Ix: r3(p.Ix * IN ** 4 / 1e6), Zx: r3(p.Zx * IN ** 3 / 1e3), Sx: r3(p.Sx * IN ** 3 / 1e3), rx: r3(p.rx * IN, 3),
    Iy: r3(p.Iy * IN ** 4 / 1e6), Zy: r3(p.Zy * IN ** 3 / 1e3), Sy: r3(p.Sy * IN ** 3 / 1e3), ry: r3(p.ry * IN, 3), J: r3(p.J * IN ** 4 / 1e3), t: r3(p.t * IN, 3) });
}
export function rows() {
  const out = [];
  RECT.forEach(([hb, ts]) => {
    const [Hs, Bs] = hb.split('x'), H = frac(Hs), B = frac(Bs);
    ts.split(' ').forEach((ts1) => { const tn = frac(ts1); out.push(siRow('HSS' + Math.round(H * IN) + 'x' + Math.round(B * IN) + 'x' + r3(tn * IN, 3), 'HSS', 'HSS' + Hs.toUpperCase() + 'X' + Bs.toUpperCase() + 'X' + ts1, H, B, rectHSS(H, B, tn))); });
  });
  ROUND.forEach(([Ds, ts]) => ts.split(' ').forEach((ts1) => { const D = Number(Ds), tn = Number(ts1); out.push(siRow('HSS' + r3(D * IN, 4) + 'x' + r3(tn * IN, 2), 'HSSR', 'HSS' + Ds + 'X' + ts1, D, D, roundHSS(D, tn))); }));
  PIPE.forEach(([ns, D, ...walls]) => walls.forEach((tn, k) => { const g = ['STD', 'XS', 'XXS'][k]; out.push(siRow('PIPE' + DN[ns] + g, 'PIPE', 'Pipe' + ns + g, D, D, roundHSS(D, tn))); }));
  return out;
}

if (process.argv.includes('--check')) {
  // AISC Manual Table 1-12 values (in, in2, in4, in3).
  const REF = [['8x8x1/2', 8, 8, 0.5, { t: 0.465, A: 13.5, Ix: 125, Sx: 31.2, Zx: 37.5, rx: 3.04, J: 204, b_t: 14.2 }],
    ['6x6x3/8', 6, 6, 0.375, { t: 0.349, A: 7.58, Ix: 39.5, Sx: 13.2, Zx: 15.8, rx: 2.28, J: 64.6, b_t: 14.2 }],
    ['4x4x1/4', 4, 4, 0.25, { t: 0.233, A: 3.37, Ix: 7.80, Sx: 3.90, Zx: 4.69, rx: 1.52, J: 12.8, b_t: 14.2 }],
    ['10x10x5/8', 10, 10, 0.625, { t: 0.581, A: 21.0, Ix: 304, Sx: 60.8, Zx: 73.2, rx: 3.80, J: 498, b_t: 14.2 }]];
  let worst = 0;
  REF.forEach(([n, H, B, tn, ref]) => {
    const p = rectHSS(H, B, tn);
    const line = Object.keys(ref).map((k) => { const e = (p[k] - ref[k]) / ref[k]; worst = Math.max(worst, Math.abs(e)); return k + ' ' + p[k].toFixed(3) + ' / ' + ref[k] + ' (' + (100 * e).toFixed(2) + '%)'; });
    console.log('HSS' + n + ': ' + line.join(', '));
  });
  const pp = roundHSS(6.625, 0.28);
  console.log('Pipe6Std: A ' + pp.A.toFixed(2) + ' / 5.20, I ' + pp.Ix.toFixed(1) + ' / 26.5, r ' + pp.rx.toFixed(2) + ' / 2.25');
  console.log('largest difference ' + (100 * worst).toFixed(2) + '%');
  process.exit(worst < 0.01 ? 0 : 1);
} else if (process.argv[1] && process.argv[1].endsWith('hollow-shapes.mjs')) {
  console.log(rows().join('\n'));
}
