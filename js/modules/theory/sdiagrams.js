// Structural Theory: shear, moment and axial-force diagrams and the qualitative deflected shape (hand-off THEORY 6.3).
// Beams: stacked on one x scale under the free-body diagram. Frames: the diagram drawn on the members (moment on
// the compression side, as Kassimali draws it; a toggle puts it on the tension side). Pure SVG.
import { canvas, line, circle, text, g, poly, pline } from '../../ui/drawing.js';
import { layout, structureSvg, placer } from './draw.js';
import { fmt } from '../../core/format.js';

const fq = (o, x, q) => (o && o.fq ? o.fq(x, q, false) : fmt(x));

// Panel of one quantity of a beam (k: 1 V, 2 V, 3 M, 0 N) on the x scale of the FBD layout.
export function beamPanel(D, o, L, k, title, opts = {}) {
  const Hp = 190, svg = canvas(L.W, Hp, title, o);
  svg.classList.add('mxc', 'thc');
  svg.add(text(10, 17, title, 'start', 'mx-ttl'));
  const P = placer();
  P.block([6, 6, title.length * 5.9 + 8, 15]);
  // world points: global x and the value
  const segs = D.mem.map((m) => { const x0 = D.joints[D.members[D.mem.indexOf(m)].i].x; return m.st.map((s) => [x0 + s[0], s[k]]); });
  const all = segs.flat(), big = Math.max(1e-12, ...all.map((p) => Math.abs(p[1])));
  const y0 = 105, sc = 70 / big, X = L.X, Y = (val) => y0 - val * sc;
  const xs = all.map((p) => p[0]), xa = Math.min(...xs), xb = Math.max(...xs);
  svg.add(line(X(xa), y0, X(xb), y0, 'mx-axis'));
  segs.forEach((pts) => pts.forEach(([x, val], n) => { if (n % 2 === 0) P.block([X(x) - 2, Y(val) - 2, 4, 4]); }));
  segs.forEach((pts) => {
    // fill each sign separately
    const pos = [[pts[0][0], 0]], neg = [[pts[0][0], 0]];
    pts.forEach(([x, val]) => { pos.push([x, Math.max(0, val)]); neg.push([x, Math.min(0, val)]); });
    pos.push([pts[pts.length - 1][0], 0]); neg.push([pts[pts.length - 1][0], 0]);
    svg.add(poly(pos.map(([x, val]) => [X(x), Y(val)]), 'mx-posf'), poly(neg.map(([x, val]) => [X(x), Y(val)]), 'mx-negf'));
    svg.add(pline(pts.map(([x, val]) => [X(x), Y(val)]), k === 3 ? 'mx-bmd' : 'mx-sfd'));
  });
  // values at the key points (both sides of a jump), zero-shear points, extremes and inflection points
  const q = opts.q || (k === 3 ? 'moment' : 'force'), marks = [];
  D.mem.forEach((m, mi) => {
    const x0 = D.joints[D.members[mi].i].x;
    m.kp.forEach((x) => {
      const near = m.st.filter((s) => Math.abs(s[0] - x) < 1e-9).map((s) => s[k]);
      [...new Set(near.map((v) => Number(v.toPrecision(9))))].forEach((val, n) => marks.push({ x: x0 + x, val, n }));
    });
    if (k === 3) {
      m.zeroV.forEach((x) => { const s = m.st.find((r) => Math.abs(r[0] - x) < 1e-9); if (s) marks.push({ x: x0 + x, val: s[3], peak: true }); });
      m.infl.forEach((x) => { svg.add(circle(X(x0 + x), y0, 4, 'mx-infl')); P.block([X(x0 + x) - 6, y0 - 6, 12, 12]); const el = P.put([[X(x0 + x), y0 + 16, 'middle'], [X(x0 + x), y0 - 10, 'middle'], [X(x0 + x), y0 + 28, 'middle'], [X(x0 + x), y0 - 22, 'middle']], 'x = ' + fq(o, x0 + x, 'length_m'), 'mx-dtx th-small'); if (el) svg.add(el); });
    } else if (k === 2) m.zeroV.forEach((x) => { svg.add(circle(X(x0 + x), y0, 3.5, 'mx-infl')); P.block([X(x0 + x) - 6, y0 - 6, 12, 12]); const el = P.put([[X(x0 + x), y0 + 30, 'middle'], [X(x0 + x), y0 - 30, 'middle']], 'V = 0 at x = ' + fq(o, x0 + x, 'length_m'), 'mx-dtx th-small'); if (el) svg.add(el); });
  });
  const seenMk = new Set();
  marks.forEach((mk) => {
    if (Math.abs(mk.val) < 1e-9 * big && !mk.peak) return;
    const key = Math.round(X(mk.x)) + ',' + fq(o, mk.val, q);
    if (seenMk.has(key)) return; seenMk.add(key);
    const x = X(mk.x), y = Y(mk.val), up = mk.val >= 0;
    if (mk.peak) svg.add(circle(x, y, 3, 'mx-maxdot'));
    const el = P.put([[x + 4, up ? y - 5 : y + 13], [x - 4, up ? y - 5 : y + 13, 'end'], [x, up ? y - 18 : y + 26, 'middle']], fq(o, mk.val, q), 'mx-dtx', false);
    if (el) svg.add(el);
  });
  // areas of the shear diagram between key points, in parentheses
  if (k === 2 && opts.areas !== false && !opts.q) D.mem.forEach((m, mi) => {
    const x0 = D.joints[D.members[mi].i].x;
    for (let n = 0; n + 1 < m.kp.length; n++) {
      const a = m.kp[n], b = m.kp[n + 1];
      if (b - a < 1e-9) continue;
      const pts = m.st.filter((s) => s[0] >= a - 1e-12 && s[0] <= b + 1e-12);
      let area = 0; for (let r = 0; r + 1 < pts.length; r++) area += ((pts[r][2] + pts[r + 1][2]) / 2) * (pts[r + 1][0] - pts[r][0]);
      if (Math.abs(area) < 1e-9) continue;
      const mid = pts[Math.floor(pts.length / 2)];
      const el = P.put([[X(x0 + (a + b) / 2), area > 0 ? Y(mid[2] / 2) + 4 : Y(mid[2] / 2) + 4, 'middle']], '(' + fq(o, area, 'moment') + ')', 'mx-dtx th-area', false);
      if (el) svg.add(el);
    }
  });
  return svg;
}

