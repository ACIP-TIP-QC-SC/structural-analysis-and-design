// Helpers shared by the reinforced concrete calc files. Pure: no DOM, no rounding.
import { S, v, u } from '../../core/steps.js';
export const barArea = (n, db) => n * Math.PI * db * db / 4;

// Steel ratio for a required strength coefficient Rn (MPa). Returns NaN when the section is too small.
export function rhoFromRn(Rn, fc, fy, sb) {
  const t = 1 - 2 * Rn / (sb * fc);
  return t < 0 ? NaN : (sb * fc / fy) * (1 - Math.sqrt(t));
}

// Warnings for material strengths outside the usual range.
export function materialWarnings(fc, fy, ed, fyName = 'fy') {
  const out = [], C = ed.concrete;
  if (fc < C.fcRange[0] || fc > C.fcRange[1]) out.push("f'c = " + fc + ' MPa is outside the usual range of ' + C.fcRange[0] + ' to ' + C.fcRange[1] + ' MPa.');
  if (fy != null && (fy < C.fyRange[0] || fy > C.fyRange[1])) out.push(fyName + ' = ' + fy + ' MPa is outside the usual range of ' + C.fyRange[0] + ' to ' + C.fyRange[1] + ' MPa.');
  return out;
}

// Round a spacing down to the practical multiple.
export const roundDown = (x, step) => Math.floor(x / step + 1e-9) * step;
// Round up to a multiple (plan dimensions).
export const roundUp = (x, step) => Math.ceil(x / step - 1e-9) * step;

// Textbook problems often give only one of the total depth h and the effective depth d.
// Fills the blank one from h = d + Σ parts (cover, stirrup, half a bar ...), records the assumption as
// a step (clause: the cover table) and adds a note. parts: [[name, mm], ...]. Returns null if both are blank.
export function fillDepth(h, d, parts, rec, out, hName = 'h') {
  const has = (x) => typeof x === 'number' && isFinite(x) && x > 0;
  if (has(h) && has(d)) return { h, d, assumed: null };
  if (!has(h) && !has(d)) return null;
  const off = parts.reduce((s, p) => s + p[1], 0), names = parts.map((p) => p[0]).join(' + ');
  const subs = [];
  parts.forEach((p, i) => { subs.push(i ? ' + ' : '', { v: p[1], q: 'length_mm' }); });
  if (has(d)) {
    h = d + off;
    rec.add('Total depth not given: assumed', S`${hName} = d + ${names}`, S`${hName} = ${v(d, 'length_mm')} + ${subs}`, S`${hName} = ${u(h, 'length_mm')}  (assumed)`, 'found.cover',
      'The problem gives only d, so ' + hName + ' is assumed from the usual cover. It is used only where the total depth enters the calculation.');
    out.notes.push('The total depth ' + hName + ' was not given; an assumed value from the cover rule is used (see the steps).');
    return { h, d, assumed: 'h' };
  }
  d = h - off;
  rec.add('Effective depth not given: assumed', S`d = ${hName} − (${names})`, S`d = ${v(h, 'length_mm')} − (${subs})`, S`d = ${u(d, 'length_mm')}  (assumed)`, 'found.cover',
    'The problem gives only ' + hName + ', so d is taken from the usual cover and bar sizes.');
  out.notes.push('The effective depth d was not given; an assumed value from the cover rule is used (see the steps).');
  return { h, d, assumed: 'd' };
}
