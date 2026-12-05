// Three.js viewer for the Stress and 3D views and the failure animation.
// Loaded on demand (dynamic import) the first time a 3D view is opened.
// The viewer renders a "model" built by models.js: parts made of boxes, cylinders, extruded cross-sections and
// swept bars in metres (x along the member, y up, z across), one or more stress fields, a displacement function,
// crack lines and load arrows. Everything shown is illustrative and driven by the computed results; it is not a
// finite element analysis.
import * as THREE from '../../../vendor/three/three.module.min.js';
import { OrbitControls } from '../../../vendor/three/OrbitControls.js';

const LOOP = 10;               // seconds per animation loop
const T_REST = 0.6, T_LOAD = 6.6, T_BREAK = 9.0;
const BANDS = 16;

// Contour scale in the style of the usual structural analysis programs: blue (low), cyan, green, yellow, orange,
// red and magenta (high).
const STOPS = [[0, [0.05, 0.18, 0.92]], [0.14, [0.0, 0.55, 1.0]], [0.28, [0.0, 0.86, 0.92]], [0.42, [0.1, 0.85, 0.25]], [0.54, [0.62, 0.92, 0.12]],
  [0.64, [1.0, 0.95, 0.05]], [0.75, [1.0, 0.62, 0.02]], [0.86, [0.98, 0.18, 0.05]], [0.94, [0.86, 0.06, 0.42]], [1, [0.72, 0.08, 0.78]]];
export function rampColor(u) {
  u = Math.max(0, Math.min(1, u));
  for (let i = 1; i < STOPS.length; i++) {
    if (u <= STOPS[i][0]) {
      const [u0, c0] = STOPS[i - 1], [u1, c1] = STOPS[i];
      const k = (u - u0) / (u1 - u0);
      return c0.map((v, j) => v + (c1[j] - v) * k);
    }
  }
  return STOPS[STOPS.length - 1][1];
}
export const bandColor = (i) => rampColor((i + 0.5) / BANDS);
const NA = [0.78, 0.79, 0.8];   // parts a field does not apply to
const css = (c) => 'rgb(' + c.map((v) => Math.round(v * 255)).join(',') + ')';
const UV_TOP = BANDS / (BANDS + 1), UV_NA = (BANDS + 0.5) / (BANDS + 1);

function bandTexture() {
  const data = new Uint8Array((BANDS + 1) * 4);
  for (let i = 0; i <= BANDS; i++) { const c = i < BANDS ? bandColor(i) : NA; data.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], i * 4); }
  const t = new THREE.DataTexture(data, BANDS + 1, 1, THREE.RGBAFormat);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

const MAT = {
  concrete: { color: 0xc4bfb4, roughness: 0.92, metalness: 0 },
  steel: { color: 0x9aa7b4, roughness: 0.38, metalness: 0.55 },
  plate: { color: 0x7f93a8, roughness: 0.42, metalness: 0.5 },
  rebar: { color: 0xa0522d, roughness: 0.55, metalness: 0.35 },
  bolt: { color: 0xd19a2a, roughness: 0.35, metalness: 0.6 },
  weld: { color: 0x8a6d3b, roughness: 0.7, metalness: 0.35 },
  soil: { color: 0x9a7a52, roughness: 1, metalness: 0 },
  soil2: { color: 0x7d6a4c, roughness: 1, metalness: 0 },
  grout: { color: 0xa9a59c, roughness: 0.95, metalness: 0 },
  support: { color: 0x5d6670, roughness: 0.8, metalness: 0.2 }
};

