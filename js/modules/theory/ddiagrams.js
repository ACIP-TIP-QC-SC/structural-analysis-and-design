// Structural Theory, Deflections: the drawings (hand-off THEORY 6.6). The loaded structure; for beams the M/EI
// diagram (moment-area, conjugate beam) and the elastic curve with the values at the points asked; for frames the
// deflected shape over the structure; for trusses the displaced shape (dashed) with the joint movement arrows.
import { canvas, line, circle, text, pline } from '../../ui/drawing.js';
import { arrowEl } from '../matrix/modelCanvas.js';
import { layout, structureSvg, placer } from './draw.js';
import { beamPanel } from './sdiagrams.js';
import { fmt } from '../../core/format.js';

const fq = (o, x, q) => (o && o.fq ? o.fq(x, q, false) : fmt(x));

// value text of a displacement component for the drawings
function dtext(D, o, x, comp) {
  if (D.sym) return fmt(Number(x.toPrecision(4))) + '/' + D.sym;
  return o && o.fq ? o.fq(comp === 'rot' ? x : x * 1000, comp === 'rot' ? 'rotation' : 'disp', true) : comp === 'rot' ? fmt(x) + ' rad' : fmt(x * 1000) + ' mm';
}

function beamCurve(D, o, L) {
  const svg = canvas(L.W, 170, 'Elastic curve', o);
  svg.classList.add('mxc', 'thc');
  svg.add(text(10, 17, 'Elastic curve (exaggerated); values at the points asked', 'start', 'mx-ttl'));
  const P = placer(); P.block([6, 6, 330, 15]);
  const y0 = 80, xs = D.joints.map((j) => j.x), span = Math.max(...xs) - Math.min(...xs) || 1;
  svg.add(line(L.X(Math.min(...xs)), y0, L.X(Math.max(...xs)), y0, 'mx-axis'));
  const sc = 50 / 1;     // shape is normalized: largest movement 1
  (D.shape || []).forEach((s, k) => {
    if (!s) return;
    const m = D.members[k], A = D.joints[m.i];
    svg.add(pline(s.x.map((x, n) => [L.X(A.x + x), y0 - s.dy[n] * sc]), 'mx-defl'));
  });
  D.joints.forEach((j) => { if (j.support !== 'free') svg.add(circle(L.X(j.x), y0, 3, 'mx-jdot')); if (j.hinge) svg.add(circle(L.X(j.x), y0, 4, 'mx-hinge')); });
  const at = (x) => { for (let k = 0; k < (D.shape || []).length; k++) { const s = D.shape[k], m = D.members[k], A = D.joints[m.i]; if (!s) continue; if (x >= A.x - 1e-9 && x <= A.x + m.L + 1e-9) { let n = 0; while (n + 1 < s.x.length && A.x + s.x[n + 1] < x - 1e-9) n++; return s.dy[Math.min(n + 1, s.dy.length - 1)]; } } return 0; };
  (D.P || []).forEach((p) => {
    const j = D.joints[p.joint], x = L.X(j.x), y = y0 - at(j.x) * sc;
    svg.add(circle(x, y, 3.2, 'mx-maxdot'));
    const str = p.label + ': ' + dtext(D, o, p.d.dy, 'dy') + (j.hinge ? '' : ', θ ' + dtext(D, o, p.d.rot, 'rot'));
    const el = P.put([[x + 6, y + (p.d.dy < 0 ? 16 : -8)], [x - 6, y + (p.d.dy < 0 ? 16 : -8), 'end'], [x, y + (p.d.dy < 0 ? 30 : -22), 'middle']], str, 'mx-dtx', true); svg.add(el);
  });
  if (D.max) {
    const x = L.X(D.max.x), y = y0 - at(D.max.x) * sc;
    svg.add(circle(x, y, 4, 'mx-infl'));
    const el = P.put([[x, y + 30, 'middle'], [x, y - 14, 'middle']], 'max ' + dtext(D, o, D.max.dy, 'dy') + ' at x = ' + fq(o, D.max.x, 'length_m'), 'mx-dtx th-small', true); svg.add(el);
  }
  void span;
  return svg;
}

