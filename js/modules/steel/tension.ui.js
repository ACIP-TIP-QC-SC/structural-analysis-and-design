// Tension members: module definition and live drawing.
import { solve } from './tension.calc.js';
import presets from '../../../presets/steel-tension.js';
import { num, sel, gradeFields, prop, MEMBER_TASKS, isDesign, searchFields, DESIGN_HELP, TENSION_TYPES } from './fields.js';
import { canvas, fit, rect, line, text, cap, dimH, dimV, circle, arrow, pline } from '../../ui/drawing.js';
import { PARTS } from './netPath.js';

const rmin = (shape, val) => { const list = ['rx', 'ry', 'rz'].map((k) => val(shape, k)).filter((x) => typeof x === 'number'); return list.length ? Math.min(...list) : null; };

const HOLE_LABEL = {
  plate: 'Holes: gauge y across the equivalent plate, pitch x along the member',
  channel: 'Holes: flange y from the back of the web, web y from the back of the top flange; pitch x along the member',
  angle: 'Holes: y from the heel (back of the other leg); pitch x along the member',
  ishape: 'Holes: flange y from the web centre line (mirror holes on the other side are included), web y from the top; pitch x along the member'
};
const Y_TITLE = { plate: 'Distance across the equivalent plate from one edge', channel: 'Flange: from the back of the web. Web: from the back of the top flange', angle: 'From the back of the other leg (the heel)', ishape: 'Flange: from the web centre line. Web: from the top of the section' };
// Default layout: the staggered channel of the class example unfolded into an equivalent plate. The flange-to-web
// gauge is 60 + 100 − 12.6/2 − 8.4/2 = 149.5; web gauges 80, 80; pitches 20, 30, 40, 10.
const HOLES_DEFAULT = [['A', 'flange', 0, 0], ['B', 'flange', 0, 100], ['C', 'web', 149.5, 20], ['D', 'web', 149.5, 90], ['E', 'web', 229.5, 50], ['F', 'web', 309.5, 20], ['G', 'web', 309.5, 90], ['H', 'flange', 459, 0], ['I', 'flange', 459, 100]]
  .map(([id, part, y, x]) => ({ id, part, y, x }));
const nextId = (rows) => { const used = new Set(rows.map((r) => String(r.id))); for (let i = 0; i < 26 * 27; i++) { const id = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)); if (!used.has(id)) return id; } return String(rows.length + 1); };

