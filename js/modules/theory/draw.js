// Structural Theory: the structure drawing shared by the group (hand-off THEORY 6.1). Built from the Matrix
// Analysis symbols (supports, arrows, couples, tags and their styles) with lettered joints. Pure SVG.
import { canvas, line, circle, text, g, pline, dimH } from '../../ui/drawing.js';
import { supportEl, arrowEl, momentEl, tagEl, tagW } from '../matrix/modelCanvas.js';
import { fmt } from '../../core/format.js';
import { unitLabel } from '../../core/units.js';

export const W = 640, H = 430;
const DEG = Math.PI / 180;

// Screen mapping of a structure (lengths in m; English shows feet). band: top and bottom room in px.
export function layout(D, o, opts = {}) {
  const lf = o && o.sys === 'US' ? 1 / 0.3048 : 1;
  const js = (D.joints || []).filter((j) => isFinite(j.x) && isFinite(j.y));
  let x0 = Math.min(...js.map((j) => j.x)), x1 = Math.max(...js.map((j) => j.x)), y0 = Math.min(...js.map((j) => j.y)), y1 = Math.max(...js.map((j) => j.y));
  if (!js.length) { x0 = 0; x1 = 10; y0 = 0; y1 = 5; }
  const span = Math.max(x1 - x0, y1 - y0, 1e-9);
  if (D.beam) { y0 = -0.16 * span; y1 = 0.16 * span; }
  if (x1 - x0 < 0.25 * span) { const c = (x0 + x1) / 2; x0 = c - 0.125 * span; x1 = c + 0.125 * span; }
  if (y1 - y0 < 0.25 * span) { const c = (y0 + y1) / 2; y0 = c - 0.125 * span; y1 = c + 0.125 * span; }
  const Wd = opts.W || W, Hd = opts.H || H, bx = opts.bx != null ? opts.bx : D.beam ? 70 : 110, by = opts.by != null ? opts.by : D.beam ? 58 : 66;
  const bw = Wd - 2 * bx, bh = Hd - by - (opts.bottom != null ? opts.bottom : 70);
  const k = Math.min(bw / (x1 - x0), bh / (y1 - y0));
  const ox = bx + (bw - (x1 - x0) * k) / 2, oy = by + (bh - (y1 - y0) * k) / 2;
  return { X: (x) => ox + (x - x0) * k, Y: (y) => oy + (y1 - y) * k, k, lf, span, ext: { x0, x1, y0, y1 }, W: Wd, H: Hd };
}

// Support symbol and screen rotation for a theory support type.
export function supportSym(D, j) {
  const t = j.support;
  if (!t || t === 'free') return null;
  if (t === 'pin') return ['pin', 0];
  if (t === 'rollerY') return ['roller', 0];
  if (t === 'rollerX') return ['roller', 90];
  if (t === 'inclined') return ['inclined', -(j.angle || 0)];
  if (t === 'guidedX') return ['guided', 0];
  if (t === 'guidedY') return ['guided', 90];
  if (t === 'fixed') {
    if (!D.beam) return ['fixed', 0];
    const xs = D.joints.map((q) => q.x), left = j.x <= Math.min(...xs) + 1e-12, right = j.x >= Math.max(...xs) - 1e-12;
    return ['fixed', left ? 90 : right ? -90 : 0];
  }
  return null;
}

// Label placement that avoids earlier labels (boxes in screen px).
export function placer() {
  const boxes = [];
  const hit = (b) => boxes.some((q) => b[0] < q[0] + q[2] && b[0] + b[2] > q[0] && b[1] < q[1] + q[3] && b[1] + b[3] > q[1]);
  return {
    boxes,
    block(b) { boxes.push(b); },
    // try the candidate positions in order; returns the text element or null
    put(cands, str, cls, force) {
      const w = str.length * 6.1 + 4;
      for (const [x, y, anchor] of cands) {
        const left = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x, b = [left, y - 10, w, 13];
        if (!hit(b)) { boxes.push(b); return text(x, y, str, anchor || 'start', cls); }
      }
      if (!force) return null;
      const [x, y, anchor] = cands[0], left = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x;
      boxes.push([left, y - 10, w, 13]);
      return text(x, y, str, anchor || 'start', cls);
    }
  };
}

