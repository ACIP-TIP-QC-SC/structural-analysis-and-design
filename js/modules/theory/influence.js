// Structural Theory engine: influence lines and moving loads (hand-off THEORY 4.11). Pure.
// Kassimali 8.1 to 8.5 (influence lines by equilibrium, floor systems, trusses), 9.1 to 9.5 (moving loads).
// The unit load (1 kN downward) moves along the deck: the beam itself; the stringers of a floor system (simply
// supported between the floor beams, so the girder takes two point loads in proportion); or the loaded chord of
// a truss (the load reaches the panel joints of that chord the same way). Every response comes from the
// determinate solve of statics.js; the lines are piecewise linear with kinks at joints, hinges, panel points and
// the section, so they are exact from their ordinates at the kinks (both sides of a jump).
import { buildModel } from './model.js';
import { determinacy, solveStatics } from './statics.js';
import { internal } from './sections.js';

export const EPS = 1e-7;
const num = (v, d = 0) => (v === '' || v == null || !isFinite(Number(v)) ? d : Number(v));

// The deck: its x range and panel points (null for a plain beam).
export function deck(input) {
  const xs = (input.joints || []).map((j) => num(j.x));
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  let panels = null;
  if (input.mode === 'truss') {
    const yd = num(input.deckY);
    panels = [...new Set((input.joints || []).filter((j) => Math.abs(num(j.y) - yd) < 1e-9).map((j) => num(j.x)))].sort((a, b) => a - b);
  } else if (Array.isArray(input.floor) && input.floor.length) panels = [...new Set(input.floor.map((x) => num(x)))].sort((a, b) => a - b);
  const lo = panels ? Math.max(x0, panels[0]) : x0, hi = panels ? Math.min(x1, panels[panels.length - 1]) : x1;
  return { x0: lo, x1: hi, panels };
}

// Shares of a unit load at x carried to the panel points: [[x, share], ...].
export function shares(dk, x) {
  const p = dk.panels;
  if (!p) return [[x, 1]];
  if (x <= p[0]) return [[p[0], 1]];
  if (x >= p[p.length - 1]) return [[p[p.length - 1], 1]];
  let k = 0; while (k + 1 < p.length && p[k + 1] <= x) k++;
  if (k === p.length - 1) return [[p[k], 1]];
  const t = (x - p[k]) / (p[k + 1] - p[k]);
  return [[p[k], 1 - t], [p[k + 1], t]].filter((s) => s[1] !== 0);
}

