// Staggered hole layout: unfold the section into an equivalent flat plate and search every failure
// path for the least net area (Sec. 504.3.2). Pure calculation. Units: mm, mm².
//
// Sections (layShape) and where each hole's gauge position y is measured from:
//   plate    y = position across the equivalent (unfolded) plate, from one edge; each hole is in a
//            part with its own thickness (flange tf, web tw or plate t).
//   angle    legA / legB: y from the heel (the back of the other leg). The developed gauge between
//            holes in opposite legs is gA + gB − t (Sec. 504.3.2).
//   channel  top / bottom flange: y from the back of the web; web: y from the back (outer face) of the
//            top flange. Across a corner the gauge is g1 + g2 − (tf + tw)/2, measured along the mid-
//            thickness lines; with tf = tw this is the angle rule g1 + g2 − t.
//   ishape   flange: y from the web centre line (the holes on the other side of the web are taken as the
//            mirror image); web: y from the top of the section. The section is solved as one half
//            (half the web thickness) and doubled, so the path is taken symmetric about the web.

export const PARTS = {
  plate: [{ value: 'flange', label: 'Flange (tf)' }, { value: 'web', label: 'Web (tw)' }, { value: 'plate', label: 'Plate (t)' }],
  angle: [{ value: 'legA', label: 'Leg A' }, { value: 'legB', label: 'Leg B' }],
  channel: [{ value: 'ftop', label: 'Top flange' }, { value: 'web', label: 'Web' }, { value: 'fbot', label: 'Bottom flange' }],
  ishape: [{ value: 'ftop', label: 'Top flange' }, { value: 'web', label: 'Web' }, { value: 'fbot', label: 'Bottom flange' }]
};
export const SHAPE_LABEL = { plate: 'equivalent plate (gauges typed)', angle: 'angle', channel: 'channel', ishape: 'I-shape (W, S, M, HP)' };

const LIMIT = 200000;   // paths listed one by one; above this only the least is found (by dynamic programming)
const EPS = 1e-6;

// Thickness of the element a part belongs to.
function thick(part, g) {
  if (part === 'web') return g.tw;
  if (part === 'flange' || part === 'ftop' || part === 'fbot') return g.tf;
  return g.t;
}
// Developed coordinate of a hole (see the table above). null when the part does not belong to the shape.
function developed(h, shape, g) {
  const y = h.y;
  if (shape === 'plate') return y;
  if (shape === 'angle') return h.part === 'legA' ? -(y - g.t / 2) : h.part === 'legB' ? y - g.t / 2 : null;
  const half = shape === 'ishape';
  if (h.part === 'ftop') return half ? -y : -(y - g.tw / 2);
  if (h.part === 'web') return y - g.tf / 2;
  if (h.part === 'fbot') return g.d - g.tf + (half ? y : y - g.tw / 2);
  return null;
}

// Prepare the holes: developed coordinate, thickness deducted (half web for I-shapes) and gauge lines.
// Returns { holes, lines, errors, warnings, mult }.
export function unfold(input) {
  const shape = PARTS[input.layShape] ? input.layShape : 'plate';
  const g = { t: input.t, tf: input.tf, tw: input.tw, d: input.dsec, bf: input.bf };
  const errors = [], warnings = [];
  const raw = Array.isArray(input.holes) ? input.holes : [];
  if (raw.length < 1) errors.push('Add at least one hole to the layout.');
  const allowed = PARTS[shape].map((p) => p.value);
  const holes = [];
  raw.forEach((r, i) => {
    const id = String(r.id == null || r.id === '' ? i + 1 : r.id), part = allowed.includes(r.part) ? r.part : allowed[0];
    if (!(typeof r.y === 'number' && isFinite(r.y)) || !(typeof r.x === 'number' && isFinite(r.x))) { errors.push('Hole ' + id + ' needs a gauge position y and a pitch position x.'); return; }
    const t = thick(part, g);
    if (!(t > 0)) { errors.push('Hole ' + id + ' is in the ' + label(shape, part) + ': give its thickness (' + (part === 'web' ? 'tw' : part === 'plate' || part.startsWith('leg') ? 't' : 'tf') + ').'); return; }
    const uu = developed({ part, y: r.y }, shape, g);
    if (uu == null || !isFinite(uu)) { errors.push('Hole ' + id + ': give the section depth d.'); return; }
    // position checks (advisory)
    if (shape === 'channel' || shape === 'ishape') {
      const flange = part !== 'web';
      if (flange && g.bf > 0 && r.y >= (shape === 'ishape' ? g.bf / 2 : g.bf)) warnings.push('Hole ' + id + ' lies beyond the flange tip. Check its gauge.');
      if (flange && r.y <= (shape === 'ishape' ? g.tw / 2 : g.tw)) warnings.push('Hole ' + id + ' lies inside the web thickness. Check its gauge.');
      if (!flange && (r.y <= g.tf || r.y >= g.d - g.tf)) warnings.push('Hole ' + id + ' lies inside a flange thickness. Check its gauge in the web.');
    }
    if (shape === 'angle' && r.y <= g.t) warnings.push('Hole ' + id + ' lies inside the other leg. Check its gauge.');
    holes.push({ id, part, y: r.y, x: r.x, u: uu, t, tDed: shape === 'ishape' && part === 'web' ? t / 2 : t });
  });
  const ids = holes.map((h) => h.id);
  if (new Set(ids).size !== ids.length) warnings.push('Two holes share a label. Give each hole its own letter so the paths read clearly.');
  holes.sort((a, b) => a.u - b.u || a.x - b.x);
  const lines = [];
  holes.forEach((h) => { const L = lines.find((l) => Math.abs(l.u - h.u) < EPS); if (L) L.holes.push(h); else lines.push({ u: h.u, part: h.part, t: h.t, holes: [h] }); });
  lines.forEach((l, i) => { l.index = i; l.holes.forEach((h) => { h.line = i; }); });
  lines.forEach((l) => { if (l.holes.some((h) => h.part !== l.part)) errors.push('Holes of different parts lie on the same gauge line (' + l.holes.map((h) => h.id).join(', ') + '). Check their positions.'); });
  for (let i = 0; i < lines.length; i++) for (let j = 0; j < lines[i].holes.length; j++) for (let k = j + 1; k < lines[i].holes.length; k++)
    if (Math.abs(lines[i].holes[j].x - lines[i].holes[k].x) < EPS) errors.push('Holes ' + lines[i].holes[j].id + ' and ' + lines[i].holes[k].id + ' are at the same place.');
  return { shape, g, holes, lines, errors, warnings, mult: shape === 'ishape' ? 2 : 1 };
}