function fields(mode, method, val, ed) {
  const bolts = ed.steel.bolts.map((b) => ({ value: b, label: 'M' + b }));
  const P = num('P', 'required tensile strength (' + (method || 'LRFD') + ')', method === 'ASD' ? 'Pa' : 'Pu', 'force', 'Loads', mode === 'block' ? 600 : 1500);
  if (mode === 'block') {
    const f = gradeFields(ed, val, 'Material', 'A36', true);
    f.push(sel('bsFrom', 'Areas', 'Connection', 'pattern', [{ value: 'pattern', label: 'From a rectangular bolt pattern' }, { value: 'typed', label: 'Typed Agv, Anv and Ant' }], { wide: true }));
    if (val.bsFrom === 'typed') f.push(num('Agv', 'gross area in shear', 'Agv', 'area', 'Connection', 4560), num('Anv', 'net area in shear', 'Anv', 'area', 'Connection', 3120), num('Ant', 'net area in tension', 'Ant', 'area', 'Connection', 612));
    else f.push(num('lines', 'lines of bolts along the load', '', 'count', 'Connection', 2, { min: 2 }), num('nPerLine', 'bolts per line', 'n', 'count', 'Connection', 3, { min: 1 }),
      num('pitch', 'pitch', 's', 'length_mm', 'Connection', 75), num('end', 'end distance', 'Le', 'length_mm', 'Connection', 40), num('gauge', 'gauge between lines', 'g', 'length_mm', 'Connection', 75),
      num('t', 'thickness', 't', 'length_mm', 'Connection', 12), sel('bolt', 'Bolt size', 'Connection', 20, bolts));
    f.push(sel('Ubs', 'Tension stress factor Ubs', 'Connection', 1.0, ed.steel.blockShear.ubs, { wide: true }), P);
    return f;
  }
  const design = isDesign(val);
  const f = design ? searchFields(TENSION_TYPES, 'Section', 'W') : [{ type: 'shape', key: 'shape', label: 'Section', step: 'Section', default: 'W250x67', types: TENSION_TYPES, props: [
    prop('Ag', 'A', 'gross area', 'Ag', 'area', 8581), prop('dsec', 'd', 'depth (for Case 7)', 'd', 'length_mm', 257, { optional: true }),
    prop('bf', 'bf', 'flange width (for Case 7)', 'bf', 'length_mm', 204, { optional: true }),
    ...(val.conn !== 'welded' && val.holeLayout === 'layout' ? [prop('tf', 'tf', 'flange thickness (hole layout)', 'tf', 'length_mm', 15.7, { optional: true }), prop('tw', 'tw', 'web thickness (hole layout)', 'tw', 'length_mm', 8.9, { optional: true })] : []),
    prop('rmin', null, 'least radius of gyration', 'r', 'length_mm', 51.1, { optional: true, from: rmin })] }];
  f.push(...gradeFields(ed, val, 'Material', 'A36', true));
  f.push(sel('conn', 'Connection type', 'Connection', 'bolted', [{ value: 'bolted', label: 'Bolted' }, { value: 'welded', label: 'Welded' }]));
  if (val.conn !== 'welded') {
    const layout = !design && val.holeLayout === 'layout';
    if (!design) f.push(sel('holeLayout', 'Holes', 'Connection', 'simple', [{ value: 'simple', label: 'Number of holes, one stagger chain' }, { value: 'layout', label: 'Staggered hole layout (checks every path)' }], { wide: true }));
    f.push(sel('holeFrom', 'Hole size', 'Connection', 'bolt', [{ value: 'bolt', label: 'From the bolt size (standard hole)' }, { value: 'typed', label: 'Typed hole diameter' }]));
    if (val.holeFrom === 'typed') f.push(num('dHole', 'nominal hole diameter', 'dh', 'length_mm', 'Connection', 22),
      sel('holeW', 'Hole width for net area', 'Connection', 'plus2', [{ value: 'plus2', label: 'Nominal hole + 2 mm (Sec. 504.3.2)' }, { value: 'asis', label: 'Typed diameter used as the width' }], { wide: true }));
    else f.push(sel('bolt', 'Bolt size (standard holes)', 'Connection', 20, bolts));
    if (layout) {
      const shape = PARTS[val.layShape] ? val.layShape : 'plate';
      f.push(sel('layShape', 'Section to unfold', 'Connection', 'plate', [{ value: 'plate', label: 'Equivalent plate (gauges typed)' }, { value: 'channel', label: 'Channel' }, { value: 'angle', label: 'Angle' }, { value: 'ishape', label: 'I-shape (W, S, M, HP)' }], { wide: true }));
      if (shape === 'plate' || shape === 'angle') f.push(num('t', shape === 'angle' ? 'angle leg thickness' : 'plate thickness (parts marked Plate)', 't', 'length_mm', 'Connection', shape === 'angle' ? 12.7 : 12, { optional: shape === 'plate' }));
      f.push({ key: 'holes', type: 'list', label: HOLE_LABEL[shape], step: 'Connection', minRows: 1, maxRows: 60, lenient: true, paste: true, indexLabel: '#',
        columns: [{ key: 'id', label: 'Hole', type: 'text', title: 'A letter, as in the problem' }, { key: 'part', label: 'Part', type: 'select', options: PARTS[shape] },
          { key: 'y', label: 'Gauge y', quantity: 'length_mm', title: Y_TITLE[shape] }, { key: 'x', label: 'Pitch x', quantity: 'length_mm', title: 'Position along the member, from any reference line' }],
        default: HOLES_DEFAULT,
        newRow: (rows) => { const last = rows[rows.length - 1] || {}; return { id: nextId(rows), part: last.part || PARTS[shape][0].value, y: last.y != null ? last.y : 0, x: last.x != null ? last.x : 0 }; } });
      f.push(sel('tStag', 's² t / (4g) between parts of different thickness', 'Connection', 'mean', [{ value: 'mean', label: 'Average of the two parts, (tf + tw)/2' }, { value: 'thin', label: 'Thinner part crossed (conservative)' }], { wide: true }));
      if (shape === 'plate') f.push({ key: 'splicePl', type: 'check', label: 'Splice or gusset plate: An ≤ ' + ed.steel.splicePlateMax + ' Ag (Sec. 510.4.1)', step: 'Connection', default: false });
    } else f.push(num('nHoles', 'holes in the critical section', '', 'count', 'Connection', 4, { min: 0 }),
      ...(design ? [] : [num('t', 'thickness of the element with the holes', 't', 'length_mm', 'Connection', 15.7)]), num('nGauge', 'staggered gauge spaces (0 = no stagger)', '', 'count', 'Connection', 0, { min: 0 }),
      num('sStag', 'stagger pitch', 's', 'length_mm', 'Connection', 75), num('gStag', 'stagger gauge', 'g', 'length_mm', 'Connection', 75));
  }
  f.push(sel('Ucase', 'Shear lag factor U (' + ed.clauses['steel.tension.shearLag'].nscp + ')', 'Connection', 'case7f', ed.steel.shearLag, { wide: true }));
  if (val.Ucase === 'typed') f.push(num('Utyped', 'shear lag factor', 'U', 'ratio', 'Connection', 0.85, { min: 0.1, max: 1 }));
  if (val.Ucase === 'case2') f.push(num('xbar', 'connection eccentricity' + (design ? ' (channels, angles and tees: from the table)' : ''), 'x̄', 'length_mm', 'Connection', 25), num('Lconn', 'length of connection', 'ℓ', 'length_mm', 'Connection', 150));
  if (val.Ucase === 'case4') f.push(num('Lweld', 'length of each weld', 'ℓ', 'length_mm', 'Connection', 200), num('wPlate', 'plate width', 'w', 'length_mm', 'Connection', 150));
  f.push(P, num('Lmem', 'member length (optional, for L/r)', 'L', 'length_mm', 'Loads', null, { optional: true }));
  return f;
}

