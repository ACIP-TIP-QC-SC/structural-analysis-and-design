// Structural Theory, Influence lines and moving loads: the drawings (hand-off THEORY 6.7, 7.3).
// The structure (with the floor system or the loaded chord), one panel per influence line on the same x scale
// (values at the kinks, the Müller-Breslau shape dashed over it, the loading arrangement for the largest values),
// a step player over the loading positions of a wheel series, and the absolute-maximum placement.
import { canvas, line, circle, text, g, poly, pline } from '../../ui/drawing.js';
import { arrowEl } from '../matrix/modelCanvas.js';
import { layout, structureSvg, placer } from './draw.js';
import { fmt } from '../../core/format.js';

const fq = (o, x, q) => (o && o.fq ? o.fq(x, q, true) : fmt(x));
const f4 = (x) => String(Number((Math.abs(x) < 1e-12 ? 0 : x).toPrecision(4)));

function linePanel(D, o, L, F) {
  const f = F.f, Hp = 236, svg = canvas(L.W, Hp, 'Influence line of ' + f.label, o);
  svg.classList.add('mxc', 'thc');
  const unit = f.kind === 'M' || f.kind === 'Mr' ? ' (ordinates in m)' : '';
  svg.add(text(10, 17, 'Influence line of ' + f.label + unit + '; dashed: Müller-Breslau shape', 'start', 'mx-ttl'));
  const P = placer(); P.block([6, 6, 420, 15]);
  const big = Math.max(1e-12, ...F.pts.flatMap((p) => [Math.abs(p.yl), Math.abs(p.yr)]));
  const y0 = 136, sc = 62 / big, X = L.X, Y = (v) => y0 - v * sc;
  const pts = []; F.pts.forEach((p, n) => { if (n) pts.push([p.x, p.yl]); pts.push([p.x, p.yr]); });
  const xa = F.pts[0].x, xb = F.pts[F.pts.length - 1].x;
  svg.add(line(X(xa), y0, X(xb), y0, 'mx-axis'));
  // fills of each sign
  const pos = [[xa, 0]], neg = [[xa, 0]];
  for (let n = 0; n < pts.length; n++) {
    const [x, v] = pts[n];
    if (n) { const [x0, v0] = pts[n - 1]; if (v0 * v < 0 && x > x0) { const xz = x0 + (v0 / (v0 - v)) * (x - x0); pos.push([xz, 0]); neg.push([xz, 0]); } }
    pos.push([x, Math.max(0, v)]); neg.push([x, Math.min(0, v)]);
  }
  pos.push([xb, 0]); neg.push([xb, 0]);
  svg.add(poly(pos.map(([x, v]) => [X(x), Y(v)]), 'mx-posf'), poly(neg.map(([x, v]) => [X(x), Y(v)]), 'mx-negf'));
  svg.add(pline(pts.map(([x, v]) => [X(x), Y(v)]), 'mx-bmd'));
  // Müller-Breslau: the released structure given a unit displacement takes the same shape
  svg.add(pline(pts.map(([x, v]) => [X(x), Y(v)]), 'th-mb'));
  pts.forEach(([x, v]) => P.block([X(x) - 3, Y(v) - 3, 6, 6]));
  // values at the kinks
  F.pts.forEach((p) => {
    const vals = Math.abs(p.yl - p.yr) > 1e-9 ? [p.yl, p.yr] : [p.yr];
    vals.forEach((v, n) => {
      if (Math.abs(v) < 1e-9 * big) return;
      const x = X(p.x) + (vals.length > 1 ? (n ? 5 : -5) : 0), y = Y(v), an = vals.length > 1 ? (n ? 'start' : 'end') : 'middle';
      const el = P.put([[x, v >= 0 ? y - 6 : y + 14, an], [x + 4, v >= 0 ? y - 18 : y + 26, an]], f4(v), 'mx-dtx', true); svg.add(el);
    });
  });
  return { svg, X, Y, y0, P };
}