// ---- geometry
// Faces of a box: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z (the group order of BoxGeometry). SKIP holds, per box, the faces
// that touch another box of the same material (inside a split footing, a column on a footing): they are not drawn,
// so translucent (X-ray) views show no internal walls or seams.
let SKIP = new WeakMap();
function boxGeom(g) {
  const [x0, y0, z0] = g.min, [x1, y1, z1] = g.max, s = g.seg || [1, 1, 1];
  const geo = new THREE.BoxGeometry(Math.max(x1 - x0, 1e-4), Math.max(y1 - y0, 1e-4), Math.max(z1 - z0, 1e-4), s[0], s[1], s[2]);
  geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const skip = SKIP.get(g);
  if (skip && skip.size) {
    const src = geo.index.array, keep = [];
    geo.groups.forEach((gr, f) => { if (!skip.has(f)) for (let i = gr.start; i < gr.start + gr.count; i++) keep.push(src[i]); });
    geo.setIndex(keep); geo.clearGroups();
  }
  return geo;
}
// Find touching faces between boxes of the same material.
function findSkips(parts) {
  SKIP = new WeakMap();
  const boxes = [], fam = (m) => (m === 'soil2' ? 'soil' : m === 'plate' ? 'steel' : m);
  parts.forEach((pt) => { if (pt.inner || pt.mat === 'rebar' || pt.mat === 'bolt') return; pt.geoms.forEach((g) => { if (g.type === 'box') boxes.push({ g, f: fam(pt.mat) }); }); });
  if (boxes.length < 2 || boxes.length > 600) return;
  const e = 1e-6, face = (g, f) => { const a = f >> 1, hi = !(f & 1), o = [0, 1, 2].filter((i) => i !== a); return { a, c: hi ? g.max[a] : g.min[a], o, lo: o.map((i) => g.min[i]), hi: o.map((i) => g.max[i]) }; };
  boxes.forEach((A) => { for (let f = 0; f < 6; f++) {
    const FA = face(A.g, f);
    const covered = boxes.some((B) => {
      if (B === A || B.f !== A.f) return false;
      const FB = face(B.g, f ^ 1);
      return Math.abs(FA.c - FB.c) < e && FB.lo[0] <= FA.lo[0] + e && FB.hi[0] >= FA.hi[0] - e && FB.lo[1] <= FA.lo[1] + e && FB.hi[1] >= FA.hi[1] - e;
    });
    if (covered) { if (!SKIP.has(A.g)) SKIP.set(A.g, new Set()); SKIP.get(A.g).add(f); }
  } });
}
function cylGeom(g) {
  const a = new THREE.Vector3(...g.a), b = new THREE.Vector3(...g.b);
  const len = a.distanceTo(b);
  const geo = new THREE.CylinderGeometry(g.r2 != null ? g.r2 : g.r, g.r, Math.max(len, 1e-4), g.radial || 10, g.seg || 1);
  const dir = b.clone().sub(a).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  geo.applyQuaternion(q);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  geo.translate(mid.x, mid.y, mid.z);
  return geo;
}
// Extruded cross-section: sides with sharp edges kept sharp and curved edges (fillets, round tubes) smooth, plus end caps.
function extGeom(g) {
  const o = new THREE.Vector3(...g.o), ax = new THREE.Vector3(...g.ax).normalize(), U = new THREE.Vector3(...g.u), V = new THREE.Vector3(...g.v);
  const loops = g.loops.map((lp, k) => {
    const v2 = lp.map(([p, q]) => new THREE.Vector2(p, q));
    const cw = THREE.ShapeUtils.isClockWise(v2);
    return (k === 0 ? cw : !cw) ? v2.reverse() : v2;   // outline counterclockwise, holes clockwise
  });
  const pos = [], idx = [];
  const P = (p, q, t) => { const w = o.clone().addScaledVector(ax, t).addScaledVector(U, p).addScaledVector(V, q); pos.push(w.x, w.y, w.z); return pos.length / 3 - 1; };
  const n = g.seg, L = g.len;
  loops.forEach((lp) => {
    const m = lp.length, sharp = lp.map((pt, i) => {
      const a = lp[(i + m - 1) % m], c = lp[(i + 1) % m];
      const e1 = pt.clone().sub(a).normalize(), e2 = c.clone().sub(pt).normalize();
      return e1.dot(e2) < Math.cos((38 * Math.PI) / 180);
    });
    const column = (pt) => { const ids = []; for (let j = 0; j <= n; j++) ids.push(P(pt.x, pt.y, (L * j) / n)); return ids; };
    const shared = lp.map((pt, i) => (sharp[i] ? null : column(pt)));
    for (let i = 0; i < m; i++) {
      const i2 = (i + 1) % m;
      const ca = sharp[i] ? column(lp[i]) : shared[i], cb = sharp[i2] ? column(lp[i2]) : shared[i2];
      for (let j = 0; j < n; j++) idx.push(ca[j], cb[j], cb[j + 1], ca[j], cb[j + 1], ca[j + 1]);
    }
  });
  const sideCount = idx.length;
  // Caps
  const contour = loops[0], holes = loops.slice(1);
  const tris = THREE.ShapeUtils.triangulateShape(contour, holes);
  const all = contour.concat(...holes);
  [0, L].forEach((t, e) => {
    const base = pos.length / 3;
    all.forEach((pt) => P(pt.x, pt.y, t));
    tris.forEach(([a, b, c]) => (e ? idx.push(base + a, base + b, base + c) : idx.push(base + a, base + c, base + b)));
  });
  // Orientation: the outward normal of the first side face must point away from the outline.
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const a0 = contour[0], a1 = contour[1], out = new THREE.Vector3().addScaledVector(U, a1.y - a0.y).addScaledVector(V, -(a1.x - a0.x));
  const tri = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(pos, idx[k] * 3));
  const nrm = tri[1].clone().sub(tri[0]).cross(tri[2].clone().sub(tri[0]));
  const flipSides = nrm.dot(out) < 0;
  const capN = U.clone().cross(V).dot(ax) > 0;     // counterclockwise (p, q) faces +ax when u x v is along ax
  for (let i = 0; i < idx.length; i += 3) {
    const flip = i < sideCount ? flipSides : !capN;
    if (flip) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  }
  geo.setIndex(idx);
  return geo;
}
// Round bar along a polyline (parallel-transport frames).
function tubeGeom(g) {
  const pts = g.pts.map((p) => new THREE.Vector3(...p)), n = pts.length, R = g.radial || 8, r = g.r;
  const pos = [], idx = [];
  const T = pts.map((p, i) => {
    const a = i > 0 ? p.clone().sub(pts[i - 1]).normalize() : null, b = i < n - 1 ? pts[i + 1].clone().sub(p).normalize() : null;
    return (a && b ? a.add(b) : a || b).normalize();
  });
  let N = new THREE.Vector3(0, 1, 0);
  if (Math.abs(N.dot(T[0])) > 0.9) N.set(1, 0, 0);
  N.sub(T[0].clone().multiplyScalar(N.dot(T[0]))).normalize();
  pts.forEach((p, i) => {
    if (i > 0) { const q = new THREE.Quaternion().setFromUnitVectors(T[i - 1], T[i]); N.applyQuaternion(q); N.sub(T[i].clone().multiplyScalar(N.dot(T[i]))).normalize(); }
    const B = T[i].clone().cross(N);
    for (let k = 0; k < R; k++) { const a = (2 * Math.PI * k) / R, w = p.clone().addScaledVector(N, r * Math.cos(a)).addScaledVector(B, r * Math.sin(a)); pos.push(w.x, w.y, w.z); }
  });
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < R; k++) { const a = i * R + k, b = i * R + ((k + 1) % R), c = a + R, d = b + R; idx.push(a, c, b, b, c, d); }
  [0, n - 1].forEach((i, e) => { const c = pos.length / 3; pos.push(...pts[i].toArray()); for (let k = 0; k < R; k++) e ? idx.push(c, i * R + k, i * R + ((k + 1) % R)) : idx.push(c, i * R + ((k + 1) % R), i * R + k); });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}
