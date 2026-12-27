import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Pomocnicze bryły i UV dla mebli/roślin/ram. Dwie zasady:
//  1. UV liczone są W METRACH (metricUV) — splot tkaniny czy słoje mają tę
//     samą skalę na każdym elemencie, zamiast rozciągać się na jego ściankę.
//  2. Każdy element dostaje losowe przesunięcie tekstury, więc dwie listwy
//     czy poduchy obok siebie nigdy nie mają identycznego rysunku.

// Własny generator (nie Math.random) — wystrój jest identyczny przy każdym wejściu.
let _seed = 20260903;
export function rnd(a = 0, b = 1) {
  _seed = (_seed * 1664525 + 1013904223) >>> 0;
  return a + (b - a) * (_seed / 4294967296);
}

/** Ustawia generator na sztywno — dla elementów budowanych w kolejności zależnej od sieci. */
export function reseed(n) { _seed = (n * 2654435761 + 20260903) >>> 0; }

const AX = ['x', 'y', 'z'];

/** UV w metrach, rzut pudełkowy per trójkąt. `grain` = oś, wzdłuż której biegnie U (słoje). */
export function metricUV(geometry, grain = 'x', offset = [rnd(0, 4), rnd(0, 4)]) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const p = g.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  const gi = AX.indexOf(grain);
  for (let i = 0; i < p.count; i += 3) {
    for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(p, i + k);
    n.subVectors(v[1], v[0]).cross(e.subVectors(v[2], v[0]));
    const a = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    const ni = a.indexOf(Math.max(...a));
    const rest = [0, 1, 2].filter((k) => k !== ni);
    const ui = rest.includes(gi) ? gi : rest[0];
    const vi = rest.find((k) => k !== ui);
    for (let k = 0; k < 3; k++) {
      uv[(i + k) * 2] = v[k].getComponent(ui) + offset[0];
      uv[(i + k) * 2 + 1] = v[k].getComponent(vi) + offset[1];
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Jednolity odcień elementu zapisany w kolorach wierzchołków (materiał: vertexColors). */
export function tint(geometry, r, g = r, b = r) {
  const n = geometry.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b; }
  geometry.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geometry;
}

export const merge = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));

function smooth(geometry) {
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('normal');
  const m = mergeVertices(geometry, 1e-5);
  m.computeVertexNormals();
  return m;
}

/** Miękka poducha: zaokrąglone pudełko z wypukłym lico, fałdami i lekkim wgnieceniem. */
export function puff(w, h, d, { r = 0.04, bulge = 0.02, wrinkle = 0.003, sag = 0 } = {}) {
  const R = Math.min(r, w / 2 - 0.004, h / 2 - 0.004, d / 2 - 0.004);
  const seg = (l) => Math.max(5, Math.min(16, Math.round(l / 0.055)));
  const g = new THREE.BoxGeometry(2, 2, 2, seg(w), seg(h), seg(d));
  const p = g.attributes.position, half = [w / 2, h / 2, d / 2];
  const q = new THREE.Vector3(), inner = new THREE.Vector3(), dir = new THREE.Vector3();
  const f = [rnd(0, 6), rnd(0, 6), rnd(0, 6), rnd(0, 6)];
  const sx = rnd(-0.15, 0.15) * w, sz = rnd(-0.1, 0.1) * d;
  // Oś najcieńsza = kierunek "puszenia" poduchy
  const t = half.indexOf(Math.min(...half)), A = [0, 1, 2].filter((k) => k !== t);
  for (let i = 0; i < p.count; i++) {
    q.fromBufferAttribute(p, i);
    for (let k = 0; k < 3; k++) q.setComponent(k, Math.sin(q.getComponent(k) * Math.PI / 2) * half[k]); // gęściej przy krawędziach
    for (let k = 0; k < 3; k++) inner.setComponent(k, THREE.MathUtils.clamp(q.getComponent(k), -half[k] + R, half[k] - R));
    dir.subVectors(q, inner).normalize();
    q.copy(inner).addScaledVector(dir, R);
    const a = q.getComponent(A[0]) / half[A[0]], b = q.getComponent(A[1]) / half[A[1]];
    const dome = Math.max(0, 1 - a * a) ** 0.6 * Math.max(0, 1 - b * b) ** 0.6;
    const side = q.getComponent(t) / half[t];
    const x = q.x, y = q.y, z = q.z;
    const fold = Math.sin(x * 23 + Math.sin(z * 11 + f[0]) * 1.8 + f[1]) * Math.sin(z * 17 + y * 13 + f[2])
      + 0.6 * Math.sin(x * 9 - z * 31 + y * 19 + f[3]);
    let push = side * (bulge * dome) + Math.sign(side) * wrinkle * fold * (0.35 + 0.65 * Math.abs(side));
    if (sag && side > 0) push -= sag * Math.exp(-(((x - sx) / (w * 0.28)) ** 2 + ((z - sz) / (d * 0.3)) ** 2));
    q.setComponent(t, q.getComponent(t) + push);
    p.setXYZ(i, q.x, q.y, q.z);
  }
  return metricUV(smooth(g), w >= d ? 'x' : 'z');
}