// Qualitative deflected shape of a beam (EI constant), on the same x scale.
function beamShape(D, o, L) {
  const svg = canvas(L.W, 150, 'Qualitative deflected shape', o);
  svg.classList.add('mxc', 'thc');
  svg.add(text(10, 17, 'Qualitative deflected shape (EI constant, exaggerated, no scale)', 'start', 'mx-ttl'));
  const y0 = 75, xs = D.joints.map((j) => j.x), span = Math.max(...xs) - Math.min(...xs);
  svg.add(line(L.X(Math.min(...xs)), y0, L.X(Math.max(...xs)), y0, 'mx-axis'));
  const sc = 50 / (0.08 * span || 1);
  (D.curves || []).forEach((c) => { if (c) svg.add(pline(c.map(([x, y]) => [L.X(x), y0 - y * sc]), 'mx-defl')); });
  D.joints.forEach((j) => { if (j.support !== 'free') svg.add(circle(L.X(j.x), y0, 3, 'mx-jdot')); if (j.hinge) svg.add(circle(L.X(j.x), y0, 4, 'mx-hinge')); });
  return svg;
}

// Frame: one quantity drawn on the members. k: 1 N, 2 V, 3 M. side: 'compression' or 'tension' (moment).
function framePanel(D, o, k, title, side) {
  // one placer for the structure's letters and the diagram's values, so neither sits on the other
  const P = placer();
  const svg = structureSvg(D, o, { title, showLoads: false, layout: { bottom: 40 }, aria: title, memberClass: () => 'mx-mem th-thin', placer: P });
  const L = layout(D, o, { bottom: 40 });
  const all = D.mem.flatMap((m) => m.st.map((s) => Math.abs(s[k])));
  const big = Math.max(1e-12, ...all), sc = (0.12 * L.span * L.k) / big, flip = k === 3 && side === 'tension' ? -1 : 1;
  const q = k === 3 ? 'moment' : 'force', seen = new Set(), labels = [];
  D.mem.forEach((m, mi) => {
    const mm = D.members[mi], A = D.joints[mm.i], B = D.joints[mm.j], c = (B.x - A.x) / mm.L, s = (B.y - A.y) / mm.L;
    const nx = -s, ny = c;     // local +y in world
    const pts = m.st.map((r) => { const wx = A.x + c * r[0], wy = A.y + s * r[0], val = r[k] * flip; return [L.X(wx) + nx * val * sc, L.Y(wy) - ny * val * sc, val]; });
    const base = m.st.map((r) => [L.X(A.x + c * r[0]), L.Y(A.y + s * r[0])]);
    const fillP = base.concat(pts.slice().reverse().map((p) => [p[0], p[1]]));
    const mostly = m.st.reduce((acc, r) => acc + r[k], 0) >= 0;
    svg.add(poly(fillP, mostly ? 'mx-posf' : 'mx-negf'), pline(pts.map((p) => [p[0], p[1]]), k === 3 ? 'mx-bmd' : 'mx-sfd'));
    pts.forEach((p, n) => { if (n % 3 === 0) P.block([p[0] - 2, p[1] - 2, 4, 4]); });
    // end values (placed a little inside the member, away from the joint where other members meet) and extremes
    const ex = L.X(B.x) - L.X(A.x), ey = L.Y(B.y) - L.Y(A.y), el = Math.hypot(ex, ey) || 1, ux = ex / el, uy = ey / el;
    const lab = (r, inward) => {
      const key = Math.round(L.X(A.x + c * r[0])) + ',' + Math.round(L.Y(A.y + s * r[0])) + ',' + fq(o, r[k], q);
      if (seen.has(key) || Math.abs(r[k]) <= 1e-9 * big) return; seen.add(key);
      const p = [L.X(A.x + c * r[0]) + nx * r[k] * flip * sc, L.Y(A.y + s * r[0]) - ny * r[k] * flip * sc];
      const ix = ux * inward, iy = uy * inward, d = Math.min(26, 0.25 * el);
      labels.push([[[p[0] + ix * d + 5, p[1] + iy * d - 4], [p[0] + ix * d - 5, p[1] + iy * d - 4, 'end'], [p[0] + ix * d + 5, p[1] + iy * d + 12], [p[0] + ix * d - 5, p[1] + iy * d + 12, 'end'],
        [p[0] + ix * d * 2 + 5, p[1] + iy * d * 2 - 4], [p[0] + ix * d * 2 - 5, p[1] + iy * d * 2 + 12, 'end'], [p[0] + 5, p[1] - 4], [p[0] - 5, p[1] + 12, 'end']], fq(o, r[k], q)]);
    };
    lab(m.st[0], 1); lab(m.st[m.st.length - 1], -1);
    if (k === 3) m.zeroV.forEach((x) => { const r = m.st.find((t) => Math.abs(t[0] - x) < 1e-9); if (r) lab(r, 0); });
  });
  // labels after every diagram line is blocked
  labels.forEach(([cands, str]) => { const el = P.put(cands, str, 'mx-dtx', true); if (el) svg.add(el); });
  return svg;
}
function frameShape(D, o) {
  const svg = structureSvg(D, o, { title: 'Qualitative deflected shape (EI constant, exaggerated, no scale)', showLoads: false, layout: { bottom: 40 }, memberClass: () => 'mx-mem th-ghost' });
  const L = layout(D, o, { bottom: 40 });
  (D.curves || []).forEach((c) => { if (c) svg.add(pline(c.map(([x, y]) => [L.X(x), L.Y(y)]), 'mx-defl')); });
  return svg;
}