// Elements a straight segment from hole a to hole b passes through (for the thickness of s²t/4g).
function spanned(a, b, shape, g) {
  if (shape === 'plate' || shape === 'angle') return [a.t, b.t];
  const order = { ftop: 0, web: 1, fbot: 2 }, lo = Math.min(order[a.part], order[b.part]), hi = Math.max(order[a.part], order[b.part]);
  const out = [];
  for (let k = lo; k <= hi; k++) out.push(k === 1 ? g.tw : g.tf);
  return out;
}
// Thickness used in s²t/4g between two consecutive holes of a path.
export function termThickness(a, b, shape, g, rule) {
  // within the web of an I-shape the half section carries tw/2
  if (shape === 'ishape' && a.part === 'web' && b.part === 'web') return g.tw / 2;
  const ts = spanned(a, b, shape, g);
  if (ts.every((x) => Math.abs(x - ts[0]) < EPS)) return ts[0];
  return rule === 'mean' ? (a.t + b.t) / 2 : Math.min(...ts);
}

// Search the paths. hw = hole width for net area. Ag = gross area of the whole section.
// Returns { paths (best first, up to `keep`), count, complete, best }.
export function searchPaths(U, Ag, hw, rule, keep = 12) {
  const { holes, shape, g, mult } = U;
  const n = holes.length, AgPart = Ag / mult;
  const ded = holes.map((h) => hw * h.tDed);
  const term = (i, j) => {
    const a = holes[i], b = holes[j], s = Math.abs(b.x - a.x), gg = b.u - a.u, t = termThickness(a, b, shape, g, rule);
    return { s, g: gg, t, add: s > EPS ? s * s * t / (4 * gg) : 0 };
  };
  // next[i]: holes on a later gauge line
  const next = holes.map((h, i) => holes.map((x, j) => j).filter((j) => holes[j].line > h.line));
  const build = (seq) => {
    const segs = [];
    for (let k = 1; k < seq.length; k++) segs.push(Object.assign({ from: holes[seq[k - 1]].id, to: holes[seq[k]].id }, term(seq[k - 1], seq[k])));
    const deduct = seq.reduce((a, i) => a + ded[i], 0), add = segs.reduce((a, x) => a + x.add, 0);
    return { ids: seq.map((i) => holes[i].id), holes: seq.map((i) => holes[i]), segs, deduct: deduct * mult, add: add * mult, An: mult * (AgPart - deduct + add) };
  };
  // dynamic programming: least (deduction − addition) ending at each hole
  const best = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    let b = { val: -ded[i], seq: [i] };
    for (let p = 0; p < i; p++) if (holes[p].line < holes[i].line && best[p]) {
      const c = best[p].val - ded[i] + term(p, i).add;
      if (c < b.val - 1e-9) b = { val: c, seq: best[p].seq.concat(i) };
    }
    best[i] = b;
  }
  const bestEnd = best.reduce((a, b) => (b && (!a || b.val < a.val) ? b : a), null);
  // enumerate for the list (stop at LIMIT)
  let count = 0, complete = true;
  const top = [];
  const consider = (seq, val) => {
    count++;
    if (top.length < keep || val < top[top.length - 1].val) {
      top.push({ val, seq: seq.slice() });
      top.sort((a, b) => a.val - b.val || a.seq.length - b.seq.length);
      if (top.length > keep) top.pop();
    }
  };
  const dfs = (seq, val) => {
    if (!complete) return;
    consider(seq, val);
    if (count >= LIMIT) { complete = false; return; }
    const last = seq[seq.length - 1];
    for (const j of next[last]) { seq.push(j); dfs(seq, val - ded[j] + term(last, j).add); seq.pop(); if (!complete) return; }
  };
  for (let i = 0; i < n && complete; i++) dfs([i], -ded[i]);
  const paths = top.map((x) => build(x.seq));
  const crit = bestEnd ? build(bestEnd.seq) : null;
  if (crit && (!paths.length || crit.An < paths[0].An - 1e-9)) paths.unshift(crit);
  return { paths, count, complete, best: crit };
}

export function label(shape, part) { const o = (PARTS[shape] || []).find((p) => p.value === part); return o ? o.label.replace(/ \(.*\)$/, '').toLowerCase() : part; }