// the loading arrangement for the largest positive value on a line panel
function arrangement(D, o, pan, F, onDeck) {
  const mv = D.moving; if (!mv) return;
  const { svg, X, Y, y0, P } = pan, f = F.f;
  const lab = (x, y, s) => { const el = P.put([[x + 4, y - 4], [x - 4, y - 4, 'end']], s, 'mx-ptx', true); svg.add(el); };
  if (mv.axles && mv.ws && mv.ws[f.label]) return wheelPlayer(D, o, pan, F, mv.ws[f.label], onDeck);
  if (mv.P) { const x = X(F.xmax), y = Y(F.ymax); svg.add(arrowEl(x, y - 46, x, y - 6, 'mx-pt')); lab(x, y - 40, fq(o, mv.P, 'force') + ' (largest +)'); }
  if (mv.w) {
    // band over the positive part
    const pts = []; F.pts.forEach((p, n) => { if (n) pts.push([p.x, p.yl]); pts.push([p.x, p.yr]); });
    for (let n = 0; n + 1 < pts.length; n++) {
      const [x0, v0] = pts[n], [x1, v1] = pts[n + 1]; if (x1 - x0 < 1e-12) continue;
      const a = v0 > 0 ? x0 : v1 > 0 ? x0 + (v0 / (v0 - v1)) * (x1 - x0) : null, b = v1 > 0 ? x1 : v0 > 0 ? x0 + (v0 / (v0 - v1)) * (x1 - x0) : null;
      if (a != null && b != null && b > a) svg.add(poly([[X(a), y0 - 90 - 4], [X(b), y0 - 90 - 4], [X(b), y0 - 90 + 4], [X(a), y0 - 90 + 4]], 'th-band')); P.block([X(a), y0 - 96, X(b) - X(a), 12]);
    }
    { const el = P.put([[X(F.xmax), y0 - 100, 'middle'], [X(F.xmax), y0 - 74, 'middle']], fq(o, mv.w, 'lineload') + ' where the line is +', 'mx-ptx', true); svg.add(el); }
  }
}