// Frame or truss: displaced shape over the structure (exaggerated), arrows at the points asked.
function shapeOver(D, o) {
  const title = D.truss ? 'Displaced shape (dashed: original; exaggerated)' : 'Deflected shape (exaggerated)';
  const xs = D.joints.map((j) => j.x), ys = D.joints.map((j) => j.y);
  const amp = 0.08 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-9);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return structureSvg(D, o, { title, showLoads: false, layout: { bottom: 40 }, memberClass: () => 'mx-mem th-ghost', extra: (svg, ctx) => {
    const { X, Y, P } = ctx;
    (D.shape || []).forEach((s, k) => {
      if (!s) return;
      const m = D.members[k], A = D.joints[m.i], c = (D.joints[m.j].x - A.x) / m.L, sn = (D.joints[m.j].y - A.y) / m.L;
      const pts = s.x.map((x, n) => [X(A.x + c * x + s.dx[n] * amp), Y(A.y + sn * x + s.dy[n] * amp)]);
      svg.add(pline(pts, 'mx-defl'));
      pts.forEach(([x, y]) => P.block([x - 2, y - 2, 4, 4]));
    });
    (D.P || []).forEach((p) => {
      const j = D.joints[p.joint], d = p.d, mag = Math.hypot(d.dx, d.dy) || 1, x = X(j.x), y = Y(j.y);
      const ux = d.dx / mag, uy = -d.dy / mag;
      svg.add(arrowEl(x, y, x + ux * 40, y + uy * 40, 'mx-rx'));
      P.block([Math.min(x, x + ux * 40) - 3, Math.min(y, y + uy * 40) - 3, Math.abs(ux * 40) + 6, Math.abs(uy * 40) + 6]);
      // the label away from the middle of the structure
      let ox = j.x - cx, oy = j.y - cy; const ol = Math.hypot(ox, oy) || 1; ox /= ol; oy = -oy / ol;
      const an = ox > 0.3 ? 'start' : ox < -0.3 ? 'end' : 'middle';
      const lines = [p.label + ': Δx ' + dtext(D, o, d.dx, 'dx'), 'Δy ' + dtext(D, o, d.dy, 'dy')].concat(D.truss || D.joints[p.joint].hinge ? [] : ['θ ' + dtext(D, o, d.rot, 'rot')]);
      lines.forEach((str, n) => { const dy = n * 14; const el = P.put([[x + ox * 30, y + oy * 30 + 4 + dy, an], [x + ox * 30, y + oy * 30 - 30 + dy, an], [x - ox * 30, y + oy * 30 + 4 + dy, an === 'start' ? 'end' : an === 'end' ? 'start' : 'middle'], [x, y - 40 + dy, 'middle'], [x, y + 50 + dy, 'middle']], str, 'mx-dtx', true); svg.add(el); });
    });
  } });
}

export function drawDeflection(result, o) {
  const D = result.diagram || {};
  const fbd = structureSvg(D, o, { title: (D.beam ? 'Beam' : D.truss ? 'Truss' : 'Frame') + ', loads and reactions (lengths to scale, arrows not)', reactions: D.solved ? D.reac : null, aria: 'Structure with its loads and reactions' });
  if (!D.solved) return fbd;
  const parts = [fbd];
  if (D.beam) {
    const L = layout(D, o);
    if (['moment-area', 'conjugate-beam', 'double-integration'].includes(D.method) && D.mem) {
      const k = D.sym ? 1 : 1000;
      const Dm = Object.assign({}, D, { mem: D.mem.map((m, n) => ({ st: m.st.map((r) => [r[0], r[1], r[2], (r[3] / D.EI[n]) * k]), kp: m.kp, zeroV: [], infl: [] })) });
      parts.push(beamPanel(Dm, o, L, 3, D.sym ? 'M/' + D.sym + ' diagram (kN·m/' + D.sym + ')' : 'M/EI diagram (×10⁻³ rad/m)' + (D.method === 'conjugate-beam' ? ': the load on the conjugate beam' : ''), { q: 'ratio' }));
    }
    parts.push(beamCurve(D, o, L));
  } else parts.push(shapeOver(D, o));
  const wrap = canvas(640, 10, 'Deflections', o);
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
