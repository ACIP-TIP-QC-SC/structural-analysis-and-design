// Structural Theory: shared UI helpers (hand-off THEORY 4.1 stui.js, 6.1). Tables, Signs card, presets.
import { h } from '../../ui/dom.js';
import { SUPPORT_WORDS } from './model.js';

const opts = (o) => Object.entries(o).map(([value, label]) => ({ value, label }));
// Support choices per mode (hand-off 4.2 wording).
export const SUPPORT_OPTIONS = {
  beam: [{ value: 'free', label: 'Free' }, { value: 'pin', label: 'Pin (hinged support)' }, { value: 'rollerY', label: 'Roller' }, { value: 'fixed', label: 'Fixed' }, { value: 'inclined', label: 'Inclined roller' }],
  truss: ['free', 'pin', 'rollerY', 'rollerX', 'inclined'].map((k) => ({ value: k, label: SUPPORT_WORDS[k] })),
  frame: opts(SUPPORT_WORDS)
};
export const RELEASES = [{ value: 'none', label: 'None' }, { value: 'i', label: 'Hinge at i' }, { value: 'j', label: 'Hinge at j' }, { value: 'both', label: 'Hinges at both ends' }];
export const YESNO = [{ value: false, label: 'No' }, { value: true, label: 'Yes' }];
export const MTYPES = [{ value: 'frame', label: 'Frame member' }, { value: 'truss', label: 'Truss member (axial only)' }];

const nextLetter = (rows) => {
  const used = new Set(rows.map((r) => String(r.id)));
  for (let k = 0; k < 702; k++) { const s = k < 26 ? String.fromCharCode(65 + k) : String.fromCharCode(64 + Math.floor(k / 26)) + String.fromCharCode(65 + (k % 26)); if (!used.has(s)) return s; }
  return 'J' + rows.length;
};

// Joint table. One field object per step with a different view (the first one holds every column, which the
// unit conversion reads). cols: which optional columns exist ('loads', 'settle').
export function jointsField(mode, step, view, extra = {}) {
  const beam = mode === 'beam', truss = mode === 'truss';
  const columns = [
    { key: 'id', label: 'Joint', type: 'text', title: 'Joint label (a letter as in the books)' },
    { key: 'x', label: 'x', quantity: 'length_m' }
  ];
  if (!beam) columns.push({ key: 'y', label: 'y', quantity: 'length_m' });
  columns.push({ key: 'support', label: 'Support', type: 'select', options: SUPPORT_OPTIONS[beam ? 'beam' : truss ? 'truss' : 'frame'], structural: true },
    { key: 'angle', label: 'Angle', quantity: 'angle_deg', optional: true, enabledIf: (r) => r.support === 'inclined', title: 'Slope of the rolling surface, counterclockwise from +X' });
  if (!truss) columns.push({ key: 'hinge', label: 'Internal hinge', type: 'select', options: YESNO, title: 'An internal hinge at the joint: every member end there is released' });
  if (extra.settle) {
    const holds = (r, d) => ({ free: [0, 0, 0], pin: [1, 1, 0], rollerY: [0, 1, 0], rollerX: [1, 0, 0], fixed: [1, 1, 1], guidedX: [0, 1, 1], guidedY: [1, 0, 1] }[r.support] || [0, 0, 0])[d];
    columns.push({ key: 'dx', label: 'Settle Δx', quantity: 'disp', optional: true, placeholder: '0', enabledIf: (r) => holds(r, 0), title: 'Support movement, + right' },
      { key: 'dy', label: 'Settle Δy', quantity: 'disp', optional: true, placeholder: '0', enabledIf: (r) => holds(r, 1), title: 'Support movement, + up (a settlement is negative)' },
      { key: 'rot', label: 'Rotation', quantity: 'rotation', optional: true, placeholder: '0', enabledIf: (r) => holds(r, 2), title: 'Support rotation, + counterclockwise' });
  }
  if (extra.loads) columns.push({ key: 'FX', label: 'FX', quantity: 'force', optional: true, title: '+ right' }, { key: 'FY', label: 'FY', quantity: 'force', optional: true, title: '+ up' });
  if (extra.loads && !truss) columns.push({ key: 'M', label: 'M', quantity: 'moment', optional: true, title: '+ counterclockwise' });
  return Object.assign({ key: 'joints', type: 'list', step, label: 'Joints', columns, view, minRows: 2, lenient: true, scroll: true, paste: true,
    indexLabel: 'Row', newRow: (rows) => { const last = rows[rows.length - 1]; return { id: nextLetter(rows), x: last ? (Number(last.x) || 0) + 1 : 0, y: last ? last.y : 0, support: 'free', angle: '', hinge: false }; } }, extra.field || {});
}

// Member table (frames and trusses; beams take their spans from the joints).
export function membersField(mode, step, extra = {}) {
  const frame = mode === 'frame';
  const columns = [
    { key: 'id', label: 'Member', type: 'text', optional: true, placeholder: 'ij', title: 'Label (blank: the two joint letters)' },
    { key: 'i', label: 'i', type: 'text', title: 'Start joint (local x runs from i to j)' },
    { key: 'j', label: 'j', type: 'text', title: 'End joint' }
  ];
  if (frame) columns.push({ key: 'type', label: 'Type', type: 'select', options: MTYPES }, { key: 'release', label: 'Release', type: 'select', options: RELEASES, enabledIf: (r) => r.type !== 'truss' });
  return Object.assign({ key: 'members', type: 'list', step, label: 'Members', columns, minRows: 1, lenient: true, scroll: true, paste: true, indexLabel: 'Row',
    newRow: (rows) => { const last = rows[rows.length - 1] || {}; return { id: '', i: last.j || 'A', j: '', type: 'frame', release: 'none' }; } }, extra.field || {});
}

// The group's Signs card (conventions of Kassimali 5.1 and the hand-off 4.2 to 4.7).
export function signsCard(kind) {
  const rows = [
    ['Coordinates', 'x to the right, y up; joint loads FX + right, FY + up, M + counterclockwise'],
    ['Reactions', 'reported with their direction (→ ← ↑ ↓, ↺ ↻); an inclined roller pushes along the normal to its surface'],
    ['Axial force N', 'tension positive (truss members: T tension, C compression)']
  ];
  if (kind !== 'truss') rows.push(['Shear V', 'the sum of the forces in local +y on the part between end i and the section (on a beam: up on the left part is positive)'],
    ['Moment M', 'sagging positive (tension at the bottom of a beam, on the local −y side of a member)']);
  return h('div', { class: 'card', style: 'margin-top:12px;padding:12px' }, h('h3', { class: 'h3', style: 'margin:0 0 6px' }, 'Signs'),
    h('table', { class: 'tbl' }, h('tbody', null, rows.map(([a, b]) => h('tr', null, h('th', { scope: 'row', style: 'text-align:left;white-space:nowrap;padding-right:12px' }, a), h('td', null, b))))));
}

// Rows of a preset input as table rows (missing optional cells blank).
export function presetDefaults(presets, mode) {
  const p = presets.find((x) => x.mode === mode);
  return p ? JSON.parse(JSON.stringify(p.inputs)) : {};
}