const GEOM = { box: boxGeom, cyl: cylGeom, ext: extGeom, tube: tubeGeom };
function merge(geos) {
  let nv = 0, ni = 0;
  geos.forEach((g) => { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; });
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  geos.forEach((g) => {
    pos.set(g.attributes.position.array, ov * 3);
    if (g.index) { const s = g.index.array; for (let i = 0; i < s.length; i++) idx[oi + i] = s[i] + ov; oi += s.length; }
    else { const n = g.attributes.position.count; for (let i = 0; i < n; i++) idx[oi + i] = ov + i; oi += n; }
    ov += g.attributes.position.count;
    g.dispose();
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nv * 2), 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
function warpPts(part, p) {
  if (!part.warp) return;
  for (let i = 0; i < p.length; i += 3) { const w = part.warp(p[i], p[i + 1], p[i + 2]); p[i] = w[0]; p[i + 1] = w[1]; p[i + 2] = w[2]; }
}
function partGeom(part) {
  const geo = merge(part.geoms.map((g) => GEOM[g.type](g)));
  warpPts(part, geo.attributes.position.array);
  geo.computeVertexNormals();
  return geo;
}

// ---- outline lines: the edges of boxes and extruded sections (3D view) or their mesh grid (stress view).
function boxLines(g, mesh, out) {
  const skip = SKIP.get(g) || new Set(), s = mesh ? g.seg || [1, 1, 1] : [1, 1, 1];
  for (let f = 0; f < 6; f++) {
    if (skip.has(f)) continue;
    const a = f >> 1, c = f & 1 ? g.min[a] : g.max[a], [u, v] = [0, 1, 2].filter((i) => i !== a);
    const P = (pu, pv) => { const p = [0, 0, 0]; p[a] = c; p[u] = pu; p[v] = pv; return p; };
    const U = (i) => g.min[u] + ((g.max[u] - g.min[u]) * i) / s[u], V = (j) => g.min[v] + ((g.max[v] - g.min[v]) * j) / s[v];
    // Interior grid lines of this face (mesh view), then its border edges unless the face across the edge is hidden.
    for (let i = 1; i < s[u]; i++) out.push(...P(U(i), g.min[v]), ...P(U(i), g.max[v]));
    for (let j = 1; j < s[v]; j++) out.push(...P(g.min[u], V(j)), ...P(g.max[u], V(j)));
    if (!skip.has(2 * u + 1)) out.push(...P(g.min[u], g.min[v]), ...P(g.min[u], g.max[v]));
    if (!skip.has(2 * u)) out.push(...P(g.max[u], g.min[v]), ...P(g.max[u], g.max[v]));
    if (!skip.has(2 * v + 1)) out.push(...P(g.min[u], g.min[v]), ...P(g.max[u], g.min[v]));
    if (!skip.has(2 * v)) out.push(...P(g.min[u], g.max[v]), ...P(g.max[u], g.max[v]));
  }
}
function extLines(g, mesh, out) {
  const at = (p, q, t) => [0, 1, 2].map((i) => g.o[i] + t * g.ax[i] + p * g.u[i] + q * g.v[i]);
  g.loops.forEach((lp) => {
    const m = lp.length;
    const sharp = lp.map((pt, i) => {
      const a = lp[(i + m - 1) % m], c = lp[(i + 1) % m];
      const e1 = [pt[0] - a[0], pt[1] - a[1]], e2 = [c[0] - pt[0], c[1] - pt[1]];
      const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
      return (e1[0] * e2[0] + e1[1] * e2[1]) / (l1 * l2) < Math.cos((38 * Math.PI) / 180);
    });
    const stations = mesh ? Array.from({ length: g.seg + 1 }, (_, j) => (g.len * j) / g.seg) : [0, g.len];
    stations.forEach((t) => { for (let i = 0; i < m; i++) { const a = lp[i], b = lp[(i + 1) % m]; out.push(...at(a[0], a[1], t), ...at(b[0], b[1], t)); } });
    lp.forEach((pt, i) => { if (sharp[i] || (mesh && i % 3 === 0)) out.push(...at(pt[0], pt[1], 0), ...at(pt[0], pt[1], g.len)); });
  });
}
function partLines(part, mesh) {
  if (part.lines === false || part.inner) return null;
  const okMat = ['concrete', 'steel', 'plate', 'support', 'weld', 'grout'].includes(part.mat) || (mesh && (part.mat === 'soil' || part.mat === 'soil2') && part.stress !== false);
  if (!okMat || (!mesh && (part.mat === 'soil' || part.mat === 'soil2'))) return null;
  const out = [];
  part.geoms.forEach((g) => { if (g.type === 'box') boxLines(g, mesh, out); else if (g.type === 'ext') extLines(g, mesh, out); });
  if (!out.length || out.length > 3e5) return null;
  const p = new Float32Array(out);
  warpPts(part, p);
  return p;
}

// ---- timeline: returns the load factor (fraction of the design load) and break progress
export function timeline(t, lamEnd, fails) {
  const st = timelineCore(t, lamEnd, fails);
  st.t = ((((t % LOOP) + LOOP) % LOOP)) / LOOP;     // 0 to 1, linear over the loop (models with motion 'cycle')
  return st;
}
function timelineCore(t, lamEnd, fails) {
  const tt = ((t % LOOP) + LOOP) % LOOP;
  if (tt < T_REST) return { lam: 0, brk: 0, phase: 'rest' };
  if (tt < T_LOAD) { const k = (tt - T_REST) / (T_LOAD - T_REST); return { lam: lamEnd * k, brk: 0, phase: 'load' }; }
  if (fails) {
    if (tt < T_BREAK) { const k = (tt - T_LOAD) / (T_BREAK - T_LOAD); return { lam: lamEnd, brk: k * k * (3 - 2 * k), phase: 'break' }; }
    return { lam: lamEnd, brk: 1, phase: 'broken' };
  }
  const k = Math.min(1, (tt - T_LOAD) / (LOOP - T_LOAD - 0.6));
  return { lam: lamEnd * (1 - k), brk: 0, phase: k < 0.05 ? 'peak' : 'unload' };
}

// Soft studio environment for the metal reflections.
function studioEnv(renderer) {
  const s = new THREE.Scene(), geo = new THREE.SphereGeometry(10, 32, 16), col = [];
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 10, c = y > 0 ? 0.75 + 0.25 * y : 0.45 + 0.3 * (1 + y); col.push(c, c, c * 1.02); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const lamp = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  lamp.position.set(2, 8, 4); lamp.lookAt(0, 0, 0); s.add(lamp);
  const pm = new THREE.PMREMGenerator(renderer), tex = pm.fromScene(s, 0.03).texture;
  pm.dispose(); geo.dispose();
  return tex;
}

const VIEWS = { iso: null, top: [0.0001, 1, 0.0002], front: [0.0001, 0.0001, 1], side: [1, 0.0001, 0.0001] };

export function createViewer(host) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); }
  catch (e) { host.appendChild(Object.assign(document.createElement('p'), { className: 'muted small', textContent: 'The 3D view needs WebGL, which this browser has turned off.' })); return null; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.className = 'vz-canvas';
  canvas.setAttribute('aria-label', '3D view of the member. Drag to orbit, scroll to zoom.');
  host.appendChild(canvas);
  // Optional text labels: models may list labels: [{ p: [x, y, z], text, kind }]; drawn over the 3D view (not in
  // the stress view), placed at the projected point every frame.
  const labLayer = document.createElement('div'); labLayer.className = 'vz-labels'; host.appendChild(labLayer);
  let labs = [];
  // Legend: compact by default; can be expanded to the full table (resizable), minimized, or dragged.
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  let lmode = ['compact', 'full', 'min'].includes(store.get('vz.legend')) ? store.get('vz.legend') : 'compact';
  let lpos = null, showMesh = store.get('vz.mesh') !== '0', viewKey = 'iso';
  const legend = document.createElement('div'); legend.className = 'vz-legend';
  legend.innerHTML = '<div class="vz-lh" title="Drag to move"><span class="vz-lt"></span><span class="vz-lbtns">' +
    '<button type="button" class="vz-lbtn" data-act="size"></button><button type="button" class="vz-lbtn" data-act="min"></button></span></div><div class="vz-lf"></div><div class="vz-lb"></div>';
  host.appendChild(legend);
  const lTitle = legend.querySelector('.vz-lt'), lBody = legend.querySelector('.vz-lb'), lField = legend.querySelector('.vz-lf');
  const bSize = legend.querySelector('[data-act=size]'), bMin = legend.querySelector('[data-act=min]');
  function setMode(m) {
    lmode = m; store.set('vz.legend', m);
    if (m !== 'full') { legend.style.width = ''; legend.style.height = ''; }
    drawLegend();
    if (model) { refit(); if (!playing) draw(); }
  }
  bSize.addEventListener('click', () => setMode(lmode === 'full' ? 'compact' : 'full'));
  bMin.addEventListener('click', () => setMode(lmode === 'min' ? 'compact' : 'min'));
  const head = legend.querySelector('.vz-lh');
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || getComputedStyle(legend).position !== 'absolute') return;
    e.preventDefault();
    const hr = host.getBoundingClientRect(), lr = legend.getBoundingClientRect(), dx = e.clientX - lr.left, dy = e.clientY - lr.top;
    const move = (ev) => {
      const x = Math.max(0, Math.min(hr.width - lr.width, ev.clientX - hr.left - dx)), y = Math.max(0, Math.min(hr.height - 40, ev.clientY - hr.top - dy));
      lpos = [x, y]; legend.style.left = x + 'px'; legend.style.top = y + 'px';
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (model) { refit(); if (!playing) draw(); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
  // View buttons (top right): standard views and the mesh toggle of the stress view.
  const tools = document.createElement('div'); tools.className = 'vz-tools';
  tools.innerHTML = [['iso', 'Iso', 'Isometric view'], ['top', 'Top', 'Plan view from above'], ['front', 'Front', 'Front elevation'], ['side', 'Side', 'Side elevation']]
    .map(([k, t, ti]) => '<button type="button" class="vz-tb" data-view="' + k + '" title="' + ti + '" aria-label="' + ti + '">' + t + '</button>').join('') +
    '<button type="button" class="vz-tb vz-mesh" title="Show or hide the mesh lines of the stress view" aria-label="Show or hide the mesh lines">Mesh</button>';
  host.appendChild(tools);
  const bMesh = tools.querySelector('.vz-mesh');
  // Optional diagram selector: models may list shows: [{ id, label }]; parts with show: id appear only when chosen.
  const sShow = document.createElement('select'); sShow.className = 'vz-ssel'; sShow.setAttribute('aria-label', 'Diagram shown on the members');
  tools.appendChild(sShow);
  let showSel = null, showKey = '';
  sShow.addEventListener('change', () => { showSel = sShow.value; if (model) { build(); apply(lastState); if (!playing) draw(); } });
  tools.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !model) return;
    if (b.dataset.view) { viewKey = b.dataset.view; fitKey = ''; refit(); }
    else { showMesh = !showMesh; store.set('vz.mesh', showMesh ? '1' : '0'); buildLines(); apply(lastState); }
    syncTools(); if (!playing) draw();
  });
  function syncTools() {
    tools.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === viewKey));
    bMesh.style.display = opts.view === 'stress' && model && stressNow() ? '' : 'none';
    bMesh.classList.toggle('on', showMesh);
    bMesh.setAttribute('aria-pressed', String(showMesh));
    const sh = model && opts.view !== 'stress' && model.shows && model.shows.length ? model.shows : null;
    sShow.style.display = sh ? '' : 'none';
    if (sh) {
      const key = sh.map((x) => x.id).join('|');
      if (key !== showKey) { showKey = key; sShow.innerHTML = sh.map((x) => '<option value="' + esc(x.id) + '">Show: ' + esc(x.label) + '</option>').join(''); if (!sh.some((x) => x.id === showSel)) showSel = model.showDefault || sh[0].id; }
      sShow.value = showSel;
    }
  }
  const hud = document.createElement('div'); hud.className = 'vz-hud'; host.appendChild(hud);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1.6, 0.01, 1000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.addEventListener('change', () => { if (!playing) draw(); });
  let envTex = null;
  try { envTex = studioEnv(renderer); scene.environment = envTex; } catch (e) { envTex = null; }
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.0); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.9); sun.position.set(3, 6, 4); scene.add(sun); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 3;
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.55); fill.position.set(-4, 2, -3); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, 0.35); rim.position.set(-2, 3, 5); scene.add(rim);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.16 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const tex = bandTexture();

  let model = null, opts = {}, items = [], cracks = [], arrows = [], lines = [], group = null, playing = false, raf = 0, t0 = 0, tNow = 0, fitKey = '';
  let bg = null, field = 0, fieldKey = '', range = {}, rangeEnd = {}, lastState = { lam: 1, brk: 0, phase: 'static' };
  const grp = (part) => (part.mat === 'rebar' && model.hasRebar ? 'rebar' : 'main');
  const fields = () => (model ? (model.stresses && model.stresses.length ? model.stresses : model.stress ? [model.stress] : []) : []);
  const stressNow = () => fields()[Math.min(field, fields().length - 1)] || null;

  function size() {
    const w = Math.max(200, host.clientWidth || 600);
    const h = Math.round(Math.max(280, Math.min(500, w * 0.64)));
    renderer.setSize(w, h, false);
    canvas.style.width = '100%'; canvas.style.height = h + 'px';
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  // Refit when the view or the legend changes size (the full legend can be resized by its corner).
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { size(); if (model && opts.view) refit(); if (!playing) draw(); }) : null;
  if (ro) { ro.observe(host); ro.observe(legend); }

  function clearLines() { lines.forEach((l) => { group && group.remove(l.obj); l.obj.geometry.dispose(); l.obj.material.dispose(); }); lines = []; }
  function clearModel() {
    items.forEach((it) => { it.mesh.geometry.dispose(); it.mesh.material.dispose(); });
    cracks.forEach((c) => { c.line.geometry.dispose(); c.line.material.dispose(); });
    arrows.forEach((a) => a.obj.dispose && a.obj.dispose());
    clearLines();
    if (group) scene.remove(group);
    items = []; cracks = []; arrows = []; group = null;
    labLayer.innerHTML = ''; labs = [];
  }

  function material(part) {
    const stress = opts.view === 'stress' && stressNow();
    const rc = model.hasRebar;
    // X-ray (translucent concrete) when chosen; otherwise, as before, translucent whenever the bars are shown.
    const see = model.layers && opts.xray != null ? opts.xray : rc && opts.rebar;
    const base = MAT[part.mat] || MAT.concrete;
    let m;
    if (stress && part.stress !== false) m = new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.42, side: THREE.DoubleSide });
    else if (stress) m = new THREE.MeshLambertMaterial({ color: 0xd2d3d5, side: THREE.DoubleSide });
    else { m = new THREE.MeshStandardMaterial(Object.assign({ side: THREE.DoubleSide }, base)); if (part.color != null) m.color.setHex(part.color); }
    if (part.mat === 'concrete' && see && !part.solid) { m.transparent = true; m.opacity = stress ? 0.42 : 0.3; m.depthWrite = false; }
    if ((part.mat === 'soil' || part.mat === 'soil2') && !(model.layers && opts.xray === false)) { m.transparent = true; m.opacity = stress && part.stress !== false ? 0.6 : 0.2; m.depthWrite = false; }
    if (part.opacity != null) { m.transparent = true; m.opacity = part.opacity; m.depthWrite = false; }
    if (part.emissive != null && m.emissive && !stress) { m.emissive.setHex(part.emissive); m.emissiveIntensity = part.emissiveIntensity || 0.8; }
    if (part.roughness != null && 'roughness' in m && !stress) m.roughness = part.roughness;
    if (part.metalness != null && 'metalness' in m && !stress) m.metalness = part.metalness;
    return m;
  }

  function buildLines() {
    clearLines();
    if (!group) return;
    const mesh = opts.view === 'stress' && !!stressNow();
    if (mesh && !showMesh) return;
    const st = stressNow();
    items.forEach((it) => {
      if (mesh && it.part.stress === false) return;
      if (!mesh && it.part.lines === false) return;      // parts that ask for no outline (rounded details)
      // No mesh on parts the shown field does not apply to (drawn grey).
      if (mesh) { const b = it.base, v = st.f(b[0], b[1], b[2], it.part, 1); if (v == null || !isFinite(v)) return; }
      const p = partLines(it.part, mesh);
      if (!p) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(p.slice(), 3));
      const dark = mesh ? 0x111111 : 0x252a31;
      const obj = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: dark, transparent: true, opacity: mesh ? 0.22 : it.mesh.material.transparent ? 0.28 : 0.42, depthWrite: false }));
      obj.renderOrder = 4;
      group.add(obj);
      lines.push({ part: it.part, obj, base: p });
    });
  }

  function computeRanges() {
    range = { main: [0, 0], rebar: [0, 0] }; rangeEnd = { main: [0, 0], rebar: [0, 0] };
    const st = stressNow();
    if (!st) return;
    // a model may fix the colour scale (a field that changes in Play, such as forces under a moving vehicle)
    if (Array.isArray(st.range)) { range.main = st.range.slice(); rangeEnd.main = st.range.slice(); return; }
    const lamTop = Math.max(1, model.lamEnd || 1);
    items.forEach(({ part, base }) => {
      if (part.stress === false) return;
      const k = grp(part);
      for (let i = 0; i < base.length; i += 3) {
        const v = st.f(base[i], base[i + 1], base[i + 2], part, 1), w = st.f(base[i], base[i + 1], base[i + 2], part, lamTop);
        if (v != null && isFinite(v)) { range[k][0] = Math.min(range[k][0], v); range[k][1] = Math.max(range[k][1], v); }
        if (w != null && isFinite(w)) { rangeEnd[k][0] = Math.min(rangeEnd[k][0], w); rangeEnd[k][1] = Math.max(rangeEnd[k][1], w); }
      }
    });
    // Unsigned fields start at zero; signed fields use a scale symmetric about zero (green), compression blue, tension red.
    ['main', 'rebar'].forEach((k) => [range, rangeEnd].forEach((r) => {
      if (!st.signed) r[k][0] = 0;
      else { const a = Math.max(Math.abs(r[k][0]), Math.abs(r[k][1])); r[k] = [-a, a]; }
    }));
    if (!(range.main[1] - range.main[0] > 0) && !(range.rebar[1] > 0)) { range.main = [0, 1]; rangeEnd.main = [0, 1]; }
  }
  const has = (r) => r && r[1] - r[0] > 0;

  function build() {
    clearModel();
    group = new THREE.Group();
    scene.add(group);
    const showRebar = !model.hasRebar || opts.rebar;
    const hide = new Set(opts.hide || []), layerOf = (p) => p.layer || (p.mat === 'soil' || p.mat === 'soil2' ? 'ground' : 'footing');
    if (model.shows && model.shows.length && !model.shows.some((x) => x.id === showSel)) showSel = model.showDefault || model.shows[0].id;
    const shown = model.parts.filter((p) => !(p.inner && !showRebar) && !(model.layers && hide.has(layerOf(p))) && (p.show == null || (opts.view !== 'stress' && p.show === showSel)) && !(opts.view === 'stress' && p.stressHide));
    findSkips(shown);
    shown.forEach((part) => {
      const geo = partGeom(part);
      const mesh = new THREE.Mesh(geo, material(part));
      if (part.mat === 'soil' || part.mat === 'soil2') mesh.renderOrder = -1;
      if (part.mat === 'concrete' && model.hasRebar && opts.rebar) mesh.renderOrder = 2;
      if (part.opacity != null && part.mat !== 'soil' && part.mat !== 'soil2') mesh.renderOrder = part.renderOrder != null ? part.renderOrder : 3;   // translucent parts after the opaque ones
      const opaque = !mesh.material.transparent;
      mesh.castShadow = opts.view !== 'stress' && opaque && !part.inner && part.mat !== 'soil' && part.mat !== 'soil2' && part.shadow !== false;
      mesh.receiveShadow = opaque;
      group.add(mesh);
      items.push({ part, mesh, base: Float32Array.from(geo.attributes.position.array) });
    });
    (model.cracks || []).forEach((c) => {
      const n = c.pts.length;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n - 1) * 6), 3));
      const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x16181b }));
      line.renderOrder = 5;
      group.add(line);
      cracks.push({ c, line });
    });
    (model.loads || []).forEach((l) => {
      const len = l.len || 0.3;
      const obj = new THREE.ArrowHelper(new THREE.Vector3(...l.dir).normalize(), new THREE.Vector3(), len, l.color != null ? l.color : 0xd9822b, len * 0.3, len * 0.18);
      group.add(obj);
      arrows.push({ l, obj, len });
      if (model.layers && hide.has('footing')) obj.visible = false;
    });
    buildLines();
    buildLabels();
    computeRanges();
    // Shadow catcher under the model; the shadow camera covers the model.
    const b = model.bounds, cx = (b[0][0] + b[1][0]) / 2, cz = (b[0][2] + b[1][2]) / 2, span = Math.max(b[1][0] - b[0][0], b[1][2] - b[0][2], b[1][1] - b[0][1], 0.5);
    ground.position.set(cx, b[0][1] - 0.002, cz); ground.scale.set(span * 4, span * 4, 1);
    // No shadow catcher under models standing in soil (the soil block is the ground there).
    ground.visible = model.ground !== false && opts.view !== 'stress' && !model.parts.some((p) => p.mat === 'soil' || p.mat === 'soil2');
    const sc = sun.shadow.camera, R = span * 1.2;
    sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 0.01; sc.far = span * 8; sc.updateProjectionMatrix();
    const cy = (b[0][1] + b[1][1]) / 2;
    sun.target.position.set(cx, cy, cz); sun.position.set(cx + span * 1.2, cy + span * 2.6, cz + span * 1.6);
  }

  function refit() {
    const key = (model.fitKey || JSON.stringify(model.bounds)) + '|' + viewKey + '|' + opts.view + '|' + (focusOn() ? 'f' : '');
    // Fit the model into the space right of the legend (unless it is minimized, moved, or stacked below on a phone).
    const W = host.clientWidth || 600;
    const beside = opts.view === 'stress' && stressNow() && lmode !== 'min' && !lpos && legend.style.display !== 'none' && getComputedStyle(legend).position === 'absolute';
    const f = beside ? Math.min(0.3, Math.round(((legend.offsetWidth + 16) / (2 * W)) * 50) / 50) : 0;
    if (key + '|' + f !== fitKey) { fitKey = key + '|' + f; fit(f, insets()); }
  }
  // The caption box (bottom) and the view buttons (top) lie over the canvas: keep the model clear of them.
  // The caption is measured while still (it grows by a line or two in Play), with room for three lines at least.
  let capH = 0;
  function insets() {
    const H = host.clientHeight || 400, over = (el) => el && getComputedStyle(el).position === 'absolute';
    if (!playing && over(hud)) capH = hud.style.display === 'none' ? 0 : hud.offsetHeight + 8;
    const fb = over(hud) ? Math.min(0.3, Math.max(capH, 72) / H) : 0;
    const ft = over(tools) ? Math.min(0.15, (tools.offsetTop + tools.offsetHeight + 4) / H) : 0;
    return [Math.round(fb * 50) / 50, Math.round(ft * 50) / 50];
  }
  // In the stress view the model is fitted into the area right of the legend.
  // A field may ask to be framed on part of the model (a footing slab rather than the soil block under it).
  function focusOn() { const st = opts.view === 'stress' && stressNow(); return !!(st && st.focus && model.focusBounds); }
  function fit(f, ins) {
    const [fb, ft] = ins || [0, 0];
    const b = focusOn() ? model.focusBounds : opts.view === 'stress' && model.stressBounds ? model.stressBounds : model.bounds; // [[x0,y0,z0],[x1,y1,z1]]
    const c = new THREE.Vector3((b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2, (b[0][2] + b[1][2]) / 2);
    const preset = VIEWS[viewKey] || (opts.view === 'stress' && model.stressView) || model.view || [0.9, 0.55, 1.3];
    const dir = new THREE.Vector3(...preset).normalize();
    camera.up.set(0, 1, 0);
    if (viewKey === 'top') camera.up.set(0, 0, -1);
    // Fit the eight corners of the bounding box in both the horizontal and the vertical field of view.
    camera.position.copy(c).addScaledVector(dir, 10);
    camera.lookAt(c);
    camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const tv0 = Math.tan((camera.fov * Math.PI) / 360), tv = tv0 * (1 - fb - ft), th = tv0 * camera.aspect * (1 - 2 * f);
    let dist = 0.1;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(b[i & 1][0], b[(i >> 1) & 1][1], b[(i >> 2) & 1][2]).sub(c);
      const x = p.dot(right), y = p.dot(up), z = p.dot(dir);
      dist = Math.max(dist, Math.abs(x) / th + z, Math.abs(y) / tv + z);
    }
    dist *= 1.18;
    const shift = right.clone().multiplyScalar(-f * 2 * dist * tv0 * camera.aspect).addScaledVector(up, -(fb - ft) * dist * tv0);
    c.add(shift);
    camera.position.copy(c).addScaledVector(dir, dist);
    camera.near = dist / 100; camera.far = dist * 20; camera.updateProjectionMatrix();
    controls.target.copy(c);
    controls.update();
  }

  // Apply the load state: displacements, stress colors, cracks, arrows.
  function apply(state) {
    lastState = state;
    const lamEnd = model.lamEnd || 1;
    const s = { lam: state.lam, lamEnd, r: lamEnd ? state.lam / lamEnd : 0, brk: state.brk, t: state.t == null ? 0 : state.t };
    // Models with motion 'cycle' get s.t (0 to 1 over the loop) and an optional frame(s) hook for moving parts.
    const cyc = model.motion === 'cycle';
    const fr = playing && typeof model.frame === 'function' ? model.frame(s) || {} : null;
    const st = opts.view === 'stress' && stressNow();
    const sc = playing ? rangeEnd : range;
    const lamS = playing ? state.lam : 1;
    const moving = playing && (cyc || state.lam > 0 || state.brk > 0);
    const move = (base, p, part) => {
      for (let i = 0; i < p.length; i += 3) {
        if (moving) { const d = model.disp(base[i], base[i + 1], base[i + 2], part, s); p[i] = base[i] + d[0]; p[i + 1] = base[i + 1] + d[1]; p[i + 2] = base[i + 2] + d[2]; }
        else { p[i] = base[i]; p[i + 1] = base[i + 1]; p[i + 2] = base[i + 2]; }
      }
    };
    items.forEach(({ part, mesh, base }) => {
      const geo = mesh.geometry, p = geo.attributes.position.array;
      move(base, p, part);
      geo.attributes.position.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      if (st && part.stress !== false) {
        const uv = geo.attributes.uv.array, r = sc[grp(part)] || [0, 1], lo = r[0], hi = r[1];
        for (let i = 0, j = 0; i < base.length; i += 3, j += 2) {
          const v = st.f(base[i], base[i + 1], base[i + 2], part, lamS, playing ? s : null);   // s: the loop state (cycle models use s.t)
          uv[j] = v == null || !isFinite(v) ? UV_NA : Math.max(0.0005, Math.min(0.9995, (v - lo) / ((hi - lo) || 1))) * UV_TOP; uv[j + 1] = 0.5;
        }
        geo.attributes.uv.needsUpdate = true;
      }
    });
    lines.forEach(({ part, obj, base }) => {
      move(base, obj.geometry.attributes.position.array, part);
      obj.geometry.attributes.position.needsUpdate = true;
      obj.geometry.computeBoundingSphere();
    });
    cracks.forEach(({ c, line }) => {
      const show = playing ? (c.brk != null ? state.brk >= c.brk : s.r >= c.at) : false;
      line.visible = show;
      if (!show) return;
      const grow = c.brk != null ? Math.min(1, (state.brk - c.brk) / 0.25 + 0.2) : Math.min(1, (s.r - c.at) / 0.12 + 0.15);
      const n = c.pts.length - 1, upto = Math.max(1, Math.ceil(grow * n));
      const arr = line.geometry.attributes.position.array;
      const part = { piece: c.piece, mat: 'concrete', crack: true };
      for (let k = 0; k < n; k++) {
        const a = c.pts[k], b = c.pts[k + 1];
        const pts = k < upto ? [a, b] : [a, a];
        pts.forEach((q, m) => { const d = model.disp(q[0], q[1], q[2], part, s); arr.set([q[0] + d[0], q[1] + d[1], q[2] + d[2]], (k * 2 + m) * 3); });
      }
      line.geometry.attributes.position.needsUpdate = true;
      line.geometry.computeBoundingSphere();
    });
    // Models with motion 'cycle' may grow their arrows: loadScale(s) (0 to 1) shortens every arrow while playing.
    const gsc = playing && cyc && typeof model.loadScale === 'function' ? Math.max(0.04, Math.min(1, model.loadScale(s))) : 1;
    arrows.forEach(({ l, obj, len }) => {
      const tip = l.p;
      if (cyc) obj.setLength(len * gsc, len * 0.3 * Math.max(gsc, 0.4), len * 0.18 * Math.max(gsc, 0.4));
      const d = playing ? model.disp(tip[0], tip[1], tip[2], { piece: l.piece, mat: 'load' }, s) : [0, 0, 0];
      const dir = new THREE.Vector3(...l.dir).normalize();
      obj.position.set(tip[0] + d[0], tip[1] + d[1], tip[2] + d[2]).addScaledVector(dir, -(l.len || 0.3) * (cyc ? gsc : 1));
      obj.visible = (!playing || state.lam > 0 || l.always) && !(model.layers && (opts.hide || []).includes('footing'));
    });
    if (fr && fr.parts) fr.parts.forEach((q) => items.forEach((it) => {
      if (it.part.id !== q.id) return;
      if (q.translate) it.mesh.position.set(q.translate[0], q.translate[1], q.translate[2]);
      if (q.visible != null) it.mesh.visible = q.visible;
    }));
    if (!playing) items.forEach((it) => { if (it.part.id != null) { it.mesh.position.set(0, 0, 0); it.mesh.visible = it.part.hidden !== true; } });
    // HUD
    const out = [];
    if (playing && cyc) {
      const lines = typeof model.hud === 'function' ? model.hud(s) : null;
      (lines || []).forEach((l) => out.push(esc(l)));
      if (fr && fr.labels) fr.labels.forEach((l) => out.push(esc(l)));
      if (model.ampText) out.push('<span class="muted">' + esc(model.ampText) + '</span>');
    } else if (playing) {
      if (model.fails) {
        if (state.phase === 'break' || state.phase === 'broken') out.push('<b class="bad">' + esc(model.failText) + '</b>');
        else out.push('Load: ' + Math.round(state.lam * 100) + '% of the design load' + (state.lam >= 1 && lamEnd > 1 ? ' (design load passed)' : ''));
      } else out.push('Load: ' + Math.round(state.lam * 100) + '% of the design load');
      if (model.ampText) out.push('<span class="muted">' + esc(model.ampText) + '</span>');
    } else if (st && st.note) out.push('<span class="muted">' + esc(st.note) + '</span>');
    else if (model.note) out.push('<span class="muted">' + esc(model.note) + '</span>');
    hud.innerHTML = out.join('<br>');
    hud.style.display = out.length ? '' : 'none';
  }

  function drawLegend() {
    const st = opts.view === 'stress' && model && stressNow();
    legend.style.display = st ? '' : 'none';
    syncTools();
    if (!st) return;
    legend.className = 'vz-legend vz-' + lmode;
    bSize.textContent = lmode === 'full' ? '⤡' : '⤢';
    bSize.title = lmode === 'full' ? 'Compact legend' : 'Full legend (drag the corner to resize)';
    bSize.setAttribute('aria-label', bSize.title);
    bSize.style.display = lmode === 'min' ? 'none' : '';
    bMin.textContent = lmode === 'min' ? '+' : '–';
    bMin.title = lmode === 'min' ? 'Show the legend' : 'Minimize the legend';
    bMin.setAttribute('aria-label', bMin.title);
    if (lpos) { legend.style.left = lpos[0] + 'px'; legend.style.top = lpos[1] + 'px'; }
    lTitle.textContent = lmode === 'min' ? 'Legend' : st.label;
    // Field selector when the model has more than one stress map.
    const fl = fields();
    if (fl.length > 1 && lmode !== 'min') {
      lField.innerHTML = '<select class="vz-fsel" aria-label="Quantity shown">' + fl.map((x, i) => '<option value="' + i + '"' + (i === field ? ' selected' : '') + '>' + esc(x.name || x.label) + '</option>').join('') + '</select>';
      lField.querySelector('select').addEventListener('change', (e) => { field = Number(e.target.value); computeRanges(); drawLegend(); buildLines(); apply(lastState); refit(); if (!playing) draw(); });
      lField.style.display = '';
    } else { lField.innerHTML = ''; lField.style.display = 'none'; }
    if (lmode === 'min') { lBody.innerHTML = ''; return; }
    const sc = playing ? rangeEnd : range;
    const fq = opts.fq || ((v) => v.toFixed(1));
    const unit = esc(fq(1, st.q, true).replace(/^[-\d.,\s]+/, ''));
    const bars = has(range.rebar) && (!model.hasRebar || opts.rebar);
    const note = '<div class="vz-lu">' + unit + (st.signed ? (st.signNote != null ? st.signNote : ' (+ tension, − compression)') : '') + (model.motion === 'cycle' ? '' : playing ? ', scale up to the failure load' : ', at the design load') + '</div>';
    if (lmode === 'compact') {
      const strip = (title, r) => '<div class="vz-cs">' + (title ? '<span class="vz-ct">' + esc(title) + '</span>' : '') +
        '<span class="vz-cb">' + Array.from({ length: BANDS }, (_, i) => '<i style="background:' + css(bandColor(i)) + '"></i>').join('') + '</span>' +
        '<span class="vz-cl"><span>' + esc(fq(r[0], st.q, false)) + '</span>' + (r[0] < 0 && r[1] > 0 ? '<span>' + esc(fq(0, st.q, false)) + '</span>' : '') + '<span>' + esc(fq(r[1], st.q, false)) + '</span></span></div>';
      lBody.innerHTML = note + (has(sc.main) ? strip(bars ? (model.mainName || 'Concrete') : '', sc.main) : '') + (bars ? strip('Bars', sc.rebar) : '');
      return;
    }
    const scale = (title, r) => {
      const rows = [];
      for (let i = BANDS - 1; i >= 0; i--) rows.push('<div class="vz-row"><span class="vz-sw" style="background:' + css(bandColor(i)) + '"></span><span>' + esc(fq(r[0] + ((r[1] - r[0]) * (i + 1)) / BANDS, st.q, false)) + '</span></div>');
      rows.push('<div class="vz-row"><span class="vz-sw vz-none"></span><span>' + esc(fq(r[0], st.q, false)) + '</span></div>');
      return '<div class="vz-scale">' + (title ? '<div class="vz-lu">' + esc(title) + '</div>' : '') + rows.join('') + '</div>';
    };
    lBody.innerHTML = note + '<div class="vz-scales">' + (has(sc.main) ? scale(bars ? (model.mainName || 'Concrete') : '', sc.main) : '') + (bars ? scale('Bars', sc.rebar) : '') + '</div>';
  }

  function buildLabels() {
    labLayer.innerHTML = ''; labs = [];
    if (!model || opts.view === 'stress' || !Array.isArray(model.labels)) return;
    model.labels.forEach((l) => { const d = document.createElement('div'); d.className = 'vz-lab' + (l.kind ? ' vz-lab-' + l.kind : ''); d.textContent = l.text; labLayer.appendChild(d); labs.push({ l, d }); });
  }
  const tmpV = new THREE.Vector3();
  function placeLabels() {
    if (!labs.length) return;
    const W = canvas.clientWidth, H = canvas.clientHeight, ox = canvas.offsetLeft, oy = canvas.offsetTop;
    labs.forEach(({ l, d }) => {
      tmpV.set(l.p[0], l.p[1], l.p[2]).project(camera);
      const show = tmpV.z < 1 && tmpV.x > -1.05 && tmpV.x < 1.05 && tmpV.y > -1.05 && tmpV.y < 1.05 && !(playing && l.hideInPlay) && !(l.show && model.shows && l.show !== showSel);
      d.style.display = show ? '' : 'none';
      if (show) { d.style.left = ox + ((tmpV.x + 1) / 2) * W + 'px'; d.style.top = oy + ((1 - tmpV.y) / 2) * H + 'px'; }
    });
  }
  function draw() { renderer.render(scene, camera); placeLabels(); }
  function frame(now) {
    if (!playing) return;
    tNow = (now - t0) / 1000;
    apply(timeline(tNow, model.lamEnd || 1, model.fails));
    draw();
    raf = requestAnimationFrame(frame);
  }

  return {
    canvas,
    update(m, o) {
      const rebuild = m !== model || o.view !== opts.view || o.rebar !== opts.rebar || o.xray !== opts.xray || String(o.hide || '') !== String(opts.hide || '');
      const wasPlaying = playing;
      if (m !== model) {
        // Keep the chosen stress field when the same module is recalculated.
        const key = m ? (m.stresses || []).map((x) => x.label).join('|') : '';
        if (key !== fieldKey) { field = 0; fieldKey = key; }
        if (!m || !model || m.fitKey !== model.fitKey) viewKey = 'iso';
      }
      model = m; opts = Object.assign({}, o);
      if (!model) { playing = false; cancelAnimationFrame(raf); clearModel(); draw(); return; }
      if (bg !== o.bg) { bg = o.bg; scene.background = new THREE.Color(o.bg || '#f4f5f7'); }
      size();
      if (rebuild) build();
      playing = !!o.playing;
      drawLegend();
      refit();
      if (playing && !wasPlaying) { t0 = performance.now() - tNow * 1000; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); }
      if (!playing) { cancelAnimationFrame(raf); tNow = 0; apply({ lam: 1, brk: 0, phase: 'static' }); draw(); }
    },
    // For tests: jump to a time in the loop and draw it.
    seek(t) { if (!model) return null; const s = timeline(t, model.lamEnd || 1, model.fails); const was = playing; playing = true; apply(s); draw(); playing = was; return s; },
    setView(k) { viewKey = VIEWS[k] !== undefined ? k : 'iso'; fitKey = ''; if (model) { refit(); syncTools(); draw(); } },
    setField(i) { field = i; if (model) { computeRanges(); drawLegend(); buildLines(); apply(lastState); refit(); draw(); } },
    png() { draw(); return canvas.toDataURL('image/png'); },
    // For tests: the meshes with their parts.
    debugItems: () => items.map((it) => ({ part: it.part, pos: it.mesh.geometry.attributes.position.array, uv: it.mesh.geometry.attributes.uv.array })),
    dispose() { cancelAnimationFrame(raf); if (ro) ro.disconnect(); clearModel(); tex.dispose(); if (envTex) envTex.dispose(); controls.dispose(); renderer.dispose(); host.innerHTML = ''; }
  };
}

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }
