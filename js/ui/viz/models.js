// Builds the 3D, stress and animation model for each module from its SI inputs and result.
// Pure functions (no DOM, no three.js), so they can be tested in node.
//
// Coordinates are metres: x along the member, y up, z across. A model is
//   { parts, bounds, hasRebar, stress: { label, q, f(x,y,z,part,lam) } | null,
//     disp(x,y,z,part,s) -> [dx,dy,dz], cracks, loads, lamEnd, fails, failText, ampText, note, noAnim }
// where s = { lam, lamEnd, r = lam / lamEnd, brk } and lam is the load as a fraction of the design load.
// Stress values are illustrative (simple elastic distributions driven by the computed results).
// The failure load is the design load divided by the governing demand/capacity ratio.

import { determinacyModel, shearMomentModel, trussModel, deflectionModel, influenceModel, indeterminateModel, approximateModel, cablesArchesModel } from '../../modules/theory/viz.js';
import { geomPoints, geomPad, TUBE, hoop, crossTie, helix, extX, extY, EXT, steelSection, inWeb, shapeType, bolt, filletWeld, hookedBar, rect as rect2, circle as circle2, extUp } from './geom.js';

const PI = Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const pos = (v, d) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : d);
const m = (mmVal, dmm) => pos(mmVal, dmm) / 1000;
const Ab = (db) => (PI * db * db) / 4;
const Ec = (fc) => 4700 * Math.sqrt(fc);

// ---- geometry helpers
const BX = (x0, x1, y0, y1, z0, z1, seg) => ({ type: 'box', min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)], seg: seg || [1, 1, 1] });
const CY = (a, b, r, seg, radial) => ({ type: 'cyl', a, b, r, seg: seg || 1, radial: radial || 8 });
const P = (geoms, mat, extra) => Object.assign({ geoms: Array.isArray(geoms) ? geoms : [geoms], mat }, extra || {});
const sg = (len, per, lo, hi) => clamp(Math.round(len / per), lo || 1, hi || 60);

function bounds(parts) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const add = (p, r) => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i] - r); hi[i] = Math.max(hi[i], p[i] + r); } };
  parts.forEach((pt) => pt.geoms.forEach((g) => { const r = geomPad(g); geomPoints(g).forEach((p) => add(p, r)); }));
  return [lo, hi];
}
function rot(x, y, px, py, a) {
  const c = Math.cos(a), s = Math.sin(a), dx = x - px, dy = y - py;
  return [px + dx * c - dy * s - x, py + dx * s + dy * c - y];
}
// Load-deflection curve: stiffness drops as the member nears failure.
const curve = (r) => (r + 0.6 * Math.pow(clamp(r, 0, 1.5), 4)) / 1.6;

// ---- reading results
function rv(R, re, d) {
  const x = (R.results || []).find((v) => re.test(v.symbol || '') || re.test(v.label || ''));
  return x && typeof x.value === 'number' && isFinite(x.value) ? x.value : d;
}
const NOT_STRENGTH = /minimum|maximum|spacing|size|ratio|number of bars|ductility|middle third|effective depth|development|embedment|^thickness$|not negative|magnifier|deflection|threshold|area|anchorage|slenderness|clear/i;
function governing(R, prefer) {
  const ch = (R.checks || []).filter((c) => typeof c.dc === 'number' && isFinite(c.dc) && c.dc > 0 && !NOT_STRENGTH.test(c.name));
  if (!ch.length) return null;
  const pick = prefer ? ch.filter((c) => prefer.test(c.name)) : ch;
  return (pick.length ? pick : ch).reduce((a, b) => (b.dc > a.dc ? b : a));
}
function failInfo(g, what) {
  if (!g) return null;
  const lamEnd = clamp(1 / g.dc, 0.05, 50);
  const at = g.dc > 1 ? Math.round(100 / g.dc) + '% of the design load' : (1 / g.dc).toFixed(2) + ' × the design load';
  return { lamEnd, fails: true, failText: 'Fails at ' + at + ': ' + what + ' (' + g.name + ', D/C ' + g.dc.toFixed(2) + ')' };
}