/** Lamówka (szew) — cienka rurka po obrysie zaokrąglonego prostokąta w płaszczyźnie XZ. */
export function piping(w, d, y, r = 0.045, thick = 0.0055) {
  const pts = [], hw = w / 2, hd = d / 2;
  for (const [cx, cz, a0] of [[hw - r, hd - r, 0], [-hw + r, hd - r, 1], [-hw + r, -hd + r, 2], [hw - r, -hd + r, 3]]) {
    for (let k = 0; k <= 3; k++) {
      const a = (a0 + k / 3) * Math.PI / 2;
      pts.push(new THREE.Vector3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r));
    }
  }
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.1);
  return metricUV(new THREE.TubeGeometry(curve, 56, thick, 5, true));
}

/** Zwężający się konar po krzywej przez zadane punkty, z nieregularnym przekrojem. */
export function limb(points, radii, { radial = 10, seg = 20, rough = 0.12, vScale = 2.2 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const fr = curve.computeFrenetFrames(seg, false), len = curve.getLength();
  const pos = [], uv = [], idx = [], P = new THREE.Vector3(), N = new THREE.Vector3();
  const ph = rnd(0, 6);
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, k = t * (radii.length - 1), a = Math.min(Math.floor(k), radii.length - 2);
    const r = THREE.MathUtils.lerp(radii[a], radii[a + 1], k - a);
    curve.getPointAt(t, P);
    for (let j = 0; j <= radial; j++) {
      const an = (j / radial) * Math.PI * 2;
      const rr = r * (1 + rough * (Math.sin(an * 3 + t * 7 + ph) * 0.6 + Math.sin(an * 5 - t * 13 + ph) * 0.4));
      N.copy(fr.normals[i]).multiplyScalar(Math.cos(an)).addScaledVector(fr.binormals[i], Math.sin(an));
      pos.push(P.x + N.x * rr, P.y + N.y * rr, P.z + N.z * rr);
      uv.push(j / radial, t * len * vScale);
    }
  }
  const w = radial + 1;
  for (let i = 0; i < seg; i++) for (let j = 0; j < radial; j++) {
    const a = i * w + j;
    idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Liść-wstęga: złożony w V wzdłuż nerwu, wygięty pod własnym ciężarem.
 *  Rośnie z (0,0,0); `elev` = kąt nad poziomem, `az` = kierunek, `droop` = opadanie. */
export function blade({ len, width, elev, az, droop, variant, shade }) {
  const rows = 9, pos = [], uv = [], idx = [], col = [];
  let x = 0, y = 0, a = elev;
  const twist = rnd(-0.5, 0.5);
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const w = width / 2 * Math.min(1, 0.55 + t * 3) * (1 - t ** 2.6) + 0.0006;
    const nx = -Math.sin(a), ny = Math.cos(a), lift = w * 0.55; // rynienka
    const tw = twist * t;
    for (const s of [-1, 0, 1]) {
      const up = Math.abs(s) * lift + s * w * Math.sin(tw);
      const px = x + nx * up, py = y + ny * up, pz = s * w * Math.cos(tw);
      pos.push(px * Math.cos(az) + pz * Math.sin(az), py, -px * Math.sin(az) + pz * Math.cos(az));
      uv.push((variant + 0.5 + s * 0.44) / 4, t * 0.99 + 0.005);
      col.push(...shade);
    }
    x += Math.cos(a) * len / rows; y += Math.sin(a) * len / rows;
    a -= droop / rows * (0.4 + 1.2 * t);
  }
  for (let i = 0; i < rows; i++) for (const j of [0, 1]) {
    const k = i * 3 + j;
    idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Chmura drobnych listków (bonsai) — jedna siatka zamiast kilkunastu kul. */
export function foliage(cx, cy, cz, rx, ry, rz, count) {
  const pos = [], nor = [], col = [];
  const o = new THREE.Vector3(), n = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const a = rnd(0, Math.PI * 2), h = rnd(-0.55, 1), s = Math.sqrt(1 - h * h), k = rnd(0.72, 1.06) * (1 + 0.13 * Math.sin(a * 4 + cx * 40));
    n.set(Math.cos(a) * s, h, Math.sin(a) * s);
    o.set(cx + n.x * rx * k, cy + n.y * ry * k, cz + n.z * rz * k);
    t.set(n.x + rnd(-0.7, 0.7), n.y + rnd(-0.2, 1.1), n.z + rnd(-0.7, 0.7)).normalize();   // orientacja listka
    u.set(rnd(-1, 1), rnd(-0.6, 0.6), rnd(-1, 1)).cross(t).normalize();
    v.crossVectors(t, u);
    const L = rnd(0.009, 0.0165), W = L * 0.52;
    const A = [o.x - u.x * L, o.y - u.y * L, o.z - u.z * L], B = [o.x + v.x * W, o.y + v.y * W, o.z + v.z * W];
    const C = [o.x + u.x * L, o.y + u.y * L, o.z + u.z * L], D = [o.x - v.x * W, o.y - v.y * W, o.z - v.z * W];
    pos.push(...A, ...D, ...C, ...A, ...C, ...B);
    n.lerp(t, 0.45).normalize();
    const depth = 0.45 + 0.55 * THREE.MathUtils.clamp((k - 0.7) / 0.35, 0, 1) * (0.6 + 0.4 * h);
    const dry = rnd() > 0.94, y = rnd(0, 1);
    const c = dry ? [0.42, 0.30, 0.09] : [0.075 + 0.10 * y, 0.20 + 0.12 * y, 0.045 + 0.03 * y];
    for (let q = 0; q < 6; q++) { nor.push(n.x, n.y, n.z); col.push(c[0] * depth, c[1] * depth, c[2] * depth); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Rama z profilowanej listwy, cięta pod kątem 45°. profile: [odsunięcie od obrazu, z][] */
export function mitredFrame(w, h, profile) {
  const pos = [], uv = [];
  const corner = (k, a) => [[-1, -1], [1, -1], [1, 1], [-1, 1]][k % 4].map((s, i) => s * ((i ? h : w) / 2 + a));
  for (let k = 0; k < 4; k++) {
    const off = [rnd(0, 3), rnd(0, 3)], ax = k % 2;
    let run = 0;
    for (let i = 0; i < profile.length - 1; i++) {
      const [a0, z0] = profile[i], [a1, z1] = profile[i + 1];
      const step = Math.hypot(a1 - a0, z1 - z0);
      const A = corner(k, a0), B = corner(k + 1, a0), C = corner(k + 1, a1), D = corner(k, a1);
      const push = (P, z, v) => { pos.push(P[0], P[1], z); uv.push(P[ax] + off[0], v + off[1]); };
      push(A, z0, run); push(D, z1, run + step); push(C, z1, run + step);
      push(A, z0, run); push(C, z1, run + step); push(B, z0, run);
      run += step;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
