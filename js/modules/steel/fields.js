// Field definitions shared by the steel UI files.
export const num = (key, label, symbol, quantity, step, def, extra) => Object.assign({ key, label, symbol, quantity, step, default: def }, extra);
export const sel = (key, label, step, def, options, extra) => Object.assign({ key, label, type: 'select', step, default: def, options }, extra);

// Grade select plus Fy (and Fu) when Custom is chosen.
export function gradeFields(ed, val, step, def, withFu) {
  const opts = ed.steel.grades.map((g) => ({ value: g.value, label: g.label + ' (Fy ' + g.Fy + (withFu ? ', Fu ' + g.Fu : '') + ' MPa)' })).concat([{ value: 'custom', label: 'Custom' }]);
  const f = [sel('grade', 'Steel grade', step, def, opts, { wide: true })];
  if (val.grade === 'custom') {
    f.push(num('Fy', 'yield strength', 'Fy', 'stress', step, 248));
    if (withFu) f.push(num('Fu', 'tensile strength', 'Fu', 'stress', step, 400));
  }
  return f;
}
export const prop = (key, col, label, symbol, quantity, def, extra) => Object.assign({ key, col, label, symbol, quantity, default: def }, extra);
export const demand = (method, what, sym, quantity, step, def) => num(what, 'required strength (' + method + ')', method === 'ASD' ? sym + 'a' : sym + 'u', quantity, step, def);

// Property fields of an I-shape. `defaults` holds mm-based SI values keyed by field key.
const I_PROPS = {
  Ag: ['A', 'gross area', 'Ag', 'area'], dsec: ['d', 'depth', 'd', 'length_mm'], bf: ['bf', 'flange width', 'bf', 'length_mm'], tf: ['tf', 'flange thickness', 'tf', 'length_mm'],
  tw: ['tw', 'web thickness', 'tw', 'length_mm'], bf2tf: ['bf_2tf', 'flange slenderness', 'bf/2tf', 'ratio'], htw: ['h_tw', 'web slenderness', 'h/tw', 'ratio'],
  Ix: ['Ix', 'moment of inertia, major axis', 'Ix', 'inertia'], Zx: ['Zx', 'plastic modulus, major axis', 'Zx', 'modulus3'], Sx: ['Sx', 'elastic modulus, major axis', 'Sx', 'modulus3'],
  rx: ['rx', 'radius of gyration, major axis', 'rx', 'length_mm'], Iy: ['Iy', 'moment of inertia, minor axis', 'Iy', 'inertia'], Zy: ['Zy', 'plastic modulus, minor axis', 'Zy', 'modulus3'], Sy: ['Sy', 'elastic modulus, minor axis', 'Sy', 'modulus3'],
  ry: ['ry', 'radius of gyration, minor axis', 'ry', 'length_mm'], J: ['J', 'torsional constant', 'J', 'inertia'], rts: ['rts', 'effective radius of gyration', 'rts', 'length_mm'],
  ho: ['ho', 'distance between flange centroids', 'ho', 'length_mm'],
  kdes: ['kdes', 'distance from the outer flange face to the web toe of the fillet', 'k', 'length_mm'],
  // channels, tees and angles
  Cw: ['Cw', 'warping constant', 'Cw', 'warping'], ybar: ['y', 'flange face (or back of the outstanding legs) to the centroid', 'y', 'length_mm'],
  legL: ['b', 'longer leg', 'b', 'length_mm'], legS: ['d', 'shorter leg', 'd', 'length_mm'], tleg: ['t', 'leg thickness', 't', 'length_mm'],
  Sw: ['Sw', 'elastic modulus, major principal axis', 'Sw', 'modulus3']
};
export function iProps(keys, defaults, optional = []) {
  return keys.map((k) => prop(k, I_PROPS[k][0], I_PROPS[k][1], I_PROPS[k][2], I_PROPS[k][3], defaults[k], optional.includes(k) ? { optional: true } : null));
}
// Maps the estimate of core/shapes.js onto the field keys.
export function estimatePatch(est, keys) {
  const map = { Ag: 'A', dsec: 'd', bf: 'bf', tf: 'tf', tw: 'tw', bf2tf: 'bf_2tf', htw: 'h_tw', Ix: 'Ix', Zx: 'Zx', Sx: 'Sx', rx: 'rx', Zy: 'Zy', Sy: 'Sy', ry: 'ry', J: 'J', rts: 'rts', ho: 'ho' };
  const out = {};
  keys.forEach((k) => { if (typeof est[map[k]] === 'number' && isFinite(est[map[k]])) out[k] = est[map[k]]; });
  return out;
}
export const W250x73 = { Ag: 9290, dsec: 254, bf: 254, tf: 14.2, tw: 8.6, bf2tf: 8.93, htw: 23.1, Ix: 113.21e6, Zx: 989.8e3, Sx: 894.7e3, rx: 110, Zy: 463.8e3, Sy: 306.4e3, ry: 64.5, J: 578.6e3, rts: 72.1, ho: 239.8, Iy: 38.88e6 };
export const W250x45 = { Ag: 5703, dsec: 267, bf: 148, tf: 13.0, tw: 7.6, bf2tf: 5.7, htw: 29.5, Ix: 70.759e6, Zx: 599.8e3, Sx: 530.9e3, rx: 111, Zy: 144.9e3, Sy: 94.23e3, ry: 34.8, J: 258.9e3, rts: 40.6, ho: 253.7, kdes: 20.6 };

