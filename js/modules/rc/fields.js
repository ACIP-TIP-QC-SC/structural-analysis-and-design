// Field definitions shared by the reinforced concrete and foundation UI files.
export const fcField = (ed, step, extra) => Object.assign({ key: 'fc', label: 'concrete strength', symbol: "f'c", quantity: 'stress', step, default: ed.concrete.defaults.fc, choices: ed.concrete.fcChoices, min: ed.concrete.fcRange[0], max: ed.concrete.fcRange[1] }, extra);
export const fyField = (ed, step, extra) => Object.assign({ key: 'fy', label: 'steel yield strength', symbol: 'fy', quantity: 'stress', step, default: ed.concrete.defaults.fy, choices: ed.concrete.fyChoices, min: ed.concrete.fyRange[0], max: ed.concrete.fyRange[1] }, extra);
export const num = (key, label, symbol, quantity, step, def, extra) => Object.assign({ key, label, symbol, quantity, step, default: def }, extra);
export const bar = (key, label, step, def, extra) => Object.assign({ key, label, type: 'bar', step, default: def }, extra);
export const sel = (key, label, step, def, options, extra) => Object.assign({ key, label, type: 'select', step, default: def, options }, extra);

// Footing thickness and effective depth: from h and the cover, or a typed d (h then optional).
export function footingDepthFields(val, ed, step, hDef, dDef, find) {
  const typed = val.dFrom === 'typed';
  const f = [sel('dFrom', 'Effective depth', step, 'h', [{ value: 'h', label: 'From thickness h and cover' }, { value: 'typed', label: 'Typed d (as given in the problem)' }].concat(find ? [{ value: 'find', label: 'Find h from shear (design)' }] : []), { wide: !!find })];
  if (find && val.dFrom === 'find') { /* h is an answer */ }
  else if (typed) f.push(num('d', 'effective depth', 'd', 'length_mm', step, dDef), num('h', 'footing thickness (leave blank if not given)', 'h', 'length_mm', step, null, { optional: true }));
  else f.push(num('h', 'footing thickness', 'h', 'length_mm', step, hDef));
  f.push(num('cover', 'clear cover to the bottom bars', '', 'length_mm', step, ed.concrete.cover.ground));
  return f;
}