// Runs of x where a line is positive: [[a, b], ...]
function posRuns(F) {
  const pts = [], out = []; F.pts.forEach((p, n) => { if (n) pts.push([p.x, p.yl]); pts.push([p.x, p.yr]); });
  for (let n = 0; n + 1 < pts.length; n++) {
    const [x0, v0] = pts[n], [x1, v1] = pts[n + 1]; if (x1 - x0 < 1e-12) continue;
    const a = v0 > 0 ? x0 : v1 > 0 ? x0 + (v0 / (v0 - v1)) * (x1 - x0) : null, b = v1 > 0 ? x1 : v0 > 0 ? x0 + (v0 / (v0 - v1)) * (x1 - x0) : null;
    if (a != null && b != null && b > a) { if (out.length && Math.abs(out[out.length - 1][1] - a) < 1e-9) out[out.length - 1][1] = b; else out.push([a, b]); }
  }
  return out;
}
// Loads drawn on the deck of the structure drawing: wheels (a truck outline, an arrow and value per axle, the axle
// spacings dimensioned), or a single load and a uniform load band.
function drawDeckLoads(dl, arr, o) {
  const { vg, X, yDeck } = dl;
  while (vg.firstChild) vg.removeChild(vg.firstChild);
  const add = (el) => vg.appendChild(el);
  const ttl = arr.title ? text(X(0) > 200 ? 10 : 10, 36, arr.title, 'start', 'mx-dtx th-small') : null;
  if (arr.wheels && arr.wheels.length) {
    const xs = arr.wheels.map((w) => X(w.x)), lo = Math.min(...xs), hi = Math.max(...xs);
    const yB = yDeck - 62, hB = 16;
    // truck body (outline) with the wheels under it, an arrow from each wheel to the deck
    add(poly([[lo - 16, yB], [hi + 10, yB], [hi + 22, yB + 6], [hi + 22, yB + hB], [lo - 16, yB + hB]], 'th-truck'));
    arr.wheels.forEach((w) => {
      const x = X(w.x);
      add(circle(x, yB + hB + 5, 4.5, 'th-wheel'));
      add(arrowEl(x, yB + hB + 10, x, yDeck - 1, 'mx-pt'));
      add(text(x, yB - 4, String(Number(w.P.toPrecision(4))), 'middle', 'mx-ptx'));
    });
    // spacing dimensions above the body
    const yd = yB - 18;
    for (let n = 0; n + 1 < arr.wheels.length; n++) {
      const a = X(arr.wheels[n].x), b = X(arr.wheels[n + 1].x), d = Math.abs(arr.wheels[n + 1].x - arr.wheels[n].x);
      add(line(a, yd, b, yd, 'dim')); add(line(a, yd - 3, a, yd + 3, 'dim')); add(line(b, yd - 3, b, yd + 3, 'dim'));
      if (Math.abs(b - a) > 24) add(text((a + b) / 2, yd - 3, fq(o, d, 'length_m'), 'middle', 'mx-dtx th-small'));
    }
  }
  if (arr.P) { const x = X(arr.P.x); add(arrowEl(x, yDeck - 50, x, yDeck - 1, 'mx-pt')); add(text(x + 5, yDeck - 42, fq(o, arr.P.P, 'force'), 'start', 'mx-ptx')); }
  if (arr.band && arr.w) {
    arr.band.forEach(([a, b]) => {
      const n = Math.max(2, Math.round((X(b) - X(a)) / 18));
      for (let q = 0; q <= n; q++) { const x = X(a) + ((X(b) - X(a)) * q) / n; add(arrowEl(x, yDeck - 30, x, yDeck - 1, 'mx-ds', 5)); }
      add(line(X(a), yDeck - 30, X(b), yDeck - 30, 'mx-dsl'));
    });
    const a0 = arr.band[0]; if (a0) add(text((X(a0[0]) + X(a0[1])) / 2, yDeck - 34, fq(o, arr.w, 'lineload') + ' where the line is +', 'middle', 'mx-dstx'));
  }
  if (ttl) add(ttl);
}