// Analyze / Design switch of the member modules. In Design the shape is an answer, not an input.
export const MEMBER_TASKS = [{ id: 'analyze', label: 'Analyze' }, { id: 'design', label: 'Design' }];
export const isDesign = (val) => val.task === 'design';
const TYPE_LABEL = { W: 'W shapes', M: 'M shapes', S: 'S shapes', HP: 'HP shapes (bearing piles)', C: 'C shapes (channels)', MC: 'MC shapes (miscellaneous channels)', L: 'L shapes (angles)',
  '2L': '2L (double angles)', WT: 'WT shapes (tees cut from W)', MT: 'MT shapes (tees cut from M)', ST: 'ST shapes (tees cut from S)', HSS: 'Rectangular HSS', HSSR: 'Round HSS', PIPE: 'Steel pipe' };
// Shape families of the member modules. I: doubly symmetric I-shapes (the checks of the W shapes apply).
export const I_TYPES = ['W', 'M', 'S', 'HP'];
export const HOLLOW_TYPES = ['HSS', 'HSSR', 'PIPE'];
export const TENSION_TYPES = ['W', 'M', 'S', 'HP', 'C', 'MC', 'L', '2L', 'WT', 'MT', 'ST', 'HSS', 'HSSR', 'PIPE'];
export const OPEN_TYPES = ['C', 'MC', 'WT', 'MT', 'ST', '2L', 'L'];
export const COMP_TYPES = [...I_TYPES, ...HOLLOW_TYPES, ...OPEN_TYPES];
// Section family from a shape designation: 'box' (rectangular HSS), 'round' (round HSS, pipe), 'C' (C, MC), 'T' (WT, MT, ST),
// '2L' (double angles), 'L' (single angles) or 'I' (W, M, S, HP and custom sections).
export const family = (name) => {
  const s = String(name || '');
  if (/^PIPE/i.test(s) || /^HSS[\d.]+x[\d.]+$/i.test(s)) return 'round';
  if (/^HSS/i.test(s)) return 'box';
  if (/^(WT|MT|ST)\d/i.test(s)) return 'T';
  if (/^2L\d/i.test(s)) return '2L';
  if (/^(MC|C)\d/i.test(s)) return 'C';
  if (/^L\d/i.test(s)) return 'L';
  return 'I';
};
export function searchFields(types, step, def) {
  const allI = I_TYPES.every((t) => types.includes(t));
  const opts = types.map((t) => ({ value: t, label: TYPE_LABEL[t] }))
    .concat(types.includes('W') && types.includes('S') && types.length > 2 ? [{ value: 'W+S', label: 'W and S shapes' }] : [], allI && types.length > 4 ? [{ value: I_TYPES.join('+'), label: 'All I-shapes (' + I_TYPES.join(', ') + ')' }] : [],
      types.length > 1 ? [{ value: 'all', label: 'All of ' + types.join(', ') }] : []);
  return [sel('searchType', 'Shapes to search', step, def || types[0], opts, { wide: true }),
    num('maxDepth', 'depth limit (optional)', 'd max', 'length_mm', step, null, { optional: true })];
}
export const DESIGN_HELP = 'In Design mode the section is an answer, not an input. Every shape of the chosen type is analyzed and the lightest one that passes every check is chosen. A depth limit is optional.';