// The whole drawing of a shear-moment result: one SVG per panel, wrapped together.
export function drawShearMoment(result, o, state) {
  const D = result.diagram || {};
  const fbd = structureSvg(D, o, { title: (D.beam ? 'Free-body diagram' : 'Frame, loads and reactions') + ' (lengths to scale, arrows not)', reactions: D.solved ? D.reac : null, aria: 'Structure with its loads and reactions' });
  if (!D.solved || !D.mem) return fbd;
  const wrap = canvas(640, 10, 'Free-body, shear and moment diagrams', o);
  const parts = [fbd];
  if (D.beam) {
    const L = layout(D, o);
    parts.push(beamPanel(D, o, L, 2, 'Shear diagram (V)'), beamPanel(D, o, L, 3, 'Bending moment diagram (M, sagging +)'), beamShape(D, o, L));
    if (D.mem.some((m) => m.st.some((s) => Math.abs(s[1]) > 1e-9))) parts.push(beamPanel(D, o, L, 1, 'Axial force diagram (N, tension +)', { areas: false }));
  } else {
    parts.push(framePanel(D, o, 3, 'Bending moment diagram, drawn on the ' + (state && state.mside === 'tension' ? 'tension' : 'compression') + ' side', state && state.mside), framePanel(D, o, 2, 'Shear diagram (V)'), framePanel(D, o, 1, 'Axial force diagram (N, tension +)'));
    if (D.curves && D.curves.some(Boolean)) parts.push(frameShape(D, o));
  }
  // stack the panels into one SVG (nested svg elements keep each panel's own viewBox)
  let y = 0;
  const kids = [];
  parts.forEach((p) => {
    const vb = p.getAttribute('viewBox').split(' ').map(Number);
    p.setAttribute('x', '0'); p.setAttribute('y', String(y)); p.setAttribute('width', String(vb[2])); p.setAttribute('height', String(vb[3]));
    p.removeAttribute('class'); p.setAttribute('class', 'mxc thc');
    kids.push(p); y += vb[3];
  });
  wrap.setAttribute('viewBox', '0 0 640 ' + y);
  wrap.classList.add('mxc', 'thc');
  kids.forEach((k) => wrap.appendChild(k));
  return wrap;
}
export { g };
