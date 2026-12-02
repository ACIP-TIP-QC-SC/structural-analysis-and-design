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
function arrangement(D, o, pan, F) {
  const mv = D.moving; if (!mv) return;
  const { svg, X, Y, y0, P } = pan, f = F.f;
  const lab = (x, y, s) => { const el = P.put([[x + 4, y - 4], [x - 4, y - 4, 'end']], s, 'mx-ptx', true); svg.add(el); };
  if (mv.axles && mv.ws && mv.ws[f.label]) return wheelPlayer(D, o, pan, F, mv.ws[f.label]);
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

// Step player over the loading positions of a wheel series (⏮ ◀ ▶ ⏭ and Play), drawn in the SVG.
function wheelPlayer(D, o, pan, F, ws) {
  const { svg, X, Y } = pan, axles = D.moving.axles;
  const ps = ws.positions;
  let k = Math.max(0, ps.findIndex((p) => p === ws.max || (Math.abs(p.s - ws.max.s) < 1e-9 && p.rev === ws.max.rev)));
  const grp = g('th-wheels'); svg.add(grp);
  const info = text(10, 228, '', 'start', 'mx-dtx'); svg.add(info);
  const ordAt = (x) => { const pts = F.pts; if (x < pts[0].x - 1e-9 || x > pts[pts.length - 1].x + 1e-9) return null; for (let n = 0; n + 1 < pts.length; n++) if (x <= pts[n + 1].x + 1e-12) { const a = pts[n], b = pts[n + 1]; return a.yr + ((b.yl - a.yr) * (x - a.x)) / (b.x - a.x); } return pts[pts.length - 1].yl; };
  const show = () => {
    while (grp.firstChild) grp.removeChild(grp.firstChild);
    const p = ps[k];
    p.P.forEach((Pa, j) => {
      const x = p.s + p.offs[j], v = ordAt(x);
      if (v == null) return;
      const sx = X(x), sy = Y(v);
      grp.appendChild(arrowEl(sx, sy - 40, sx, sy - 5, 'mx-pt'));
      grp.appendChild(text(sx, sy - 44, String(Number(Pa.toPrecision(4))), 'middle', 'mx-ptx'));
      grp.appendChild(circle(sx, sy, 3, 'mx-maxdot'));
    });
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
  };
  const fbd = structureSvg(D, o, { title: (D.mode === 'floor' ? 'Girder and floor system' : D.mode === 'truss' ? 'Truss (the deck: the chord marked below it)' : 'Beam') + ' (lengths to scale)', extra, memberLabel: D.mode === 'truss' ? (m) => m.id : null });
  if (!D.solved) return fbd;
  const L = layout(D, o);
  const parts = [fbd];
  (D.fns || []).forEach((F) => { const pan = linePanel(D, o, L, F); arrangement(D, o, pan, F); parts.push(pan.svg); });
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