const fF = (x, o) => (o && o.fq ? o.fq(x, 'force') : fmt(x) + ' kN');
const fM = (x, o) => (o && o.fq ? o.fq(x, 'moment') : fmt(x) + ' kN·m');
const fW = (x, o) => (o && o.fq ? o.fq(x, 'lineload') : fmt(x) + ' kN/m');
export { fF, fM, fW };

// The structure: members, hinges, supports, joint letters, joint loads, member loads, reactions and an optional
// mechanism (dashed). opts: { title, memberClass(m, k), memberLabel(m, k), reactions, showLoads, mechanism,
// extra(svg, ctx) }.
export function structureSvg(D, o, opts = {}) {
  const svg = canvas(W, H, opts.aria || 'Structure with its supports and loads', o);
  svg.classList.add('mxc', 'thc');
  const L = layout(D, o, opts.layout), { X, Y } = L;
  const P = placer();
  const J = D.joints || [], M = D.members || [];
  if (opts.title) { svg.add(text(10, 17, opts.title, 'start', 'mx-ttl')); P.block([6, 6, opts.title.length * 5.9 + 8, 15]); }
  if (!J.length) return svg;
  const lu = ' ' + unitLabel('length_m', o.sys);
  // dimensions
  if (o.show && o.show.dim !== false && J.length > 1) {
    const xs = [...new Set(J.map((j) => j.x))].sort((a, b) => a - b), yD = H - 24;
    if (D.beam) for (let k = 0; k + 1 < xs.length; k++) { const a = xs[k], b = xs[k + 1]; if (b - a > 1e-9) svg.add(dimH(X(a), X(b), yD, fmt((b - a) * L.lf) + lu)); }
    else {
      const x0 = xs[0], x1 = xs[xs.length - 1];
      if (x1 > x0) svg.add(dimH(X(x0), X(x1), yD, fmt((x1 - x0) * L.lf) + lu));
      const ys = J.map((j) => j.y), y0 = Math.min(...ys), y1 = Math.max(...ys);
      if (y1 > y0) {
        const xd = 26, a = Y(y1), b = Y(y0);
        svg.add(g('dimg', line(xd, a, xd, b, 'dim'), line(xd - 4, a, xd + 4, a, 'dim'), line(xd - 4, b, xd + 4, b, 'dim')));
        const t = text(xd - 6, (a + b) / 2, fmt((y1 - y0) * L.lf) + lu, 'middle'); t.setAttribute('transform', 'rotate(-90 ' + (xd - 6) + ' ' + (a + b) / 2 + ')'); svg.add(t);
      }
    }
    P.block([0, yD - 12, W, 26]);
  }
  J.forEach((j) => { P.block([X(j.x) - 9, Y(j.y) - 9, 18, 18]); if (j.support !== 'free') P.block([X(j.x) - 18, Y(j.y), 36, 24]); });
  // members
  const mg = [];
  M.forEach((m, k) => {
    const a = J[m.i], b = J[m.j];
    const cls = (opts.memberClass && opts.memberClass(m, k)) || ('mx-mem' + (D.beam ? ' mx-thick' : m.type === 'truss' && !D.truss ? ' th-bar' : ''));
    mg.push(line(X(a.x), Y(a.y), X(b.x), Y(b.y), cls));
    const n = Math.max(1, Math.round(Math.hypot(X(b.x) - X(a.x), Y(b.y) - Y(a.y)) / 14));
    for (let q = 1; q < n; q++) { const px = X(a.x) + ((X(b.x) - X(a.x)) * q) / n, py = Y(a.y) + ((Y(b.y) - Y(a.y)) * q) / n; P.block([px - 3, py - 3, 6, 6]); }
  });
  svg.add(g('mx-members', mg));
  // mechanism of an unstable structure: joints moved along the null vector, members dashed
  if (opts.mechanism) {
    const s = 0.12 * L.span, mx = (j, n) => [j.x + s * opts.mechanism[3 * n], j.y + s * opts.mechanism[3 * n + 1]];
    const dg = [];
    M.forEach((m) => { const a = mx(J[m.i], m.i), b = mx(J[m.j], m.j); dg.push(line(X(a[0]), Y(a[1]), X(b[0]), Y(b[1]), 'th-mech')); });
    svg.add(g('th-mechg', dg));
  }
  // hinges: internal hinges at joints, and member-end releases away from a hinged joint
  J.forEach((j) => { if (j.hinge) svg.add(circle(X(j.x), Y(j.y), 5.5, 'mx-hinge')); });
  M.forEach((m) => {
    if (m.type === 'truss') return;
    const a = J[m.i], b = J[m.j], dx = X(b.x) - X(a.x), dy = Y(b.y) - Y(a.y), Ln = Math.hypot(dx, dy) || 1;
    if (m.ri && !a.hinge) svg.add(circle(X(a.x) + (dx / Ln) * 11, Y(a.y) + (dy / Ln) * 11, 5, 'mx-hinge'));
    if (m.rj && !b.hinge) svg.add(circle(X(b.x) - (dx / Ln) * 11, Y(b.y) - (dy / Ln) * 11, 5, 'mx-hinge'));
  });
  // supports
  J.forEach((j) => { const sp = supportSym(D, j); if (sp) svg.add(supportEl(sp[0], X(j.x), Y(j.y), sp[1], { title: 'Joint ' + j.id })); });
  // loads
  if (opts.showLoads !== false && (!o.show || o.show.loads !== false)) {
    (D.loadDraw || []).forEach((ld) => drawLoad(svg, ld, D, X, Y, L, P, o));
    J.forEach((j) => {
      const x = X(j.x), y = Y(j.y);
      if (j.FX) { const d = Math.sign(j.FX); svg.add(arrowEl(x - d * 44, y, x - d * 8, y, 'mx-pt')); P.block([Math.min(x, x - d * 44), y - 4, 44, 8]); const el = P.put([[x - d * 46, y - 6, d > 0 ? 'end' : 'start']], fF(Math.abs(j.FX), o), 'mx-ptx', true); svg.add(el); }
      if (j.FY) { const d = Math.sign(j.FY); svg.add(arrowEl(x, y + d * 44, x, y + d * 8, 'mx-pt')); P.block([x - 4, Math.min(y, y + d * 44), 8, 44]); const el = P.put([[x + 6, y + d * 40 + (d > 0 ? 8 : 0)], [x - 6, y + d * 40 + (d > 0 ? 8 : 0), 'end']], fF(Math.abs(j.FY), o), 'mx-ptx', true); svg.add(el); }
      if (j.M) { svg.add(momentEl(x, y, 17, j.M > 0, 'mx-mo')); const el = P.put([[x + 18, y - 18], [x - 18, y - 18, 'end']], fM(Math.abs(j.M), o), 'mx-motx', true); svg.add(el); }
    });
  }
  // reactions (true sense, values without sign)
  if (opts.reactions && (!o.show || o.show.reactions !== false)) drawReactions(svg, D, opts.reactions, X, Y, P, o);
  if (opts.extra) opts.extra(svg, { X, Y, L, P, J, M });
  // member labels
  if (opts.memberLabel) M.forEach((m, k) => {
    const str = opts.memberLabel(m, k); if (!str) return;
    const a = J[m.i], b = J[m.j], dx = X(b.x) - X(a.x), dy = Y(b.y) - Y(a.y), Ln = Math.hypot(dx, dy) || 1, nx = -dy / Ln, ny = dx / Ln;
    const cands = [];
    [0.5, 0.36, 0.64, 0.25, 0.75].forEach((t) => [1, -1].forEach((sd) => cands.push([X(a.x) + dx * t + nx * 13 * sd, Y(a.y) + dy * t + ny * 13 * sd + 4, 'middle'])));
    const el = P.put(cands, str, 'mx-mlab th-mlab', true); if (el) svg.add(el);
  });
  // joint letters
  J.forEach((j) => {
    const x = X(j.x), y = Y(j.y);
    if (D.beam) { svg.add(circle(x, y, 3.2, 'mx-jdot')); const t = tagEl(x, y + (j.support === 'free' ? -16 : -16), j.id, 'mx-ntag'); svg.add(t); P.block([x - tagW(j.id) / 2, y - 24, tagW(j.id), 16]); }
    else { svg.add(circle(x, y, 3.2, 'mx-jdot')); const el = P.put([[x - 9, y - 9, 'end'], [x + 9, y - 9], [x - 9, y + 16, 'end'], [x + 9, y + 16]], j.id, 'th-jl', true); svg.add(el); }
  });
  return svg;
}