// A solver for one structure: response(fns, loads) for a list of point loads [[x, P down]] on the deck.
export function makeSolver(input) {
  const truss = input.mode === 'truss';
  const dk = deck(input);
  const yd = num(input.deckY);
  const base = Object.assign({}, input, { mode: truss ? 'truss' : 'beam', loads: [] });
  const loadedInput = (pl) => {
    const work = Object.assign({}, base);
    if (truss) {
      work.joints = input.joints.map((j) => Object.assign({}, j, { FX: 0, FY: 0 }));
      pl.forEach(([x, P]) => shares(dk, x).forEach(([px, s]) => { const j = work.joints.find((q) => Math.abs(num(q.x) - px) < 1e-9 && Math.abs(num(q.y) - yd) < 1e-9); if (j) j.FY -= P * s; }));
    } else {
      work.joints = input.joints.map((j) => Object.assign({}, j, { FX: 0, FY: 0, M: 0 }));
      work.loads = [];
      pl.forEach(([x, P]) => shares(dk, x).forEach(([px, s]) => work.loads.push({ type: 'point', x: px, P: P * s })));
    }
    return work;
  };
  const solveWith = (pl) => {
    const md = buildModel(loadedInput(pl));
    if (md.errors.length) return { error: md.errors[0] };
    const det = determinacy(md);
    if (det.status !== 'determinate') return { error: det.status, det };
    const st = solveStatics(md, det);
    if (!st) return { error: 'The equations of equilibrium could not be solved.' };
    return { md, st };
  };
  const value = (f, md, st) => {
    if (f.kind === 'Ry' || f.kind === 'Rx' || f.kind === 'Mr') { const r = st.reac[String(f.joint)] || {}; return r[f.kind === 'Mr' ? 'M' : f.kind] || 0; }
    if (f.kind === 'N') { const k = md.mid.get(String(f.member)); return k == null ? NaN : -st.ends[k][0]; }
    // V or M at a beam x
    const X = num(f.x), side = f.side === 'left' ? 'left' : 'right';
    const ms = md.members.map((m, k) => [m, k]).sort((a, b) => md.joints[a[0].i].x - md.joints[b[0].i].x);
    for (let n = 0; n < ms.length; n++) {
      const [m, k] = ms[n], xa = md.joints[m.i].x, xb = md.joints[m.j].x;
      if ((xa - 1e-9 <= X && X < xb - 1e-9) || (side === 'left' && Math.abs(X - xb) < 1e-9) || (Math.abs(X - xb) < 1e-9 && n === ms.length - 1)) {
        if (side === 'left' && Math.abs(X - xa) < 1e-9 && n > 0) continue;
        const r = internal(m, st.ends[k], X - xa, side);
        return f.kind === 'V' ? r.V : r.M;
      }
    }
    return NaN;
  };
  // a unit uniform load over the whole deck (independent of the lines: a distributed load, or the stringer reactions)
  const uniform = (fns) => {
    let s;
    if (!dk.panels && !truss) {
      const work = Object.assign({}, base, { joints: input.joints.map((j) => Object.assign({}, j, { FX: 0, FY: 0, M: 0 })), loads: [{ type: 'dist', x1: dk.x0, x2: dk.x1, w1: 1, w2: '' }] });
      const md = buildModel(work), det = md.errors.length ? null : determinacy(md), st = det && det.status === 'determinate' ? solveStatics(md, det) : null;
      s = st ? { md, st } : { error: 'no solve' };
    } else {
      const p = dk.panels, pl = p.map((x, k) => [x, ((k > 0 ? x - p[k - 1] : 0) + (k + 1 < p.length ? p[k + 1] - x : 0)) / 2]);
      s = solveWith(pl);
    }
    if (s.error) return null;
    const out = {}; fns.forEach((f) => { out[f.label] = value(f, s.md, s.st); }); return out;
  };
  return {
    dk, uniform, loadedInput,
    response(fns, pl) {
      const s = solveWith(pl);
      if (s.error) return { error: s.error, det: s.det };
      const out = {};
      fns.forEach((f) => { out[f.label] = value(f, s.md, s.st); });
      return out;
    },
    solveWith
  };
}

// The kinks of the lines (deck x's where a line may change slope or jump).
export function kinks(input, fns, dk) {
  const ks = new Set([dk.x0, dk.x1]);
  if (dk.panels) dk.panels.forEach((x) => ks.add(x));
  else (input.joints || []).forEach((j) => ks.add(num(j.x)));
  fns.forEach((f) => { if (f.x != null && f.x !== '') { const x = num(f.x); if (x >= dk.x0 && x <= dk.x1) ks.add(x); } });
  return [...ks].filter((x) => x >= dk.x0 - 1e-12 && x <= dk.x1 + 1e-12).sort((a, b) => a - b);
}