// ================================================================== beams (horizontal members)
// secs: cross-section rectangles [y0, y1, z0, z1]; bars: [{y, z, r, role}]; stirrups: {s, r, rect:[y0,y1,z0,z1]}
// secs: cross-section rectangles [y0, y1, z0, z1]; bars: [{y, z, r, role}]; stirrups: {s, r, legs, rect:[y0,y1,z0,z1]}
// Stirrups are closed hoops with 135 degree hooks; legs beyond two are drawn as single-leg ties.
function beamParts(o) {
  const { L, secs, mat, splitX } = o;
  const iv = splitX ? [[0, splitX, 'A'], [splitX, L, 'B']] : [[0, L, 'A']];
  const parts = [];
  iv.forEach(([a, b, pc]) => {
    const nx = sg(b - a, L / 40, 2, 48);
    secs.forEach((s) => parts.push(P(BX(a, b, s[0], s[1], s[2], s[3], [nx, o.ny || 8, o.nz || 4]), mat, { piece: pc, role: 'body' })));
    (o.bars || []).forEach((br) => {
      const x0 = Math.max(a, 0.04), x1 = Math.min(b, L - 0.04);
      if (x1 > x0) parts.push(P(CY([x0, br.y, br.z], [x1, br.y, br.z], br.r, nx, 10), o.barMat || 'rebar', { piece: pc, inner: o.barMat !== 'steel', role: br.role || 'tb' }));
    });
  });
  if (o.stirrups) {
    const st = o.stirrups, [y0, y1, z0, z1] = st.rect, db = 2 * st.r;
    let s = st.s;
    if ((L - 0.1) / s > 150) s = (L - 0.1) / 150;
    const byPiece = {}, legs = Math.max(2, Math.round(st.legs || 2)), ext = Math.max(6 * db, 0.075);
    for (let x = 0.05; x <= L - 0.05 + 1e-9; x += s) {
      const pc = splitX && x > splitX ? 'B' : 'A', list = (byPiece[pc] = byPiece[pc] || []);
      list.push(TUBE(hoop(z0, y0, z1, y1, 2.5 * db, ext, (p, q) => [x, q, p]), st.r, 6));
      for (let k = 1; k < legs - 1; k++) { const z = z0 + ((z1 - z0) * k) / (legs - 1); list.push(TUBE(crossTie(y1, y0, z, ext, (yy, zz) => [x + 0.004, yy, zz], 1), st.r, 6)); }
    }
    Object.keys(byPiece).forEach((pc) => parts.push(P(byPiece[pc], 'rebar', { piece: pc, inner: true, role: 'st' })));
  }
  const ybot = Math.min(...secs.map((s) => s[0])), zmax = Math.max(...secs.map((s) => s[3])), zmin = Math.min(...secs.map((s) => s[2]));
  parts.push(P([BX(-0.12, 0.12, ybot - 0.1, ybot, zmin - 0.05, zmax + 0.05), BX(L - 0.12, L + 0.12, ybot - 0.1, ybot, zmin - 0.05, zmax + 0.05)], 'support', { piece: 'S', stress: false }));
  return parts;
}
function beamLoads(L, ytop, n) {
  const out = [];
  for (let i = 1; i <= (n || 5); i++) out.push({ p: [(L * i) / ((n || 5) + 1), ytop, 0], dir: [0, -1, 0], len: Math.max(0.15, L * 0.05) });
  return out;
}
// Displacement of a simply supported member, with the failure motion after the peak load.
function beamDisp(o) {
  const { L, h, amp, fail, xs } = o, yb = o.yb || 0;
  return (x, y, z, part, s) => {
    if (part.piece === 'S') return [0, 0, 0];
    const g = curve(s.r), xi = clamp(x / L, 0, 1);
    let dx = 0, dy = -amp * g * Math.sin(PI * xi), dz = 0;
    const b = s.brk;
    if (o.ltb) { const tw = (o.ltb * g + (b ? 0.5 * b : 0)) * Math.sin(PI * xi); dz += tw * (y - h / 2) + tw * h * 0.6; }
    if (b > 0) {
      const left = part.piece === 'A' || (part.piece == null && x <= xs);
      if (fail === 'flex') {
        const th = 0.2 * b, r = left ? rot(x, y, 0, yb, -th) : rot(x, y, L, yb, th);
        dx += r[0]; dy += r[1] - 0.25 * h * b * b;
      } else if (fail === 'shear') {
        if (!left) { const r = rot(x, y, L, yb, 0.08 * b); dx += r[0]; dy += r[1] - 0.45 * h * b * (L - x) / (L - xs); }
      } else if (fail === 'hinge') {
        dy += -0.12 * L * b * (1 - Math.abs(2 * xi - 1));
        if (Math.abs(x - L / 2) < h && Math.abs(y - h / 2) > 0.3 * h && !(o.web ? o.web(y, z) : part.role === 'web')) dz += 0.25 * h * b * Math.sin(((x - L / 2) / h) * PI * 2) * Math.sign(y - h / 2);
      } else if (fail === 'web' && (o.web ? o.web(y, z) : part.role === 'web')) {
        dz += 0.25 * h * b * Math.sin(PI * xi * 4) * Math.sin(PI * clamp(y / h, 0, 1));
      } else if (fail === 'split') {
        dx += (left ? -1 : 1) * 0.12 * L * b * b;
      }
    }
    if (o.neck && Math.abs(x - L / 2) < L * 0.15) { const k = (1 - Math.abs(x - L / 2) / (L * 0.15)) * 0.25 * (s.brk || 0); dy += -(y - o.yc) * k; dz += -z * k; }
    return [dx, dy, dz];
  };
}
// Elastic cracked section of a rectangular (or flanged) RC beam, mm and MPa.
function cracked(b, d, As, fc, Asp, dp) {
  const n = 200000 / Ec(fc);
  // b kd^2 / 2 + (n-1) Asp (kd - dp) = n As (d - kd)
  const A = b / 2, B = n * As + (n - 1) * (Asp || 0), C = -(n * As * d + (n - 1) * (Asp || 0) * (dp || 0));
  const kd = (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
  const Icr = (b * kd ** 3) / 3 + n * As * (d - kd) ** 2 + (n - 1) * (Asp || 0) * (kd - (dp || 0)) ** 2;
  return { n, kd, Icr };
}
const mShape = (x, L) => clamp((4 * x * (L - x)) / (L * L), 0, 1);
const vShape = (x, L) => Math.abs(1 - (2 * x) / L);

// Bars spread across a width, inside cover and a stirrup.
function barRow(n, db, y, zLeft, zRight, role) {
  const out = [];
  n = Math.max(1, Math.round(n));
  for (let i = 0; i < n; i++) out.push({ y, z: n === 1 ? (zLeft + zRight) / 2 : zLeft + ((zRight - zLeft) * i) / (n - 1), r: db / 2000, role });
  return out;
}
function rcBars(n, db, b, y, cover, ds, role) {
  // Exactly n bars: as many per layer as fit with 25 mm clear, extra layers 25 mm clear above (or below for top bars).
  const per = Math.max(2, Math.floor((b - 2 * cover - 2 * ds + 25) / (db + 25)));
  const out = [];
  let left = Math.round(n), layer = 0;
  while (left > 0 && layer < 6) {
    const k = Math.min(per, left);
    const z0 = (-b / 2 + cover + ds + db / 2) / 1000, z1 = (b / 2 - cover - ds - db / 2) / 1000;
    out.push(...barRow(k, db, y + (role === 'cb' ? -1 : 1) * layer * (db + 25) / 1000, z0, z1, role));
    left -= k; layer++;
  }
  return out;
}
// n bars around a rectangle of bar centres W x H (centred): corners first, the rest spread so the spacings on the
// faces are as even as possible. Returns the points and, for ties, the bar positions along each face.
export function perimBars(n, W, H) {
  n = Math.max(4, Math.round(n));
  const even = n - (n % 2);
  let best = { nx: 2, nz: even / 2, sc: Infinity };
  for (let nx = 2; nx <= even / 2; nx++) {
    const nz = (even + 4 - 2 * nx) / 2;
    if (nz < 2) continue;
    const sc = Math.abs(W / (nx - 1) - H / (nz - 1));
    if (sc < best.sc) best = { nx, nz, sc };
  }
  const xs = Array.from({ length: best.nx }, (_, i) => -W / 2 + (W * i) / (best.nx - 1)), zs = Array.from({ length: best.nz }, (_, j) => -H / 2 + (H * j) / (best.nz - 1));
  const pts = [];
  xs.forEach((p) => pts.push([p, -H / 2], [p, H / 2]));
  zs.slice(1, -1).forEach((q) => pts.push([-W / 2, q], [W / 2, q]));
  if (n % 2) {
    // Odd number: the last bar goes in the middle of the widest gap on the bottom face.
    let g = 0; for (let i = 1; i < xs.length - 1; i++) if (xs[i + 1] - xs[i] > xs[g + 1] - xs[g]) g = i;
    pts.push([(xs[g] + xs[g + 1]) / 2, -H / 2]);
  }
  return { pts, xs, zs };
}
// Bars on a face that need a crosstie (NSCP 425.7.2.3): every corner and alternate bar, and any bar more than
// 150 mm clear from a supported bar. pos in metres, clear spacing measured with the bar diameter db (m).
export function tiedBars(pos, db) {
  const m = pos.length, sup = pos.map((_, i) => i === 0 || i === m - 1 || i % 2 === 0);
  for (let i = 1; i < m - 1; i++) {
    if (sup[i]) continue;
    let l = i - 1; while (!sup[l]) l--;
    let r = i + 1; while (!sup[r]) r++;
    if (Math.min(pos[i] - pos[l], pos[r] - pos[i]) - db > 0.15) sup[i] = true;
  }
  return pos.filter((_, i) => i > 0 && i < m - 1 && sup[i]);
}
function rcBeam(I, R, mode, def) {
  const D = R.diagram || {};
  const flanged = mode === 'flanged' || D.flanged || D.flangedMode;
  const b = pos(D.b, pos(I.b, pos(I.bw, 300))), bw = flanged ? pos(I.bw, b) : b;
  const h = pos(D.h, pos(I.h, 500)), d = pos(D.d, pos(I.d, h - 60));
  const bf = flanged ? pos(D.bf, pos(I.bf, 3 * bw)) : bw, hf = flanged ? pos(D.hf, pos(I.hf, 100)) : 0;
  const n = pos(D.n, pos(I.n, 3)), db = pos(D.db, pos(I.db, 25));
  const np = mode === 'doubly' ? pos(D.np, pos(I.np, 0)) : 0, dbp = pos(D.dbp, pos(I.dbp, 20)), dp = pos(D.dp, pos(I.dp, 60));
  const fc = pos(I.fc, 28), fy = pos(I.fy, 420), Mu = pos(I.Mu, pos(I.Ms, 100));
  const L = def.L || clamp(pos(I.ln, 0) / 1000 || (12 * h) / 1000, 2.5, 12);
  const H = h / 1000, Bw = bw / 1000, Bf = bf / 1000, Hf = hf / 1000;
  let secs;
  if (!flanged) secs = [[0, H, -Bw / 2, Bw / 2]];
  else if (I.flangeType === 'L') secs = [[0, H - Hf, -Bw / 2, Bw / 2], [H - Hf, H, -Bw / 2, -Bw / 2 + Bf]];
  else secs = [[0, H - Hf, -Bw / 2, Bw / 2], [H - Hf, H, -Bf / 2, Bf / 2]];
  const ds = def.dbs || 10, cover = Math.max(20, pos(def.cover, 40));
  // Exactly the bars of the calculation: n tension bars (and n' compression bars), no extra hanger bars.
  const bars = rcBars(n, db, bw, (h - d) / 1000, cover, ds, 'tb').concat(np ? rcBars(np, dbp, bw, (h - dp) / 1000, cover, ds, 'cb') : []);
  const As = n * Ab(db), Asp = np * Ab(dbp);
  const g = def.fail || governing(R, /flexur/i);
  const fi = def.failInfo || failInfo(g, def.failWhat || (D.fs && D.fs < fy - 1 ? 'the concrete crushes before the steel yields (brittle compression failure)' : 'the bars yield, flexural cracks open and the top concrete crushes'));
  const splitX = fi ? (def.failKind === 'shear' ? Math.min(L / 3, 1.6 * H + 0.2) : L / 2) : null;
  const sSt = (def.s || Math.min(d / 2, 300)) / 1000;
  const parts = beamParts({ L, secs, mat: 'concrete', bars, splitX, stirrups: { s: sSt, r: ds / 2000, legs: def.legs, rect: [(cover + ds / 2) / 1000, H - (cover + ds / 2) / 1000, (-bw / 2 + cover + ds / 2) / 1000, (bw / 2 - cover - ds / 2) / 1000] } });
  // Stress: cracked elastic section under M(x) for a uniform load on a simple span; uncracked where M < Mcr.
  const cs = cracked(flanged && bf > bw ? bf : bw, d, As, fc, Asp, dp);
  const kdM = cs.kd / 1000, yna = H - kdM;
  const Ig = (bw * h ** 3) / 12, Mcr = (0.62 * Math.sqrt(fc) * Ig) / (h / 2) / 1e6;
  const Vu = (4 * Mu) / L, vc = 0.17 * Math.sqrt(fc), legs = Math.max(2, def.legs || 2), Av = legs * Ab(ds);
  const flex = {
    name: 'Flexural stress σ', label: 'Flexural stress σ (cracked section where M > Mcr)', q: 'stress', signed: true,
    f(x, y, z, part, lam) {
      const Mk = Mu * lam * mShape(x, L), M = Mk * 1e6;
      if (part.role === 'tb') return Math.min(fy, (cs.n * M * (d - cs.kd)) / cs.Icr);
      if (part.role === 'cb') return -Math.min(fy, Math.max(0, (cs.n * M * (cs.kd - dp)) / cs.Icr));
      if (part.role === 'st') return 0;
      if (Mk <= Mcr) return Math.max(-0.85 * fc, (-M * (y * 1000 - h / 2)) / Ig);
      return y > yna ? -Math.min(0.85 * fc, (M * (y - yna) * 1000) / cs.Icr) : 0;
    }
  };
  const shear = {
    name: 'Shear stress τ', label: 'Shear stress τ (and stirrup stress)', q: 'stress',
    f(x, y, z, part, lam) {
      const V = Vu * lam * vShape(x, L) * 1000;
      if (part.role === 'st') { const vs = V / (bw * d) - vc; return vs > 0 ? Math.min(fy, (vs * bw * sSt * 1000) / Av) : 0; }
      if (part.mat !== 'concrete') return null;
      return 1.5 * (V / (bw * h)) * (1 - ((2 * y - H) / H) ** 2);
    }
  };
  // Cracks: flexural cracks where M(x) passes Mcr; diagonal cracks near the supports where V passes Vc.
  const lamEnd = fi ? fi.lamEnd : 1, Mfail = Mu * lamEnd;
  const zf = Bw / 2 + 0.002, cracks = [];
  for (let k = -4; k <= 4; k++) {
    const x = L / 2 + (k * L) / 14, mx = mShape(x, L);
    if (mx <= 0) continue;
    const at = Mcr / (Mfail * mx);
    if (at < 1) { const top = Math.min(H * 0.92, yna + 0.04); [zf, -zf].forEach((zz) => cracks.push({ pts: [[x, 0, zz], [x + 0.01, top * 0.5, zz], [x - 0.005, top, zz]], at, piece: x <= (splitX || L / 2) ? 'A' : 'B' })); }
  }
  const Vcr = (vc * bw * d) / 1000, Vfail = Vu * lamEnd;
  [0.25, 0.5, 0.75].forEach((f) => {
    const x0 = f * 2 * H + 0.15, vx = vShape(x0, L), at = Vcr / (Vfail * Math.max(vx, 0.05));
    if (at < 1) [[x0, 0.15 * H], [L - x0, 0.15 * H]].forEach(([xx], j) => { const sgn = j ? -1 : 1; cracks.push({ pts: [[xx, 0.1 * H, zf], [xx - sgn * 0.35 * H, 0.5 * H, zf], [xx - sgn * 0.7 * H, 0.85 * H, zf]], at, piece: j ? 'B' : 'A' }); });
  });
  if (fi && def.failKind !== 'shear') for (let k = -2; k <= 2; k++) cracks.push({ pts: [[L / 2 + k * 0.04 - 0.05, H - 0.01, zf], [L / 2 + k * 0.04 + 0.05, H - 0.03, zf]], brk: 0.15, piece: 'A' });
  if (fi && def.failKind === 'shear') cracks.push({ pts: [[splitX + 0.4 * H, 0.02, zf], [splitX, 0.5 * H, zf], [splitX - 0.4 * H, H - 0.02, zf]], at: 0.85, piece: 'A' });
  const barsText = n + ' − ' + db + ' mm bottom bars' + (np ? ', ' + np + ' − ' + dbp + ' mm top bars' : '');
  return finish({
    parts, hasRebar: true, stresses: def.stresses || (def.stress ? [def.stress] : [flex, shear]), cracks, loads: beamLoads(L, H),
    disp: beamDisp({ L, h: H, amp: def.amp || L / 40, fail: fi ? def.failKind || 'flex' : null, xs: splitX }),
    ampText: 'Deflections are exaggerated. Simple span of ' + L.toFixed(1) + ' m under uniform load, drawn for illustration.',
    note: def.note || barsText + ' as calculated; ' + ds + ' mm stirrups at ' + Math.round(sSt * 1000) + ' mm drawn for the picture. Span and uniform load are assumed for the picture.'
  }, fi);
}
function finish(model, fi) {
  if (model.stresses && model.stresses.length) model.stress = model.stresses[0];
  else if (model.stress) model.stresses = [model.stress];
  model.bounds = bounds(model.parts);
  model.lamEnd = fi ? fi.lamEnd : model.lamEnd || 1;
  model.fails = !!fi;
  model.failText = fi ? fi.failText : '';
  return model;
}
// ================================================================== RC modules
function shearTorsion(I, R, mode) {
  const D = R.diagram || {};
  if (mode === 'torsion') {
    const b = pos(I.b, 350), h = pos(D.h, pos(I.h, 600)), ds = pos(I.dbs, 10), cover = pos(D.cover, pos(I.cover, pos(I.cc, 40) + ds / 2)), Tu = pos(I.Tu, 20), Vu = pos(I.Vu, 0), fc = pos(I.fc, 28);
    const L = clamp((12 * h) / 1000, 3, 10), H = h / 1000, Bw = b / 1000;
    const x1 = b - 2 * cover, y1 = h - 2 * cover, Aoh = x1 * y1, ph = 2 * (x1 + y1), A0 = 0.85 * Aoh, t = Aoh / ph;
    const tauT = (Tu * 1e6) / (2 * A0 * t), tauV = (Vu * 1000) / (b * (h - 60));
    const g = governing(R);
    const fi = failInfo(g, 'spiral torsion cracks open around the beam and the concrete struts crush');
    const sMm = pos(D.s, pos(rv(R, /^s to use$/i, NaN), Math.min(ph / 8, 300)));
    // Longitudinal torsion steel A-ell around the perimeter: bars at most 300 mm apart, at least s/24 and 10 mm,
    // as many as the area needs.
    const Al = pos(rv(R, /^Aℓ$/, NaN), 0);
    const sizes = [10, 12, 16, 20, 25, 28, 32], dbl = sizes.find((x) => x >= Math.max(10, sMm / 24)) || 32;
    const W = x1 - ds - dbl, Hh = y1 - ds - dbl;
    const nMin = 4 + 2 * Math.max(0, Math.ceil(W / 300) - 1) + 2 * Math.max(0, Math.ceil(Hh / 300) - 1);
    const nBars = Math.max(nMin, Al > 0 ? Math.ceil(Al / Ab(dbl)) : 0);
    const lay = perimBars(nBars, W / 1000, Hh / 1000);
    const bars = lay.pts.map(([p, q]) => ({ y: H / 2 + q, z: p, r: dbl / 2000, role: 'tb' }));
    const parts = beamParts({ L, secs: [[0, H, -Bw / 2, Bw / 2]], mat: 'concrete', bars, stirrups: { s: sMm / 1000, r: ds / 2000, rect: [(cover) / 1000, H - (cover) / 1000, (-b / 2 + cover) / 1000, (b / 2 - cover) / 1000] } });
    const Tcr = (0.33 * Math.sqrt(fc) * (b * h) ** 2) / (2 * (b + h)) / 1e6, at = fi ? Tcr / (Tu * fi.lamEnd) : 2;
    const cracks = [];
    for (let k = 0; k < 7; k++) {
      const x0 = L * (0.12 + k * 0.12), pts = [];
      for (let j = 0; j <= 8; j++) { const u = j / 8, x = x0 + u * H; pts.push([x, u * H, Bw / 2 + 0.002]); }
      cracks.push({ pts, at: at * (1 + Math.abs(k - 3) * 0.06), piece: 'A' });
    }
    return finish({
      parts, hasRebar: true, cracks, loads: [],
      stress: { label: 'Shear stress τ from torsion and shear (thin-walled tube)', q: 'stress', f(x, y, z, part, lam) { if (part.mat !== 'concrete') return null; const e = Math.max(Math.abs(2 * (y - H / 2) / H), Math.abs((2 * z) / Bw)); return lam * (tauT * e * e + tauV * vShape(x, L) * (1 - (2 * (y - H / 2) / H) ** 2)); } },
      disp(x, y, z, part, s) { if (part.piece === 'S') return [0, 0, 0]; const th = (0.1 * curve(s.r) + 0.35 * s.brk) * Math.sin(PI * clamp(x / L, 0, 1)); const r = rot(z, y - H / 2, 0, 0, th); return [0, r[1] - 0.01 * L * curve(s.r) * Math.sin(PI * x / L), r[0]]; },
      ampText: 'Twist is exaggerated. Beam drawn with both ends restrained against twist.',
      note: ds + ' mm closed stirrups at ' + Math.round(sMm) + ' mm; Aℓ' + (Al > 0 ? ' = ' + Math.round(Al) + ' mm²' : '') + ' drawn as ' + nBars + ' − ' + dbl + ' mm bars around the perimeter (300 mm maximum spacing).'
    }, fi);
  }
  const bw = pos(I.bw, pos(D.bw, 300)), d = pos(I.d, pos(D.d, 440)), h = d + 60, Vu = pos(I.Vu, 100), fc = pos(I.fc, 28), fyt = pos(I.fyt, 280);
  const s = pos(D.s, pos(I.s, pos(rv(R, /^s to use$/i, NaN), d / 2))), dbs = pos(I.dbs, 10), legs = pos(I.legs, 2);
  const L = clamp((12 * h) / 1000, 3, 10);
  const g = governing(R, /shear|section/i);
  const fi = failInfo(g, 'a diagonal tension crack opens near the support and the beam drops along it');
  const vc = 0.17 * Math.sqrt(fc), Av = legs * Ab(dbs), H = h / 1000;
  return rcBeam({ b: bw, h, d, n: 3, db: 25, fc, fy: 420, Mu: (Vu * L) / 4 }, { diagram: { b: bw, h, d, n: 3, db: 25 }, checks: [] }, 'singly', {
    L, s, dbs, legs, failKind: 'shear', failInfo: fi,
    note: legs + '-leg ' + dbs + ' mm stirrups at ' + Math.round(s) + ' mm as calculated; the three 25 mm bottom bars are drawn for the picture (flexure is not part of this check).',
    stress: {
      label: 'Shear stress τ (and stirrup stress)', q: 'stress',
      f(x, y, z, part, lam) {
        const V = Vu * lam * vShape(x, L) * 1000;
        if (part.role === 'st') { const vs = V / (bw * d) - vc; return vs > 0 ? Math.min(fyt, (vs * bw * s) / Av) : 0; }
        if (part.mat !== 'concrete') return null;
        return 1.5 * (V / (bw * h)) * (1 - ((2 * y - H) / H) ** 2);
      }
    }
  });
}
function oneWaySlab(I, R) {
  const D = R.diagram || {};
  const span = m(I.span, 3600), h = pos(D.h, pos(I.h, 150)), d = pos(D.d, pos(I.d, h - 30)), dbm = pos(D.dbm, pos(I.dbm, 12)), dbt = pos(D.dbt, pos(I.dbt, 10));
  const s = pos(D.s, 200), sT = pos(D.sT, 250), fc = pos(I.fc, 21), fy = pos(I.fy, 280), Mu = pos(I.Mu, 15);
  const H = h / 1000, W = 1.0, cant = I.support === 'cantilever';
  const g = governing(R, /flexur/i);
  const fi = failInfo(g, 'the main bars yield and a crack opens across the strip');
  const splitX = fi ? (cant ? 0.05 : span / 2) : null;
  const yMain = (h - d) / 1000, yT = cant ? H - (h - d) / 1000 - (dbm + dbt) / 2000 : yMain + (dbm + dbt) / 2000;
  const mainY = cant ? H - (h - d) / 1000 : yMain;
  const bars = [];
  for (let z = -W / 2 + s / 2000; z < W / 2; z += s / 1000) bars.push({ y: mainY, z, r: dbm / 2000, role: 'tb' });
  const parts = beamParts({ L: span, secs: [[0, H, -W / 2, W / 2]], mat: 'concrete', bars, splitX, ny: 6, nz: 10 });
  const tparts = { A: [], B: [] };
  for (let x = sT / 2000; x < span; x += sT / 1000) tparts[splitX && x > splitX ? 'B' : 'A'].push(CY([x, yT, -W / 2 + 0.03], [x, yT, W / 2 - 0.03], dbt / 2000, 1, 6));
  Object.keys(tparts).forEach((k) => { if (tparts[k].length) parts.push(P(tparts[k], 'rebar', { piece: k, inner: true, role: 'tt' })); });
  if (cant) parts.splice(parts.findIndex((p) => p.piece === 'S'), 1, P(BX(-0.4, 0, -0.4, H + 0.4, -W / 2, W / 2), 'support', { piece: 'S', stress: false }));
  const As = (Ab(dbm) * 1000) / s, cs = cracked(1000, d, As, fc), kd = cs.kd / 1000;
  const mx = (x) => (cant ? (1 - x / span) ** 2 : mShape(x, span));
  return finish({
    parts, hasRebar: true, loads: beamLoads(span, H, 4),
    stress: { label: 'Flexural stress |σ| (cracked section)', q: 'stress', f(x, y, z, part, lam) {
      const M = Mu * lam * mx(x) * 1e6;
      if (part.role === 'tb') return Math.min(fy, (cs.n * M * (d - cs.kd)) / cs.Icr);
      if (part.role === 'tt') return 0;
      const yc = cant ? kd - y : y - (H - kd);
      return yc > 0 ? Math.min(0.85 * fc, (M * yc * 1000) / cs.Icr) : 0;
    } },
    cracks: fi ? [-0.3, -0.15, 0, 0.15, 0.3].map((k) => ({ pts: [[splitX + k * span * 0.5, cant ? H + 0.002 : -0.002, -W / 2], [splitX + k * span * 0.5 + 0.01, cant ? H + 0.002 : -0.002, 0], [splitX + k * span * 0.5, cant ? H + 0.002 : -0.002, W / 2]], at: 0.3 + Math.abs(k), piece: 'A' })) : [],
    disp: cant
      ? (x, y, z, part, sx) => { if (part.piece === 'S') return [0, 0, 0]; const xi = clamp(x / span, 0, 1); let dy = -(span / 25) * curve(sx.r) * (xi * xi * (3 - xi)) / 2; if (sx.brk) dy += rot(x, y, 0.05, H, -0.4 * sx.brk)[1]; return [0, dy, 0]; }
      : beamDisp({ L: span, h: H, amp: span / 40, fail: fi ? 'flex' : null, xs: splitX }),
    ampText: 'Deflections are exaggerated. A one metre wide strip is drawn.'
  }, fi);
}

function columnModel(I, R, mode) {
  const D = R.diagram || {};
  const fc = pos(I.fc, 28), fy = pos(I.fy, 420);
  const shape = I.shape || D.shape;
  const spiral = D.kind === 'spiral' || I.detail === 'spiral' || I.confinement === 'spiral' || (mode === 'axial' && shape === 'circular');
  const circ = shape === 'circular' || shape === 'circle' || (mode === 'ties' && I.detail === 'spiral');
  let b = pos(D.b, pos(I.b, 400)), hh = pos(D.h, pos(I.h, b));
  if (mode === 'ties' && !circ) { b = hh = pos(I.least, 400); }
  const Dm = pos(D.D, pos(I.D, 500));
  const bw = circ ? Dm : b, bh = circ ? Dm : hh;
  const Hc = mode === 'slenderness' ? clamp(m(I.lu, 3000), 1.5, 12) : 3.0;
  const layers = mode === 'interaction' && Array.isArray(I.layers) && I.layers.length ? I.layers : null;
  const n = layers ? 0 : pos(D.n, pos(I.n, mode === 'ties' ? 8 : 6));
  const db = pos(D.db, pos(I.db, 25)), cover = pos(I.cover, 40), dt = pos(D.dsp, pos(I.dt, pos(I.dsp, 10)));
  const parts = [], X = bw / 2000, Z = bh / 2000;
  const ny = sg(Hc, 0.08, 12, 60);
  if (circ) parts.push(P(CY([0, 0, 0], [0, Hc, 0], Dm / 2000, ny, 36), 'concrete', { role: 'body' }));
  else parts.push(P(BX(-X, X, 0, Hc, -Z, Z, [8, ny, 8]), 'concrete', { role: 'body' }));
  // Longitudinal bars: exactly the number of the calculation.
  const bars = [], c = (cover + dt + db / 2) / 1000;
  let lay = null;
  if (layers) {
    layers.forEach((ly) => { const k = Math.max(1, Math.round(ly.n || ly.As / Ab(db))); const xx = -X + ly.d / 1000; for (let i = 0; i < k; i++) bars.push([xx, k === 1 ? 0 : -Z + c + ((2 * Z - 2 * c) * i) / (k - 1)]); });
  } else if (circ) {
    for (let i = 0; i < n; i++) { const a = (2 * PI * i) / n + PI / 2, r = Dm / 2000 - c; bars.push([r * Math.cos(a), r * Math.sin(a)]); }
  } else {
    lay = perimBars(n, 2 * (X - c), 2 * (Z - c));
    bars.push(...lay.pts);
  }
  bars.forEach(([x, z]) => parts.push(P(CY([x, 0.03, z], [x, Hc - 0.03, z], db / 2000, ny, 10), 'rebar', { inner: true, role: 'bar', bx: x })));
  // Ties (perimeter hoop with 135 degree hooks and crossties) or a continuous spiral at the pitch of the calculation.
  const pitch = pos(D.pitch, pos(I.pitch, 60)) / 1000;
  const sTie = pos(I.sProv, pos(D.s, pos(rv(R, /^Maximum spacing$/i, NaN), Math.min(16 * db, 48 * dt, Math.min(bw, bh))))) / 1000;
  const tie = [], rt = dt / 2000, ci = (cover + dt / 2) / 1000, ext = Math.max(6 * dt / 1000, 0.075);
  let tieText = '';
  if (circ && spiral) {
    const r = Dm / 2000 - ci, pts = helix(r, 0.04, Hc - 0.04, Math.max(pitch, 0.025), 20);
    tie.push(TUBE(pts, rt, 6));
    tieText = dt + ' mm spiral at a pitch of ' + Math.round(pitch * 1000) + ' mm';
  } else {
    const xs2 = lay ? tiedBars(lay.xs, db / 1000) : [], zs2 = lay ? tiedBars(lay.zs, db / 1000) : [];
    let count = 0;
    for (let y = Math.min(0.05, sTie / 2); y < Hc - 0.02; y += Math.max(sTie, Hc / 80)) {
      count++;
      if (circ) { const r = Dm / 2000 - ci, pts = []; for (let i = 0; i <= 30; i++) { const a = (2 * PI * i) / 28; pts.push([r * Math.cos(a), y + 0.002 * i / 30, r * Math.sin(a)]); } tie.push(TUBE(pts, rt, 6)); continue; }
      const a = X - ci, bz = Z - ci;
      tie.push(TUBE(hoop(-a, -bz, a, bz, 2.5 * dt / 1000, ext, (p, q) => [p, y, q]), rt, 6));
      xs2.forEach((x) => tie.push(TUBE(crossTie(-bz, bz, x, ext, (q, p) => [p, y + 0.006, q], 1), rt, 6)));
      zs2.forEach((z) => tie.push(TUBE(crossTie(-a, a, z, ext, (p, q) => [p, y + 0.012, q], 1), rt, 6)));
    }
    tieText = dt + ' mm ties at ' + Math.round(sTie * 1000) + ' mm (' + count + ' sets)' + (xs2.length + zs2.length ? ' with ' + (xs2.length + zs2.length) + ' crossties per set' : '');
  }
  parts.push(P(tie, 'rebar', { inner: true, role: 'tie' }));
  parts.push(P([BX(-X - 0.25, X + 0.25, -0.25, 0, -Z - 0.25, Z + 0.25)], 'support', { piece: 'S', stress: false }));
  // Loads and stress
  const Ag = circ ? Ab(Dm) : bw * bh, Ig = circ ? (PI * Dm ** 4) / 64 : (bh * bw ** 3) / 12;
  let Pu = pos(I.Pu, NaN), Mu = Math.abs(num(I.Mu, num(I.M2, 0)));
  if (mode === 'slenderness') Mu = Math.abs(rv(R, /^Mc$/, Mu));
  if (!isFinite(Pu)) Pu = 0.3 * fc * Ag / 1000;
  const nm = 200000 / Ec(fc);
  const stress = mode === 'ties' ? null : {
    label: Mu ? 'Axial and bending stress σ (gross section)' : 'Axial stress σ', q: 'stress', signed: !!Mu,
    f(x, y, z, part, lam) {
      const sc = lam * ((Pu * 1000) / Ag + (Mu * 1e6 * x * 1000) / Ig);   // compression positive here
      if (part.role === 'bar') return Mu ? -Math.max(-fy, Math.min(fy, sc * nm)) : Math.min(fy, Math.abs(sc) * nm);
      if (part.role === 'tie') return null;
      return Mu ? -Math.max(-0.62 * Math.sqrt(fc) * 2, Math.min(0.85 * fc, sc)) : Math.min(0.85 * fc, Math.abs(sc));
    }
  };
  // Failure
  let fi = null, kind = 'crush';
  if (mode === 'slenderness') {
    const Pc = rv(R, /^Pc$/, NaN);
    if (isFinite(Pc) && Pc > 0) { kind = 'buckle'; fi = { lamEnd: clamp(Pc / Pu, 0.05, 50), fails: true, failText: 'Buckles as Pu approaches the critical load Pc = ' + Math.round(Pc) + ' kN (' + (Pc / Pu).toFixed(2) + ' × Pu)' }; }
  } else if (mode !== 'ties') {
    const g = governing(R, /axial|interaction|strength/i);
    fi = failInfo(g, 'the concrete crushes, the cover spalls and the bars buckle between ties');
  }
  const yc = Hc * 0.55, zone = Math.max(bw, bh) / 1000 * 1.2;
  const cracks = [];
  if (fi && kind === 'crush') for (let k = -2; k <= 2; k++) cracks.push({ pts: [[X + 0.002, yc - zone * 0.6, (k * Z) / 3], [X + 0.002, yc, (k * Z) / 3 + 0.01], [X + 0.002, yc + zone * 0.6, (k * Z) / 3]], brk: 0.05 + Math.abs(k) * 0.05 });
  return finish({
    parts, hasRebar: true, stress, cracks, noAnim: mode === 'ties',
    loads: [{ p: [0, Hc, 0], dir: [0, -1, 0], len: 0.5 }],
    disp(x, y, z, part, s) {
      if (part.piece === 'S') return [0, 0, 0];
      const g = curve(s.r), eta = clamp(y / Hc, 0, 1);
      let dx = 0, dy = -0.01 * Hc * g * eta, dz = 0;
      const bow = kind === 'buckle' ? Hc / 25 : Mu ? Hc / 80 : 0;
      dx += bow * g * Math.sin(PI * eta);
      if (s.brk) {
        if (kind === 'buckle') { dx += 0.18 * Hc * s.brk * Math.sin(PI * eta); dy -= 0.1 * Hc * s.brk * eta; }
        else {
          const w = clamp(1 - Math.abs(y - yc) / zone, 0, 1);
          const out = 0.35 * s.brk * w * (part.role === 'tie' ? 0.5 : 1);
          dx += x * out + (part.role === 'bar' ? Math.sign(x || 1) * 0.04 * s.brk * w : 0); dz += z * out;
          if (y > yc) dy -= 0.25 * zone * s.brk; else dy -= 0.25 * zone * s.brk * (1 - (yc - y) / zone) * (y > yc - zone ? 1 : 0);
        }
      }
      return [dx, dy, dz];
    },
    ampText: mode === 'slenderness' ? 'Lateral deflection is exaggerated. Braced column of height ℓu.' : 'Movements are exaggerated. A 3 m column length is drawn.',
    note: (layers ? bars.length + ' bars in ' + layers.length + ' layers' : n ? n + ' − ' + db + ' mm bars' : '') + (tieText ? (layers || n ? ', ' : '') + tieText : '') + '.'
  }, fi);
}
function development(I, R, mode) {
  const D = R.diagram || {};
  const db = pos(D.db, pos(I.db, 25)), ld = pos(D.length, 600) / 1000, fy = pos(I.fy, 420);
  const hook = mode === 'hooks', lap = mode === 'laps';
  const blockL = ld + 0.15, Hb = Math.max(0.3, hook ? pos(D.ext, 12 * db) / 1000 + 0.15 : 0.3), Wb = 0.3;
  const yBar = Hb - 0.08, parts = [];
  parts.push(P(BX(0, blockL, 0, Hb, -Wb / 2, Wb / 2, [sg(blockL, 0.05, 4, 40), 6, 4]), 'concrete', { role: 'body', stress: false }));
  const r = db / 2000;
  if (lap) {
    parts.push(P(CY([-0.4, yBar, -r * 1.1], [ld, yBar, -r * 1.1], r, 30, 10), 'rebar', { inner: true, role: 'bar', piece: 'A' }));
    parts.push(P(CY([0, yBar, r * 1.1], [blockL + 0.4, yBar, r * 1.1], r, 30, 10), 'rebar', { inner: true, role: 'bar2', piece: 'B' }));
  } else {
    const geoms = [CY([-0.4, yBar, 0], [ld, yBar, 0], r, 30, 10)];
    if (hook) { const ext = pos(D.ext, 12 * db) / 1000; geoms.push(CY([ld, yBar, 0], [ld, yBar - ext, 0], r, 6, 10)); }
    parts.push(P(geoms, 'rebar', { inner: true, role: 'bar', piece: 'A' }));
  }
  const avail = pos(I.available, NaN) / 1000;
  const short = isFinite(avail) && avail < ld;
  const fi = short ? { lamEnd: avail / ld, fails: true, failText: 'The bar pulls out at ' + Math.round((100 * avail) / ld) + '% of fy: the available length is shorter than ' + (hook ? 'ℓdh' : 'ℓd') } : null;
  const cracks = [];
  for (let k = 0; k < 6; k++) { const x = (k / 6) * ld; cracks.push({ pts: [[x, Hb + 0.002, -0.01], [x + ld / 8, Hb + 0.002, 0.01], [x + ld / 6, Hb + 0.002, 0]], at: 0.5 + k * 0.08, piece: 'C' }); }
  return finish({
    parts, hasRebar: true, cracks: short ? cracks : [],
    loads: [mode === 'compression' ? { p: [-0.02, yBar, 0], dir: [1, 0, 0], len: 0.25, piece: 'A' } : { p: [-0.45, yBar, 0], dir: [-1, 0, 0], len: 0.25, piece: 'A' }],
    stress: { label: 'Bar stress fs along the development length', q: 'stress', f(x, y, z, part, lam) {
      if (part.role === 'bar') return Math.min(fy, lam * fy * clamp(1 - x / ld, 0, 1));
      if (part.role === 'bar2') return Math.min(fy, lam * fy * clamp(x / ld, 0, 1));
      return 0;
    } },
    disp(x, y, z, part, s) {
      const g = s.r;
      if (part.piece === 'A') return [-0.004 * g - (s.brk ? 0.5 * ld * s.brk : 0), 0, 0];
      if (part.piece === 'B') return [0.004 * g + (s.brk && lap ? 0.5 * ld * s.brk : 0), 0, 0];
      return [0, s.brk && part.crack ? 0.002 : 0, 0];
    },
    lamEnd: 1,
    ampText: short ? 'The bar is pulled to the stress it can develop in the available length.' : 'The bar is pulled to fy: with the full development length it yields before it can pull out.'
  }, fi);
}

function serviceability(I, R, mode) {
  if (mode !== 'deflection') return null;
  const D = R.diagram || {};
  const b = pos(I.b, 300), h = pos(I.h, 500), d = pos(I.d, h - 60), As = pos(I.As, 1500), fc = pos(I.fc, 28), L = m(I.span, 6000);
  const n = Math.max(2, Math.round(As / Ab(25)));
  const w = pos(I.wD, 0) + pos(I.wL, 0);
  const Ma = w ? (w * L * L) / 8 : pos(I.MaDL, 100);
  const g = (R.checks || []).find((c) => /attachment|deflection/i.test(c.name));
  const model = rcBeam({ b, h, d, n, db: 25, fc, fy: 420, Mu: Ma, ln: L * 1000 }, { diagram: { b, h, d, n, db: 25 }, checks: [] }, 'singly', { L, amp: Math.max(L / 60, (num(D.after, 10) / 1000) * 25), failInfo: null });
  model.ampText = 'Deflection drawn about 25 times the computed value under service load.' + (g ? ' ' + g.name + ': D/C ' + g.dc.toFixed(2) + (g.dc > 1 ? ' (exceeds the limit)' : '') + '.' : '');
  model.stress.label = 'Flexural stress |σ| under service load';
  return model;
}

function shearWall(I, R, mode) {
  const t = pos(I.h, 200), lw = m(I.lw, 4000), hw = m(I.hw, 3000), fc = pos(I.fc, 28), fy = pos(I.fy, 420);
  const T = t / 1000, Vu = pos(I.Vu, 0), Pu = pos(I.Pu, 0), Mu = pos(I.Mu, 0), curt = pos(I.curtains, 2);
  const D = R.diagram || {};
  const sV = pos(I.sV, 300) / 1000, sH = pos(D.sT, pos(I.s, 300)) / 1000, dbV = pos(I.dbV, 12) / 2000, dbH = pos(I.dbH, 12) / 2000, cov = pos(I.cover, 25) / 1000;
  const parts = [P(BX(0, lw, 0, hw, -T / 2, T / 2, [sg(lw, 0.15, 8, 40), sg(hw, 0.15, 8, 40), 3]), 'concrete', { role: 'body' })];
  const zs = curt >= 2 ? [-T / 2 + cov + dbH * 2 + dbV, T / 2 - cov - dbH * 2 - dbV] : [0];
  const v = [], hz = [];
  zs.forEach((z) => {
    for (let x = 0.08; x < lw - 0.04; x += Math.max(sV, lw / 40)) v.push(CY([x, 0.03, z], [x, hw - 0.03, z], dbV, 16, 6));
    for (let y = 0.1; y < hw - 0.04; y += Math.max(sH, hw / 40)) hz.push(CY([0.03, y, z + Math.sign(z || 1) * (dbV + dbH)], [lw - 0.03, y, z + Math.sign(z || 1) * (dbV + dbH)], dbH, 16, 6));
  });
  parts.push(P(v, 'rebar', { inner: true, role: 'v' }), P(hz, 'rebar', { inner: true, role: 'h' }));
  parts.push(P(BX(-0.3, lw + 0.3, -0.3, 0, -T / 2 - 0.3, T / 2 + 0.3), 'support', { piece: 'S', stress: false }));
  const flex = mode === 'axial';
  const g = governing(R, flex ? /axial|combined/i : /shear|section/i);
  const fi = failInfo(g, flex ? 'the compression toe crushes and the wall rocks' : 'diagonal tension cracks cross the wall and the upper part slides along them');
  const tau = (Vu * 1000) / (lw * 1000 * t), A = lw * 1000 * t, Iw = (t * (lw * 1000) ** 3) / 12;
  const cracks = [];
  if (!flex) for (let k = 0; k < 6; k++) { const o = (k - 2.5) * 0.18 * lw; cracks.push({ pts: [[clamp(o, 0, lw), hw, T / 2 + 0.002], [clamp(o + 0.5 * lw, 0, lw), hw * 0.5, T / 2 + 0.002], [clamp(o + lw, 0, lw), 0, T / 2 + 0.002]].filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0]), at: 0.45 + Math.abs(k - 2.5) * 0.08 }); }
  else for (let k = 0; k < 5; k++) cracks.push({ pts: [[0, 0.3 + k * 0.4 * hw / 2, T / 2 + 0.002], [0.4 * lw, 0.25 + k * 0.4 * hw / 2, T / 2 + 0.002]], at: 0.4 + k * 0.1 });
  return finish({
    parts, hasRebar: true, cracks: cracks.filter((c) => c.pts.length > 1),
    loads: [{ p: [0, hw - 0.2, 0], dir: [1, 0, 0], len: 0.6, always: true }, { p: [lw / 2, hw, 0], dir: [0, -1, 0], len: 0.5 }],
    stress: mode === 'minimum' && !Vu ? null : flex
      ? { label: 'Axial and in-plane bending stress |σ|', q: 'stress', f(x, y, z, part, lam) { const sc = lam * ((Pu * 1000) / A + (Mu * 1e6 * (lw / 2 - x) * 1000) / Iw); return part.mat === 'concrete' ? Math.min(0.85 * fc, Math.abs(sc)) : Math.min(fy, Math.abs(sc) * 7); } }
      : { label: 'In-plane shear stress τ', q: 'stress', f(x, y, z, part, lam) { return part.mat === 'concrete' ? lam * 1.5 * tau * (1 - (2 * x / lw - 1) ** 2) : 0; } },
    disp(x, y, z, part, s) {
      if (part.piece === 'S') return [0, 0, 0];
      const eta = clamp(y / hw, 0, 1);
      let dx = (hw / 60) * curve(s.r) * Math.pow(eta, 1.4), dy = 0;
      if (s.brk) {
        if (!flex) { if (y + (hw * x) / lw > hw) { dx += 0.1 * lw * s.brk; dy -= 0.05 * hw * s.brk; } else dx += 0.02 * lw * s.brk * eta; }
        else { const r = rot(x, y, lw, 0, -0.12 * s.brk); dx += r[0]; dy += r[1]; if (x > lw * 0.85 && y < 0.6) { dy -= 0.05 * s.brk; } }
      }
      return [dx, dy, 0];
    },
    ampText: 'Drift is exaggerated. Lateral load at the top of the wall.'
  }, fi);
}