// One member load in D.loadDraw: { kind: 'point' | 'couple' | 'dist', at (screen-independent world points), ... }.
function drawLoad(svg, ld, D, X, Y, L, P, o) {
  if (ld.kind === 'point') {
    const [x, y] = [X(ld.x), Y(ld.y)], a = ld.angle * DEG, dx = Math.cos(a), dy = -Math.sin(a);
    svg.add(arrowEl(x - dx * 44, y - dy * 44, x - dx * 4, y - dy * 4, 'mx-pt'));
    P.block([Math.min(x, x - dx * 44) - 3, Math.min(y, y - dy * 44) - 3, Math.abs(dx * 44) + 6, Math.abs(dy * 44) + 6]);
    const el = P.put([[x - dx * 48 + 4, y - dy * 48 - 4], [x - dx * 48 - 4, y - dy * 48 - 4, 'end'], [x + 6, y - 50]], fF(Math.abs(ld.P), o), 'mx-ptx', true); svg.add(el);
  } else if (ld.kind === 'couple') {
    const x = X(ld.x), y = Y(ld.y);
    svg.add(momentEl(x, y, 16, ld.C > 0, 'mx-mo'));
    const el = P.put([[x + 18, y - 18], [x - 18, y - 18, 'end']], fM(Math.abs(ld.C), o), 'mx-motx', true); svg.add(el);
  } else if (ld.kind === 'dist') {
    // a band of arrows along the loaded part, arrow length in proportion to w; heads on the member
    const a = ld.angle * DEG, dx = Math.cos(a), dy = -Math.sin(a), wmax = Math.max(Math.abs(ld.w1), Math.abs(ld.w2), 1e-12);
    const p1 = [X(ld.x1), Y(ld.y1)], p2 = [X(ld.x2), Y(ld.y2)], len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), n = Math.max(2, Math.min(14, Math.round(len / 22)));
    const tails = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n, px = p1[0] + (p2[0] - p1[0]) * t, py = p1[1] + (p2[1] - p1[1]) * t, w = ld.w1 + (ld.w2 - ld.w1) * t, l = 10 + 26 * Math.abs(w) / wmax, s = Math.sign(w) || 1;
      const tx = px - s * dx * l, ty = py - s * dy * l;
      tails.push([tx, ty]);
      if (Math.abs(w) > 1e-12) svg.add(arrowEl(tx, ty, px - s * dx * 2, py - s * dy * 2, 'mx-ds', 5));
    }
    svg.add(pline(tails, 'mx-dsl'));
    tails.forEach(([x, y]) => P.block([x - 3, y - 3, 6, 6]));
    const str = Math.abs(ld.w1 - ld.w2) < 1e-12 ? fW(Math.abs(ld.w1), o) : fW(Math.abs(ld.w1), o) + ' to ' + fW(Math.abs(ld.w2), o);
    const mid = tails[Math.floor(tails.length / 2)];
    const el = P.put([[mid[0], mid[1] - 6, 'middle'], [mid[0], mid[1] + 14, 'middle'], [tails[0][0], tails[0][1] - 6]], str, 'mx-dstx', true); svg.add(el);
  }
}