// Influence lines: for each function, points [{ x, yl, yr }] at the kinks (values with the load just left and just
// right), the segment equations y = a + b x, the positive, negative and net areas, the extremes.
export function influenceLines(input, fns) {
  const S = makeSolver(input), dk = S.dk, ks = kinks(input, fns, dk);
  const at = (x) => S.response(fns, [[Math.min(dk.x1, Math.max(dk.x0, x)), 1]]);
  const L = {};
  fns.forEach((f) => { L[f.label] = { f, pts: [], segs: [] }; });
  for (const x of ks) {
    const l = x > dk.x0 + 1e-12 ? at(x - EPS) : null, r = x < dk.x1 - 1e-12 ? at(x + EPS) : null, c = at(x);
    if ((l && l.error) || (r && r.error) || c.error) return { error: (c.error || (l && l.error) || r.error), det: c.det };
    fns.forEach((f) => {
      const yl = l ? l[f.label] : c[f.label], yr = r ? r[f.label] : c[f.label];
      // snap the eps offsets back onto the kink (the line is linear on either side)
      L[f.label].pts.push({ x, yl, yr, y: c[f.label] });
    });
  }
  // remove the eps error: extrapolate each side from the next ordinate
  Object.values(L).forEach((ln) => {
    const p = ln.pts;
    for (let n = 0; n < p.length; n++) {
      if (n + 1 < p.length) { const a = p[n], b = p[n + 1], sl = (b.yl - a.yr) / (b.x - a.x - 2 * EPS); a.yr -= sl * EPS; b.yl += sl * EPS; }
    }
    if (Math.abs(p[0].yl - p[0].yr) > 0) p[0].yl = p[0].yr;
    const last = p[p.length - 1]; last.yr = last.yl;
    let pos = 0, neg = 0;
    for (let n = 0; n + 1 < p.length; n++) {
      const a = p[n], b = p[n + 1], x0 = a.x, x1 = b.x, y0 = a.yr, y1 = b.yl;
      const slope = (y1 - y0) / (x1 - x0);
      ln.segs.push({ x0, x1, a: y0 - slope * x0, b: slope, y0, y1 });
      // areas of each sign (a zero crossing splits the trapezoid)
      if (y0 * y1 >= 0) { const A = ((y0 + y1) / 2) * (x1 - x0); if (A > 0) pos += A; else neg += A; }
      else { const xz = x0 + (y0 / (y0 - y1)) * (x1 - x0), A0 = (y0 / 2) * (xz - x0), A1 = (y1 / 2) * (x1 - xz); [A0, A1].forEach((A) => { if (A > 0) pos += A; else neg += A; }); }
    }
    ln.pos = pos; ln.neg = neg; ln.net = pos + neg;
    const ys = p.flatMap((q) => [q.yl, q.yr]);
    ln.ymax = Math.max(...ys); ln.ymin = Math.min(...ys);
    ln.xmax = p.find((q) => q.yl === ln.ymax || q.yr === ln.ymax).x; ln.xmin = p.find((q) => q.yl === ln.ymin || q.yr === ln.ymin).x;
  });
  return { lines: L, kinks: ks, deck: dk, solver: S, at };
}

// Ordinate of a line at x (side: -1 just left, +1 just right, 0 the value with the load exactly there).
export function ordinate(ln, x, side = 0) {
  const p = ln.pts;
  if (x < p[0].x - 1e-12 || x > p[p.length - 1].x + 1e-12) return 0;
  for (let n = 0; n < p.length; n++) {
    if (Math.abs(x - p[n].x) < 1e-9) return side < 0 ? p[n].yl : side > 0 ? p[n].yr : p[n].y;
    if (n + 1 < p.length && x < p[n + 1].x) { const a = p[n], b = p[n + 1]; return a.yr + ((b.yl - a.yr) * (x - a.x)) / (b.x - a.x); }
  }
  return p[p.length - 1].yl;
}

// Axle offsets from the first axle: axles [{ P }, { P, d }...].
export function axleOffsets(axles) {
  const offs = [0];
  for (let k = 1; k < axles.length; k++) offs.push(offs[k - 1] + num(axles[k].d));
  return offs;
}