function twoWaySlab(I, R, mode) {
  const D = R.diagram || {};
  if (mode === 'punching') {
    const c1 = m(I.c1, 500), c2 = m(I.c2, 500), d = pos(I.d, 160), h = (d + 30) / 1000, l1 = Math.min(m(I.l1 * 1000, 6000), 6), l2 = Math.min(m(I.l2 * 1000, 5000), 6);
    const Lx = Math.min(l1, 4), Lz = Math.min(l2, 4);
    const Vu = rv(R, /^Vu$/, pos(I.Vu, 300)), b0 = rv(R, /^bo$/, 2 * (c1 + c2) * 1000 + 4 * d);
    const g = governing(R, /punch/i);
    const fi = failInfo(g, 'the slab punches through around the column along a sloping crack');
    const a = c1 / 2 + d / 1000, bz = c2 / 2 + d / 1000;
    const xs = [-Lx / 2, -a, a, Lx / 2], zs = [-Lz / 2, -bz, bz, Lz / 2];
    const parts = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const inner = i === 1 && j === 1;
      parts.push(P(BX(xs[i], xs[i + 1], 0, h, zs[j], zs[j + 1], [sg(xs[i + 1] - xs[i], 0.12, 2, 20), 3, sg(zs[j + 1] - zs[j], 0.12, 2, 20)]), 'concrete', { piece: inner ? 'P' : 'O', role: 'body' }));
    }
    parts.push(P(BX(-c1 / 2, c1 / 2, -1.2, 0, -c2 / 2, c2 / 2, [2, 8, 2]), 'concrete', { piece: 'C', role: 'col', stress: false }));
    const top = h - 0.03, bars = [];
    for (let z = -Lz / 2 + 0.1; z < Lz / 2; z += 0.2) bars.push(CY([-Lx / 2 + 0.03, top, z], [Lx / 2 - 0.03, top, z], 0.006, 24, 6));
    for (let x = -Lx / 2 + 0.1; x < Lx / 2; x += 0.2) bars.push(CY([x, top - 0.012, -Lz / 2 + 0.03], [x, top - 0.012, Lz / 2 - 0.03], 0.006, 24, 6));
    parts.push(P(bars, 'rebar', { inner: true, role: 'mat' }));
    const vAt = (r) => (Vu * 1000) / ((2 * (c1 + c2) * 1000 + 8 * r * 1000) * d);
    const cracks = [];
    [[-a, -bz], [a, -bz], [a, bz], [-a, bz]].forEach((p, i, arr) => { const q = arr[(i + 1) % 4]; cracks.push({ pts: [[p[0], h + 0.002, p[1]], [q[0], h + 0.002, q[1]]], at: 0.6, piece: 'O' }); });
    for (let k = 0; k < 8; k++) { const an = (k * PI) / 4; cracks.push({ pts: [[Math.cos(an) * c1 / 2, h + 0.002, Math.sin(an) * c2 / 2], [Math.cos(an) * Lx * 0.4, h + 0.002, Math.sin(an) * Lz * 0.4]], at: 0.75, piece: 'O' }); }
    return finish({
      parts, hasRebar: true, cracks, loads: [{ p: [Lx * 0.35, h, Lz * 0.35], dir: [0, -1, 0], len: 0.3 }, { p: [-Lx * 0.35, h, -Lz * 0.35], dir: [0, -1, 0], len: 0.3 }],
      stress: { label: 'Punching shear stress around the column', q: 'stress', f(x, y, z, part, lam) { if (part.mat !== 'concrete') return 0; const r = Math.max(0, Math.abs(x) - c1 / 2, Math.abs(z) - c2 / 2); return lam * vAt(Math.max(r, d / 2000)); } },
      disp(x, y, z, part, s) {
        if (part.piece === 'C') return [0, 0, 0];
        const g = curve(s.r), r = Math.hypot(x / Lx, z / Lz);
        let dy = -0.05 * g * clamp(r * 2, 0, 1.4) ** 1.5;
        if (s.brk && part.piece !== 'P') dy -= 0.35 * s.brk;
        return [0, dy, 0];
      },
      ampText: 'Movements are exaggerated. Slab region around one column; the column carries the slab from below.'
    }, fi);
  }
  // thickness and moments: a panel on four columns
  const l1 = mode === 'moments' ? pos(I.l1, 6) : m(I.ln, 5600) + 0.5, l2 = mode === 'moments' ? pos(I.l2, 5) : l1;
  const h = pos(D.h, pos(I.h, 200)) / 1000, c1 = m(I.c1, 500), c2 = m(I.c2, 500);
  const parts = [P(BX(0, l1, 0, h, 0, l2, [sg(l1, 0.15, 10, 40), 3, sg(l2, 0.15, 10, 40)]), 'concrete', { role: 'body' })];
  [[0, 0], [l1, 0], [0, l2], [l1, l2]].forEach(([x, z]) => parts.push(P(BX(x - c1 / 2, x + c1 / 2, -2.5, 0, z - c2 / 2, z + c2 / 2), 'concrete', { piece: 'S', role: 'col', stress: false })));
  const bars = [];
  for (let z = 0.15; z < l2; z += 0.25) bars.push(CY([0.03, 0.03, z], [l1 - 0.03, 0.03, z], 0.006, 30, 6));
  for (let x = 0.15; x < l1; x += 0.25) bars.push(CY([x, 0.045, 0.03], [x, 0.045, l2 - 0.03], 0.006, 30, 6));
  parts.push(P(bars, 'rebar', { inner: true, role: 'mat' }));
  const Mo = rv(R, /^Mo$/, NaN), neg = rv(R, /column strip, negative/i, NaN), csw = rv(R, /column strip width/i, l2 / 2);
  const hasM = mode === 'moments' && isFinite(neg);
  const sMax = hasM ? (6 * (neg * 1e6) / (csw * 1000)) / (h * 1000) ** 2 : 1;
  const field = (x, z) => {
    const dc = Math.min(Math.hypot(x, z), Math.hypot(l1 - x, z), Math.hypot(x, l2 - z), Math.hypot(l1 - x, l2 - z));
    return Math.max(Math.exp(-((dc / (0.18 * Math.min(l1, l2))) ** 2)), 0.45 * Math.sin((PI * x) / l1) * Math.sin((PI * z) / l2), 0.55 * Math.exp(-((Math.min(z, l2 - z) / (0.12 * l2)) ** 2)) * Math.abs(Math.sin(PI * x / l1)) * 0.6);
  };
  return finish({
    parts, hasRebar: true, cracks: [],
    loads: [[0.3, 0.3], [0.5, 0.5], [0.7, 0.7], [0.3, 0.7], [0.7, 0.3]].map(([u, w]) => ({ p: [u * l1, h, w * l2], dir: [0, -1, 0], len: 0.4 })),
    stress: hasM ? { label: 'Slab bending stress |σ| (strip moments, illustrative spread)', q: 'stress', f(x, y, z, part, lam) { if (part.mat !== 'concrete') return 0; return lam * sMax * field(x, z) * Math.abs(2 * y / h - 1); } } : null,
    disp(x, y, z, part, s) { if (part.piece === 'S') return [0, 0, 0]; const g = curve(s.r); const w = Math.sin(PI * x / l1) ** 2 * 0.5 + Math.sin(PI * z / l2) ** 2 * 0.5 + Math.sin(PI * x / l1) * Math.sin(PI * z / l2); return [0, -(Math.min(l1, l2) / 60) * g * w / 2, 0]; },
    ampText: 'Deflection is exaggerated. Interior panel on four columns.' + (isFinite(Mo) ? ' Mo = ' + Math.round(Mo) + ' kN·m.' : ''),
    note: mode === 'thickness' ? 'Panel drawn at the minimum thickness from Table 408.3.1.1.' : ''
  }, null);
}

// ================================================================== steel
// Section of a steel member: the table row when the shape is known (fillets, S and C flange tapers, HSS corner radii,
// angle legs), otherwise a plain I from d, bf, tf and tw.
function memberSec(I, D) {
  const row = I.__row, sd = shapeDims(I, D || {});
  const named = row ? row.type : shapeType(null, I.shape && I.shape !== 'custom' ? I.shape : '');
  const dims = row ? { d: row.d, bf: row.bf, tw: row.tw, tf: row.tf, kdes: row.kdes, b: row.b, t: row.t, gap: row.gap } : { d: sd.dsec, bf: sd.bf, tw: sd.tw, tf: sd.tf };
  const type = row ? named : named === 'W' || named === 'S' ? named : 'I';
  const sec = steelSection(type, dims);
  sec.type = type;
  sec.loops = sec.loops.map((lp) => lp.map(([p, q]) => [p - sec.pc, q]));   // centred on the centroid across the section
  if (sec.twin) sec.twin = sec.twin.map((lp) => lp.map(([p, q]) => [p - sec.pc, q]));
  sec.label = row ? row.designation + (row.us_name ? ' (' + row.us_name + ')' : '') : 'custom section';
  return sec;
}
// Second moment of area about the horizontal axis (mm4): the input, the table, or the outline.
function secIx(I, sec) {
  if (I.Ix > 0) return I.Ix;
  if (I.__row && I.__row.Ix > 0) return I.__row.Ix * 1e6;
  let A = 0, Sy = 0, Iy = 0;
  sec.loops.forEach((lp, k) => { const sgn = k ? -1 : 1; for (let i = 0; i < lp.length; i++) { const [x0, y0] = lp[i], [x1, y1] = lp[(i + 1) % lp.length], c = x0 * y1 - x1 * y0; A += sgn * c / 2; Sy += sgn * (y0 + y1) * c / 6; Iy += sgn * (y0 * y0 + y0 * y1 + y1 * y1) * c / 12; } });
  A = Math.abs(A); const yc = Sy / (A || 1) * Math.sign(Sy || 1);
  return Math.abs(Math.abs(Iy) - A * yc * yc) * 1e12;
}
// extra.stiffAt: positions along the member of pairs of full-depth bearing stiffeners (only where a check needs them),
// extra.bearing: [{ x0, x1, top }] bearing plates under (or on) a flange.
function steelBeamParts(L, S, splitX, extra) {
  const iv = splitX ? [[0, splitX, 'A'], [splitX, L, 'B']] : [[0, L, 'A']];
  const parts = [];
  iv.forEach(([a, b, pc]) => [S.loops, S.twin].forEach((lp) => { if (lp) parts.push(P(extX(lp, a, b, sg(b - a, L / 48, 2, 48)), 'steel', { piece: pc, role: 'sec' })); }));
  if (!extra || !extra.noSupports) parts.push(P([BX(-0.1, 0.1, -0.08, 0, -S.b / 2 - 0.03, S.b / 2 + 0.03), BX(L - 0.1, L + 0.1, -0.08, 0, -S.b / 2 - 0.03, S.b / 2 + 0.03)], 'support', { piece: 'S', stress: false }));
  ((extra && extra.bearing) || []).forEach((bp) => { const t = 0.02; parts.push(P(BX(bp.x0, bp.x1, bp.top ? S.d : -t, bp.top ? S.d + t : 0, -S.b / 2 - 0.02, S.b / 2 + 0.02, [4, 1, 4]), 'plate', { piece: bp.piece || 'A', role: 'bplate', stress: false })); });
  if (S.kind === 'I') ((extra && extra.stiffAt) || []).forEach((x) => parts.push(...stiffenerPair(S, x, splitX && x > splitX ? 'B' : 'A')));
  return parts;
}
// A pair of bearing stiffeners at x: plates on both sides of the web, clipped at the web-to-flange fillets, fitted
// between the flanges and fillet-welded to the web and the flanges.
// Webs under a concentrated force (Section 510.10): the force on a bearing plate, spreading at 2.5 : 1 through the
// flange to the k line and then at 1 : 1 down the web. Stiffeners are drawn only when the checks need them.
function concentratedBeam(I, R, S, Fy) {
  const D = R.diagram || {};
  const lb = pos(D.lb, pos(I.lb, 100)) / 1000, k = pos(D.k, pos(I.kdes, 25)) / 1000, Ru = pos(D.Ru, pos(I.Ru, 100)), tw = S.tw * 1000;
  const L = clamp(10 * S.d, 2, 6), reaction = D.reaction !== false && I.loc !== 'load';
  const xf = reaction ? lb / 2 + 0.02 : clamp(pos(D.x, 1000) / 1000 + lb / 2, Math.max(S.d, lb), L - Math.max(S.d, lb)), endY = !!D.endY;
  const stiffen = Ru > Math.min(pos(D.RnY, Infinity), pos(D.RnC, Infinity));
  const g = governing(R, /web/i), crip = g && /crippling/i.test(g.name);
  const fi = failInfo(g, crip ? 'the web crumples (cripples) just under the loaded flange' : 'the web yields at the toe of the fillet and squashes under the force');
  const parts = steelBeamParts(L, S, null, { noSupports: reaction, stiffAt: stiffen ? [xf] : [], bearing: [{ x0: xf - lb / 2, x1: xf + lb / 2, top: !reaction }] });
  if (reaction) parts.push(P([BX(xf - lb / 2 - 0.03, xf + lb / 2 + 0.03, -0.32, -0.02, -S.b / 2 - 0.1, S.b / 2 + 0.1), BX(L - 0.1, L + 0.1, -0.3, 0, -S.b / 2 - 0.05, S.b / 2 + 0.05)], 'support', { piece: 'S', stress: false }));
  // Distance below (or above) the loaded flange face and the spread width there.
  const depth = (y) => (reaction ? y : S.d - y);
  const width = (e) => (e <= k ? lb + (endY ? 1 : 2) * 2.5 * e : lb + (endY ? 1 : 2) * (2.5 * k + (e - k)));
  const field = {
    name: 'Web stress under the force', label: 'Compressive stress in the web under the force (2.5 : 1 spread to the k line)', q: 'stress',
    f(x, y, z, part, lam) {
      if (part.role !== 'sec') return null;
      const e = clamp(depth(y), 0, S.d), wd = width(e), lo = endY ? xf - lb / 2 : xf - wd / 2, hi = endY ? xf - lb / 2 + wd : xf + wd / 2;
      const inside = x >= lo - 1e-4 && x <= hi + 1e-4, sig = (lam * Ru * 1000) / (tw * wd * 1000);
      if (inWeb(S, z, y) || e <= k) return Math.min(Fy * 1.2, inside ? sig : sig * Math.exp(-Math.min(Math.abs(x - lo), Math.abs(x - hi)) / (0.15 * S.d)));
      return 0;
    }
  };
  return finish({
    parts, hasRebar: false, cracks: [], mainName: 'Steel', stresses: [field],
    loads: reaction ? [{ p: [xf, -0.34, 0], dir: [0, 1, 0], len: 0.3, always: true }] : [{ p: [xf, S.d + 0.02, 0], dir: [0, -1, 0], len: 0.4 }],
    disp(x, y, z, part, s) {
      if (part.piece === 'S' || part.role === 'bplate') return [0, 0, 0];
      const near = clamp(1 - Math.abs(x - xf) / Math.max(1.2 * S.d, lb), 0, 1), e = depth(y) / S.d, sgn = reaction ? 1 : -1;
      let dy = -0.002 * curve(s.r) * Math.sin(PI * clamp(x / L, 0, 1)), dz = 0;
      if (s.brk && near > 0) {
        if (crip) { if (inWeb(S, z, y) || part.role === 'stiff') dz += 0.25 * S.d * s.brk * near * Math.sin(PI * clamp(e * 1.6, 0, 1)); dy += sgn * 0.08 * S.d * s.brk * near * clamp(1 - e, 0, 1); }
        else dy += sgn * 0.05 * S.d * s.brk * near * clamp((k / S.d + 0.1 - e) / (k / S.d + 0.1), 0, 1) + sgn * 0.02 * S.d * s.brk * near;
      }
      return [0, dy, dz];
    },
    ampText: 'Movements are exaggerated. ' + (reaction ? 'End reaction on a bearing plate.' : 'Concentrated load on a bearing plate.'),
    note: S.label + (stiffen ? ': bearing stiffeners are needed and are drawn at the force.' : ': the web carries the force without stiffeners.')
  }, fi);
}
function stiffenerPair(S, x, piece) {
  const ts = clamp(S.tw * 1.5, 0.008, 0.025), c = (S.r || S.tw) + 0.006, tf = S.tRoot || S.tf, w = S.b / 2 - S.tw / 2 - 0.004, wl = clamp(0.6 * ts, 0.005, 0.01);
  const out = [], welds = [];
  [-1, 1].forEach((sz) => {
    const p0 = S.tw / 2, loop = [[p0 + c, tf], [p0 + w, tf], [p0 + w, S.d - tf], [p0 + c, S.d - tf], [p0, S.d - tf - c], [p0, tf + c]].map(([p, q]) => [sz * p, q]);
    out.push(P(EXT([loop], [x - ts / 2, 0, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], ts, 1), 'plate', { piece, role: 'stiff', stress: false }));
    [[-1, x - ts / 2], [1, x + ts / 2]].forEach(([sx, xf]) => {
      welds.push(filletWeld([xf, tf + c, sz * p0], [xf, S.d - tf - c, sz * p0], [sx, 0, 0], [0, 0, sz], wl, 3));
      welds.push(filletWeld([xf, tf, sz * (p0 + c)], [xf, tf, sz * (p0 + w)], [sx, 0, 0], [0, 1, 0], wl, 2));
      welds.push(filletWeld([xf, S.d - tf, sz * (p0 + c)], [xf, S.d - tf, sz * (p0 + w)], [sx, 0, 0], [0, -1, 0], wl, 2));
    });
  });
  out.push(P(welds, 'weld', { piece, role: 'weld', stress: false }));
  return out;
}
function shapeDims(I, D) {
  const dsec = pos(D.dsec, pos(I.dsec, 250)), bf = pos(D.bf, pos(I.bf, 0.6 * dsec));
  const tf = pos(D.tf, pos(I.tf, pos(I.t, bf / 16))), tw = pos(D.tw, pos(I.tw, tf * 0.6));
  return { dsec, bf, tf, tw };
}

function steelBeams(I, R, mode) {
  const D = R.diagram || {};
  const S = memberSec(I, D), Fy = pos(I.Fy, 345), Ix = secIx(I, S);
  if (mode === 'concentrated') return concentratedBeam(I, R, S, Fy);
  const dmm = S.d * 1000, bfm = S.b * 1000, tfm = (S.tf || S.t) * 1000, twm = (S.tw || S.t) * 1000;
  // Shear stress tau = V Q / (I t) at a point of the section (MPa), V in kN.
  const tauAt = (V, y, z) => {
    const e = Math.abs(y * 1000 - dmm / 2), hw = dmm / 2 - tfm;
    if (inWeb(S, z, y)) { const Q = bfm * tfm * (dmm / 2 - tfm / 2) + (twm * (hw * hw - Math.min(e, hw) ** 2)) / 2; return (V * 1000 * Q) / (Ix * twm); }
    return (V * 1000 * Math.max(0, bfm / 2 - Math.abs(z * 1000)) * (dmm - tfm)) / (2 * Ix);
  };
  const fields = (M, V, L) => {
    const sig = (x, y, lam) => (-lam * M(x) * 1e6 * (y * 1000 - dmm / 2)) / Ix;
    const tau = (x, y, z, lam) => lam * tauAt(V(x), y, z);
    return {
      bend: { name: 'Bending stress σ', label: 'Bending stress σ = M y / I', q: 'stress', signed: true, f: (x, y, z, part, lam) => (part.role === 'stiff' ? null : clamp(sig(x, y, lam), -Fy, Fy)) },
      vm: { name: 'Von Mises stress', label: 'Von Mises stress √(σ² + 3τ²)', q: 'stress', f: (x, y, z, part, lam) => (part.role === 'stiff' ? null : Math.min(Fy, Math.hypot(sig(x, y, lam), Math.sqrt(3) * tau(x, y, z, lam)))) },
      shear: { name: 'Shear stress τ', label: 'Shear stress τ = V Q / (I t)', q: 'stress', f: (x, y, z, part, lam) => (part.role === 'stiff' ? null : Math.min(0.6 * Fy, tau(x, y, z, lam))) }
    };
  };
  const web = (y, z) => inWeb(S, z, y);
  if (mode === 'shear') {
    const V = pos(I.V, 100), L = clamp(10 * S.d, 2, 6);
    const g = governing(R, /shear/i), fi = failInfo(g, 'the web yields in shear and ripples');
    const F = fields((x) => (V * L / 4) * mShape(x, L) * 0, (x) => V * vShape(x, L), L);
    return finish({
      parts: steelBeamParts(L, S), hasRebar: false, cracks: [], loads: beamLoads(L, S.d, 3), mainName: 'Steel',
      stresses: [F.shear, F.vm],
      disp: beamDisp({ L, h: S.d, amp: L / 80, fail: fi ? 'web' : null, xs: L / 2, web }),
      ampText: 'Movements are exaggerated. Beam drawn with the shear at the supports.',
      note: S.label + '. Shear stress is largest at the neutral axis of the web.'
    }, fi);
  }
  const L = mode === 'deflection' ? m(I.span, 6000) : clamp(Math.max(pos(I.Lb, 0) / 1000, 12 * S.d), 2, 12);
  const Mr = mode === 'deflection' ? (pos(I.load, 10) * L * L) / 8 : pos(I.Mreq, pos(I.Mmax, 50));
  const ltb = mode === 'flexure' && pos(D.Lb, pos(I.Lb, 0)) > pos(D.Lp, Infinity);
  let fi = null;
  if (mode === 'flexure') fi = failInfo(governing(R, /flexur/i), ltb ? 'the compression flange buckles sideways and the beam twists (lateral-torsional buckling)' : 'a plastic hinge forms at midspan and the flanges buckle locally');
  const g = mode === 'deflection' ? (R.checks || []).find((c) => /deflection/i.test(c.name)) : null;
  const F = fields((x) => Mr * mShape(x, L), (x) => (4 * Mr / L) * vShape(x, L), L);
  // Bearing stiffeners over the supports only when the support check (web yielding and crippling) needs them.
  const sup = mode === 'flexure' && D.support, st = sup && sup.stiffen;
  return finish({
    parts: steelBeamParts(L, S, null, { stiffAt: st ? [0.03, L - 0.03] : [] }), hasRebar: false, cracks: [], loads: beamLoads(L, S.d), mainName: 'Steel',
    stresses: [F.bend, F.vm, F.shear],
    disp: beamDisp({ L, h: S.d, amp: mode === 'deflection' ? Math.max(L / 60, num(rv(R, /^Δ$/, 10), 10) / 1000 * 20) : L / 60, fail: fi ? (ltb ? null : 'hinge') : null, xs: L / 2, ltb: ltb ? 0.25 : 0, web }),
    ampText: mode === 'deflection' ? 'Deflection drawn about 20 times the computed value.' + (g ? ' Deflection D/C ' + g.dc.toFixed(2) + (g.dc > 1 ? ' (exceeds the limit).' : '.') : '') : 'Movements are exaggerated. Simple span with uniform load, drawn for illustration.',
    note: S.label + ' on a simple span with a uniform load (illustrative span).' + (sup ? (st ? ' The webs over the supports need bearing stiffeners (drawn).' : ' The webs over the supports need no stiffeners.') : '')
  }, fi);
}
// Vertical member: flange width along x, depth along z (strong-axis bending moves it along z).
function wColumn(S, Hc) {
  const ny = sg(Hc, 0.08, 10, 60), parts = [];
  [S.loops, S.twin].forEach((lp) => { if (lp) parts.push(P(extY(lp, 0, Hc, ny, 0, -S.qc), 'steel', { role: 'sec' })); });
  const w = Math.max(S.b, S.d) / 2 + 0.06, tp = clamp(S.d / 12, 0.016, 0.04);
  parts.push(P(BX(-w, w, Hc, Hc + tp, -w, w, [2, 1, 2]), 'plate', { role: 'cap', stress: false }));
  parts.push(P(BX(-w - 0.08, w + 0.08, -0.06, 0, -w - 0.08, w + 0.08), 'support', { piece: 'S', stress: false }));
  return parts;
}
function compression(I, R) {
  const D = R.diagram || {};
  const S = memberSec(I, D);
  const Hc = clamp(Math.max(pos(I.Lx, 0), pos(I.Ly, 0)) / 1000 || 4, 1.5, 12), Pn = pos(I.P, 500), Ag = pos(I.Ag, 2 * S.b * S.d * 1e6 * 0.05), Fy = pos(I.Fy, 345);
  const weak = (D.axis || 'y') === 'y';
  // The buckled shape moves across the weaker direction: x for I shapes about y, z for the strong axis.
  const alongX = S.kind === 'I' ? weak : S.kind === 'box' ? (weak ? S.b <= S.d : S.b > S.d) : true;
  const fi = failInfo(governing(R), 'the column buckles sideways (flexural buckling about the ' + (weak ? 'weak' : 'strong') + ' axis)');
  return finish({
    parts: wColumn(S, Hc), hasRebar: false, cracks: [], loads: [{ p: [0, Hc + 0.05, 0], dir: [0, -1, 0], len: 0.5 }], mainName: 'Steel',
    stress: { label: 'Axial stress σ = P / A', q: 'stress', f(x, y, z, part, lam) { return Math.min(Fy, (lam * Pn * 1000) / Ag); } },
    disp(x, y, z, part, s) { if (part.piece === 'S') return [0, 0, 0]; const eta = clamp(y / Hc, 0, 1), b = (Hc / 200) * curve(s.r) + 0.15 * Hc * s.brk; const w = b * Math.sin(PI * eta); return alongX ? [w, -0.002 * Hc * s.r - 0.05 * Hc * s.brk * eta, 0] : [0, -0.002 * Hc * s.r - 0.05 * Hc * s.brk * eta, w]; },
    ampText: 'Lateral deflection is exaggerated. Pinned ends, length ' + Hc.toFixed(1) + ' m.',
    note: S.label + ', ' + Hc.toFixed(1) + ' m long.'
  }, fi);
}
function beamColumns(I, R, mode) {
  const D = R.diagram || {};
  const S = memberSec(I, D);
  const Hc = clamp(pos(I.Lx, pos(I.K1L, 4000)) / 1000, 1.5, 12);
  const Pr = mode === 'amplify' ? rv(R, /^Pr$/, pos(I.Pnt, 500)) : pos(I.Pr, 500);
  const Mr = mode === 'amplify' ? rv(R, /^Mr$/, pos(I.M2, 50)) : pos(I.Mrx, 0);
  const Ag = pos(I.Ag, 2 * S.b * S.d * 1e6 * 0.05), Ix = secIx(I, S), Fy = pos(I.Fy, 345);
  let fi = null;
  if (mode === 'amplify') { const Pe = rv(R, /^Pe1$/, NaN); if (isFinite(Pe)) fi = { lamEnd: clamp(Pe / Pr, 0.05, 50), fails: true, failText: 'Buckles as Pr approaches Pe1 = ' + Math.round(Pe) + ' kN (' + (Pe / Pr).toFixed(2) + ' × Pr)' }; }
  else fi = failInfo(governing(R), 'the member bows and yields under combined axial load and bending');
  return finish({
    parts: wColumn(S, Hc), hasRebar: false, cracks: [], loads: [{ p: [0, Hc + 0.05, 0], dir: [0, -1, 0], len: 0.5 }], mainName: 'Steel',
    stress: { label: 'Combined stress σ = −P / A ∓ M y / I', q: 'stress', signed: true, f(x, y, z, part, lam) { const mz = mode === 'amplify' ? 1 : Math.abs(1 - 2 * Math.abs(y / Hc - 0.5)) * 0.5 + 0.5; return clamp(-lam * ((Pr * 1000) / Ag + (Mr * mz * 1e6 * z * 1000) / Ix), -Fy, Fy); } },
    disp(x, y, z, part, s) { if (part.piece === 'S') return [0, 0, 0]; const eta = clamp(y / Hc, 0, 1); return [0, -0.003 * Hc * s.r - 0.05 * Hc * s.brk * eta, ((Hc / 100) * curve(s.r) + 0.15 * Hc * s.brk) * Math.sin(PI * eta)]; },
    ampText: 'Bending about the strong axis; deflection exaggerated.',
    note: S.label + ': compression on the face that bending pushes in, the largest stress at mid-height.'
  }, fi);
}
function tension(I, R, mode) {
  const D = R.diagram || {};
  const Fy = pos(I.Fy, 248), Pn = pos(I.P, 300);
  if (mode === 'block') {
    const lines = pos(I.lines, 2), nper = pos(I.nPerLine, 3), pitch = m(I.pitch, 75), end = m(I.end, 40), gauge = m(I.gauge, 75), t = m(I.t, 12), db = m(I.bolt, 20);
    const W = (lines - 1) * gauge + 2 * 0.05, Lb = (nper - 1) * pitch + end, Lp = Lb + 0.3;
    const zs = []; for (let i = 0; i < lines; i++) zs.push(-((lines - 1) * gauge) / 2 + i * gauge);
    const z0 = zs[0], z1 = zs[zs.length - 1];
    const parts = [
      P(BX(0, Lp - Lb, 0, t, -W / 2, W / 2, [10, 1, 8]), 'plate', { piece: 'M', role: 'plate' }),
      P(BX(Lp - Lb, Lp, 0, t, -W / 2, z0, [8, 1, 3]), 'plate', { piece: 'M', role: 'plate' }),
      P(BX(Lp - Lb, Lp, 0, t, z1, W / 2, [8, 1, 3]), 'plate', { piece: 'M', role: 'plate' }),
      P(BX(Lp - Lb, Lp, 0, t, z0, z1, [8, 1, 6]), 'plate', { piece: 'K', role: 'block' })
    ];
    const bolts = [];
    zs.forEach((z) => { for (let k = 0; k < nper; k++) { const x = Lp - end - k * pitch; bolts.push(...bolt([x, t, z], [x, -0.012, z], db, { washerHead: true })); } });
    parts.push(P(BX(Lp - Lb - 0.02, Lp + 0.1, -0.012, 0, -W / 2, W / 2, [6, 1, 6]), 'plate', { piece: 'K', role: 'gusset', stress: false, color: 0x6d7f93 }));
    parts.push(P(bolts, 'bolt', { piece: 'K', role: 'bolt', stress: false }));
    const fi = failInfo(governing(R), 'the bolted block tears out (shear along the bolt lines, tension across the end)');
    const sig = (Pn * 1000) / (W * 1000 * t * 1000);
    return finish({
      parts, hasRebar: false, cracks: [], loads: [{ p: [-0.05, t / 2, 0], dir: [-1, 0, 0], len: 0.2, piece: 'M' }], mainName: 'Steel',
      stress: { label: 'Plate stress |σ| (concentrated along the block shear path)', q: 'stress', f(x, y, z, part, lam) { const near = part.piece === 'K' || (Math.abs(Math.abs(z - (z0 + z1) / 2) - (z1 - z0) / 2) < 0.02 && x > Lp - Lb) ? 2.2 : 1; return Math.min(Fy, lam * sig * near); } },
      disp(x, y, z, part, s) { if (part.piece === 'K') return [0.002 * s.r, 0, 0]; return [-0.002 * s.r - 0.6 * Lb * s.brk, 0, 0]; },
      ampText: 'The plate is pulled to the left; the bolts are held at the right.',
      note: lines + ' lines of ' + nper + ' M' + Math.round(db * 1000) + ' bolts at ' + Math.round(pitch * 1000) + ' mm pitch.'
    }, fi);
  }
  const S = memberSec(I, D);
  const L = 2.0, Ag = pos(I.Ag, 5000), Lc = Math.max(0.15, m(I.Lconn, 150)), welded = I.conn === 'welded';
  const g = governing(R, /yield|rupture/i);
  const rupture = g && /rupture/i.test(g.name);
  const fi = failInfo(g, rupture ? 'the net section through the end connection fractures' : 'the gross section yields and the member stretches');
  const splitX = rupture ? L - Lc - 0.05 : null;
  const parts = steelBeamParts(L, S, splitX, { noSupports: true });
  const db = m(I.bolt, 20), nb = 3, ends = [0.05, L - 0.05 - Lc];
  const pieceAt = (x) => (splitX && x > splitX ? 'B' : 'A');
  const add = { A: [], B: [] }, plates = { A: [], B: [] }, welds = { A: [], B: [] };
  const tp = clamp((S.tf || S.t || 0.012), 0.008, 0.03), ext = 0.25;
  ends.forEach((x0, e) => {
    const xa = e ? x0 - 0.03 : x0 - ext, xb = e ? x0 + Lc + ext : x0 + Lc + 0.03, pc = pieceAt(e ? L - 0.01 : 0.01);
    const xsB = Array.from({ length: nb }, (_, k) => x0 + 0.02 + (k * (Lc - 0.04)) / (nb - 1));
    if (S.kind === 'I') {
      // Splice plates on the outside of both flanges, bolted through the flanges on two gauge lines.
      const gz = Math.max(S.b / 4, S.tw / 2 + db * 1.6);
      plates[pc].push(BX(xa, xb, S.d, S.d + tp, -S.b / 2, S.b / 2, [6, 1, 4]), BX(xa, xb, -tp, 0, -S.b / 2, S.b / 2, [6, 1, 4]));
      if (!welded) xsB.forEach((x) => [-gz, gz].forEach((z) => { add[pc].push(...bolt([x, S.d + tp, z], [x, S.d - S.tf, z], db, { washerHead: true }), ...bolt([x, -tp, z], [x, S.tf, z], db, { washerHead: true })); }));
    } else if (S.kind === '2L') {
      // Gusset plate between the connected legs (as thick as the gap, at least 6 mm), bolted through both angles.
      const zg = Math.max(S.gap, 0.006) / 2, h0 = S.d, yb = S.t + (S.d - S.t) * 0.55;
      plates[pc].push(BX(xa, xb, -0.08, h0 + 0.08, -zg, zg, [6, 4, 1]));
      if (!welded) xsB.forEach((x) => add[pc].push(...bolt([x, yb, -S.gap / 2 - S.t], [x, yb, S.gap / 2 + S.t], db, { washerHead: true })));
      else [-1, 1].forEach((sd) => welds[pc].push(filletWeld([x0, h0, sd * zg], [x0 + Lc, h0, sd * zg], [0, 1, 0], [0, 0, sd], 0.008, 4)));
    } else if (S.kind === 'L' || S.kind === 'C' || S.kind === 'T') {
      // Gusset plate against the back of the connected leg, web or tee flange, bolted through it.
      const back = S.loops[0].reduce((a, p) => Math.min(a, p[0]), Infinity), h0 = S.d;
      plates[pc].push(BX(xa, xb, -0.08, h0 + 0.08, back - tp, back, [6, 4, 1]));
      const ys = S.kind === 'L' ? [S.t + (S.d - S.t) * 0.55] : S.kind === 'T' ? [S.d * 0.22, S.d * 0.78] : S.d > 0.2 ? [S.d * 0.3, S.d * 0.7] : [S.d / 2];
      const th = S.kind === 'L' ? S.t : S.kind === 'T' ? S.tf : S.tw;
      if (!welded) xsB.forEach((x) => ys.forEach((y) => add[pc].push(...bolt([x, y, back - tp], [x, y, back + th], db, { washerHead: true }))));
      else welds[pc].push(filletWeld([x0, h0, back], [x0 + Lc, h0, back], [0, 1, 0], [0, 0, -1], 0.008, 4));
    } else {
      // HSS and pipe: a slotted gusset plate inserted at the end and welded along the tube walls.
      const zg = tp / 2, hg = S.d + 0.16;
      plates[pc].push(BX(xa, xb, S.d / 2 - hg / 2, S.d / 2 + hg / 2, -zg, zg, [6, 4, 1]));
      [S.d + 0.0005, -0.0005].forEach((y, k) => [-1, 1].forEach((sd) => welds[pc].push(filletWeld([x0, y, sd * zg], [x0 + Lc, y, sd * zg], [0, 0, sd], [0, k ? -1 : 1, 0], 0.007, 4))));
    }
  });
  ['A', 'B'].forEach((k) => {
    if (plates[k].length) parts.push(P(plates[k], 'plate', { piece: k, role: 'gusset' }));
    if (add[k].length) parts.push(P(add[k], 'bolt', { piece: k, role: 'bolt', stress: false }));
    if (welds[k].length) parts.push(P(welds[k], 'weld', { piece: k, role: 'weld', stress: false }));
  });
  const Ae = pos(rv(R, /^Ae$/, NaN), Ag * pos(rv(R, /^U$/, 0.85), 0.85) * 0.85);
  return finish({
    parts, hasRebar: false, cracks: [], mainName: 'Steel',
    loads: [{ p: [-ext - 0.02, S.d / 2, 0], dir: [-1, 0, 0], len: 0.3, piece: 'A' }, { p: [L + ext + 0.02, S.d / 2, 0], dir: [1, 0, 0], len: 0.3, piece: splitX ? 'B' : 'A' }],
    stress: { label: 'Axial stress σ (gross section in the body, effective net section at the connections)', q: 'stress', f(x, y, z, part, lam) {
      if (part.role === 'gusset') return Math.min(pos(I.Fu, 400), (lam * Pn * 1000) / (2 * Ag));
      const atEnd = x < 0.05 + Lc + 0.02 || x > L - 0.07 - Lc;
      return Math.min(pos(I.Fu, 400), (lam * Pn * 1000) / (atEnd ? Ae : Ag));
    } },
    disp(x, y, z, part, s) {
      const e = 0.004 * s.r;
      let dx = (clamp(x, 0, L) - L / 2) * e;
      if (s.brk) { if (rupture) dx += part.piece === 'B' ? 0.08 * s.brk : -0.02 * s.brk; else dx += (clamp(x, 0, L) - L / 2) * 0.08 * s.brk; }
      let dy = 0, dz = 0;
      if (!rupture && s.brk && Math.abs(x - L / 2) < 0.3 && part.role === 'sec') { const k = (1 - Math.abs(x - L / 2) / 0.3) * 0.2 * s.brk; dy = -(y - S.d / 2) * k; dz = -z * k; }
      return [dx, dy, dz];
    },
    ampText: 'Elongation is exaggerated. ' + (welded ? 'Welded' : 'Bolted') + ' at both ends.',
    note: S.label + (welded ? ', welded end connections.' : ', bolted end connections (M' + Math.round(db * 1000) + ').')
  }, fi);
}
function bolted(I, R, mode) {
  const t = m(I.t, 12), db = m(I.bolt, 20), V = pos(mode === 'eccentric' ? I.P : I.V, 100), Fu = pos(I.Fu, 400);
  let pts;
  if (mode === 'eccentric') {
    if (I.layout === 'points' && Array.isArray(I.points) && I.points.length) pts = I.points.map((p) => [p.x / 1000, p.y / 1000]);
    else { pts = []; const rows = pos(I.rows, 3), cols = pos(I.cols, 2); for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) pts.push([j * m(I.gauge, 100), i * m(I.pitch, 75)]); }
  } else { pts = []; const lines = pos(I.lines, 2), per = pos(I.perLine, 2), s = m(I.s, 75); for (let i = 0; i < lines; i++) for (let j = 0; j < per; j++) pts.push([i * s, j * s]); }
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  pts = pts.map(([x, z]) => [x - cx, z - cz]);
  const Le = m(I.Le, 40), xmin = Math.min(...pts.map((p) => p[0])) - Le, xmax = Math.max(...pts.map((p) => p[0])) + Le;
  const zmin = Math.min(...pts.map((p) => p[1])) - Le, zmax = Math.max(...pts.map((p) => p[1])) + Le;
  const ext = 0.35, nx = sg(xmax - xmin + ext, 0.012, 12, 60), nz = sg(zmax - zmin, 0.012, 8, 40);
  const parts = [
    P(BX(xmin - ext, xmax, 0, t, zmin, zmax, [nx, 1, nz]), 'plate', { piece: 'A', role: 'plate' }),
    P(BX(xmin, xmax + ext, t, 2 * t, zmin, zmax, [nx, 1, nz]), 'steel', { piece: 'B', role: 'plate' })
  ];
  const n = pts.length, J = pts.reduce((a, p) => a + p[0] ** 2 + p[1] ** 2, 0) || 1, e = mode === 'eccentric' ? m(I.ex, 200) : 0;
  // Hex-head bolts with washers and nuts. The head and the upper shank move with plate B, the nut with plate A.
  const lower = [], upper = [], wt = 0.16 * db;
  pts.forEach(([x, z]) => {
    const g = bolt([x, 2 * t, z], [x, 0, z], db, { washerHead: true });
    upper.push(g[0], g[1], { type: 'cyl', a: [x, 2 * t + 0.001, z], b: [x, t, z], r: db / 2, radial: 14, seg: 3 });
    lower.push({ type: 'cyl', a: [x, t, z], b: [x, -wt - 0.85 * db - 0.35 * db, z], r: db / 2, radial: 14, seg: 3 }, g[3], g[4]);
  });
  parts.push(P(lower, 'bolt', { piece: 'A', role: 'bolt' }), P(upper, 'bolt', { piece: 'B', role: 'bolt' }));
  const g = governing(R, /shear|bearing|slip|bolt/i);
  const kind = !g ? null : /bolt shear|critical bolt/i.test(g.name) ? 'shear' : /bearing/i.test(g.name) ? 'bearing' : 'slip';
  const fi = failInfo(g, kind === 'shear' ? 'the bolts shear off at the faying plane and the plates separate' : kind === 'bearing' ? 'the bolt holes tear and elongate in bearing' : 'the joint slips');
  const Abolt = Ab(db * 1000), sig0 = (V * 1000) / ((zmax - zmin) * 1000 * t * 1000);
  const boltStress = (x, z) => { const r = Math.hypot(x, z); return (V * 1000) / (n * Abolt) + (e ? (V * 1000 * e * r) / (J * Abolt) : 0); };
  const near = (x, z) => Math.min(...pts.map((p) => Math.hypot(x - p[0], z - p[1])));
  return finish({
    parts, hasRebar: false, cracks: [], mainName: 'Steel',
    loads: mode === 'eccentric' ? [{ p: [xmax + e, 2 * t + 0.1, 0], dir: [0, 0, -1], len: 0.2, piece: 'B' }] : [{ p: [xmax + ext, 1.5 * t, 0], dir: [1, 0, 0], len: 0.2, piece: 'B' }, { p: [xmin - ext, 0.5 * t, 0], dir: [-1, 0, 0], len: 0.2, piece: 'A' }],
    stresses: [{ name: 'Bolt shear and plate bearing', label: 'Bolt shear stress and plate stress (bearing peaks at the holes)', q: 'stress', f(x, y, z, part, lam) {
      if (part.role === 'bolt') { let best = pts[0]; pts.forEach((p) => { if (Math.hypot(x - p[0], z - p[1]) < Math.hypot(x - best[0], z - best[1])) best = p; }); return lam * boltStress(best[0], best[1]); }
      return Math.min(Fu, lam * sig0 * (1 + 2.5 * Math.exp(-((near(x, z) / (db * 1.2)) ** 2))));
    } }],
    disp(x, y, z, part, s) {
      const sl = 0.0015 * s.r;
      if (mode === 'eccentric') { if (part.piece !== 'B') return [0, 0, 0]; const a = -(0.01 * s.r + 0.5 * s.brk), r = rot(x, z, 0, 0, a); return [r[0], kind === 'shear' ? 0.05 * s.brk : 0, r[1]]; }
      if (part.piece === 'B') return [sl + (kind === 'bearing' ? 0.6 * Le : 0.08) * s.brk, kind === 'shear' ? 0.02 * s.brk : 0, 0];
      return [-sl - (kind === 'shear' ? 0.05 * s.brk : 0), 0, 0];
    },
    ampText: 'Slip and movements are exaggerated. Lap joint, single shear plane.',
    note: n + ' M' + Math.round(db * 1000) + ' bolts, ' + Math.round(t * 1000) + ' mm plates.'
  }, fi);
}
function welded(I, R, mode) {
  const w = m(I.w, 8), t = m(I.t, 10), Fy = pos(I.Fy, 248), Pn = pos(I.P, 200), FEXX = pos(I.FEXX, 480);
  const groove = mode === 'groove';
  if (groove) {
    // Single-V complete joint penetration butt weld with its reinforcement crown and root.
    const Lw = m(I.Lw, 200), L = 0.35, gap = 0.002, top = t * 0.6 + gap;
    const parts = [P(BX(-L, -gap, 0, t, -Lw / 2, Lw / 2, [14, 2, 10]), 'plate', { piece: 'A', role: 'plate' }), P(BX(gap, L, 0, t, -Lw / 2, Lw / 2, [14, 2, 10]), 'steel', { piece: 'B', role: 'plate' })];
    const bead = [[-gap - 0.0015, -0.0015], [gap + 0.0015, -0.0015], [top + 0.002, t], [top * 0.6, t + 0.0025], [-top * 0.6, t + 0.0025], [-top - 0.002, t]];
    parts.push(P(EXT([bead], [0, 0, -Lw / 2], [0, 0, 1], [1, 0, 0], [0, 1, 0], Lw, 8), 'weld', { piece: 'W', role: 'weld' }));
    const fi = failInfo(governing(R), 'the joint fractures through the weld');
    const sig = (Pn * 1000) / (Lw * 1000 * t * 1000);
    return finish({ parts, hasRebar: false, cracks: [], loads: [{ p: [L + 0.02, t / 2, 0], dir: [1, 0, 0], len: 0.15, piece: 'B' }], mainName: 'Steel',
      stress: { label: 'Normal stress σ = P / (t ℓw)', q: 'stress', f(x, y, z, part, lam) { return Math.min(FEXX, lam * sig * (part.role === 'weld' ? 1.15 : 1 + 0.15 * Math.exp(-((x / 0.02) ** 2)))); } },
      disp(x, y, z, part, s) { return part.piece === 'B' ? [0.001 * s.r + 0.05 * s.brk, 0, 0] : part.piece === 'W' ? [0.0005 * s.r + 0.025 * s.brk, -0.01 * s.brk, 0] : [0, 0, 0]; },
      ampText: 'Butt joint with a complete joint penetration groove weld.', note: 'Single-V groove weld, ' + Math.round(Lw * 1000) + ' mm long in ' + Math.round(t * 1000) + ' mm plates.' }, fi);
  }
  const nL = pos(I.nLong, 2), Ll = m(I.Llong, 150), Lt = m(I.Ltrans, 0), Wb = Math.max(Lt, 0.12), ext = 0.3;
  const parts = [P(BX(-ext, Ll, 0, t, -Wb / 2 - 0.06, Wb / 2 + 0.06, [20, 1, 10]), 'plate', { piece: 'A', role: 'plate' }), P(BX(0, Ll + ext, t, 2 * t, -Wb / 2, Wb / 2, [20, 1, 8]), 'steel', { piece: 'B', role: 'plate' })];
  // Fillet welds as triangular prisms in the corner between the lap plate edge and the plate below.
  const welds = [];
  if (nL >= 1) welds.push(filletWeld([0, t, -Wb / 2], [Ll, t, -Wb / 2], [0, 0, -1], [0, 1, 0], w, 8));
  if (nL >= 2) welds.push(filletWeld([0, t, Wb / 2], [Ll, t, Wb / 2], [0, 0, 1], [0, 1, 0], w, 8));
  if (Lt > 0) welds.push(filletWeld([0, t, -Wb / 2], [0, t, Wb / 2], [-1, 0, 0], [0, 1, 0], w, 6));
  parts.push(P(welds, 'weld', { piece: 'W', role: 'weld' }));
  const g = governing(R, /weld|base/i), fi = failInfo(g, g && /base/i.test(g.name) ? 'the base metal tears along the weld' : 'the fillet welds shear through their throat and the plate pulls off');
  const Lsum = nL * Ll + Lt, tauW = (Pn * 1000) / (0.707 * w * 1000 * Lsum * 1000), sigP = (Pn * 1000) / (Wb * 1000 * t * 1000);
  const ecc = mode === 'eccentric' ? m(I.ex, 250) : 0;
  return finish({ parts, hasRebar: false, cracks: [], loads: ecc ? [{ p: [Ll + ext, 2 * t + 0.08, 0], dir: [0, 0, -1], len: 0.15, piece: 'B' }] : [{ p: [Ll + ext + 0.02, 1.5 * t, 0], dir: [1, 0, 0], len: 0.15, piece: 'B' }], mainName: 'Steel',
    stress: { label: 'Weld throat stress and plate stress', q: 'stress', f(x, y, z, part, lam) { if (part.role === 'weld') return lam * tauW * (ecc ? 1 + (ecc * Math.hypot(x - Ll / 2, z)) / (Ll * Ll / 4 + Wb * Wb / 4) * 0.5 : 1); return Math.min(Fy, lam * sigP * (x > 0 && x < Ll ? 0.6 + 0.4 * x / Ll : 1)); } },
    disp(x, y, z, part, s) {
      if (part.piece !== 'B') return [0, 0, 0];
      if (ecc) { const r = rot(x - Ll / 2, z, 0, 0, -(0.01 * s.r + 0.4 * s.brk)); return [r[0], 0.04 * s.brk, r[1]]; }
      return [0.001 * s.r + 0.07 * s.brk, 0.02 * s.brk, 0];
    },
    ampText: 'Lap joint with fillet welds; movements exaggerated.', note: Math.round(w * 1000) + ' mm fillet welds: ' + (nL ? nL + ' longitudinal of ' + Math.round(Ll * 1000) + ' mm' : '') + (Lt > 0 ? (nL ? ' and ' : '') + 'one transverse of ' + Math.round(Lt * 1000) + ' mm' : '') + '.' }, fi);
}
function basePlate(I, R, mode) {
  const D = R.diagram || {};
  const B = m(D.B, pos(I.B, 400)), N = m(D.N, pos(I.N, 400)), Bs = m(D.Bs, pos(I.Bs, 600)), Ns = m(D.Ns, pos(I.Ns, 600));
  const sd = { dsec: pos(D.d, pos(I.dsec, 250)), bf: pos(D.bf, pos(I.bf, 250)) };
  const S = memberSec(Object.assign({}, I, { dsec: sd.dsec, bf: sd.bf, tf: pos(I.tf, sd.bf / 18), tw: pos(I.tw, sd.bf / 30) }), {});
  const t = m(I.tProv, NaN) || rv(R, /^t.*req|tmin|required/i, 25) / 1000 || 0.025, Hp = 0.7, gr = 0.025, P0 = pos(I.P, 1000), Fy = pos(I.Fy, 248), fc = pos(I.fc, 21);
  const parts = [];
  // Pedestal (with its vertical bars and ties), grout pad and base plate.
  parts.push(P(BX(-Ns / 2, Ns / 2, -gr - Hp, -gr, -Bs / 2, Bs / 2, [14, 10, 14]), 'concrete', { piece: 'F', role: 'ped' }));
  parts.push(P(BX(-N / 2 - 0.03, N / 2 + 0.03, -gr, 0, -B / 2 - 0.03, B / 2 + 0.03, [10, 1, 10]), 'grout', { piece: 'F', role: 'grout', stress: false }));
  parts.push(P(BX(-N / 2, N / 2, 0, t, -B / 2, B / 2, [20, 2, 20]), 'plate', { piece: 'P', role: 'plate' }));
  const Hc = 0.7, d = S.d, bfm = S.b;
  // Column: depth along x, flange width along z.
  parts.push(P(EXT(S.loops, [-d / 2 + d / 2 - S.qc, t, 0], [0, 1, 0], [0, 0, 1], [1, 0, 0], Hc, 8), 'steel', { piece: 'C', role: 'col' }));
  // Fillet welds all round the column at the plate.
  const w = clamp(S.tf * 0.6, 0.005, 0.012), welds = [];
  [-1, 1].forEach((sx) => welds.push(filletWeld([sx * d / 2, t, -bfm / 2], [sx * d / 2, t, bfm / 2], [sx, 0, 0], [0, 1, 0], w, 4)));
  if (S.kind === 'I') [-1, 1].forEach((sz) => welds.push(filletWeld([-d / 2 + S.tf + 0.012, t, sz * S.tw / 2], [d / 2 - S.tf - 0.012, t, sz * S.tw / 2], [0, 0, sz], [0, 1, 0], w, 4)));
  parts.push(P(welds, 'weld', { piece: 'C', role: 'weld', stress: false }));
  // Anchor rods: J-bolts cast into the pedestal, with leveling nuts under the plate and washers and nuts on top.
  const nR = Math.max(2, Math.round(pos(I.nRods, 4))), dr = m(I.rod, 24), rr = dr / 2, ax = N / 2 - Math.max(0.05, 1.5 * dr), az = B / 2 - Math.max(0.05, 1.5 * dr);
  let rodPts;
  if (nR < 4) rodPts = [[0, -az], [0, az]];
  else { const per = Math.ceil(nR / 2); rodPts = []; for (let i = 0; i < per; i++) { const x = per === 1 ? 0 : -ax + (2 * ax * i) / (per - 1); rodPts.push([x, -az], [x, az]); } rodPts = rodPts.slice(0, nR); }
  const emb = clamp(12 * dr, 0.25, Hp - 0.1), rods = [], hw = [];
  rodPts.forEach(([x, z]) => {
    const inward = [0, 0, z > 0 ? -1 : 1];
    rods.push(TUBE(hookedBar([x, t + 0.03 + 1.2 * dr, z], [x, -gr - emb, z], inward, 3 * dr, 3 * dr, 'J'), rr, 10));
    hw.push({ type: 'cyl', a: [x, t, z], b: [x, t + 0.16 * dr, z], r: 1.1 * dr, radial: 20 }, { type: 'cyl', a: [x, t + 0.16 * dr, z], b: [x, t + 0.16 * dr + 0.85 * dr, z], r: 0.9 * dr, radial: 6 });
    hw.push({ type: 'cyl', a: [x, -0.85 * dr, z], b: [x, 0, z], r: 0.9 * dr, radial: 6 });
  });
  parts.push(P(rods, 'rebar', { piece: 'R', inner: true, role: 'rod', color: 0x8a9199 }));
  parts.push(P(hw, 'bolt', { piece: 'P', role: 'nut', stress: false }));
  const pc = 0.05, pb = [];
  perimBars(8, Ns - 2 * pc, Bs - 2 * pc).pts.forEach(([x, z]) => pb.push(CY([x, -gr - Hp + 0.05, z], [x, -gr - 0.05, z], 0.008, 6, 8)));
  for (let y = -gr - Hp + 0.08; y < -gr - 0.04; y += 0.15) pb.push(TUBE(hoop(-Ns / 2 + pc - 0.012, -Bs / 2 + pc - 0.012, Ns / 2 - pc + 0.012, Bs / 2 - pc + 0.012, 0.02, 0.07, (p, q) => [p, y, q]), 0.005, 6));
  parts.push(P(pb, 'rebar', { piece: 'F', inner: true, role: 'pedbar', stress: false }));
  const fp = (P0 * 1000) / (B * N * 1e6);
  const mC = (N - 0.95 * d) / 2, nC = (B - 0.8 * bfm) / 2, ell = Math.max(mC, nC, 0.01);
  const sMax = Math.min(Fy, (3 * fp * (ell * 1000) ** 2) / (t * 1000) ** 2);
  const As = pos(I.Ag, I.__row ? I.__row.A : 2 * bfm * S.tf * 1e6 + d * S.tw * 1e6) / 1e6;
  const g = governing(R, mode === 'anchors' ? /anchor|rod|tension|shear/i : mode === 'bearing' ? /bearing/i : /thickness|bearing/i);
  const kind = !g ? null : /bearing/i.test(g.name) ? 'bearing' : /thickness/i.test(g.name) ? 'plate' : 'rods';
  const fi = failInfo(g, kind === 'bearing' ? 'the concrete under the plate crushes and the plate sinks' : kind === 'plate' ? 'the plate yields and bends up at its edges' : 'the anchor rods yield and pull out');
  const Tt = pos(I.T, 0), Ar = Ab(dr * 1000);
  const cracks = kind === 'bearing' ? [0, 1, 2, 3].map((k) => { const a = (k * PI) / 2 + PI / 4; return { pts: [[Math.cos(a) * N / 2 * 1.2, -gr + 0.002, Math.sin(a) * B / 2 * 1.2], [Math.cos(a) * Ns / 2, -gr + 0.002, Math.sin(a) * Bs / 2], [Math.cos(a) * Ns / 2, -gr - 0.3, Math.sin(a) * Bs / 2]], at: 0.7, piece: 'F' }; }) : [];
  // Plate bending from the cantilevers m and n: largest at the column face lines, zero at the plate edges.
  const plateSig = (x, z, lam) => {
    const ux = Math.abs(x) - 0.95 * d / 2, uz = Math.abs(z) - 0.8 * bfm / 2;
    const fx = ux > 0 ? clamp(1 - ux / Math.max(mC, 1e-3), 0, 1) ** 2 * (mC / ell) ** 2 : (mC / ell) ** 2;
    const fz = uz > 0 ? clamp(1 - uz / Math.max(nC, 1e-3), 0, 1) ** 2 * (nC / ell) ** 2 : (nC / ell) ** 2;
    const inside = ux <= 0 && uz <= 0 ? 0.55 : 1;
    return Math.min(Fy, lam * sMax * Math.max(fx, fz) * inside);
  };
  const bearingSig = (x, y, z, lam) => { const dep = Math.max(0, -gr - y); const inside = Math.abs(x) < N / 2 + dep && Math.abs(z) < B / 2 + dep; return inside ? Math.min(0.85 * fc * 2, (lam * fp * (B * N)) / ((B + 2 * dep) * (N + 2 * dep))) : 0; };
  return finish({
    parts, hasRebar: true, cracks, loads: [{ p: [0, t + Hc + 0.02, 0], dir: [0, -1, 0], len: 0.3, piece: 'C' }], mainName: 'Steel and concrete',
    stresses: [{ name: 'Plate bending and bearing', label: 'Plate bending stress, column stress and bearing on the concrete', q: 'stress', f(x, y, z, part, lam) {
      if (part.role === 'col') return Math.min(Fy, (lam * P0 * 1000) / (As * 1e6));
      if (part.role === 'rod') return Tt ? Math.min(pos(I.Fu, 400), (lam * Tt * 1000) / (nR * Ar)) : 0;
      if (part.role === 'ped') return bearingSig(x, y, z, lam);
      return plateSig(x, z, lam);
    } }, { name: 'Bearing pressure on the concrete', label: 'Bearing pressure fp = P / (B N), spreading into the pedestal', q: 'stress', f(x, y, z, part, lam) {
      if (part.role === 'ped') return bearingSig(x, y, z, lam);
      if (part.role === 'plate') return lam * fp;
      return null;
    } }],
    disp(x, y, z, part, s) {
      const g2 = curve(s.r);
      if (part.piece === 'F') { const inside = Math.abs(x) < N / 2 && Math.abs(z) < B / 2; return [0, inside ? -(0.004 * g2 + (kind === 'bearing' ? 0.06 * s.brk : 0)) * clamp(1 + (y + gr) / 0.3, 0, 1) : 0, 0]; }
      let dy = -0.004 * g2 - (kind === 'bearing' ? 0.06 * s.brk : 0);
      if (part.piece === 'P') { const u = Math.max(Math.abs(x) - 0.95 * d / 2, Math.abs(z) - 0.8 * bfm / 2, 0); dy += (0.01 * g2 + (kind === 'plate' ? 0.15 * s.brk : 0)) * (u / ell) ** 2 * ell; }
      if (kind === 'rods' && s.brk && Tt) dy += 0.1 * s.brk;
      if (part.piece === 'R') return [0, kind === 'rods' && Tt ? 0.1 * s.brk : 0, 0];
      return [0, dy, 0];
    },
    ampText: 'Movements are exaggerated. Column on a base plate over a grouted concrete pedestal.',
    note: S.label + ' on a ' + Math.round(N * 1000) + ' × ' + Math.round(B * 1000) + ' × ' + Math.round(t * 1000) + ' mm plate with ' + nR + ' anchor rods of ' + Math.round(dr * 1000) + ' mm.'
  }, fi);
}
// ================================================================== foundations
// Footing on soil: the footing bottom is at y = 0. q(x, z) is the contact pressure (kPa).
// Bending and shear in a footing slab from statics (rigid footing, as in the design): the factored soil pressure q(x, z)
// acting up, the column loads acting down over the column areas, and pile reactions acting up. The section moment
// M(x) is the moment of everything on one side of the section; it is spread across the width with a concentration
// toward the column lines (the band of NSCP 415.4.4), and the two directions are combined into one moment intensity
// sqrt(mx² + mz² − mx mz). Returns m(x, z) in kN·m/m and v(x, z) in kN/m.
function plateMoments(o) {
  const { Lx, Bz, q } = o, N = 40, F = [];
  const dx = Lx / N, dz = Bz / N;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const x = -Lx / 2 + (i + 0.5) * dx, z = -Bz / 2 + (j + 0.5) * dz, f = q(x, z) * dx * dz; if (f) F.push([x, z, f]); }
  (o.piles || []).forEach((p) => F.push([p.x, p.z, p.R]));
  const up = F.reduce((a, f) => a + f[2], 0), ux = F.reduce((a, f) => a + f[0] * f[2], 0) / (up || 1), uz = F.reduce((a, f) => a + f[1] * f[2], 0) / (up || 1);
  const cols = o.cols.map((c) => Object.assign({}, c));
  const Psum = cols.reduce((a, c) => a + (c.P || 0), 0);
  if (!(Psum > 0)) cols.forEach((c) => { c.P = up / cols.length; });
  // One column: the load is applied at the resultant of the pressure (a column moment balances an eccentric pressure).
  if (cols.length === 1) { cols[0].xr = ux; cols[0].zr = uz; }
  cols.forEach((c) => { const k = 4; for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) F.push([(c.xr != null ? c.xr : c.x) + c.c1 * ((a + 0.5) / k - 0.5), (c.zr != null ? c.zr : c.z) + c.c2 * ((b + 0.5) / k - 0.5), -c.P / (k * k)]); });
  const NS = 80, X = (k) => -Lx / 2 + (Lx * k) / NS, Z = (k) => -Bz / 2 + (Bz * k) / NS;
  const Mx = [], Vx = [], Mz = [], Vz = [];
  for (let k = 0; k <= NS; k++) {
    let m1 = 0, v1 = 0, m2 = 0, v2 = 0; const xs = X(k), zs = Z(k);
    F.forEach(([x, z, f]) => { if (x < xs) { m1 += f * (xs - x); v1 += f; } if (z < zs) { m2 += f * (zs - z); v2 += f; } });
    Mx.push(m1); Vx.push(v1); Mz.push(m2); Vz.push(v2);
  }
  const lerp = (arr, s, L) => { const t = clamp((s + L / 2) / L, 0, 1) * NS, i = Math.min(NS - 1, Math.floor(t)), f = t - i; return arr[i] + (arr[i + 1] - arr[i]) * f; };
  // Spread across the width: half uniform, half in bands of width c + 2d centred on the column lines.
  const d = o.d || 0.4;
  const conc = (s, L, list, w) => {
    const beta = list.length && list.every((c) => w(c) < 0.85 * L) ? 0.5 : 0;
    if (!beta) return () => 1;
    const g = (u) => list.reduce((a, c) => a + Math.exp(-(((u - c.at) / (w(c) / 2 + d)) ** 2)), 0);
    let mean = 0; for (let k = 0; k < 60; k++) mean += g(-L / 2 + ((k + 0.5) * L) / 60) / 60;
    return (u) => 1 - beta + (beta * g(u)) / (mean || 1);
  };
  const phiZ = conc(0, Bz, cols.map((c) => ({ at: c.z, w: c.c2 })), (c) => c.w), phiX = conc(0, Lx, cols.map((c) => ({ at: c.x, w: c.c1 })), (c) => c.w);
  const m = (x, z) => { const mx = (lerp(Mx, x, Lx) / Bz) * phiZ(z), mz = (lerp(Mz, z, Bz) / Lx) * phiX(x); return Math.sqrt(Math.max(0, mx * mx + mz * mz - mx * mz)); };
  const v = (x, z) => {
    const vx = (lerp(Vx, x, Lx) / Bz) * phiZ(z), vz = (lerp(Vz, z, Bz) / Lx) * phiX(x);
    let best = Math.hypot(vx, vz);
    // Punching around each column: the net load over the perimeter at a distance r from the faces.
    cols.forEach((c) => {
      const r = Math.max(Math.abs(x - c.x) - c.c1 / 2, Math.abs(z - c.z) - c.c2 / 2);
      if (r > 2 * d) return;
      const rr = Math.max(r, d / 2), inside = (c.c1 + 2 * rr) * (c.c2 + 2 * rr), qn = up / (Lx * Bz || 1);
      best = Math.max(best, Math.max(0, c.P - qn * inside) / (2 * (c.c1 + c.c2) + 8 * rr));
    });
    return best;
  };
  return { m, v };
}
// Footing on soil: the footing bottom is at y = 0. q(x, z) is the contact pressure (kPa).
function footing(o) {
  const { Lx, Bz, h, cols, q, splitX = [], splitZ = [], pieceOf, kind } = o;
  const xs = [-Lx / 2, ...splitX.filter((v) => v > -Lx / 2 && v < Lx / 2).sort((a, b) => a - b), Lx / 2];
  const zs = [-Bz / 2, ...splitZ.filter((v) => v > -Bz / 2 && v < Bz / 2).sort((a, b) => a - b), Bz / 2];
  const parts = [];
  const per = Math.max(Lx, Bz) / 36;
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
    const pc = pieceOf ? pieceOf((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2) : 'F';
    parts.push(P(BX(xs[i], xs[i + 1], 0, h, zs[j], zs[j + 1], [sg(xs[i + 1] - xs[i], per, 2, 48), 4, sg(zs[j + 1] - zs[j], per, 2, 48)]), 'concrete', { piece: pc, role: 'body' }));
  }
  const colH = o.colH || 0.9;
  cols.forEach((c) => parts.push(P(BX(c.x - c.c1 / 2, c.x + c.c1 / 2, h, h + colH, c.z - c.c2 / 2, c.z + c.c2 / 2, [2, 6, 2]), 'concrete', { piece: pieceOf ? pieceOf(c.x, c.z) : 'F', role: 'col', stress: false })));
  // Bottom bars in both directions: exactly nL bars along x and nB bars along z, with 90 degree end hooks.
  const db = o.db || 20, cv = 0.075, yb = cv + db / 2000, r = db / 2000, hook = Math.min(12 * db / 1000, h - cv - 0.05);
  const barSeg = (x0, x1, y, z, along) => {
    const cuts = (along === 'x' ? xs : zs).slice(1, -1).filter((v) => v > Math.min(x0, x1) && v < Math.max(x0, x1));
    const pts = [x0, ...cuts, x1], out = [];
    const at = (s, yy) => (along === 'x' ? [s, yy, z] : [z, yy, s]), pcAt = (s) => (pieceOf ? (along === 'x' ? pieceOf(s, z) : pieceOf(z, s)) : 'F');
    for (let k = 0; k + 1 < pts.length; k++) out.push({ pc: pcAt((pts[k] + pts[k + 1]) / 2), g: CY(at(pts[k], y), at(pts[k + 1], y), r, sg(pts[k + 1] - pts[k], 0.15, 1, 20), 8) });
    [x0, x1].forEach((s) => out.push({ pc: pcAt(s), g: CY(at(s, y - r), at(s, y + hook), r, 2, 8) }));
    return out;
  };
  const bars = [], nL = Math.min(Math.max(2, Math.round(o.nL || Bz / 0.2)), 120), nB = Math.min(Math.max(2, Math.round(o.nB || Lx / 0.2)), 120);
  for (let k = 0; k < nL; k++) { const z = -Bz / 2 + cv + ((Bz - 2 * cv) * k) / Math.max(nL - 1, 1); bars.push(...barSeg(-Lx / 2 + cv, Lx / 2 - cv, yb, z, 'x')); }
  for (let k = 0; k < nB; k++) { const x = -Lx / 2 + cv + ((Lx - 2 * cv) * k) / Math.max(nB - 1, 1); bars.push(...barSeg(-Bz / 2 + cv, Bz / 2 - cv, yb + 2 * r, x, 'z')); }
  const byP = {};
  bars.forEach((b) => (byP[b.pc] = byP[b.pc] || []).push(b.g));
  Object.keys(byP).forEach((k) => parts.push(P(byP[k], 'rebar', { piece: k, inner: true, role: 'bar', stress: false })));
  // Soil block under the footing, cut on the centre line (z = 0) so the section under the footing shows the stress bulb.
  const ext = Math.max(Lx, Bz) * 0.35, Ds = o.soilDepth || Math.max(Lx, Bz) * 0.9;
  if (!o.noSoil) parts.push(P(BX(-Lx / 2 - ext, Lx / 2 + ext, -Ds, 0, -Bz / 2 - ext, 0, [28, 18, 10]), 'soil', { piece: 'soil', role: 'soil' }));
  const qAvg = o.qAvg;
  const sz = (x, y, z) => {
    // 2:1 spread of the local contact pressure, fading outside the spread zone.
    const dep = -y, wx = Lx + dep, wz = Bz + dep;
    const base = (qAvg * Lx * Bz) / (wx * wz);
    const ox = Math.max(0, Math.abs(x) - wx / 2), oz = Math.max(0, Math.abs(z) - wz / 2);
    const local = dep < Lx * 0.3 ? q(clamp(x, -Lx / 2, Lx / 2), clamp(z, -Bz / 2, Bz / 2)) / qAvg : 1;
    return base * (dep < Lx * 0.3 ? local * (1 - dep / (Lx * 0.3)) + (dep / (Lx * 0.3)) : 1) * Math.exp(-(ox + oz) / (0.25 * Math.max(Lx, Bz)));
  };
  const S0 = o.settle || Math.max(Lx, Bz) / 60;
  const pm = plateMoments({ Lx, Bz, q: o.noSoil ? () => 0 : q, cols, piles: o.piles, d: o.d || h - 0.1 }), hm = h * 1000, dm = (o.d || h - 0.1) * 1000;
  const stresses = [
    { name: 'Flexural stress in the footing', label: 'Flexural stress |σ| in the footing (top and bottom faces)', q: 'stress', focus: true, note: 'Footing moments from statics of the factored pressure' + (o.piles ? ' and pile reactions' : '') + ', concentrated toward the column lines. Use Top for the plan view.',
      f(x, y, z, part, lam) { if (part.role !== 'body') return null; return lam * ((6 * pm.m(x, z) * 1e3) / (hm * hm)) * Math.abs((2 * y) / h - 1); } },
    { name: 'Shear stress in the footing', label: 'Shear stress v (one-way and punching around the columns)', q: 'stress', focus: true,
      f(x, y, z, part, lam) { if (part.role !== 'body') return null; return (lam * pm.v(x, z)) / dm; } }
  ];
  if (!o.noSoil) stresses.push({ name: 'Soil pressure', label: o.label || 'Soil pressure under the footing and stress below it (2:1 spread)', q: 'pressure', f(x, y, z, part, lam) { if (part.role === 'soil') return lam * sz(x, y, z); return part.role === 'body' ? lam * q(x, z) : null; } });
  const tilt = o.tilt || 0;
  const pc = o.punchCol || null, dd = o.d || h - 0.1;
  const cone = (x, y, z) => {
    const r = Math.max(Math.abs(x - pc.x) - pc.c1 / 2, Math.abs(z - pc.z) - pc.c2 / 2), rc = clamp(h - y, 0, h) * (dd / h), w = 0.06 * h;
    return clamp((rc - r) / w + 0.5, 0, 1);
  };
  const dish = (x, z) => cols.reduce((m2, c) => Math.min(m2, (Math.max(0, Math.abs(x - c.x) - c.c1 / 2) / (Lx / 2)) ** 2 + (Math.max(0, Math.abs(z - c.z) - c.c2 / 2) / (Bz / 2)) ** 2), Infinity) || 0;
  const bendAmp = (o.bendAmp != null ? o.bendAmp : 0.35) * S0 * 4;
  const disp = (x, y, z, part, s) => {
    const g = curve(s.r), b = s.brk;
    const qq = q(clamp(x, -Lx / 2, Lx / 2), clamp(z, -Bz / 2, Bz / 2)) / (qAvg || 1);
    if (part.role === 'soil') {
      let dy = -S0 * g * sz(x, Math.min(y, -0.01), z) / qAvg;
      if (kind === 'bearing' && b) { const ox = Math.max(Math.abs(x) - Lx / 2, Math.abs(z) - Bz / 2); if (ox > 0 && y > -0.3 * Lx) dy += 0.25 * h * b * Math.exp(-(((ox - 0.4 * Lx) / (0.3 * Lx)) ** 2)) * (1 + y / (0.3 * Lx)); else if (ox <= 0) dy -= 0.6 * h * b * Math.exp(y / Lx); }
      return [0, dy, 0];
    }
    let dy = -S0 * g * (tilt ? qq : 1), dx = 0;
    // Elastic bending: the soil pressure bends the slab up around the columns (the edges rise relative to the column).
    if (part.role !== 'pile') dy += bendAmp * g * dish(x, z);
    // Punching: the column and a 45 degree cone under it (wider toward the bottom) push down through the slab.
    if (kind === 'punch' && pc) dy -= (0.08 * h * g * g + 1.3 * h * b) * cone(x, y, z);
    if (b) {
      if (kind === 'bearing') { dy -= 0.6 * h * b; const r2 = rot(x, y, 0, 0, 0.06 * b); dx += r2[0]; dy += r2[1]; }
      else if (kind === 'flex' || kind === 'shear') {
        if (part.piece === 'W' || part.piece === 'E') { const sgn = part.piece === 'W' ? -1 : 1, px = o.hinge[part.piece]; const r2 = rot(x, y, px, kind === 'flex' ? h : 0, sgn * 0.12 * b); dx += r2[0]; dy += r2[1] + (kind === 'shear' ? 0.4 * h * b : 0); }
        if (part.piece === 'C') dy -= 0.3 * h * b;
      }
    }
    return [dx, dy, 0];
  };
  const colTop = h + (cols.length ? colH : 0);
  return { parts, stresses, stress: stresses[0], disp, cone: pc ? cone : null, stressView: [0.35, 1.25, 0.75], focus: [[-Lx / 2, 0, -Bz / 2], [Lx / 2, colTop, Bz / 2]], barsText: nL + ' bars along the length and ' + nB + ' across, ' + db + ' mm' };
}
function footFail(R, cols, c1, c2, d, prefer) {
  const g = governing(R, prefer);
  if (!g) return { g: null };
  const n = g.name;
  if (/two-way|punch/i.test(n)) return { g, kind: 'punch', what: 'the column punches through the footing along a sloping crack' };
  if (/one-way|shear/i.test(n)) return { g, kind: 'shear', what: 'a diagonal crack opens at d from the column face and the footing edges shear off' };
  if (/flexur|moment/i.test(n)) return { g, kind: 'flex', what: 'the bottom bars yield and the footing cracks at the column face' };
  return { g, kind: 'bearing', what: 'the soil fails in bearing: the footing sinks and tilts and the ground heaves beside it' };
}
// Crack patterns. Bending: vertical cracks at the hinge lines and yield lines on the bottom face running from the
// column corners toward the footing corners. Punching: a crack around the column on the top face and the sloping
// (45 degree) cone surface down to d beyond the column faces at the bottom (seen in X-ray).
function footingCracks(kind, xs, h, Bz, Lx, col, d) {
  const out = [];
  if (kind === 'flex' || kind === 'shear') xs.forEach((x) => out.push({ pts: [[x, 0.002, -Bz / 2 - 0.002], [x + (kind === 'shear' ? (x > 0 ? 1 : -1) * 0.5 * h : 0), h * 0.9, -Bz / 2 - 0.002]], at: 0.75, piece: x > 0 ? 'E' : 'W' }));
  if (kind === 'flex' && col) {
    const yb = -0.003, a = col.c1 / 2, b = col.c2 / 2;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sz]) => out.push({ pts: [[col.x + sx * a, yb, col.z + sz * b], [col.x + sx * (a + (Lx / 2 - a) * 0.5), yb, col.z + sz * (b + (Bz / 2 - b) * 0.5)], [col.x + sx * (Lx / 2 - 0.02), yb, col.z + sz * (Bz / 2 - 0.02)]], at: 0.6, piece: sx > 0 ? 'E' : 'W' }));
    [-1, 1].forEach((sx) => out.push({ pts: [[col.x + sx * a, yb, -Bz / 2 + 0.02], [col.x + sx * a, yb, Bz / 2 - 0.02]], at: 0.45, piece: sx > 0 ? 'E' : 'W' }));
  }
  if (kind === 'punch' && col) {
    const a = col.c1 / 2, b = col.c2 / 2, e = d || 0.8 * h, corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    corners.forEach(([sx, sz], i) => {
      const [tx, tz] = corners[(i + 1) % 4];
      out.push({ pts: [[col.x + sx * a, h + 0.003, col.z + sz * b], [col.x + tx * a, h + 0.003, col.z + tz * b]], at: 0.8, piece: 'C' });
      out.push({ pts: [[col.x + sx * a, h, col.z + sz * b], [col.x + sx * (a + e / 2), h / 2, col.z + sz * (b + e / 2)], [col.x + sx * (a + e), 0, col.z + sz * (b + e)]], brk: 0.05, piece: 'O' });
      out.push({ pts: [[col.x + sx * (a + e), 0.002, col.z + sz * (b + e)], [col.x + tx * (a + e), 0.002, col.z + tz * (b + e)]], brk: 0.15, piece: 'O' });
    });
  }
  return out;
}
// Failure picked for the animation: the governing check, or the behaviour asked for (bending, punching, one-way shear).
function footAnim(R, want, c1, c2, d) {
  if (want === 'bending') { const g = governing(R, /flexur|moment/i); return { g, kind: 'flex', what: 'the bottom bars yield, cracks open under the column faces and the footing folds up around the column', forced: true }; }
  if (want === 'punching') { const g = governing(R, /two-way|punch/i); return { g, kind: 'punch', what: 'the column punches through the footing along a sloping 45° crack cone', forced: true }; }
  if (want === 'shear') { const g = governing(R, /one-way/i); return { g, kind: 'shear', what: 'diagonal cracks open at d from the column faces and the footing edges shear off', forced: true }; }
  return footFail(R, null, c1, c2, d);
}

function isolated(I, R, mode, ctx) {
  const D = R.diagram || {};
  const Lx = pos(D.L, pos(I.L, 2)), Bz = pos(D.B, pos(I.B, Lx)), h = m(D.h, pos(I.h, 500)), d = m(D.d, h * 1000 - 90);
  const c1 = m(D.c1, pos(I.c1, 400)), c2 = m(D.c2, pos(I.c2, 400));
  const qmax = pos(D.quMax, pos(D.qu, 200)), qmin = num(D.quMin, qmax), qAvg = (qmax + qmin) / 2;
  const q = (x) => qmin + ((qmax - qmin) * (x + Lx / 2)) / Lx;
  const ff = footAnim(R, ctx && ctx.anim, c1, c2, d);
  const fi = failInfo(ff.g, ff.what), kind = fi || ff.forced ? ff.kind : null;
  let splitX = [], pieceOf = null, hinge = {};
  if (kind === 'flex' || kind === 'shear') { const a = c1 / 2 + (kind === 'shear' ? d : 0); splitX = [-a, a]; pieceOf = (x) => (x < -a ? 'W' : x > a ? 'E' : 'C'); hinge = { W: -a, E: a }; }
  const col = { x: 0, z: 0, c1, c2 };
  const f = footing({ Lx, Bz, h, d, cols: [col], q, qAvg, splitX, pieceOf, kind: fi ? kind : kind === 'punch' ? 'punch' : null, punchCol: kind === 'punch' ? col : null, bendAmp: kind === 'flex' ? 0.8 : 0.35, hinge, nL: D.nL, nB: D.nB, db: pos(I.db, 20), tilt: qmax !== qmin });
  return finish({ parts: f.parts, hasRebar: true, stresses: f.stresses, stressView: f.stressView, focusBounds: f.focus, disp: f.disp, animModes: ['auto', 'bending', 'punching', 'shear'],
    cracks: kind ? footingCracks(kind, splitX.length ? splitX : [c1 / 2], h, Bz, Lx, col, d).map((c) => (fi ? c : Object.assign({}, c, { brk: undefined, at: c.at != null ? c.at : 0.9 }))) : [],
    loads: [{ p: [0, h + 0.9, 0], dir: [0, -1, 0], len: 0.5, piece: pieceOf ? pieceOf(0, 0) : 'F' }],
    ampText: (ff.forced && !fi ? (kind === 'flex' ? 'Bending' : kind === 'punch' ? 'Punching shear' : 'One-way shear') + ' behaviour under the design load (that check does not fail). ' : '') + 'Movements are exaggerated. Factored soil pressure under the footing.', note: f.barsText + '.' }, fi);
}
function wallFooting(I, R, mode, ctx) {
  const D = R.diagram || {};
  const Lx = pos(D.B, 1.5), Bz = 1.0, h = m(D.h, pos(I.h, 350)), t = m(D.t, pos(I.t, 300)), d = m(D.d, h * 1000 - 80), qu = pos(D.qu, 150);
  const ff = footAnim(R, ctx && ctx.anim, t, Bz, d);
  const fi = failInfo(ff.g, ff.what);
  let splitX = [], pieceOf = null, hinge = {};
  if ((fi || ff.forced) && (ff.kind === 'flex' || ff.kind === 'shear' || ff.kind === 'punch')) { const a = t / 2 + (ff.kind === 'flex' ? (D.masonry ? t / 4 : 0) : d); splitX = [-a, a]; pieceOf = (x) => (x < -a ? 'W' : x > a ? 'E' : 'C'); hinge = { W: -a, E: a }; }
  const kind = fi || ff.forced ? (ff.kind === 'punch' ? 'shear' : ff.kind) : null;
  const s = pos(D.s, 250);
  const f = footing({ Lx, Bz, h, d, cols: [{ x: 0, z: 0, c1: t, c2: Bz }], colH: 1.2, q: () => qu, qAvg: qu, splitX, pieceOf, kind: fi ? kind : null, bendAmp: kind === 'flex' ? 0.8 : 0.35, hinge, nL: pos(D.nLong, 4), nB: Math.max(2, Math.floor((Bz - 0.15) / (s / 1000)) + 1), db: pos(I.db, 16) });
  return finish({ parts: f.parts, hasRebar: true, stresses: f.stresses, stressView: f.stressView, focusBounds: f.focus, disp: f.disp, animModes: ['auto', 'bending', 'shear'], cracks: kind ? footingCracks(kind, splitX, h, Bz, Lx).map((c) => (fi ? c : Object.assign({}, c, { brk: undefined, at: 0.9 }))) : [], loads: [{ p: [0, h + 1.2, 0], dir: [0, -1, 0], len: 0.5, piece: pieceOf ? 'C' : 'F' }], view: [0.6, 0.5, 1.4],
    ampText: 'A one metre length of wall footing is drawn. Movements exaggerated.', note: 'Transverse bars at ' + Math.round(s) + ' mm (' + pos(I.db, 16) + ' mm) in a one metre length; longitudinal bars ' + pos(D.nLong, 4) + '.' }, fi);
}
function combined(I, R, mode, ctx) {
  const D = R.diagram || {};
  const L = pos(D.L, 6), x0 = -L / 2, xA = x0 + pos(D.xA, 0.2), xB = x0 + pos(D.xB, L - 0.3);
  const Bz = Math.max(pos(D.widthA, 2), pos(D.widthB, 2)), h = m(D.h, pos(I.h, 800)), d = m(D.d, h * 1000 - 90);
  const cA = m(D.cA, 400), cB = m(D.cB, 500);
  const qa = pos(I.qa, 200);
  const sp = (R.checks || []).find((c) => /soil/i.test(c.name)), qAvg = pos(D.qu, sp ? sp.dc * qa : qa * 0.8);
  const ff = footAnim(R, ctx && ctx.anim, cA, cA, d);
  const fi = failInfo(ff.g, ff.what), kind = fi || ff.forced ? ff.kind : null;
  let splitX = [], splitZ = [], pieceOf = null, hinge = {};
  const atB = ff.g && /at B/.test(ff.g.name), xc = atB ? xB : xA, cc = atB ? cB : cA;
  if (kind === 'flex' || kind === 'shear') { const a = xB - cB / 2 - (kind === 'shear' ? d : 0); splitX = [a]; pieceOf = (x) => (x < a ? 'C' : 'E'); hinge = { E: a, W: a }; }
  const strap = mode === 'strap';
  // Column loads from statics of the uniform pressure (resultant at the centre of the footing).
  const Q = qAvg * L * Bz, PA = xB > xA ? Math.max(0, (Q * xB) / (xB - xA)) : Q / 2, PB = Math.max(0, Q - PA);
  const cols = [{ x: xA, z: 0, c1: cA, c2: cA, P: PA }, { x: xB, z: 0, c1: cB, c2: cB, P: PB }];
  const pcol = kind === 'punch' ? { x: xc, z: 0, c1: cc, c2: cc } : null;
  const f = footing({ Lx: L, Bz, h, d, cols, q: () => qAvg, qAvg, splitX, splitZ, pieceOf, kind: fi || kind === 'punch' ? kind : null, punchCol: pcol, bendAmp: kind === 'flex' ? 0.8 : 0.35, hinge, db: pos(I.db, 25) });
  if (strap) f.parts.push(P(BX(xA, xB, h, h + 0.6, -0.2, 0.2, [12, 2, 1]), 'concrete', { piece: pieceOf ? pieceOf(0, 0) : 'F', role: 'col', stress: false }));
  return finish({ parts: f.parts, hasRebar: true, stresses: f.stresses, stressView: f.stressView, focusBounds: f.focus, disp: f.disp, animModes: ['auto', 'bending', 'punching', 'shear'], cracks: kind ? footingCracks(kind, splitX, h, Bz, L, pcol || { x: xB, z: 0, c1: cB, c2: cB }, d).map((c) => (fi ? c : Object.assign({}, c, { brk: undefined, at: c.at != null ? c.at : 0.9 }))) : [], loads: cols.map((c) => ({ p: [c.x, h + 0.9, 0], dir: [0, -1, 0], len: 0.5, piece: pieceOf ? pieceOf(c.x, 0) : 'F' })),
    ampText: (strap ? 'Strap footing drawn as one footing with a strap beam. ' : '') + 'Uniform soil pressure for the resultant at the centroid. Movements exaggerated.' }, fi);
}
function mat(I, R) {
  const D = R.diagram || {};
  const Bz = pos(D.B, 10), Lx = pos(D.Lm, 16), h = m(I.h, 800);
  const cs = D.corners || [];
  const qAt = (x, z) => {
    if (cs.length < 3) return 50;
    // plane through the corner pressures (rigid mat, q = a + b x + c y)
    const n = cs.length, mx = cs.reduce((a, c) => a + c.x, 0) / n, my = cs.reduce((a, c) => a + c.y, 0) / n, mq = cs.reduce((a, c) => a + c.q, 0) / n;
    let sxx = 0, syy = 0, sxq = 0, syq = 0; cs.forEach((c) => { sxx += (c.x - mx) ** 2; syy += (c.y - my) ** 2; sxq += (c.x - mx) * (c.q - mq); syq += (c.y - my) * (c.q - mq); });
    return mq + (sxx ? (sxq / sxx) * (z - mx) : 0) + (syy ? (syq / syy) * (x - my) : 0);
  };
  const qs = cs.map((c) => c.q), qAvg = qs.length ? qs.reduce((a, b) => a + b, 0) / qs.length : 50;
  const fi = failInfo(governing(R, /soil/i), 'the soil under the most loaded corner fails and the mat tilts');
  const cols = (D.cols || []).map((c) => ({ x: c.y, z: c.x, c1: 0.5, c2: 0.5, P: pos(c.P, pos(c.Pu, 0)) }));
  const f = footing({ Lx, Bz, h, d: h - 0.1, cols, colH: 1.2, q: (x, z) => Math.max(0, qAt(x, z)), qAvg, kind: fi ? 'bearing' : null, nL: Math.round(Bz / 0.3), nB: Math.round(Lx / 0.3), db: 25, tilt: true, settle: Lx / 120, soilDepth: Lx * 0.6 });
  return finish({ parts: f.parts, hasRebar: true, stresses: f.stresses, stressView: f.stressView, focusBounds: f.focus, disp: f.disp, cracks: [], loads: cols.map((c) => ({ p: [c.x, h + 1.2, c.z], dir: [0, -1, 0], len: 0.8, piece: 'F' })),
    ampText: 'Rigid mat: settlement follows the soil pressure. Movements exaggerated.', note: 'Bars drawn at 300 mm each way for the picture; the moments come from statics of the rigid-mat pressure and the column loads.' }, fi);
}
function dowels(I, R) {
  const D = R.diagram || {};
  const Lx = pos(D.L, pos(I.L, 2.5)), Bz = pos(D.B, pos(I.B, 2.5)), h = m(D.h, pos(I.h, 600)), c1 = m(D.c1, 400), c2 = m(D.c2, 400);
  const Pu = pos(I.Pu, 1500), fy = pos(I.fy, 420), dbD = pos(I.dbDowel, 16);
  const g = governing(R, /bearing/i), col = g && /column/i.test(g.name);
  const fi = failInfo(g, col ? 'the column concrete crushes at its base' : 'the column bears into the footing and the concrete under it crushes');
  const parts = [P(BX(-Lx / 2, Lx / 2, 0, h, -Bz / 2, Bz / 2, [20, 8, 20]), 'concrete', { piece: 'F', role: 'ftg' }), P(BX(-c1 / 2, c1 / 2, h, h + 1.2, -c2 / 2, c2 / 2, [6, 16, 6]), 'concrete', { piece: 'C', role: 'col' })];
  const ldc = pos(D.ldc, 350) / 1000, lap = pos(D.lap, 480) / 1000, cv = 0.06;
  // The number of dowels of the calculation (at least four, one per corner), spread around the column perimeter,
  // with 90 degree hooks resting on the footing mat.
  const nD = Math.max(4, Math.round(pos(D.n, 4)));
  const lay = perimBars(nD, c1 - 2 * cv, c2 - 2 * cv), dw = [], rD = dbD / 2000, yBot = Math.max(0.1, h - ldc);
  lay.pts.forEach(([x, z]) => {
    const out = [x === 0 ? 0 : Math.sign(x), 0, x === 0 ? Math.sign(z || 1) : 0];
    dw.push(TUBE(hookedBar([x, h + lap, z], [x, yBot, z], out, 4 * rD * 2, 12 * rD * 2, 'L'), rD, 10));
  });
  parts.push(P(dw, 'rebar', { inner: true, piece: 'C', role: 'dowel' }));
  const sigC = (Pu * 1000) / (c1 * c2 * 1e6);
  return finish({ parts, hasRebar: true, cracks: [], loads: [{ p: [0, h + 1.2, 0], dir: [0, -1, 0], len: 0.5, piece: 'C' }],
    stress: { label: 'Bearing stress at the column base, spreading into the footing (1:2 frustum)', q: 'stress', f(x, y, z, part, lam) {
      if (part.role === 'col') return lam * sigC;
      if (part.role === 'dowel') return Math.min(fy, lam * sigC * 7 * clamp((y - (h - ldc)) / ldc, 0, 1));
      const dep = h - y, w1 = c1 + 4 * dep, w2 = c2 + 4 * dep;
      return Math.abs(x) < w1 / 2 && Math.abs(z) < w2 / 2 ? (lam * sigC * c1 * c2) / (w1 * w2) : 0;
    } },
    disp(x, y, z, part, s) {
      const g2 = curve(s.r);
      if (part.piece === 'C') {
        let dx = 0, dz = 0, dy = -0.003 * g2 * (y - h);
        if (s.brk) { if (col) { const w = clamp(1 - Math.abs(y - h - 0.15) / 0.3, 0, 1); dx = x * 0.4 * s.brk * w; dz = z * 0.4 * s.brk * w; dy -= 0.15 * s.brk * (y > h + 0.15 ? 1 : w); } else dy -= 0.25 * s.brk; }
        return [dx, dy, dz];
      }
      const inside = Math.abs(x) < c1 && Math.abs(z) < c2;
      return [0, inside && !col ? -0.25 * s.brk * clamp((y - h + 0.3) / 0.3, 0, 1) : 0, 0];
    },
    ampText: 'Movements are exaggerated. Column bearing on the footing, with dowels.', note: D.dowel ? nD + ' − ' + dbD + ' mm dowels, embedded ' + Math.round(ldc * 1000) + ' mm and lapped ' + Math.round(lap * 1000) + ' mm.' : '' }, fi);
}
function pileCaps(I, R, mode, ctx) {
  const D = R.diagram || {};
  const pts = (D.pts || []).map((p) => [p.x, p.y]), Rs = D.R || [];
  const Lx = pos(D.Lc, pos(I.Lc, 2)), Bz = pos(D.B, pos(I.B, 2)), h = m(I.h, pos(I.d, 550) + 100), dp = pos(D.dp, m(I.dp, 400)), c1 = m(D.c1, 500), c2 = m(D.c2, 500), d = m(I.d, h * 1000 - 150);
  const Lp = 4.5;
  const want = ctx && ctx.anim;
  let g = governing(R, mode === 'reactions' ? /pile/i : null);
  let kind = !g ? null : /pile load/i.test(g.name) ? 'pile' : /two-way.*column/i.test(g.name) ? 'punch' : /two-way.*pile/i.test(g.name) ? 'pile' : 'flex';
  if (want === 'bending') { g = governing(R, /flexur|moment|bars/i); kind = 'flex'; }
  if (want === 'punching') { g = governing(R, /two-way.*column/i); kind = 'punch'; }
  const fi = failInfo(g, kind === 'pile' ? 'the most loaded pile plunges and the cap tilts' : kind === 'punch' ? 'the column punches through the cap along a sloping crack cone' : 'the cap cracks and folds at the column face');
  let splitX = [], splitZ = [], pieceOf = null;
  if (kind === 'flex') { splitX = [0]; pieceOf = (x) => (x < 0 ? 'W' : 'E'); }
  const piles = pts.map(([x, z], i) => ({ x, z, R: Rs[i] || 0 }));
  const Ptot = piles.reduce((a, p) => a + p.R, 0);
  const f = footing({ Lx, Bz, h, d, cols: [{ x: 0, z: 0, c1, c2, P: Ptot }], q: () => 1, qAvg: 1, noSoil: true, piles, splitX, splitZ, pieceOf, kind: null, punchCol: kind === 'punch' ? { x: 0, z: 0, c1, c2 } : null, bendAmp: 0, db: pos(I.db, 25), nL: 8, nB: 8 });
  const parts = f.parts;
  const Rmax = Math.max(...Rs.map((r) => Math.abs(r)), 1);
  const worst = Rs.indexOf(Rs.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), Rs[0] || 0));
  pts.forEach(([x, z], i) => parts.push(P(CY([x, 0.15, z], [x, -Lp, z], dp / 2, 16, 20), 'concrete', { piece: 'p' + i, role: 'pile', idx: i, solid: true })));
  parts.push(P(BX(-Lx / 2 - 1, Lx / 2 + 1, -Lp - 0.5, 0, -Bz / 2 - 1, Bz / 2 + 1, [8, 8, 8]), 'soil', { role: 'soil', stress: false }));
  const Ap = I.pileShape === 'square' ? dp * dp : (PI * dp * dp) / 4;
  const settleAt = (x, z, s) => {
    let wsum = 0, v = 0;
    pts.forEach(([px, pz], i) => { const w = 1 / (0.05 + (x - px) ** 2 + (z - pz) ** 2); wsum += w; v += w * (0.03 * curve(s.r) * (Rs[i] || 0) / Rmax + (kind === 'pile' && i === worst ? 0.5 * s.brk : 0)); });
    return wsum ? v / wsum : 0;
  };
  const pileF = { name: 'Pile axial stress', label: 'Pile axial stress from the factored reactions', q: 'stress', f(x, y, z, part, lam) { return part.role === 'pile' ? Math.abs(lam * (Rs[part.idx] || 0) * 1000) / (Ap * 1e6) : null; } };
  const fs = f.stresses.map((s) => Object.assign({}, s, { f: (x, y, z, part, lam) => (part.role === 'pile' ? pileF.f(x, y, z, part, lam) : s.f(x, y, z, part, lam)) }));
  const pcCracks = kind === 'punch' ? footingCracks('punch', [], h, Bz, Lx, { x: 0, z: 0, c1, c2 }, d) : [];
  return finish({ parts, hasRebar: true, animModes: ['auto', 'bending', 'punching'], cracks: kind === 'flex' ? [{ pts: [[0, 0.002, -Bz / 2 - 0.002], [0.02, h * 0.5, -Bz / 2 - 0.002], [0, h * 0.85, -Bz / 2 - 0.002]], at: 0.7, piece: 'W' }] : pcCracks.map((c) => (fi ? c : Object.assign({}, c, { brk: undefined, at: c.at != null ? c.at : 0.9 }))),
    loads: [{ p: [0, h + 0.9, 0], dir: [0, -1, 0], len: 0.5, piece: pieceOf ? pieceOf(0, 0) : 'F' }],
    stresses: [pileF].concat(fs), stressView: f.stressView, focusBounds: f.focus,
    disp(x, y, z, part, s) {
      if (part.role === 'soil') return [0, 0, 0];
      if (part.role === 'pile') { const i = part.idx; return [0, -(0.03 * curve(s.r) * (Rs[i] || 0) / Rmax + (kind === 'pile' && i === worst ? 0.5 * s.brk : 0)), 0]; }
      let dy = -settleAt(x, z, s), dx = 0;
      if (kind === 'punch' && f.cone) dy -= (0.03 * h * curve(s.r) + 0.6 * h * s.brk) * f.cone(x, y, z);
      if (s.brk && kind === 'flex') { const r2 = rot(x, y, 0, h, (part.piece === 'W' ? 1 : -1) * 0.1 * s.brk); dx += r2[0]; dy += r2[1] - 0.2 * h * s.brk; }
      return [dx, dy, 0];
    },
    ampText: 'Piles drawn ' + Lp + ' m long for the picture. Settlements follow the pile reactions.', note: pts.length + ' piles; cap moments from the pile reactions and the column load.' }, fi);
}
function retaining(I, R) {
  const D = R.diagram || {};
  const hs = pos(D.hs, 4), hb = pos(D.hb, 0.5), toe = pos(D.toe, 0.8), heel = pos(D.heel, 1.8), tT = m(I.tTop, pos(D.tTop, 0.3) * 1000), tB = m(I.tBot, pos(D.tBot, 0.4) * 1000);
  const H = hs + hb, Bw = toe + tB + heel, Wz = 2.0, gam = pos(I.gamma, 18), q0 = pos(I.q, 0);
  const qmax = pos(D.qmax, 100), qmin = num(D.qmin, qmax);
  const phi = pos(I.phi, 30), Ka = rv(R, /^Ka$/, (1 - Math.sin((phi * PI) / 180)) / (1 + Math.sin((phi * PI) / 180)));
  const g = governing(R, /overturn|sliding|bearing|stem|toe|heel/i);
  const kind = !g ? null : /overturn/i.test(g.name) ? 'over' : /sliding/i.test(g.name) ? 'slide' : /bearing/i.test(g.name) ? 'bear' : 'stem';
  const fi = failInfo(g, { over: 'the wall overturns about its toe', slide: 'the wall slides forward on its base', bear: 'the soil under the toe fails and the wall tips forward', stem: 'the stem cracks at its base and bends forward' }[kind] || '');
  const xs0 = toe, xsBack = toe + tB;
  const parts = [
    P(BX(0, Bw, 0, hb, -Wz / 2, Wz / 2, [sg(Bw, 0.12, 6, 40), 3, 10]), 'concrete', { piece: 'W', role: 'base' }),
    P(BX(xs0, xsBack, hb, H, -Wz / 2, Wz / 2, [3, sg(hs, 0.12, 8, 40), 10]), 'concrete', { piece: kind === 'stem' ? 'T' : 'W', role: 'stem', }),
    P(BX(xsBack, Bw + 1.5, hb, H, -Wz / 2, Wz / 2, [sg(Bw + 1.5 - xsBack, 0.2, 4, 20), sg(hs, 0.2, 6, 30), 6]), 'soil', { role: 'back' }),
    P(BX(-1.5, Bw + 1.5, -2.5, 0, -Wz / 2, Wz / 2, [20, 8, 6]), 'soil2', { role: 'found' })
  ];
  // taper of the stem: front face battered from tBot at the base to tTop at the top
  parts[1].warp = (x, y, z) => { if (x < xs0 + tB / 2) { const k = (y - hb) / hs; return [x + (tB - tT) * k, y, z]; } return [x, y, z]; };
  const bars = [];
  // Bar spacing from the calculated steel per metre (16 mm bars), else 200 mm.
  const spc = (As) => (As > 0 ? clamp(Math.floor((Ab(16) * 1000) / As / 25) * 25, 75, 450) / 1000 : 0.2);
  const sStem = spc(rv(R, /^Stem As$/, 0)), sHeel = spc(rv(R, /^Heel As/, 0)), sToe = spc(rv(R, /^Toe As/, 0));
  for (let z = -Wz / 2 + sStem / 2; z < Wz / 2; z += sStem) bars.push(TUBE(hookedBar([xsBack - 0.06, H - 0.05, z], [xsBack - 0.06, 0.09, z], [-1, 0, 0], 0.05, 0.3, 'L'), 0.008, 8));
  for (let z = -Wz / 2 + sHeel / 2; z < Wz / 2; z += sHeel) bars.push(CY([0.08, hb - 0.06, z], [Bw - 0.08, hb - 0.06, z], 0.008, 12, 8));
  for (let z = -Wz / 2 + sToe / 2; z < Wz / 2; z += sToe) bars.push(CY([0.08, 0.075, z], [Bw - 0.08, 0.075, z], 0.008, 12, 8));
  parts.push(P(bars, 'rebar', { inner: true, piece: kind === 'stem' ? 'T' : 'W', role: 'bar', stress: false }));
  const pLat = (y) => Ka * (gam * Math.max(0, H - y) + q0);
  const qBase = (x) => qmax + ((qmin - qmax) * clamp(x / Bw, 0, 1));
  const wallDx = (y, s) => { const g2 = curve(s.r); let dx = -(hs / 80) * g2 * clamp((y - hb) / hs, 0, 1) ** 2; if (s.brk) { if (kind === 'slide') dx -= 0.8 * s.brk; if (kind === 'over') dx -= 0.35 * s.brk * y; if (kind === 'bear') dx -= 0.15 * s.brk * y; if (kind === 'stem') dx -= 0.3 * s.brk * Math.max(0, y - hb); } return dx; };
  // Bending of the stem (a cantilever from the base, M = Ka (γ s³ / 6 + q s² / 2) at a depth s below the top) and of the
  // toe and heel (cantilevers from the stem faces, loaded by the base pressure, the soil over the heel and the slab weight).
  const gc = 24, ns = 40;
  const stemM = (y) => { const sd = clamp(H - y, 0, hs); return Ka * (gam * sd ** 3 / 6 + q0 * sd ** 2 / 2); };
  const toeM = (x) => { let M = 0; for (let k = 0; k < ns; k++) { const sx = ((k + 0.5) * x) / ns; M += (qBase(sx) - gc * hb) * (x - sx) * (x / ns); } return Math.abs(M); };
  const heelM = (x) => { const L2 = Bw - x; let M = 0; for (let k = 0; k < ns; k++) { const sx = x + ((k + 0.5) * L2) / ns; M += (gam * hs + q0 + gc * hb - qBase(sx)) * (sx - x) * (L2 / ns); } return Math.abs(M); };
  const bendField = { name: 'Bending stress in the stem and base', label: 'Bending stress |σ| in the stem, toe and heel', q: 'stress', f(x, y, z, part, lam) {
    if (part.role === 'stem') { const t = tB - ((tB - tT) * clamp((y - hb) / hs, 0, 1)), u = Math.abs((x - (xs0 + xsBack) / 2) / (tB / 2)); return (lam * 6 * stemM(y) * 1e3 * clamp(u, 0, 1)) / (t * 1000) ** 2; }
    if (part.role === 'base') { const M = x < xs0 ? toeM(x) : x > xsBack ? heelM(x) : Math.max(toeM(xs0), heelM(xsBack), stemM(hb)); return (lam * 6 * M * 1e3 * Math.abs((2 * y) / hb - 1)) / (hb * 1000) ** 2; }
    return null;
  } };
  return finish({ parts, hasRebar: true, view: [-0.35, 0.45, 1.3],
    cracks: kind === 'stem' ? [{ pts: [[xsBack + 0.002, hb + 0.02, -Wz / 2], [xsBack + 0.002, hb + 0.02, Wz / 2]], at: 0.6, piece: 'W' }] : [],
    loads: [{ p: [xsBack + 0.6, H * 0.4, 0], dir: [-1, 0, 0], len: 0.5, always: true }],
    stresses: [{ name: 'Earth and soil pressure', label: 'Earth pressure on the wall and soil pressure under the base', q: 'pressure', f(x, y, z, part, lam) {
      if (part.role === 'stem' || part.role === 'back') return lam * pLat(y);
      if (part.role === 'base') return lam * qBase(x);
      if (part.role === 'found') { const dep = -y, inB = x > -dep && x < Bw + dep; return inB ? (lam * qBase(clamp(x, 0, Bw)) * Bw) / (Bw + 2 * dep) : lam * qmin * 0.1; }
      return 0;
    } }, bendField],
    disp(x, y, z, part, s) {
      if (part.role === 'found') { const under = x > -0.3 && x < Bw + 0.3; const d0 = under ? -0.03 * curve(s.r) * qBase(clamp(x, 0, Bw)) / qmax * Math.exp(y / 1.5) : 0; return [0, d0 - (kind === 'bear' && x < Bw * 0.4 && y > -1.2 ? 0.2 * s.brk * Math.exp(y / 0.8) : 0) + (kind === 'bear' && x < -0.1 && x > -1.2 && y > -0.4 ? 0.12 * s.brk : 0), 0]; }
      if (part.role === 'back') { const k = Math.exp(-(x - xsBack) / (0.4 * hs)); return [wallDx(y, s) * k, kind === 'over' || kind === 'stem' ? -0.25 * s.brk * k * (y / H) : 0, 0]; }
      let dx = 0, dy = -0.02 * curve(s.r) * (1 - x / Bw);
      if (s.brk) {
        if (kind === 'over') { const r2 = rot(x, y, 0, 0, 0.35 * s.brk); dx += r2[0]; dy += r2[1]; }
        else if (kind === 'slide') dx -= 0.8 * s.brk;
        else if (kind === 'bear') { const r2 = rot(x, y, Bw, 0, 0.12 * s.brk); dx += r2[0]; dy += r2[1] - 0.1 * s.brk; }
        else if (kind === 'stem' && part.piece === 'T') { const r2 = rot(x, y, xs0, hb, 0.25 * s.brk); dx += r2[0]; dy += r2[1]; }
      }
      if (part.piece === 'T' || part.role === 'stem') dx += -(hs / 80) * curve(s.r) * clamp((y - hb) / hs, 0, 1) ** 2;
      return [dx, dy, 0];
    },
    ampText: 'Movements are exaggerated. A 2 m length of wall is drawn; the retained soil is to the right.' }, fi);
}
function bearing(I, R) {
  const D = R.diagram || {};
  const B = pos(D.B, pos(I.B, 1.5)), shape = D.shape || I.shape;
  const Lf = shape === 'strip' ? Math.max(3 * B, 3) : shape === 'rect' || shape === 'rectangular' ? pos(D.Lf, pos(I.Lf, B)) : B;
  const Df = num(D.Df, num(I.Df, 1)), qu = pos(D.qu, rv(R, /^qu$/, 300)), qall = rv(R, /qall \(gross\)/i, qu / pos(I.FS, 3));
  const Q = pos(I.Q, NaN), qApp = isFinite(Q) ? Q / (B * Lf) : qall;
  const lamEnd = clamp(qu / qApp, 0.05, 50);
  const fi = { lamEnd, fails: true, failText: 'Bearing failure at q = qu = ' + Math.round(qu) + ' kPa (' + lamEnd.toFixed(2) + ' × the ' + (isFinite(Q) ? 'applied' : 'allowable') + ' pressure): the footing punches down and the soil heaves beside it' };
  const hF = 0.4, gam = pos(I.gamma, 18);
  const parts = [
    P(BX(-Lf / 2, Lf / 2, -Df, -Df + hF, -B / 2, B / 2, [sg(Lf, 0.15, 4, 30), 3, sg(B, 0.15, 4, 30)]), 'concrete', { piece: 'F', role: 'body', stress: false }),
    P(BX(-0.2, 0.2, -Df + hF, 0.6, -0.2, 0.2, [2, 6, 2]), 'concrete', { piece: 'F', role: 'col', stress: false })
  ];
  const ext = Math.max(B, Lf) * 0.6, Ds = Df + 2 * B;
  parts.push(P(BX(-Lf / 2 - ext, Lf / 2 + ext, -Ds, 0, -B / 2 - ext, 0, [28, 24, 10]), 'soil', { role: 'soil' }));
  const dq = (x, y, z) => {
    const dep = -Df - y;
    if (dep < 0) return 0;
    const wx = Lf + dep, wz = B + dep, base = (qApp * Lf * B) / (wx * wz);
    const ox = Math.max(0, Math.abs(x) - wx / 2), oz = Math.max(0, Math.abs(z) - wz / 2);
    return base * Math.exp(-(ox + oz) / (0.3 * B));
  };
  return finish({ parts, hasRebar: false, cracks: [], loads: [{ p: [0, 0.6, 0], dir: [0, -1, 0], len: 0.5, piece: 'F' }],
    stress: { label: 'Vertical stress increase in the soil from the footing', q: 'pressure', f(x, y, z, part, lam) { return lam * dq(x, y, z); } },
    disp(x, y, z, part, s) {
      const g = curve(s.r), S0 = B / 25;
      if (part.role !== 'soil') return [0, -S0 * g - 0.5 * B * s.brk, 0];
      let dy = -S0 * g * (dq(x, Math.min(y, -Df - 0.01), z) / qApp) * (y < -Df ? 1 : 0.5);
      if (s.brk) {
        const ox = Math.max(Math.abs(x) - Lf / 2, Math.abs(z) - B / 2);
        if (ox <= 0 && y < -Df + 0.05) dy -= 0.5 * B * s.brk * Math.exp((y + Df) / B);
        else if (ox > 0 && y > -Df - B) dy += 0.3 * B * s.brk * Math.exp(-(((ox - 0.6 * B) / (0.5 * B)) ** 2)) * clamp(1 + (y + Df) / B, 0, 1);
      }
      return [0, dy, 0];
    },
    lamEnd,
    ampText: 'Settlement exaggerated. The load is raised from the ' + (isFinite(Q) ? 'applied' : 'allowable') + ' pressure to the ultimate capacity qu.' }, fi);
}
function pileCapacity(I, R, mode) {
  const D = R.diagram || {};
  const Dp = pos(D.D, pos(I.D, 0.4)), L = pos(D.L, pos(I.L, 12)), group = mode === 'group';
  const n1 = group ? pos(I.n1, 3) : 1, n2 = group ? pos(I.n2, 3) : 1, sp = pos(I.sp, 3 * Dp);
  const square = I.shape === 'square';
  const Qp = rv(R, /^Qp$/, NaN), Qs = rv(R, /^Qs$/, NaN), Qu = rv(R, /^Qu$|^Qg$/, NaN), Qall = rv(R, /^Qall$|^Qg,all$|^Qp \/ FS$/, NaN);
  const FS = pos(I.FS, 3), share = isFinite(Qs) && isFinite(Qu) && Qu > 0 ? Qs / Qu : 0.5;
  const lamEnd = isFinite(Qu) && isFinite(Qall) && Qall > 0 ? Qu / Qall : FS;
  const Ap = square ? Dp * Dp : (PI * Dp * Dp) / 4, Qw = isFinite(Qall) ? Qall / (n1 * n2) : 300;
  const parts = [], pilesXZ = [];
  for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) pilesXZ.push([(i - (n1 - 1) / 2) * sp, (j - (n2 - 1) / 2) * sp]);
  const segs = sg(L, 0.4, 10, 40);
  pilesXZ.forEach(([x, z]) => parts.push(square ? P(BX(x - Dp / 2, x + Dp / 2, -L, 0.2, z - Dp / 2, z + Dp / 2, [1, segs, 1]), 'concrete', { piece: 'G', role: 'pile' }) : P(CY([x, 0.2, z], [x, -L, z], Dp / 2, segs, 16), 'concrete', { piece: 'G', role: 'pile' })));
  const cx = ((n1 - 1) / 2) * sp + Dp, cz = ((n2 - 1) / 2) * sp + Dp;
  parts.push(P(BX(-cx, cx, 0.2, 0.8, -cz, cz, [4, 2, 4]), 'concrete', { piece: 'G', role: 'cap', stress: false }));
  const layers = Array.isArray(D.layers) && D.layers.length ? D.layers : [{ t: L * 1.3 }];
  const W = Math.max(cx, cz) + 2;
  let top = 0;
  layers.forEach((ly, k) => { const t = Math.min(pos(ly.t, 5), L * 1.4 - top); if (t <= 0) return; parts.push(P(BX(-W, W, -top - t, -top, -W, W, [8, sg(t, 0.8, 2, 12), 8]), k % 2 ? 'soil2' : 'soil', { role: 'soil', stress: false })); top += t; });
  if (top < L * 1.3) parts.push(P(BX(-W, W, -L * 1.3, -top, -W, W, [8, 4, 8]), 'soil', { role: 'soil', stress: false }));
  const fi = { lamEnd, fails: true, failText: 'Plunging failure at Qu' + (isFinite(Qu) ? ' = ' + Math.round(Qu) + ' kN' : '') + ' (' + lamEnd.toFixed(2) + ' × the allowable load): skin friction and end bearing are used up' + (group ? ' and the group sinks as a block' : '') };
  return finish({ parts, hasRebar: false, cracks: [], loads: [{ p: [0, 0.8, 0], dir: [0, -1, 0], len: 0.6, piece: 'G' }],
    stress: { label: 'Pile axial stress (load shed by skin friction)', q: 'stress', f(x, y, z, part, lam) { if (part.role !== 'pile') return 0; const k = clamp(-y / L, 0, 1); return (lam * Qw * (1 - share * k) * 1000) / (Ap * 1e6); } },
    disp(x, y, z, part, s) {
      const g = curve(s.r), S0 = 0.02 + 0.03 * g;
      if (part.role === 'soil') {
        if (!group) return [0, 0, 0];
        const inside = Math.abs(x) < cx && Math.abs(z) < cz && y > -L;
        return [0, inside ? -(S0 * g + 0.6 * s.brk) * 0.8 : 0, 0];
      }
      return [0, -S0 * g - 0.6 * s.brk, 0];
    },
    lamEnd, ampText: 'Settlement exaggerated. The load is raised from the allowable load to the ultimate capacity.' }, fi);
}

function loadTransfer(I, R, mode) {
  if (mode !== 'panel') return null;
  const D = R.diagram || {};
  const S = pos(D.S, pos(I.S, 4)), Lg = pos(D.Lg, pos(I.Lg, 6)), oneWay = !!D.oneWay, h = 0.12;
  const wD = pos(I.wD, 4), wL = pos(I.wL, 2), q = I.loadType === 'factored' ? 1.2 * wD + 1.6 * wL : wD + wL;
  const parts = [P(BX(0, Lg, 0, h, 0, S, [sg(Lg, 0.15, 10, 40), 2, sg(S, 0.15, 8, 30)]), 'concrete', { role: 'slab' })];
  const bw = 0.3, bh = 0.5;
  parts.push(P(BX(0, Lg, h - bh, 0, -bw / 2, bw / 2, [20, 2, 1]), 'concrete', { role: 'beamL', edge: 0 }), P(BX(0, Lg, h - bh, 0, S - bw / 2, S + bw / 2, [20, 2, 1]), 'concrete', { role: 'beamL', edge: 1 }));
  parts.push(P(BX(-bw / 2, bw / 2, h - bh, 0, 0, S, [1, 2, 14]), 'concrete', { role: 'beamS', edge: 0 }), P(BX(Lg - bw / 2, Lg + bw / 2, h - bh, 0, 0, S, [1, 2, 14]), 'concrete', { role: 'beamS', edge: 1 }));
  [[0, 0], [Lg, 0], [0, S], [Lg, S]].forEach(([x, z]) => parts.push(P(BX(x - 0.2, x + 0.2, -3, h - bh, z - 0.2, z + 0.2), 'concrete', { piece: 'S', role: 'col', stress: false })));
  // Line load on each beam (kN/m) by the 45 degree rule.
  const wLong = (x) => (oneWay ? (q * S) / 2 : q * Math.min(S / 2, x, Lg - x));
  const wShort = (z) => (oneWay ? 0 : q * Math.min(z, S - z));
  const slabVal = (x, z) => { if (oneWay) return wLong(x); const dz = Math.min(z, S - z), dx = Math.min(x, Lg - x); return dz <= dx ? wLong(x) : wShort(z); };
  return finish({ parts, hasRebar: false, cracks: [], loads: [[0.25, 0.3], [0.5, 0.5], [0.75, 0.7]].map(([u, w]) => ({ p: [u * Lg, h, w * S], dir: [0, -1, 0], len: 0.4 })),
    stress: { label: 'Load carried to the beams (tributary areas)', q: 'lineload', f(x, y, z, part, lam) {
      if (part.role === 'beamL') return lam * wLong(clamp(x, 0, Lg));
      if (part.role === 'beamS') return lam * wShort(clamp(z, 0, S));
      return lam * slabVal(clamp(x, 0, Lg), clamp(z, 0, S));
    } },
    disp(x, y, z, part, s) {
      if (part.piece === 'S') return [0, 0, 0];
      const g = s.r, bx = Math.sin(PI * clamp(x / Lg, 0, 1)), bz = Math.sin(PI * clamp(z / S, 0, 1));
      const slab = part.role === 'slab' ? (oneWay ? bz : bx * bz) * 0.08 : 0, beam = (part.role === 'beamL' || part.role === 'slab' ? bx : 0) * 0.03 + (part.role === 'beamS' ? bz * 0.02 : 0);
      return [0, -(slab + beam) * g, 0];
    },
    ampText: 'Deflection exaggerated. Colors show how the panel load is shared by the edge beams.' }, null);
}