// Step player over the loading positions of a wheel series (⏮ ◀ ▶ ⏭ and Play), drawn in the SVG.
function wheelPlayer(D, o, pan, F, ws, onDeck) {
  let first = true;
  const { svg, X, Y } = pan, axles = D.moving.axles;
  const ps = ws.positions;
  let k = Math.max(0, ps.findIndex((p) => Math.abs(p.value - ws.max.value) < 1e-9 * Math.max(1, Math.abs(ws.max.value))));
  const grp = g('th-wheels'); svg.add(grp);
  const info = text(10, 228, '', 'start', 'mx-dtx'); svg.add(info);
  const ordAt = (x, side) => { const pts = F.pts; if (x < pts[0].x - 1e-9 || x > pts[pts.length - 1].x + 1e-9) return null; const kk = pts.find((q) => Math.abs(q.x - x) < 1e-9); if (kk) return side < 0 ? kk.yl : kk.yr; for (let n = 0; n + 1 < pts.length; n++) if (x <= pts[n + 1].x + 1e-12) { const a = pts[n], b = pts[n + 1]; return a.yr + ((b.yl - a.yr) * (x - a.x)) / (b.x - a.x); } return pts[pts.length - 1].yl; };
  const show = () => {
    while (grp.firstChild) grp.removeChild(grp.firstChild);
    const p = ps[k];
    p.P.forEach((Pa, j) => {
      const x = p.s + p.offs[j], v = ordAt(x, p.side);
      if (v == null) return;
      const sx = X(x), sy = Y(v);
      grp.appendChild(arrowEl(sx, sy - 40, sx, sy - 5, 'mx-pt'));
      grp.appendChild(text(sx, sy - 44, String(Number(Pa.toPrecision(4))), 'middle', 'mx-ptx'));
      grp.appendChild(circle(sx, sy, 3, 'mx-maxdot'));
    });
    // the same wheels on the structure above (not on the first draw: the structure shows the first line's maximum)
    if (!first && onDeck) onDeck({ wheels: p.P.map((Pa, j) => ({ x: p.s + p.offs[j], P: Pa })), title: F.f.label + ', position ' + (k + 1) + ' of ' + ps.length + ': Σ P y = ' + f4(p.value) });
    first = false;
    info.textContent = 'Position ' + (k + 1) + ' of ' + ps.length + ': axle ' + p.axle + ' at x = ' + f4(p.at) + (p.rev ? ' (reversed)' : '') + ', ' + F.f.label + ' = Σ P y = ' + f4(p.value) + (p === ws.max || Math.abs(p.value - ws.max.value) < 1e-9 ? '  (largest)' : '');
  };
  // buttons
  const bx = 462, by = 26;
  let timer = null;
  const btn = (n, label, title, act) => {
    const b = g('th-pbtn'); b.setAttribute('role', 'button'); b.setAttribute('tabindex', '0'); b.setAttribute('aria-label', title);
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect'); r.setAttribute('x', String(bx + n * 34)); r.setAttribute('y', String(by)); r.setAttribute('width', '30'); r.setAttribute('height', '18'); r.setAttribute('rx', '3');
    b.appendChild(r); b.appendChild(text(bx + n * 34 + 15, by + 13, label, 'middle', 'th-pbt'));
    const go = (e) => { if (e) e.preventDefault(); act(); };
    b.addEventListener('click', go); b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') go(e); });
    svg.add(b);
  };
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  if (typeof document !== 'undefined') {
    btn(0, '⏮', 'First position', () => { stop(); k = 0; show(); });
    btn(1, '◀', 'Previous position', () => { stop(); k = Math.max(0, k - 1); show(); });
    btn(2, '⏯', 'Play the positions', () => { if (timer) return stop(); timer = setInterval(() => { if (!svg.isConnected) return stop(); k = (k + 1) % ps.length; show(); }, 600); });
    btn(3, '▶', 'Next position', () => { stop(); k = Math.min(ps.length - 1, k + 1); show(); });
    btn(4, '⏭', 'Largest', () => { stop(); k = Math.max(0, ps.findIndex((p) => Math.abs(p.value - ws.max.value) < 1e-9)); show(); });
  }
  void axles;
  show();
}

// Absolute maximum: the beam with the axles placed, midspan and the resultant.
function absolutePanel(D, o, L) {
  const A = D.abs, svg = canvas(L.W, 150, 'Absolute maximum moment', o);
  svg.classList.add('mxc', 'thc');
  svg.add(text(10, 17, 'Placement for the absolute maximum moment (wheel and resultant equally far from midspan)', 'start', 'mx-ttl'));
  const y = 100, X = (x) => L.X(A.x0 + x);
  svg.add(line(X(0), y, X(A.L), y, 'mx-mem mx-thick'));
  svg.add(line(X(A.L / 2), y - 70, X(A.L / 2), y + 20, 'th-mid'), text(X(A.L / 2) + 4, y + 18, 'midspan', 'start', 'mx-dtx th-small'));
  A.P.forEach((p, j) => {
    const x = A.s + A.offs[j]; if (x < -1e-9 || x > A.L + 1e-9) return;
    svg.add(arrowEl(X(x), y - 46, X(x), y - 4, 'mx-pt'), text(X(x), y - 50, String(Number(p.toPrecision(4))) + (j + 1 === A.wheel ? ' (M max under it)' : ''), 'middle', 'mx-ptx'));
  });
  const xr = A.s + A.xR;
  svg.add(line(X(xr), y - 66, X(xr), y - 4, 'th-mb'), text(X(xr) + 4, y - 58, 'R = ' + fq(o, A.R, 'force'), 'start', 'mx-dtx'));
  svg.add(text(10, 140, 'M_abs = ' + fq(o, A.M, 'moment') + ' at x = ' + fq(o, A.xM + A.x0, 'length_m') + ';  V_abs = ' + fq(o, A.V, 'force'), 'start', 'mx-dtx'));
  return svg;
}