// Reactions: { <joint id>: { Rx, Ry, M, R } } drawn at the supports in their true sense.
export function drawReactions(svg, D, reac, X, Y, P, o) {
  D.joints.forEach((j) => {
    const r = reac[j.id]; if (!r) return;
    const x = X(j.x), y = Y(j.y), lab = (str, cands) => { const el = P.put(cands, str, 'mx-rxtx th-rx', true); if (el) svg.add(el); };
    if (j.support === 'inclined' && r.R != null) {
      const a = (j.angle || 0) * DEG, nx = -Math.sin(a), ny = Math.cos(a), s = Math.sign(r.R) || 1, ex = nx * s, ey = -ny * s;
      svg.add(arrowEl(x - ex * 58, y - ey * 58, x - ex * 26, y - ey * 26, 'mx-rx'));
      lab(j.id + ': R = ' + fF(Math.abs(r.R), o), [[x - ex * 62, y - ey * 62 + 4, 'middle'], [x - ex * 62 + 6, y - ey * 62 + 16]]);
      return;
    }
    if (r.Rx != null && Math.abs(r.Rx) > 1e-9) {
      const d = Math.sign(r.Rx), yy = y + 30;
      svg.add(arrowEl(x - d * 44, yy, x - d * 6, yy, 'mx-rx'));
      lab(fF(Math.abs(r.Rx), o), [[x - d * 48, yy + 4, d > 0 ? 'end' : 'start'], [x - d * 22, yy + 16, 'middle']]);
    }
    if (r.Ry != null && Math.abs(r.Ry) > 1e-9) {
      const d = Math.sign(r.Ry), y0 = y + 26 + (d > 0 ? 40 : 0);
      svg.add(arrowEl(x, d > 0 ? y0 : y + 26, x, d > 0 ? y + 28 : y0 + 40, 'mx-rx'));
      lab(fF(Math.abs(r.Ry), o), [[x + 6, y + 60], [x - 6, y + 60, 'end'], [x + 6, y + 74]]);
    }
    if (r.M != null && Math.abs(r.M) > 1e-9) {
      svg.add(momentEl(x, y, 24, r.M > 0, 'mx-rx'));
      lab(fM(Math.abs(r.M), o), [[x - 26, y - 22, 'end'], [x + 26, y - 22], [x - 26, y + 34, 'end']]);
    }
  });
}

