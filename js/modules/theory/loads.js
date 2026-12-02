// Structural Theory engine: member loads (hand-off THEORY 4.4, 4.10). Pure, no rounding.
//
// A member load item is in local components (x along i → j, y 90° counterclockwise from x):
//   { k: 'px' | 'py', a, P }            point force component at a from i
//   { k: 'm', a, C }                    couple, + counterclockwise
//   { k: 'wx' | 'wy', a, b, w1, w2 }    linear distributed component from a to b
// Every item also carries src (the index of the input load) for the drawings.

const DEG = Math.PI / 180;
export const num = (v, d = 0) => (v === '' || v == null || !isFinite(Number(v)) ? d : Number(v));
const blank = (v) => v === '' || v == null;

// Unit direction of a load in member local components. angle: degrees (default −90); dir 'global' (from +X)
// or 'local' (from the member axis i → j, so −90 is perpendicular toward the right-hand side).
export function localDir(m, ld) {
  const a = num(ld.angle, -90) * DEG;
  if (ld.dir === 'local') return [Math.cos(a), Math.sin(a)];
  const gx = Math.cos(a), gy = Math.sin(a);
  return [gx * m.c + gy * m.s, -gx * m.s + gy * m.c];
}

// Items of one input load on member m (a, b: positions from i; defaults from the load).
export function memberItems(m, ld, src, a0, b0) {
  const out = [];
  if (ld.type === 'point') {
    const [ux, uy] = localDir(m, ld), P = num(ld.P), a = a0 != null ? a0 : num(ld.a);
    out.push({ k: 'px', a, P: P * ux, src }, { k: 'py', a, P: P * uy, src });
  } else if (ld.type === 'couple') {
    out.push({ k: 'm', a: a0 != null ? a0 : num(ld.a), C: num(ld.C), src });
  } else if (ld.type === 'dist') {
    const [ux, uy] = localDir(m, ld);
    const a = a0 != null ? a0 : num(ld.a), b = b0 != null ? b0 : blank(ld.b) ? m.L : num(ld.b);
    let w1 = num(ld.w1), w2 = blank(ld.w2) ? w1 : num(ld.w2);
    if (ld.per === 'projected' && ld.dir !== 'local') {
      // per unit of horizontal projection for a vertical load (vertical projection for a horizontal load)
      const ang = num(ld.angle, -90) * DEG, f = Math.abs(Math.sin(ang)) > 0.5 ? Math.abs(m.c) : Math.abs(m.s);
      w1 *= f; w2 *= f;
    }
    out.push({ k: 'wx', a, b, w1: w1 * ux, w2: w2 * ux, src }, { k: 'wy', a, b, w1: w1 * uy, w2: w2 * uy, src });
  }
  return out;
}

// A trapezoid from wa at a to wb at b as a rectangle and a triangle: [[resultant, position], ...].
export const triangleParts = (a, b, wa, wb) => [[wa * (b - a), a + (b - a) / 2], [(wb - wa) * (b - a) / 2, a + 2 * (b - a) / 3]];

// Resultants of a member's items: { Px, Py, Mo } (Mo: counterclockwise moment of the loads about end i).
export function resultants(items) {
  let Px = 0, Py = 0, Mo = 0;
  items.forEach((it) => {
    if (it.k === 'py') { Py += it.P; Mo += it.P * it.a; }
    else if (it.k === 'px') Px += it.P;
    else if (it.k === 'm') Mo += it.C;
    else triangleParts(it.a, it.b, it.w1, it.w2).forEach(([w, x]) => { if (it.k === 'wy') { Py += w; Mo += w * x; } else Px += w; });
  });
  return { Px, Py, Mo };
}

// Forces the imaginary supports (pin at i, transverse roller at j, every axial load taken at i) exert on the
// member, local [Rix, Riy, Mi, Rjx, Rjy, Mj] (hand-off 4.4).
export function simpleBeam(m) {
  const { Px, Py, Mo } = resultants(m.items), L = m.L;
  const Rjy = -Mo / L, Riy = -Py - Rjy;
  return [-Px, Riy, 0, 0, Rjy, 0];
}

// ---- fixed-end forces by exact integration (Gauss-Legendre, 10 points: exact for the polynomials involved).
const GP = [-0.9739065285171717, -0.8650633666889845, -0.6794095682990244, -0.4333953941292472, -0.1488743389816312, 0.1488743389816312, 0.4333953941292472, 0.6794095682990244, 0.8650633666889845, 0.9739065285171717];
const GW = [0.0666713443086881, 0.1494513491505806, 0.2190863625159820, 0.2692667193099963, 0.2955242247147529, 0.2955242247147529, 0.2692667193099963, 0.2190863625159820, 0.1494513491505806, 0.0666713443086881];
export function hermite(x, L) {
  const s = x / L;
  return { N: [1 - 3 * s * s + 2 * s ** 3, L * (s - 2 * s * s + s ** 3), 3 * s * s - 2 * s ** 3, L * (-s * s + s ** 3)],
    dN: [(-6 * s + 6 * s * s) / L, 1 - 4 * s + 3 * s * s, (6 * s - 6 * s * s) / L, -2 * s + 3 * s * s] };
}
// Consistent nodal loads, local [fix, fiy, mi, fjx, fjy, mj] (equal to minus the fixed-end forces).
export function nodalLoads(L, items) {
  const f = [0, 0, 0, 0, 0, 0], T = [1, 2, 4, 5];
  items.forEach((it) => {
    if (it.k === 'wx' || it.k === 'wy') {
      const { a, b, w1, w2 } = it;
      if (!(b > a)) return;
      for (let g = 0; g < 10; g++) {
        const x = ((b - a) / 2) * GP[g] + (a + b) / 2, w = w1 + ((w2 - w1) * (x - a)) / (b - a), W = (w * GW[g] * (b - a)) / 2;
        if (it.k === 'wy') { const { N } = hermite(x, L); T.forEach((d, n) => { f[d] += N[n] * W; }); }
        else { f[0] += (1 - x / L) * W; f[3] += (x / L) * W; }
      }
    } else if (it.k === 'py') { const { N } = hermite(it.a, L); T.forEach((d, n) => { f[d] += N[n] * it.P; }); }
    else if (it.k === 'px') { f[0] += (1 - it.a / L) * it.P; f[3] += (it.a / L) * it.P; }
    else if (it.k === 'm') { const { dN } = hermite(it.a, L); T.forEach((d, n) => { f[d] += dN[n] * it.C; }); }
  });
  return f;
}
// Fixed-end forces acting on the member (both ends clamped), local; FEM = f[2], f[5] (counterclockwise +).
export const fixedEnd = (L, items) => nodalLoads(L, items).map((x) => -x);