// Developed plate with every hole, the gauge lines and the critical path (drawn to scale).
function drawLayout(D, o) {
  const svg = canvas(520, 270, 'Holes on the developed plate with the critical net section path', o);
  const xs = D.holes.map((h) => h.x), us = D.lines.map((l) => l.u);
  const x0w = Math.min(...xs), x1w = Math.max(...xs), u0 = Math.min(...us), u1 = Math.max(...us);
  const padX = Math.max(30, (x1w - x0w) * 0.35), padU = Math.max(25, (u1 - u0) * 0.12);
  const F = fit(x1w - x0w + 2 * padX, u1 - u0 + 2 * padU, 110, 16, 330, 214), k = F.k;
  // Pitches are often much smaller than the gauges: stretch along the member (up to 3×) so the path reads.
  const wx = x1w - x0w + 2 * padX, kx = Math.max(k, Math.min(330 / wx, 3 * k)), stretched = kx > k * 1.01;
  const X = (x) => 275 - wx * kx / 2 + (x - x0w + padX) * kx, Y = (uu) => F.y(uu - u0 + padU);
  const top = Y(u0 - padU), bot = Y(u1 + padU), left = X(x0w - padX), right = X(x1w + padX);
  svg.add(rect(left, top, right - left, bot - top, 'steel'));
  const partOf = { flange: 'tf', ftop: 'tf', fbot: 'tf', web: 'tw', plate: 't', legA: 't', legB: 't' };
  D.lines.forEach((l, i) => {
    svg.add(line(left, Y(l.u), right, Y(l.u), 'na'), text(right + 4, Y(l.u) + 4, partOf[l.part] || ''));
    if (i) svg.add(dimV(left - 10, Y(D.lines[i - 1].u), Y(l.u), o.fq(l.u - D.lines[i - 1].u, 'length_mm', false)));
  });
  // pitches between the distinct hole positions along the member
  const px = [...new Set(xs.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  for (let i = 1; i < px.length; i++) svg.add(dimH(X(px[i - 1]), X(px[i]), bot + 8, o.fq(px[i] - px[i - 1], 'length_mm', false)));
  const r = Math.max(3, Math.min(7, D.hw * k / 2));
  const pts = D.path.map((id) => D.holes.find((h) => h.id === id)).filter(Boolean);
  if (pts.length) {
    const chain = [[X(pts[0].x), top]].concat(pts.map((h) => [X(h.x), Y(h.u)]), [[X(pts[pts.length - 1].x), bot]]);
    svg.add(pline(chain, 'markline'));
  }
  D.holes.forEach((h) => {
    const on = D.path.includes(h.id);
    svg.add(circle(X(h.x), Y(h.u), r, on ? 'mark' : 'bar'), text(X(h.x) + r + 2, Y(h.u) - r - 1, h.id));
  });
  svg.add(arrow(left - 34, (top + bot) / 2, left - 70, (top + bot) / 2, 'markline'), arrow(right + 30, (top + bot) / 2, right + 66, (top + bot) / 2, 'markline'),
    text(left - 72, (top + bot) / 2 - 8, 'T', 'start'), text(right + 60, (top + bot) / 2 - 8, 'T', 'start'));
  svg.add(cap(260, 264, 'Developed plate' + (D.mirror ? ' (half of the I-shape; mirror holes not drawn)' : '') + ': critical path ' + D.path.join('-') + (stretched ? ' (pitch scale enlarged)' : '')));
  return svg;
}

function draw(result, o) {
  const D = result.diagram || {};
  if (D.kind === 'layout' && D.holes && D.holes.length) return drawLayout(D, o);
  const svg = canvas(520, 220, D.kind === 'block' ? 'Plate with the block shear failure path' : 'Tension member with its end connection', o);
  if (D.kind === 'block' && D.lines) {
    const len = D.end + (D.nPerLine - 1) * D.pitch + D.pitch * 1.2, wid = (D.lines - 1) * D.gauge + D.gauge * 1.6;
    const F = fit(len, wid, 90, 30, 300, 140), k = F.k, x0 = F.x(0), y0 = F.y(0), ya = F.y(D.gauge * 0.8), yb = F.y(D.gauge * 0.8 + (D.lines - 1) * D.gauge), xe = F.x(D.end + (D.nPerLine - 1) * D.pitch);
    svg.add(rect(x0, y0, len * k, wid * k, 'steel'));
    svg.add(rect(x0, ya, xe - x0, yb - ya, 'comp'));
    svg.add(line(x0, ya, xe, ya, 'na'), line(x0, yb, xe, yb, 'na'), line(xe, ya, xe, yb, 'markline'));
    for (let i = 0; i < D.lines; i++) for (let j = 0; j < D.nPerLine; j++) svg.add(circle(F.x(D.end + j * D.pitch), F.y(D.gauge * 0.8 + i * D.gauge), Math.max(3, D.bolt * k / 2)));
    svg.add(dimH(x0, F.x(D.end), y0 + wid * k + 8, o.fq(D.end, 'length_mm', false)), dimH(F.x(D.end), F.x(D.end + D.pitch), y0 + wid * k + 8, o.fq(D.pitch, 'length_mm')));
    svg.add(arrow(x0 - 8, (ya + yb) / 2, x0 - 50, (ya + yb) / 2, 'markline'), text(x0 - 54, (ya + yb) / 2 - 8, 'T', 'end'));
    svg.add(text(xe + 8, (ya + yb) / 2 + 4, 'tension plane'), text(x0 + 6, ya - 5, 'shear planes (dashed)'));
    svg.add(cap(x0 + len * k / 2, 214, 'Block shear path'));
    return svg;
  }
  if (D.kind === 'block') { svg.add(text(260, 110, 'Areas typed directly: no bolt pattern to draw.', 'middle')); return svg; }
  svg.add(rect(60, 80, 330, 50, 'steel'), rect(300, 55, 170, 100, 'conc'));
  svg.add(line(60, 105, 20, 105, 'markline'), arrow(60, 105, 18, 105, 'markline'), text(24, 96, 'T'));
  if (D.bolted) { const n = Math.max(2, Math.min(4, Math.ceil((D.nHoles || 2) / 2) + 1)); for (let i = 0; i < n; i++) { svg.add(circle(320 + i * 22, 93, 4), circle(320 + i * 22, 117, 4)); } svg.add(line(320, 70, 320, 140, 'na'), text(324, 68, 'critical net section')); }
  else svg.add(line(300, 80, 388, 80, 'markline'), line(300, 130, 388, 130, 'markline'), text(304, 72, 'welds'));
  svg.add(text(120, 150, 'gross section: yielding'), cap(260, 214, 'Member and end connection (schematic)'));
  return svg;
}

const LAYOUT_HELP = 'Staggered hole layout: enter every hole with a letter, its part, its gauge position y and its position x along the member. The tool unfolds the section into an equivalent plate (gauge across a corner = g1 + g2 − t, Sec. 504.3.2; for a channel the mean of tf and tw is used), deducts hole width × the thickness of each hole\'s own part, adds s² t / (4g) for each gauge space, checks every path and takes the least An. Equivalent plate: type the gauge positions as the problem gives them and mark each hole Flange (tf) or Web (tw). Angles: y from the heel. Channels: flange holes from the back of the web, web holes from the back of the top flange. I-shapes: flange holes from the web centre line (the mirror hole is counted), web holes from the top.';

export default {
  id: 'steel/tension', group: 'steel', title: 'Tension members',
  methods: ['LRFD', 'ASD'],
  modes: [{ id: 'member', label: 'Yielding and rupture', icon: 'tension' }, { id: 'block', label: 'Block shear', icon: 'block' }],
  steps: (mode) => (mode === 'block' ? ['Setup', 'Material', 'Connection', 'Loads', 'Results'] : ['Setup', 'Section', 'Material', 'Connection', 'Loads', 'Results']),
  tasks: (mode) => (mode === 'member' ? MEMBER_TASKS : []),
  shapeSearch: true,
  fields, presets, solve, draw,
  stepHelp: (step, mode, method, val) => (mode === 'member' && step === 'Section' && isDesign(val) ? DESIGN_HELP + ' Bolt holes are taken in the flanges (t = tf; tees in the flange), in one leg for angles, or in the wall for HSS and pipe. For double angles, count the holes in both angles (t is one angle leg).' : step === 'Connection' && mode === 'member' && val.holeLayout === 'layout' && !isDesign(val) ? LAYOUT_HELP : step === 'Connection' && mode === 'member' ? 'Hole width for net area is the standard hole plus 2 mm. For a staggered chain, enter the number of gauge spaces crossed and its pitch and gauge. For double angles, count the holes in both angles. For Case 2, x̄ of a tee connected by its flange is y in the shape table; of a double angle, x of one angle from the back of the connected leg.' : '')
};