// ================================================================== wind loads (Sec. 207B)
// A box building B x L with its roof; faces coloured by the design pressure |p| with +GCpi (pressures
// mode) or by the net storey pressure (storeys mode). Play moves the wind arrows in and out (pulsing).
// x runs along the wind (L), z across it (B). Velocity mode has no model.
function windModel(I, R, mode) {
  if (mode === 'velocity') return null;
  const D = R.diagram || {};
  if (!(D.L > 0) || !(D.B > 0)) return null;
  const L = D.L, B = D.B, eave = D.eave, t = Math.max(Math.min(L, B) / 60, 0.08);
  const gableN = D.gable && D.theta > 0 && D.direction === 'normal', gableP = D.gable && D.theta > 0 && D.direction === 'parallel';
  const parts = [];
  const nz = sg(B, 1, 4, 30), nx = sg(L, 1, 4, 30), ny = sg(eave, 1, 3, 30);
  parts.push(P(BX(-t, 0, 0, eave, 0, B, [1, ny, nz]), 'concrete', { role: 'ww', solid: true }));
  parts.push(P(BX(L, L + t, 0, eave, 0, B, [1, ny, nz]), 'concrete', { role: 'lw', solid: true }));
  parts.push(P(BX(0, L, 0, eave, -t, 0, [nx, ny, 1]), 'concrete', { role: 'side', solid: true }));
  parts.push(P(BX(0, L, 0, eave, B, B + t, [nx, ny, 1]), 'concrete', { role: 'side', solid: true }));
  const strips = 16;
  if (gableN) {
    for (let k = 0; k < strips; k++) {
      const x0 = L * k / strips, x1 = L * (k + 1) / strips, xm = (x0 + x1) / 2, y = eave + D.rise * (1 - Math.abs(2 * xm / L - 1));
      parts.push(P(BX(x0, x1, y, y + t, 0, B, [1, 1, nz]), 'concrete', { role: xm < L / 2 ? 'rww' : 'rlw', solid: true }));
    }
  } else if (gableP) {
    for (let k = 0; k < strips; k++) {
      const z0 = B * k / strips, z1 = B * (k + 1) / strips, zm = (z0 + z1) / 2, y = eave + D.rise * (1 - Math.abs(2 * zm / B - 1));
      parts.push(P(BX(0, L, y, y + t, z0, z1, [nx, 1, 1]), 'concrete', { role: 'roof', solid: true }));
    }
  } else parts.push(P(BX(0, L, eave, eave + t, 0, B, [nx, 1, nz]), 'concrete', { role: 'roof', solid: true }));
  parts.push(P(BX(-L * 0.3, L * 1.3, -0.3, 0, -B * 0.3, B * 1.3, [4, 1, 4]), 'soil', { piece: 'S', role: 'ground', stress: false }));
  const bands = (list, y) => { let p = list[list.length - 1]; for (const r of list) { if (y <= r.z) { p = r; break; } } return p; };
  let f, label;
  if (mode === 'storeys') {
    const net = (D.storeys || []).map((s) => ({ z: s.z, p: s.trib > 0 ? s.F / (B * s.trib) : 0 }));
    label = 'Net wall pressure of each storey (windward + leeward)';
    f = (x, y, z, part, lam) => (part.role === 'ww' && net.length ? lam * bands(net, y).p : 0);
  } else {
    const ww = (D.windward || []).map((r) => ({ z: r.z, p: Math.abs(r.pPos) }));
    const zone = (x) => { const zs = D.roof || []; for (const r of zs) if (x <= r.x2) return Math.abs(r.pPos); return zs.length ? Math.abs(zs[zs.length - 1].pPos) : 0; };
    label = 'Design wind pressure |p| with +GCpi';
    f = (x, y, z, part, lam) => {
      let p = 0;
      if (part.role === 'ww') p = ww.length ? bands(ww, y).p : 0;
      else if (part.role === 'lw') p = Math.abs(D.leeward.pPos);
      else if (part.role === 'side') p = Math.abs(D.side.pPos);
      else if (part.role === 'roof') p = D.roof ? zone(clamp(x, 0, L)) : D.roofLW ? Math.abs(D.roofLW.pPos) : 0;
      else if (part.role === 'rww') p = Math.abs(D.roofWW.pAPos != null ? D.roofWW.pAPos : D.roofWW.pBPos);
      else if (part.role === 'rlw') p = Math.abs(D.roofLW.pPos);
      return lam * p;
    };
  }
  const len = Math.max(Math.min(L, B) * 0.22, 1), loads = [];
  const levels = mode === 'storeys' ? (D.storeys || []).map((s) => Math.min(s.z, eave)) : (D.windward || []).map((r) => Math.min(r.z, eave));
  levels.forEach((y) => [0.25, 0.5, 0.75].forEach((w) => loads.push({ p: [-t - 0.05, Math.max(y - 0.4, 0.3), B * w], dir: [1, 0, 0], len, piece: 'W' })));
  return finish({
    parts, hasRebar: false, cracks: [], loads,
    stress: { label, q: 'pressure_lo', f },
    disp(x, y, z, part, s) {
      if (part.piece === 'W') return [-len * 1.5 * (1 - s.r), 0, 0];     // the arrows travel in as the gust builds
      return [0, 0, 0];
    },
    lamEnd: 1, noAnim: false,
    ampText: 'The wind arrows move in as the load rises to the design pressure, then back out.'
  }, null);
}