// Wheel series: every axle on every kink (both sides), the response of the whole series; also reversed if asked.
// Returns { max: { value, s, axle, at, side, rev }, min: {...}, positions: [{ s, axle, at, side, rev, value }] }.
export function wheelSeries(ln, axles, ks, both) {
  const series = [{ P: axles.map((a) => num(a.P)), offs: axleOffsets(axles), rev: false }];
  if (both && axles.length > 1) { const P = axles.map((a) => num(a.P)).reverse(), offs = axleOffsets(axles); const tot = offs[offs.length - 1]; series.push({ P, offs: offs.map((o) => tot - o).reverse(), rev: true }); }
  const positions = [];
  let max = null, min = null;
  series.forEach((sr) => {
    ks.forEach((kx) => sr.offs.forEach((o, i) => [-1, 1].forEach((sd) => {
      const s = kx - o;
      const value = sr.P.reduce((acc, P, j) => acc + P * ordinate(ln, s + sr.offs[j], sd), 0);
      const rec = { s, axle: sr.rev ? sr.P.length - i : i + 1, at: kx, side: sd, rev: sr.rev, value, P: sr.P, offs: sr.offs };
      positions.push(rec);
      if (!max || value > max.value + 1e-12) max = rec;
      if (!min || value < min.value - 1e-12) min = rec;
    })));
  });
  return { max, min, positions };
}

// Absolute maximum moment and shear of a simple beam of span L under an axle series (exact: the moment under a
// wheel is a quadratic in the position between the times wheels enter or leave the span).
export function absoluteMax(L, axles) {
  const P = axles.map((a) => num(a.P)), offs = axleOffsets(axles), n = P.length;
  const brk = new Set();
  offs.forEach((o) => { brk.add(-o); brk.add(L - o); });
  const B = [...brk].sort((a, b) => a - b);
  const momentUnder = (s, i) => {
    const on = P.map((p, j) => [p, s + offs[j]]).filter(([, x]) => x >= -1e-12 && x <= L + 1e-12);
    const xi = s + offs[i]; if (xi < -1e-12 || xi > L + 1e-12) return -Infinity;
    const Ra = on.reduce((a, [p, x]) => a + (p * (L - x)) / L, 0);
    return Ra * xi - on.filter(([, x]) => x < xi - 1e-12).reduce((a, [p, x]) => a + p * (xi - x), 0);
  };
  let best = { M: 0, x: 0, s: 0, wheel: 0 };
  for (let k = 0; k + 1 < B.length; k++) {
    const a = B[k], b = B[k + 1];
    for (let i = 0; i < n; i++) {
      // quadratic in s on (a, b): sample three points, take the vertex
      const sa = a + (b - a) * 0.25, sm = (a + b) / 2, sb = a + (b - a) * 0.75;
      const fa = momentUnder(sa, i), fm = momentUnder(sm, i), fb = momentUnder(sb, i);
      const cands = [a + 1e-12, b - 1e-12, sm];
      if (isFinite(fa) && isFinite(fm) && isFinite(fb)) {
        const h = sm - sa, c2 = (fa - 2 * fm + fb) / (2 * h * h), c1 = (fb - fa) / (2 * h);
        if (c2 < 0) { const sv = sm - c1 / (2 * c2); if (sv > a && sv < b) cands.push(sv); }
      }
      cands.forEach((s) => { const M = momentUnder(s, i); if (M > best.M) best = { M, x: s + offs[i], s, wheel: i + 1 }; });
    }
  }
  let V = { V: 0, s: 0, end: 'A' };
  B.forEach((s0) => [s0 - 1e-9, s0 + 1e-9].forEach((s) => {
    const on = P.map((p, j) => [p, s + offs[j]]).filter(([, x]) => x >= 0 && x <= L);
    const Ra = on.reduce((a, [p, x]) => a + (p * (L - x)) / L, 0), Rb = on.reduce((a, [p]) => a + p, 0) - Ra;
    if (Ra > V.V) V = { V: Ra, s, end: 'A' };
    if (Rb > V.V) V = { V: Rb, s, end: 'B' };
  }));
  const R = P.reduce((a, b) => a + b, 0), xR = P.reduce((a, p, j) => a + p * offs[j], 0) / (R || 1);
  return { M: best.M, xM: best.x, s: best.s, wheel: best.wheel, V: V.V, sV: V.s, endV: V.end, R, xR, offs, P };
}
