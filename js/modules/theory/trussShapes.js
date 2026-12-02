// Structural Theory: standard truss shapes for quick input (hand-off THEORY 6.1). Pure.
// Joints are lettered left to right, bottom chord first, then the top chord, as the books do.
// shape(kind, { n, panel, height, pitch }) -> { joints, members } (pin at the left end, roller at the right).
const letter = (k) => (k < 26 ? String.fromCharCode(65 + k) : String.fromCharCode(64 + Math.floor(k / 26)) + String.fromCharCode(65 + (k % 26)));
export const SHAPES = [
  { value: 'pratt', label: 'Pratt' }, { value: 'howe', label: 'Howe' }, { value: 'warren', label: 'Warren' }, { value: 'warrenv', label: 'Warren with verticals' },
  { value: 'parker', label: 'Parker (curved top chord)' }, { value: 'k', label: 'K truss' }, { value: 'fink', label: 'Fink (roof)' }, { value: 'howeroof', label: 'Howe roof' }, { value: 'prattroof', label: 'Pratt roof' }
];

export function trussShape(kind, o) {
  const n = Math.max(2, Math.round(o.n || 4)), p = o.panel > 0 ? o.panel : 4, H = o.height > 0 ? o.height : 3;
  const joints = [], members = [], at = new Map();
  const add = (key, x, y) => { at.set(key, letter(joints.length)); joints.push({ id: letter(joints.length), x: +x.toFixed(6), y: +y.toFixed(6), support: 'free', FX: '', FY: '' }); };
  const mem = (a, b) => { const i = at.get(a), j = at.get(b); if (i && j) members.push({ id: i + j, i, j }); };
  const roof = kind === 'fink' || kind === 'howeroof' || kind === 'prattroof';
  const nn = roof || kind === 'warren' || kind === 'warrenv' || kind === 'k' ? n : n;
  const even = nn % 2 ? nn + 1 : nn;
  const N = roof ? even : nn, span = N * p;
  const topY = (x) => {
    if (roof) { const rise = o.pitch > 0 ? (o.pitch * span) / 2 : H; return rise * (1 - Math.abs((2 * x) / span - 1)); }
    if (kind === 'parker') { const t = x / span; return H * (0.6 + 0.4 * Math.sin(Math.PI * t)); }
    return H;
  };
  // bottom chord
  for (let k = 0; k <= N; k++) add('b' + k, k * p, 0);
  for (let k = 0; k < N; k++) mem('b' + k, 'b' + (k + 1));
  if (kind === 'warren') {
    for (let k = 0; k < N; k++) add('t' + k, (k + 0.5) * p, H);
    for (let k = 0; k + 1 < N; k++) mem('t' + k, 't' + (k + 1));
    for (let k = 0; k < N; k++) { mem('b' + k, 't' + k); mem('t' + k, 'b' + (k + 1)); }
  } else if (kind === 'warrenv') {
    for (let k = 1; k < N; k++) add('t' + k, k * p, H);
    for (let k = 1; k + 1 < N; k++) mem('t' + k, 't' + (k + 1));
    mem('b0', 't1'); mem('t' + (N - 1), 'b' + N);
    for (let k = 1; k < N; k++) mem('b' + k, 't' + k);
    for (let k = 1; k + 1 < N; k++) (k % 2 ? mem('t' + k, 'b' + (k + 1)) : mem('b' + k, 't' + (k + 1)));
  } else if (kind === 'k') {
    for (let k = 1; k < N; k++) { add('t' + k, k * p, H); add('m' + k, k * p, H / 2); }
    for (let k = 1; k + 1 < N; k++) mem('t' + k, 't' + (k + 1));
    mem('b0', 't1'); mem('t' + (N - 1), 'b' + N);
    for (let k = 1; k < N; k++) { mem('b' + k, 'm' + k); mem('m' + k, 't' + k); }
    for (let k = 1; k + 1 < N; k++) {
      if (k < N / 2) { mem('m' + (k + 1), 't' + k); mem('m' + (k + 1), 'b' + k); }
      else { mem('m' + k, 't' + (k + 1)); mem('m' + k, 'b' + (k + 1)); }
    }
  } else if (roof) {
    for (let k = 1; k < N; k++) add('t' + k, k * p, topY(k * p));
    mem('b0', 't1'); mem('t' + (N - 1), 'b' + N);
    for (let k = 1; k + 1 < N; k++) mem('t' + k, 't' + (k + 1));
    const mid = N / 2;
    if (kind === 'fink') {
      for (let k = 1; k < N; k++) if (k !== mid) mem('b' + (k < mid ? k : k), 't' + k);
      for (let k = 1; k < N; k++) if (k !== mid) mem('b' + k, 't' + (k < mid ? k + 1 : k - 1));
      mem('b' + mid, 't' + mid);
    } else {
      for (let k = 1; k < N; k++) mem('b' + k, 't' + k);
      for (let k = 1; k < N; k++) {
        if (k === mid) continue;
        if (kind === 'howeroof') (k < mid ? mem('b' + k, 't' + (k + 1)) : mem('t' + (k - 1), 'b' + k));
        else (k < mid ? mem('t' + k, 'b' + (k + 1)) : mem('b' + (k - 1), 't' + k));
      }
    }
  } else {
    // Pratt, Howe, Parker: verticals at every interior panel point, end posts sloping
    for (let k = 1; k < N; k++) add('t' + k, k * p, topY(k * p));
    for (let k = 1; k + 1 < N; k++) mem('t' + k, 't' + (k + 1));
    mem('b0', 't1'); mem('t' + (N - 1), 'b' + N);
    for (let k = 1; k < N; k++) mem('b' + k, 't' + k);
    const mid = N / 2;
    for (let k = 1; k + 1 < N; k++) {
      const left = k + 0.5 < mid;
      if (kind === 'howe') (left ? mem('b' + k, 't' + (k + 1)) : mem('t' + k, 'b' + (k + 1)));
      else (left ? mem('t' + k, 'b' + (k + 1)) : mem('b' + k, 't' + (k + 1)));
    }
  }
  joints[0].support = 'pin';
  joints[N].support = 'rollerY';
  return { joints, members };
}