// ================================================================== seismic loads (Sec. 208)
// A stack of floor slabs on columns (an illustrative 3 x 2 bay plan). Distribution and simplified: storey
// forces as arrows, columns coloured by the storey shear, Play sways the building in a first-mode shape
// (displacement growing with the height). Drift: the same stack, coloured by ΔM / limit and displaced by
// the ΔM profile. Static mode has no levels, so no model.
function seismicModel(I, R, mode) {
  if (mode === 'static') return null;
  const D = R.diagram || {}, L = D.levels || [];
  if (!L.length) return null;
  const hn = L[L.length - 1].h, bay = clamp(hn / 3, 4, 8), nx = 3, nz = 2, X = nx * bay, Zw = nz * bay;
  const col = clamp(bay / 14, 0.3, 0.6), slab = clamp(bay / 30, 0.15, 0.3);
  const parts = [];
  L.forEach((r, i) => {
    const y0 = i ? L[i - 1].h : 0, y1 = r.h;
    for (let a = 0; a <= nx; a++) for (let b = 0; b <= nz; b++) {
      parts.push(P(BX(a * bay - col / 2, a * bay + col / 2, y0, y1 - slab, b * bay - col / 2, b * bay + col / 2, [1, sg(y1 - y0, 0.5, 3, 12), 1]), 'concrete', { role: 'col', storey: i, solid: true }));
    }
    parts.push(P(BX(-col, X + col, y1 - slab, y1, -col, Zw + col, [nx * 2, 1, nz * 2]), 'concrete', { role: 'slab', storey: i, solid: true, stress: false }));
  });
  parts.push(P(BX(-bay * 0.4, X + bay * 0.4, -0.4, 0, -bay * 0.4, Zw + bay * 0.4, [4, 1, 4]), 'soil', { piece: 'S', role: 'ground', stress: false }));
  const drift = mode === 'drift';
  // lateral displacement profile at the levels (m): drift mode from ΔM, otherwise a first-mode shape ∝ height
  const disp = [];
  if (drift) { let acc = 0; L.forEach((r) => { acc += r.dM / 1000; disp.push(acc); }); }
  const top = drift ? disp[disp.length - 1] : 1, amp = drift ? (top > 0 ? 0.04 * hn / top : 0) : 0.03 * hn;
  const at = (y) => {
    if (!drift) return clamp(y / hn, 0, 1);
    let prevH = 0, prevD = 0;
    for (let i = 0; i < L.length; i++) { if (y <= L[i].h) return prevD + (disp[i] - prevD) * (y - prevH) / (L[i].h - prevH || 1); prevH = L[i].h; prevD = disp[i]; }
    return disp[disp.length - 1];
  };
  const loads = drift ? [] : L.map((r) => ({ p: [-bay * 0.35, r.h - slab / 2, Zw / 2], dir: [1, 0, 0], len: clamp(bay * 0.6 * r.Ftotal / Math.max(...L.map((q) => q.Ftotal)), 0.6, bay), piece: 'L' + r.h }));
  return finish({
    parts, hasRebar: false, cracks: [], loads,
    stress: drift ? { label: 'Storey drift ΔM / limit', q: 'ratio', f: (x, y, z, part, lam) => (part.role === 'col' ? lam * L[part.storey].ratio : 0) }
      : { label: 'Storey shear', q: 'force', f: (x, y, z, part, lam) => (part.role === 'col' ? lam * L[part.storey].V : 0) },
    disp(x, y, z, part, s) {
      if (part.piece === 'S') return [0, 0, 0];
      const yy = typeof part.piece === 'string' && part.piece[0] === 'L' ? Number(part.piece.slice(1)) : y;
      return [amp * at(yy) * s.r, 0, 0];
    },
    lamEnd: 1, noAnim: false,
    ampText: drift ? 'Displaced by the ΔM profile, exaggerated.' : 'Sways in a first-mode shape as the storey forces rise to the design level, exaggerated.'
  }, null);
}

// ================================================================== composite (steel/composite)
// Beam: the W shape with the slab (and deck ribs), studs on the top flange; the stress view shows the plastic stress
// blocks of 509.3.2.1 at midspan (illustrative). Columns: the encased or filled section extruded to KL; Play buckles it.
function compositeModel(I, R, mode) {
  const D = R.diagram || {};
  if (mode === 'encased' || mode === 'filled') return compositeColumn(I, R, mode, D);
  const S = memberSec(I, D);
  const L = clamp(m(I.span, 9000), 2, 20), Fy = pos(I.Fy, 345), fc = pos(I.fc, 28);
  const be = m(D.be, Math.min(L * 250, 2000)), tc = m(I.tc, 125), deck = D.deck || I.deck || 'none', hr = deck === 'none' ? 0 : m(I.hr, 75), wr = m(I.wr, 150);
  const yDeck = S.d, yTop = S.d + hr + tc, parts = steelBeamParts(L, S);
  parts.push(P(BX(0, L, yDeck + hr, yTop, -be / 2, be / 2, [sg(L, L / 40, 4, 40), 3, 6]), 'concrete', { role: 'slab', solid: true, opacity: 0.55 }));
  if (deck !== 'none') {
    const ribs = [], pitch = Math.max(2 * wr, 0.15);
    if (deck === 'perpendicular') for (let x = pitch / 2; x < L - wr / 2 && ribs.length < 80; x += pitch) ribs.push(BX(x - wr / 2, x + wr / 2, yDeck, yDeck + hr, -be / 2, be / 2, [1, 1, 4]));
    else for (let z = -be / 2 + pitch / 2; z < be / 2 - wr / 2 && ribs.length < 40; z += pitch) ribs.push(BX(0, L, yDeck, yDeck + hr, z - wr / 2, z + wr / 2, [sg(L, L / 30, 2, 30), 1, 1]));
    parts.push(P(ribs, 'concrete', { role: 'rib', solid: true, stress: false }));
    parts.push(P(BX(0, L, yDeck, yDeck + 0.002, -be / 2, be / 2, [1, 1, 1]), 'steel', { role: 'deck', stress: false }));
  }
  const n = Math.min(Math.max(Math.round(pos(D.N, 10)), 1), 40), studs = [], ds = m(I.stud, 19), hs = Math.min(hr + 0.75 * tc, yTop - yDeck - 0.015);
  for (let i = 0; i < n; i++) [(i + 0.5) * (L / 2) / n, L - (i + 0.5) * (L / 2) / n].forEach((x) => studs.push(CY([x, yDeck, 0], [x, yDeck + hs, 0], ds / 2, 1, 8)));
  parts.push(P(studs, 'bolt', { role: 'stud', stress: false }));
  const g = governing(R, /flexur/i), fi = failInfo(g, 'the steel yields in tension and the slab crushes at midspan');
  const dc = g ? g.dc : 1, a = m(D.a, 20), ybar = m(D.ybar, 0), yPNA = D.PNA === 'slab' ? yTop - a : S.d - ybar;
  return finish({
    parts, hasRebar: false, cracks: [], loads: beamLoads(L, yTop),
    stress: { label: "Plastic stress blocks: 0.85f'c over a, Fy in the steel (illustrative)", q: 'stress', f(x, y, z, part, lam) {
      const k = clamp(lam * dc * mShape(x, L), 0, 1);
      if (part.role === 'slab') return y >= yTop - a - 1e-6 ? 0.85 * fc * k : 0;
      return Fy * k * (Math.abs(y - yPNA) < 0.002 ? 0.5 : 1);
    } },
    disp: beamDisp({ L, h: yTop, amp: L / 60, fail: fi ? 'flex' : null, xs: L / 2 }),
    ampText: 'Movements are exaggerated. Simple span; ' + (D.full ? 'full' : 'partial') + ' composite action with ' + (D.N || n) + ' studs each side of midspan.' + (D.N > n ? ' Studs drawn up to 40 per half.' : '')
  }, fi);
}
function compositeColumn(I, R, mode, D) {
  const Hc = clamp(m(I.KL, 4000), 1.5, 12), Fy = pos(I.Fy, 345), fc = pos(I.fc, 35), ny = sg(Hc, 0.08, 10, 60), parts = [];
  const g = governing(R, /compressive/i), dc = g ? g.dc : 1;
  const fi = failInfo(g, 'the composite column buckles sideways (' + (D.inelastic === false ? 'elastic' : 'inelastic') + ' flexural buckling)');
  let concCap = 0.85 * fc, weakX = true;
  if (mode === 'encased') {
    const b = pos(I.b, 450), h = pos(I.h, 450), X = b / 2000, Z = h / 2000, S = memberSec(I, D);
    parts.push(P(BX(-X, X, 0, Hc, -Z, Z, [6, ny, 6]), 'concrete', { role: 'body' }));
    wColumn(S, Hc).filter((p) => p.piece !== 'S' && p.role !== 'cap').forEach((p) => parts.push(Object.assign(p, { inner: true })));
    (D.bars || []).forEach(([x, y]) => parts.push(P(CY([x / 1000, 0.03, -y / 1000], [x / 1000, Hc - 0.03, -y / 1000], pos(I.db, 25) / 2000, ny, 8), 'rebar', { inner: true, role: 'bar' })));
    const ci = (pos(I.cover, 40) + pos(I.tie, 10) / 2) / 1000, rt = pos(I.tie, 10) / 2000, tie = [], ax = X - ci, az = Z - ci, sT = Math.max(pos(I.sTie, Math.min(b, h) / 2) / 1000, Hc / 60);
    for (let y = 0.05; y < Hc - 0.02; y += sT) tie.push(CY([-ax, y, -az], [ax, y, -az], rt, 1, 5), CY([ax, y, -az], [ax, y, az], rt, 1, 5), CY([ax, y, az], [-ax, y, az], rt, 1, 5), CY([-ax, y, az], [-ax, y, -az], rt, 1, 5));
    parts.push(P(tie, 'rebar', { inner: true, role: 'tie' }));
    parts.push(P(BX(-X - 0.2, X + 0.2, -0.2, 0, -Z - 0.2, Z + 0.2), 'support', { piece: 'S', stress: false }));
    weakX = true;
  } else if (I.hss === 'round') {
    const R0 = pos(I.D, 400) / 2000, t = pos(I.t, 10) / 1000;
    concCap = 0.95 * fc;
    parts.push(P(CY([0, 0, 0], [0, Hc, 0], R0, ny, 28), 'steel', { role: 'tube' }));
    parts.push(P(CY([0, 0.001, 0], [0, Hc - 0.001, 0], R0 - t, ny, 24), 'concrete', { role: 'fill' }));
    parts.push(P(BX(-R0 - 0.2, R0 + 0.2, -0.2, 0, -R0 - 0.2, R0 + 0.2), 'support', { piece: 'S', stress: false }));
  } else {
    const X = pos(I.B, 300) / 2000, Z = pos(I.H, 300) / 2000, t = pos(I.t, 10) / 1000;
    parts.push(P([BX(-X, X, 0, Hc, -Z, -Z + t, [4, ny, 1]), BX(-X, X, 0, Hc, Z - t, Z, [4, ny, 1]), BX(-X, -X + t, 0, Hc, -Z + t, Z - t, [1, ny, 4]), BX(X - t, X, 0, Hc, -Z + t, Z - t, [1, ny, 4])], 'steel', { role: 'tube' }));
    parts.push(P(BX(-X + t, X - t, 0.001, Hc - 0.001, -Z + t, Z - t, [4, ny, 4]), 'concrete', { role: 'fill' }));
    parts.push(P(BX(-X - 0.2, X + 0.2, -0.2, 0, -Z - 0.2, Z + 0.2), 'support', { piece: 'S', stress: false }));
    weakX = X <= Z;
  }
  return finish({
    parts, hasRebar: mode === 'encased', cracks: [], loads: [{ p: [0, Hc, 0], dir: [0, -1, 0], len: 0.5 }],
    stress: { label: "Plastic stress state: " + (mode === 'filled' && I.hss === 'round' ? '0.95' : '0.85') + "f'c in the concrete, Fy in the steel (illustrative)", q: 'stress', f(x, y, z, part, lam) {
      const k = clamp(lam * dc, 0, 1);
      return part.mat === 'concrete' ? concCap * k : part.mat === 'rebar' ? pos(I.Fyr, 420) * k : Fy * k;
    } },
    disp(x, y, z, part, s) { if (part.piece === 'S') return [0, 0, 0]; const eta = clamp(y / Hc, 0, 1), w = ((Hc / 200) * curve(s.r) + 0.15 * Hc * s.brk) * Math.sin(PI * eta), dy = -0.002 * Hc * s.r - 0.05 * Hc * s.brk * eta; return weakX ? [w, dy, 0] : [0, dy, w]; },
    ampText: 'Lateral deflection is exaggerated. Pinned ends, KL = ' + Hc.toFixed(1) + ' m.'
  }, fi);
}

// ================================================================== prestressed (rc/prestressed)
// The beam in translucent concrete with the tendon inside (the rebar toggle shows it). Stress view: the service fibre
// stresses along the span (|σ| with the prestress and the load). Play: camber at transfer, then deflection under load.
function prestressedModel(I, R, mode) {
  const D = R.diagram || {};
  const h = pos(D.h, pos(I.h, 750)), b = pos(D.b, pos(I.b, pos(I.bw, h * 0.4))), H = h / 1000, Bw = b / 1000;
  const L = mode === 'stresses' || (mode === 'flexure' && I.bond === 'unbonded') ? clamp(pos(I.span, 12), 2, 40) : clamp(15 * H, 3, 20);
  const sec = D.sec || { A: b * h, I: b * h * h * h / 12, yt: h / 2, yb: h / 2 };
  const Aps = pos(I.Aps, 800), Pe = mode === 'stresses' ? pos(D.Pe, 800) : (Aps * pos(I.fse, 1000)) / 1000, Pi = mode === 'stresses' ? pos(D.Pi, Pe) : Pe * 1.1;
  const eMid = mode === 'stresses' ? num(D.eMid, 0) : pos(I.dp, 0.85 * h) - h / 2, eEnd = mode === 'stresses' ? num(D.eEnd, eMid) : eMid;
  const Mtot = mode === 'stresses' ? pos(D.Mtot, 100) : pos(I.Mu, 100);
  const ecc = (x) => eEnd + (eMid - eEnd) * (1 - Math.abs((2 * x) / L - 1));
  const parts = [P(BX(0, L, 0, H, -Bw / 2, Bw / 2, [sg(L, L / 40, 4, 48), 8, 2]), 'concrete', { role: 'body' })];
  const yT = (x) => (sec.yb - ecc(x)) / 1000, segs = [], n = 12, rT = clamp(Math.sqrt(Aps / PI) / 1000, 0.008, 0.03);
  for (let i = 0; i < n; i++) { const xa = 0.05 + ((L - 0.1) * i) / n, xb = 0.05 + ((L - 0.1) * (i + 1)) / n; segs.push(CY([xa, yT(xa), 0], [xb, yT(xb), 0], rT, 2, 10)); }
  parts.push(P(segs, 'rebar', { inner: true, role: 'tendon' }));
  parts.push(P([BX(-0.12, 0.12, -0.1, 0, -Bw / 2 - 0.05, Bw / 2 + 0.05), BX(L - 0.12, L + 0.12, -0.1, 0, -Bw / 2 - 0.05, Bw / 2 + 0.05)], 'support', { piece: 'S', stress: false }));
  const g = mode === 'shear' ? null : governing(R, mode === 'flexure' ? /flexural strength$/i : null);
  const fi = mode === 'flexure' ? failInfo(g, 'the tendons yield and the concrete crushes at midspan') : null;
  const Ec = 4700 * Math.sqrt(pos(I.fc, 40)), EI = Ec * sec.I;   // N·mm²
  const camber = (Pi * 1000 * Math.abs(eMid) * (L * 1000) ** 2) / (8 * EI) / 1000, defl = (5 * Mtot * 1e6 * (L * 1000) ** 2) / (48 * EI) / 1000;
  const amp = Math.max(L / 80, 1e-6) / Math.max(camber, defl, 1e-6);
  return finish({
    parts, hasRebar: true, cracks: [], loads: beamLoads(L, H),
    stress: { label: mode === 'stresses' ? 'Service fibre stress |σ| (prestress Pe with the load)' : 'Fibre stress |σ| (prestress with Mu, illustrative)', q: 'stress', f(x, y, z, part, lam) {
      if (part.role === 'tendon') return 0;
      const eta = y * 1000 - sec.yb, M = lam * Mtot * mShape(x, L) * 1e6, P0 = Pe * 1000;
      return Math.abs(-P0 / sec.A + (P0 * ecc(x) * eta) / sec.I - (M * eta) / sec.I);
    } },
    disp(x, y, z, part, s) {
      if (part.piece === 'S') return [0, 0, 0];
      const sh = Math.sin(PI * clamp(x / L, 0, 1));
      let dy = amp * (camber - defl * curve(s.r)) * sh;
      if (s.brk) dy -= 0.1 * L * s.brk * sh;
      return [0, dy, 0];
    },
    ampText: 'Camber at transfer, then deflection under ' + (mode === 'stresses' ? 'the service load' : 'the factored moment') + '; movements exaggerated' + (mode === 'stresses' ? '' : ', span drawn for illustration') + '.'
  }, fi);
}

// ================================================================== settlement (found/settlement)
// The footing on layered soil (translucent slabs). Stress view: the stress increase Δσ below the footing (2:1 spread
// with depth, illustrative). Play: the footing settles with the soil below it (exaggerated); there is no failure.
function settlementModel(I, R, mode) {
  const D = R.diagram || {};
  const B = clamp(pos(D.B, pos(I.B, 1)), 0.3, 20), Lf = clamp(pos(D.L, pos(I.L, B)), B, 40), q0 = pos(I.q0, 100);
  const Df = mode === 'consolidation' ? num(D.Df, num(I.Df, 1)) : 0.5;
  const tk = [];
  if (mode === 'consolidation') { (D.layers || []).forEach((r) => tk.push({ t: r.t, mat: 'soil' })); tk.push({ t: pos(D.Hc, 2), mat: 'soil2', clay: true }); }
  else { tk.push({ t: Df, mat: 'soil' }); (D.layers || I.layers || []).forEach((r) => tk.push({ t: pos(r.t, 1), mat: tk.length % 2 ? 'soil2' : 'soil' })); }
  const depth = tk.reduce((s, r) => s + r.t, 0) || 5, W = Math.max(2 * Lf, Lf + depth), Wz = Math.max(2 * B, B + depth);
  const parts = [];
  let y = 0;
  tk.forEach((r) => { parts.push(P(BX(-W / 2, W / 2, y - r.t, y, -Wz / 2, Wz / 2, [28, sg(r.t, 0.15, 3, 24), 28]), r.mat, { role: r.clay ? 'clay' : 'soil' })); y -= r.t; });
  // A vertical section through the centre of the footing, so the stress view shows the pressure bulb.
  parts.push(P(BX(-W / 2, W / 2, -depth, -Df, -0.004, 0.004, [40, 40, 1]), 'soil2', { role: 'slice', opacity: 0.85 }));
  const tF = clamp(B / 4, 0.3, 1);
  parts.push(P(BX(-Lf / 2, Lf / 2, -Df, -Df + tF, -B / 2, B / 2, [6, 2, 4]), 'concrete', { role: 'footing', solid: true }));
  parts.push(P(BX(-0.2, 0.2, -Df + tF, 0.4, -0.2, 0.2, [1, 4, 1]), 'concrete', { role: 'column', solid: true }));
  const dsig = (x, yy, z) => {
    const zb = -Df - yy;
    if (zb < 0) return 0;
    const b2 = B + zb, l2 = Lf + zb;
    if (Math.abs(x) > l2 / 2 || Math.abs(z) > b2 / 2) return 0;
    return (q0 * B * Lf) / (b2 * l2);
  };
  const S = pos(mode === 'consolidation' ? D.Sc : D.Se, 10) / 1000, amp = Math.max(0.05 * B / Math.max(S, 1e-6), 1);
  return finish({
    parts, hasRebar: false, cracks: [], loads: [{ p: [0, 0.4, 0], dir: [0, -1, 0], len: 0.6 }],
    stress: { label: 'Stress increase Δσ below the footing (2:1 spread, illustrative)', q: 'pressure', f(x, yy, z, part, lam) { return part.role === 'footing' || part.role === 'column' ? lam * q0 : lam * dsig(x, yy, z); } },
    disp(x, yy, z, part, s) {
      if (part.role === 'footing' || part.role === 'column') return [0, -amp * S * curve(s.r), 0];
      const d = dsig(x, Math.min(yy, -Df), z) / q0;
      return [0, -amp * S * curve(s.r) * d, 0];
    },
    ampText: 'Settlement drawn about ' + Math.round(amp) + ' times the computed ' + (S * 1000).toFixed(1) + ' mm.'
  }, null);
}

// ---- registry (the Matrix Analysis calculators have no Stress or 3D view: their diagrams follow the Excel programs)
const BUILD = {
  'theory/determinacy': determinacyModel,
  'theory/shear-moment': shearMomentModel,
  'theory/truss': trussModel,
  'theory/deflection': deflectionModel,
  'theory/influence': influenceModel,
  'theory/indeterminate': indeterminateModel,
  'theory/approximate': approximateModel,
  'theory/cables-arches': cablesArchesModel,
  'rc/beam-flexure': (I, R, mode) => rcBeam(I, R, mode, {}),
  'rc/shear-torsion': shearTorsion,
  'rc/one-way-slab': oneWaySlab,
  'rc/two-way-slab': twoWaySlab,
  'rc/columns': columnModel,
  'rc/development': development,
  'rc/serviceability': serviceability,
  'rc/shear-walls': shearWall,
  'rc/prestressed': prestressedModel,
  'steel/tension': tension,
  'steel/compression': compression,
  'steel/beams': steelBeams,
  'steel/beam-columns': beamColumns,
  'steel/bolted': bolted,
  'steel/welded': welded,
  'steel/base-plates': basePlate,
  'steel/composite': compositeModel,
  'found/bearing': bearing,
  'found/isolated': isolated,
  'found/wall': wallFooting,
  'found/combined': combined,
  'found/dowels': dowels,
  'found/retaining': retaining,
  'found/mat': mat,
  'found/pile-capacity': pileCapacity,
  'found/pile-caps': pileCaps,
  'found/settlement': settlementModel,
  'shared/load-transfer': loadTransfer,
  'shared/wind': windModel,
  'shared/seismic': seismicModel
};

export const hasViz = (id) => !!BUILD[id];

// ctx.shapes: the steel shape table, so steel members are drawn to the real shape of the chosen section.
export function buildModel(id, mode, input, result, ctx = {}) {
  const fn = BUILD[id];
  if (!fn || !result || !result.ok) return null;
  // In Design mode the sized member (chosen shape, footing size, ...) travels in diagram.designInput.
  const inp = result.diagram && result.diagram.designInput ? Object.assign({}, input || {}, result.diagram.designInput) : Object.assign({}, input || {});
  const row = inp.shape && Array.isArray(ctx.shapes) ? ctx.shapes.find((x) => x.designation === inp.shape) : null;
  if (row) inp.__row = row;
  const model = fn(inp, result, mode, ctx);
  // Foundations get the Solid / X-ray, Footing and Ground controls.
  if (model && /^found\//.test(id)) model.layers = true;
  if (!model || !model.parts || !model.parts.length) return null;
  return model;
}