// Member loads of the input as world-space drawing items (beam mode uses global x on y = 0).
export function loadDrawItems(md) {
  const out = [];
  const pt = (m, a) => { const A = md.joints[m.i]; return [A.x + m.c * a, A.y + m.s * a]; };
  (md.loads || []).forEach((ld, k) => {
    const n = (v, d = 0) => (v === '' || v == null || !isFinite(Number(v)) ? d : Number(v));
    let ang = n(ld.angle, -90);
    if (md.beam && (ld.member == null || ld.member === '')) {
      if (ld.type === 'point') out.push({ kind: 'point', x: n(ld.x), y: 0, P: n(ld.P), angle: n(ld.P) < 0 ? ang + 180 : ang, src: k });
      else if (ld.type === 'couple') out.push({ kind: 'couple', x: n(ld.x), y: 0, C: n(ld.C), src: k });
      else if (ld.type === 'dist') out.push({ kind: 'dist', x1: n(ld.x1), y1: 0, x2: n(ld.x2), y2: 0, w1: n(ld.w1), w2: ld.w2 === '' || ld.w2 == null ? n(ld.w1) : n(ld.w2), angle: ang, src: k });
      return;
    }
    const m = md.members[md.mid.get(String(ld.member))];
    if (!m) return;
    if (ld.dir === 'local') ang += Math.atan2(m.s, m.c) / DEG;
    if (ld.type === 'point') { const [x, y] = pt(m, n(ld.a)); out.push({ kind: 'point', x, y, P: n(ld.P), angle: n(ld.P) < 0 ? ang + 180 : ang, src: k }); }
    else if (ld.type === 'couple') { const [x, y] = pt(m, n(ld.a)); out.push({ kind: 'couple', x, y, C: n(ld.C), src: k }); }
    else if (ld.type === 'dist') {
      const a = n(ld.a), b = ld.b === '' || ld.b == null ? m.L : n(ld.b), [x1, y1] = pt(m, Math.max(0, a)), [x2, y2] = pt(m, Math.min(m.L, b));
      out.push({ kind: 'dist', x1, y1, x2, y2, w1: n(ld.w1), w2: ld.w2 === '' || ld.w2 == null ? n(ld.w1) : n(ld.w2), angle: ang, src: k });
    }
  });
  return out;
}
