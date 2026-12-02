// Structural Theory: the load tables of the UI and their conversion to the calc schema (hand-off THEORY 4.3, 4.4).
// UI rows: { type, x | a, x2 | b, value, w2, direction, angle, per } (beam mode uses x, x2; members use a, b).
// Direction: Down, Up, Left, Right (global), Perpendicular (right side), Perpendicular (left side) (local) and
// Angle… (counterclockwise from +X, with an optional per-projected-length tick for distributed loads).
const blank = (v) => v === '' || v == null;
export const DIRECTIONS = [
  { value: 'down', label: 'Down' }, { value: 'up', label: 'Up' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' },
  { value: 'perpR', label: 'Perpendicular (right side)' }, { value: 'perpL', label: 'Perpendicular (left side)' }, { value: 'angle', label: 'Angle…' }
];
const DIR_ANGLE = { down: [-90, 'global'], up: [90, 'global'], left: [180, 'global'], right: [0, 'global'], perpR: [-90, 'local'], perpL: [90, 'local'] };
export const LOAD_TYPES = [{ value: 'point', label: 'Point load' }, { value: 'couple', label: 'Couple' }, { value: 'dist', label: 'Distributed load' }];
export const PER = [{ value: 'member', label: 'per member length' }, { value: 'projected', label: 'per projected length' }];

// UI row -> calc load.
export function rowToLoad(r, beam) {
  const out = { type: r.type };
  if (!beam && !blank(r.member)) out.member = String(r.member);
  const dir = r.direction || 'down';
  let angle, d;
  if (dir === 'angle') { angle = blank(r.angle) ? -90 : Number(r.angle); d = 'global'; }
  else [angle, d] = DIR_ANGLE[dir] || DIR_ANGLE.down;
  const val = blank(r.value) ? 0 : Number(r.value);
  if (r.type === 'couple') { out.C = val; if (beam) out.x = r.x; else out.a = r.a; return out; }
  out.angle = angle; if (d === 'local') out.dir = 'local';
  if (r.type === 'point') { out.P = val; if (beam) out.x = r.x; else out.a = r.a; return out; }
  out.w1 = val; out.w2 = blank(r.w2) ? '' : Number(r.w2);
  if (beam) { out.x1 = r.x; out.x2 = r.x2; } else { out.a = r.a; out.b = r.b; }
  if (r.per === 'projected' && d === 'global') out.per = 'projected';
  return out;
}
// calc load -> UI row (presets).
export function loadToRow(ld, beam) {
  const r = { type: ld.type, value: ld.type === 'couple' ? ld.C : ld.type === 'point' ? ld.P : ld.w1, w2: ld.type === 'dist' && !blank(ld.w2) ? ld.w2 : '', per: ld.per === 'projected' ? 'projected' : 'member', angle: '' };
  if (!beam) { r.member = ld.member; r.a = blank(ld.a) ? '' : ld.a; r.b = blank(ld.b) ? '' : ld.b; }
  else { r.x = ld.type === 'dist' ? ld.x1 : ld.x; r.x2 = ld.type === 'dist' ? ld.x2 : ''; }
  if (ld.type === 'couple') { r.direction = 'down'; return r; }
  const a = blank(ld.angle) ? -90 : Number(ld.angle), local = ld.dir === 'local';
  const hit = Object.entries(DIR_ANGLE).find(([, [ang, d]]) => d === (local ? 'local' : 'global') && Math.abs(((a - ang) % 360 + 360) % 360) < 1e-9);
  if (hit) r.direction = hit[0];
  else if (!local) { r.direction = 'angle'; r.angle = a; }
  else { r.direction = 'angle'; r.angle = a; }
  return r;
}

// The load table field. beam: global x; otherwise a member and distances from its joint i.
export function loadsField(beam, step, extra = {}) {
  const q = (r) => (r.type === 'point' ? 'force' : r.type === 'couple' ? 'moment' : 'lineload');
  const columns = beam ? [
    { key: 'type', label: 'Type', type: 'select', options: LOAD_TYPES, structural: true },
    { key: 'x', label: 'x (or x1)', quantity: 'length_m', title: 'Position of a point load or couple; start of a distributed load' },
    { key: 'x2', label: 'x2', quantity: 'length_m', optional: true, enabledIf: (r) => r.type === 'dist', title: 'End of the distributed load' }
  ] : [
    { key: 'member', label: 'Member', type: 'text' },
    { key: 'type', label: 'Type', type: 'select', options: LOAD_TYPES, structural: true },
    { key: 'a', label: 'a', quantity: 'length_m', optional: true, placeholder: '0', title: 'From joint i: position, or start of a distributed load (blank: 0)' },
    { key: 'b', label: 'b', quantity: 'length_m', optional: true, enabledIf: (r) => r.type === 'dist', title: 'End of a distributed load from joint i (blank: the whole member)' }
  ];
  columns.push(
    { key: 'value', label: 'P, C or w1', quantity: q, unitHint: (sys) => (sys === 'US' ? 'kip, kip·ft or kip/ft' : 'kN, kN·m or kN/m'), title: 'Magnitude in the chosen direction; a couple + counterclockwise' },
    { key: 'w2', label: 'w2', quantity: 'lineload', optional: true, enabledIf: (r) => r.type === 'dist', title: 'End value of a linear load (blank: uniform)' },
    { key: 'direction', label: 'Direction', type: 'select', options: DIRECTIONS, enabledIf: (r) => r.type !== 'couple', structural: true },
    { key: 'angle', label: 'Angle', quantity: 'angle_deg', optional: true, enabledIf: (r) => r.direction === 'angle' && r.type !== 'couple', title: 'Counterclockwise from +X' });
  if (!beam) columns.push({ key: 'per', label: 'Load per', type: 'select', options: PER, enabledIf: (r) => r.type === 'dist' && !['perpR', 'perpL'].includes(r.direction) });
  return Object.assign({ key: 'loads', type: 'list', step, label: beam ? 'Loads (x from the left end)' : 'Member loads', columns, minRows: 0, lenient: true, scroll: true, paste: true, indexLabel: 'Load',
    newRow: (rows) => Object.assign({ type: 'point', value: 10, direction: 'down', angle: '', w2: '', per: 'member' }, beam ? { x: 0, x2: '' } : { member: rows.length ? rows[rows.length - 1].member : '', a: '', b: '' }) }, extra);
}

// Sections table (label, x or member and a, side).
export function sectionsField(beam, step, extra = {}) {
  const columns = [{ key: 'label', label: 'Label', type: 'text' }];
  if (beam) columns.push({ key: 'x', label: 'x', quantity: 'length_m' });
  else columns.push({ key: 'member', label: 'Member', type: 'text' }, { key: 'a', label: 'a (from i)', quantity: 'length_m' });
  columns.push({ key: 'side', label: 'Side', type: 'select', options: [{ value: 'right', label: 'Just right' }, { value: 'left', label: 'Just left' }] });
  return Object.assign({ key: 'sections', type: 'list', step, label: 'Sections to report (optional)', columns, minRows: 0, optional: true, lenient: true, scroll: true, indexLabel: 'Row',
    newRow: (rows) => Object.assign({ label: String.fromCharCode(83 + rows.length % 7), side: 'right' }, beam ? { x: 0 } : { member: '', a: 0 }) }, extra);
}

// Preset inputs -> UI values; UI values -> calc input.
export function presetToUI(p, beam) {
  const i = JSON.parse(JSON.stringify(p.inputs));
  i.loads = (i.loads || []).map((ld) => loadToRow(ld, beam));
  i.sections = (i.sections || []).filter((s) => !s.cut).map((s) => Object.assign({ side: 'right' }, s));
  (i.joints || []).forEach((j) => { if (j.hinge == null) j.hinge = false; });
  return Object.assign({}, p, { inputs: i });
}
export function uiToCalc(input, beam) {
  const out = Object.assign({}, input);
  out.loads = (input.loads || []).map((r) => rowToLoad(r, beam));
  return out;
}