export function drawInfluence(result, o) {
  const D = result.diagram || {};
  const extra = (svg, ctx) => {
    if (D.floor) {
      // floor beams (small posts) and the stringers above the girder
      const yS = ctx.Y(0) - 26;
      svg.add(line(ctx.X(D.floor[0]), yS, ctx.X(D.floor[D.floor.length - 1]), yS, 'mx-mem'));
      D.floor.forEach((x) => { svg.add(line(ctx.X(x), yS, ctx.X(x), ctx.Y(0) - 4, 'mx-mem th-thin'), circle(ctx.X(x), yS, 2.5, 'mx-jdot')); });
      svg.add(text(ctx.X(D.floor[0]), yS - 8, 'stringers on floor beams', 'start', 'mx-dtx th-small'));
    }
    if (D.mode === 'truss' && D.deck) svg.add(line(ctx.X(D.deck.x0), ctx.Y(D.deckY) + 7, ctx.X(D.deck.x1), ctx.Y(D.deckY) + 7, 'th-deck'));
    // the moving loads on the deck (filled below, and moved by the step player)
    const yDeck = D.floor ? ctx.Y(0) - 28 : D.mode === 'truss' ? ctx.Y(D.deckY) - 4 : ctx.Y(0) - 5;
    const vg = g('th-vehicle'); svg.add(vg);
    deckLoads = { svg, vg, X: ctx.X, yDeck };
  };
  let deckLoads = null;
  const fbd = structureSvg(D, o, { title: (D.mode === 'floor' ? 'Girder and floor system' : D.mode === 'truss' ? 'Truss (the deck: the chord marked below it)' : 'Beam') + ' (lengths to scale)', extra, memberLabel: D.mode === 'truss' ? (m) => m.id : null });
  if (!D.solved) return fbd;
  const L = layout(D, o);
  const parts = [fbd];
  const onDeck = deckLoads ? (arr) => drawDeckLoads(deckLoads, arr, o) : () => {};
  // default arrangement on the structure: the largest value of the first line (or the absolute-maximum placement)
  const F0 = (D.fns || [])[0], mv = D.moving;
  if (D.abs) onDeck({ wheels: D.abs.P.map((P, j) => ({ x: D.abs.x0 + D.abs.s + D.abs.offs[j], P })), title: 'Placement for the absolute maximum moment' });
  else if (mv && F0) {
    const ws = mv.ws && mv.ws[F0.f.label];
    if (mv.axles && ws) onDeck({ wheels: ws.max.P.map((P, j) => ({ x: ws.max.s + ws.max.offs[j], P })), title: 'Wheel loads for the largest ' + F0.f.label + ' = ' + f4(ws.max.value) });
    else onDeck({ P: mv.P ? { x: F0.xmax, P: mv.P } : null, band: mv.w ? posRuns(F0) : null, w: mv.w, title: 'Loads for the largest ' + F0.f.label });
  }
  (D.fns || []).forEach((F) => { const pan = linePanel(D, o, L, F); arrangement(D, o, pan, F, onDeck); parts.push(pan.svg); });
  if (D.abs) parts.push(absolutePanel(D, o, L));
  const wrap = canvas(640, 10, 'Influence lines', o);
  let y = 0;
  parts.forEach((p) => {
    const vb = p.getAttribute('viewBox').split(' ').map(Number);
    p.setAttribute('x', '0'); p.setAttribute('y', String(y)); p.setAttribute('width', String(vb[2])); p.setAttribute('height', String(vb[3]));
    p.setAttribute('class', 'mxc thc');
    wrap.appendChild(p); y += vb[3];
  });
  wrap.setAttribute('viewBox', '0 0 640 ' + y);
  wrap.classList.add('mxc', 'thc');
  return wrap;
}
