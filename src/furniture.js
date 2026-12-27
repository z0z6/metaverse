import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { rnd, metricUV, tint, merge, puff, piping, limb, blade, foliage } from './detail.js';
import {
  FABRIC, FABRIC_ACCENT, WOOD, BRASS, GLASS, CERAMIC, SOIL, PEBBLE, CANE, BARK, LEAF, NEEDLES, woodMaterial,
} from './materials.js';

const RUG_TOP = 0.02; // wszystkie meble i donice stoją na dywanach (grubość z room.js)

const mesh = (geo, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
};

function rboxGeo(w, h, d, radius = 0.03, grain = 'x') {
  const r = Math.min(radius, w / 2 - 0.005, h / 2 - 0.005, d / 2 - 0.005);
  return metricUV(new RoundedBoxGeometry(w, h, d, 3, Math.max(r, 0.003)), grain);
}

function rbox(w, h, d, mat, radius = 0.03, grain = 'x') {
  const g = rboxGeo(w, h, d, radius, grain);
  if (mat.vertexColors) tint(g, rnd(0.88, 1.1));
  return new THREE.Mesh(g, mat);
}

// Toczona noga: słoje w pionie, u dołu mosiężna skuwka
function buildLeg(group, x, z, h, rTop, rBottom, ferrule = 0.035) {
  const wood = metricUV(new THREE.CylinderGeometry(rTop, rBottom, h - ferrule, 14), 'y');
  group.add(mesh(tint(wood, rnd(0.85, 1.05)), WOOD, x, ferrule + (h - ferrule) / 2, z));
  group.add(mesh(new THREE.CylinderGeometry(rBottom * 1.08, rBottom * 0.98, ferrule, 14), BRASS, x, ferrule / 2, z));
}

// Wspólne wymiary tapicerki. Bryła zewnętrzna jest taka jak dawniej (te same
// kolizje), ale siedzisko to teraz korpus na nóżkach + osobne, miękkie poduchy.
const SEAT_H = 0.42, BACK_H = 0.85, SEAT_D = 0.85, ARM_W = 0.18, BACK_T = 0.18, ARM_H = 0.60;
const LIFT = 0.075;           // prześwit pod korpusem
const BODY_TOP = 0.27;        // góra korpusu = spód poduch

function body(group, w, d, x, z, mat = FABRIC) {
  group.add(mesh(rboxGeo(w, BODY_TOP - LIFT, d, 0.03, w > d ? 'x' : 'z'), mat, x, (BODY_TOP + LIFT) / 2, z));
}

function seatCushion(group, w, d, x, z) {
  const h = SEAT_H - BODY_TOP + 0.02, y = BODY_TOP + h / 2 + 0.002;
  group.add(mesh(puff(w - 0.008, h, d - 0.008, { r: 0.045, bulge: 0.022, wrinkle: 0.0026, sag: rnd(0.006, 0.02) }), FABRIC, x, y, z));
  group.add(mesh(merge([piping(w - 0.012, d - 0.012, h / 2 - 0.022), piping(w - 0.012, d - 0.012, -h / 2 + 0.022)]), FABRIC_ACCENT, x, y, z));
}

// Poducha oparcia, lekko odchylona; rotY obraca ją dla drugiego ramienia narożnika
function backCushion(group, w, x, z, rotY = 0) {
  const h = 0.42, holder = new THREE.Group();
  holder.position.set(x, SEAT_H + h / 2 + 0.005, z);
  holder.rotation.y = rotY;
  const c = mesh(puff(w - 0.012, h, 0.16, { r: 0.06, bulge: 0.035, wrinkle: 0.0045 }), FABRIC);
  c.rotation.set(-0.13 + rnd(-0.02, 0.02), 0, rnd(-0.012, 0.012));
  holder.add(c);
  group.add(holder);
}

function arm(group, w, d, x, z) {
  group.add(mesh(puff(w, ARM_H - LIFT, d, { r: 0.045, bulge: 0.006, wrinkle: 0.0018 }), FABRIC_ACCENT, x, (ARM_H + LIFT) / 2, z));
}

// Fotel (w ~0.9) lub sofa (w ~2.0) — geometria ułożona TAK, żeby żadne dwie
// bryły nie dzieliły dokładnie tej samej, skierowanej w tę samą stronę
// powierzchni (to właśnie powodowało migotanie jak przy ramach/dywanie).
function buildSeat(w) {
  const g = new THREE.Group();
  const innerW = w - ARM_W * 2, n = w > 1.5 ? 2 : 1, cw = innerW / n;

  body(g, innerW, SEAT_D - 0.02, 0, 0);
  const back = rboxGeo(innerW - 0.004, BACK_H - BODY_TOP, BACK_T, 0.05);
  g.add(mesh(back, FABRIC_ACCENT, 0, (BACK_H + BODY_TOP) / 2, -SEAT_D / 2 + BACK_T / 2));
  for (const side of [-1, 1]) arm(g, ARM_W, SEAT_D, side * (innerW / 2 + ARM_W / 2), 0);

  const sd = SEAT_D - BACK_T;
  for (let i = 0; i < n; i++) {
    const x = -innerW / 2 + cw * (i + 0.5);
    seatCushion(g, cw, sd, x, BACK_T / 2 + 0.004);
    backCushion(g, cw, x, -SEAT_D / 2 + BACK_T + 0.075);
  }
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    buildLeg(g, sx * (w / 2 - 0.1), sz * (SEAT_D / 2 - 0.08), LIFT + 0.01, 0.026, 0.02, 0.02);
  }
  return g;
}

export function buildCoffeeTable(w = 1.1, d = 0.6) {
  const g = new THREE.Group();
  g.add(mesh(tint(rboxGeo(w, 0.05, d, 0.012), 1), WOOD, 0, 0.42));
  // Oskrzynia pod blatem
  const ap = 0.055, y = 0.42 - 0.025 - ap / 2;
  g.add(mesh(tint(merge([
    metricUV(new THREE.BoxGeometry(w - 0.18, ap, 0.02).translate(0, 0, d / 2 - 0.08)),
    metricUV(new THREE.BoxGeometry(w - 0.18, ap, 0.02).translate(0, 0, -d / 2 + 0.08)),
    metricUV(new THREE.BoxGeometry(0.02, ap, d - 0.2).translate(w / 2 - 0.07, 0, 0), 'z'),
    metricUV(new THREE.BoxGeometry(0.02, ap, d - 0.2).translate(-w / 2 + 0.07, 0, 0), 'z'),
  ]), 0.85), WOOD, 0, y));

  g.add(mesh(rboxGeo(w - 0.1, 0.012, d - 0.1, 0.005), GLASS, 0, 0.42 + 0.025 + 0.007));

  const lx = w / 2 - 0.07, lz = d / 2 - 0.08;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) buildLeg(g, sx * lx, sz * lz, 0.4, 0.027, 0.018);
  return g;
}

// Zestaw wypoczynkowy (sofa + 2 fotele + stolik)
export function buildLoungeSet(scene, centerX, centerZ = 0) {
  const group = new THREE.Group();
  group.position.set(centerX, RUG_TOP, centerZ);

  const sofa = buildSeat(2.0);
  sofa.position.set(0, 0, -1.1);
  group.add(sofa);

  // Fotele minimalnie przekręcone — jakby ktoś z nich niedawno wstał
  const chairL = buildSeat(0.9);
  chairL.rotation.y = Math.PI / 2 - 0.05;
  chairL.position.set(-1.35, 0, 0.35);
  group.add(chairL);

  const chairR = buildSeat(0.9);
  chairR.rotation.y = -Math.PI / 2 + 0.07;
  chairR.position.set(1.35, 0, 0.35);
  group.add(chairR);

  const table = buildCoffeeTable();
  table.position.set(0, 0, 0.3);
  group.add(table);

  scene.add(group);
  return group;
}

// Kanapa narożna w kształcie L. Otwarta w stronę wnętrza pokoju, oparta
// plecami o dwie krawędzie: x=0 (ramię B) i z=0 (ramię A).
export function buildCornerSofa(scene, x, z, armA = 2.6, armB = 2.0, rotY = 0) {
  const group = new THREE.Group();
  group.position.set(x, RUG_TOP, z);
  group.rotation.y = rotY;

  const D = SEAT_D, T = BACK_T;

  // Korpus: róg + dwa ramiona — stykają się krawędziami, nie zachodzą na siebie
  body(group, D, D, D / 2, D / 2);
  body(group, armA - D - ARM_W, D - 0.02, D + (armA - D - ARM_W) / 2, D / 2);
  body(group, D - 0.02, armB - D - ARM_W, D / 2, D + (armB - D - ARM_W) / 2);

  // Oparcie: jeden panel na całej długości ramienia A, drugi na wystającej części B
  const bh = BACK_H - BODY_TOP, by = (BACK_H + BODY_TOP) / 2;
  group.add(mesh(rboxGeo(armA - ARM_W, bh, T, 0.05), FABRIC_ACCENT, (armA - ARM_W) / 2, by, T / 2));
  group.add(mesh(rboxGeo(T, bh, armB - T - ARM_W, 0.05, 'z'), FABRIC_ACCENT, T / 2, by, T + (armB - T - ARM_W) / 2));

  // Podłokietniki na dwóch otwartych końcach — odrobinę większe niż siedzisko
  const EPS = 0.02;
  arm(group, ARM_W, D + EPS * 2, armA - ARM_W / 2 + EPS, D / 2);
  arm(group, D + EPS * 2, ARM_W, D / 2, armB - ARM_W / 2 + EPS);

  // Poduchy: narożna + po kilka na każdym ramieniu
  const sd = D - T, mid = T + sd / 2, bz = T + 0.075;
  seatCushion(group, sd, sd, mid, mid);
  const row = (len, put) => {
    const n = Math.max(1, Math.round(len / 0.95)), cw = len / n;
    for (let i = 0; i < n; i++) put(cw, D + cw * (i + 0.5));
  };
  row(armA - D - ARM_W, (cw, c) => { seatCushion(group, cw, sd, c, mid + 0.004); backCushion(group, cw, c, bz); });
  row(armB - D - ARM_W, (cw, c) => { seatCushion(group, sd, cw, mid + 0.004, c); backCushion(group, cw, bz, c, Math.PI / 2); });
  backCushion(group, sd - 0.17, T + 0.17 + (sd - 0.17) / 2, bz);
  backCushion(group, sd - 0.17, bz, T + 0.17 + (sd - 0.17) / 2, Math.PI / 2);

  for (const [fx, fz] of [
    [0.1, 0.1], [armA - 0.1, 0.1], [armA - 0.1, D - 0.1], [0.1, armB - 0.1], [D - 0.1, armB - 0.1],
    [armA / 2, D - 0.1], [D - 0.1, armB / 2],
  ]) buildLeg(group, fx, fz, LIFT + 0.01, 0.028, 0.022, 0.02);

  // Stolik kawowy budowany i pozycjonowany z main.js (potrzebuje obrotu/rozmiaru
  // dopasowanego do konkretnego skrzydła sofy)

  scene.add(group);
  return { group, footprint: { armA, armB, depth: D, armW: ARM_W } };
}

// --- Donice ---
function buildPot(g, rTop, rBottom, h) {
  const t = 0.028, V = (r, y) => new THREE.Vector2(r, y);
  const pts = [V(0.001, 0.012), V(rBottom * 0.86, 0.012), V(rBottom * 0.9, 0), V(rBottom * 0.98, 0.006)];
  for (let i = 0; i <= 8; i++) { // lekko wybrzuszony brzusiec z delikatnymi śladami toczenia
    const k = i / 8;
    pts.push(V(THREE.MathUtils.lerp(rBottom, rTop, k) + Math.sin(k * Math.PI) * 0.018 + (i % 2) * 0.0015, 0.02 + (h - 0.075) * k));
  }
  pts.push(V(rTop + 0.016, h - 0.045), V(rTop + 0.024, h - 0.03), V(rTop + 0.024, h - 0.006), V(rTop + 0.014, h + 0.008),
    V(rTop - t * 0.6, h + 0.006), V(rTop - t, h - 0.01), V(rTop - t, h - 0.12));
  g.add(mesh(new THREE.LatheGeometry(pts, 44), CERAMIC));
  // Podstawka
  const s = [V(0.001, 0.004), V(rBottom + 0.05, 0.004), V(rBottom + 0.075, 0.03), V(rBottom + 0.066, 0.032), V(rBottom + 0.045, 0.012), V(0.001, 0.011)];
  g.add(mesh(new THREE.LatheGeometry(s, 36), CERAMIC));

  // Ziemia: nierówna, usypana ku środkowi, z kamykami
  const R = rTop - t + 0.002, soil = new THREE.RingGeometry(0.002, R, 28, 6).rotateX(-Math.PI / 2);
  const p = soil.attributes.position, a = rnd(0, 6);
  const height = (x, z) => 0.022 * (1 - Math.hypot(x, z) / R) + 0.007 * Math.sin(x * 31 + a) * Math.cos(z * 27 - a);
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
  soil.computeVertexNormals();
  const y0 = h - 0.035;
  g.add(mesh(metricUV(soil), SOIL, 0, y0));

  const stones = [];
  for (let i = 0; i < 16; i++) {
    const r = rnd(0.008, 0.022), ang = rnd(0, 6.28), rad = Math.sqrt(rnd(0.15, 0.85)) * R;
    const st = new THREE.IcosahedronGeometry(r, 1);
    st.scale(rnd(0.8, 1.3), rnd(0.45, 0.7), rnd(0.8, 1.2)).rotateY(rnd(0, 3));
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    st.translate(x, height(x, z) + r * 0.3, z);
    const c = rnd(0.12, 0.5);
    stones.push(tint(st, c, c * rnd(0.88, 0.98), c * rnd(0.74, 0.95)));
  }
  g.add(mesh(merge(stones), PEBBLE, 0, y0));
}

// --- Egzotyczna roślina (dracena) ---
function buildCane(baseY, height, tilt, leafCount = 20) {
  const g = new THREE.Group();
  g.position.y = baseY;
  g.rotation.z = tilt;
  const b = rnd(0.02, 0.05) * (tilt < 0 ? 1 : -1), c = rnd(-0.03, 0.03);
  g.add(new THREE.Mesh(limb(
    [[0, -0.06, 0], [b, height * 0.3, c], [b * 0.7, height * 0.65, -c], [0, height, 0]],
    [0.040, 0.034, 0.030, 0.026], { radial: 12, seg: 22, rough: 0.07, vScale: 2.6 }), CANE));

  // Pióropusz: liście w spirali (złoty kąt), od starych i zwisających przy
  // nasadzie po młode, sterczące w środku. Jedna scalona siatka na łodygę.
  const leaves = [], n = Math.round(leafCount * 1.9);
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1), old = 1 - k;
    const dead = i < 3;
    const s = rnd(0.82, 1.12);
    const leaf = blade({
      len: (0.40 + 0.28 * Math.sin(k * Math.PI * 0.85 + 0.35)) * rnd(0.9, 1.12), width: rnd(0.040, 0.054),
      elev: dead ? -0.5 : THREE.MathUtils.lerp(0.05, 1.42, k ** 0.8) + rnd(-0.1, 0.1),
      az: i * 2.39996 + rnd(-0.15, 0.15), droop: dead ? 0.9 : 0.75 + old * 1.1 + rnd(-0.15, 0.25),
      variant: Math.floor(rnd(0, 3.999)),
      shade: dead ? [1.9, 0.95, 0.75] : [s * (0.85 + 0.25 * k), s * (0.9 + 0.18 * k), s * 0.9],
    });
    leaf.translate(0, height - 0.09 + 0.10 * k, 0);
    leaves.push(leaf);
  }
  g.add(new THREE.Mesh(merge(leaves), LEAF));
  return g;
}

export function buildPottedPlant(scene, x, z) {
  const g = new THREE.Group();
  g.position.set(x, RUG_TOP, z);
  const potH = 0.55;
  buildPot(g, 0.32, 0.24, potH);
  for (const [h, tilt, n, az] of [[1.5, -0.12, 22, 0.2], [1.15, 0.18, 20, 0.9], [0.85, -0.28, 18, -0.7]]) {
    const turn = new THREE.Group();
    turn.rotation.y = az;
    turn.add(buildCane(potH, h, tilt, n));
    g.add(turn);
  }
  scene.add(g);
  return g;
}

// Wariant "rozłożysty" — dwie, nieco niższe łodygi, mocniej rozchylone na boki,
// z gęstszymi kępkami liści (mniej pionowa, bardziej krzaczasta sylwetka).
export function buildBushyPlant(scene, x, z) {
  const g = new THREE.Group();
  g.position.set(x, RUG_TOP, z);
  const potH = 0.6;
  buildPot(g, 0.36, 0.27, potH);
  g.add(buildCane(potH, 1.0, -0.42, 26));
  g.add(buildCane(potH, 0.82, 0.38, 24));
  scene.add(g);
  return g;
}

// --- Ławeczka: trzy deski na poprzeczkach, toczone nogi ---
export function buildBench(scene, x, z, length, rotY = 0) {
  const g = new THREE.Group();
  g.position.set(x, RUG_TOP, z);
  g.rotation.y = rotY;

  const seatH = 0.46, seatD = 0.42, gap = 0.006, bw = (seatD - gap * 2) / 3;
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const b = rboxGeo(length - rnd(0, 0.006), 0.042, bw, 0.007);
    const k = rnd(0.82, 1.18);
    parts.push(tint(b, k, k * rnd(0.96, 1.02), k * rnd(0.92, 1.02)).translate(0, seatH + rnd(0, 0.0015), (i - 1) * (bw + gap)));
  }
  const insetX = Math.min(0.5, length / 2 - 0.15), lx = length / 2 - insetX * 0.3;
  for (const cx of [-lx, 0, lx]) {
    parts.push(tint(metricUV(new THREE.BoxGeometry(0.07, 0.035, seatD - 0.05), 'z'), 0.8).translate(cx, seatH - 0.037, 0));
  }
  // Długa rozpórka między nogami
  parts.push(tint(metricUV(new THREE.BoxGeometry(lx * 2, 0.05, 0.022)), 0.85).translate(0, seatH - 0.078, 0));
  g.add(new THREE.Mesh(merge(parts), WOOD));

  for (const sx of [-1, 1]) for (const sz of [-1, 1]) buildLeg(g, sx * lx, sz * (seatD / 2 - 0.06), seatH - 0.05, 0.032, 0.021);
  scene.add(g);
  return g;
}

// --- Bonsai ---
export function buildBonsai(scene, x, z) {
  const g = new THREE.Group();
  g.position.set(x, RUG_TOP, z);

  const potH = 0.28;
  buildPot(g, 0.5, 0.42, potH);

  const tree = new THREE.Group();
  tree.position.y = potH - 0.03;
  g.add(tree);

  // Pień i konary jako jedna siatka: gruba nasada z korzeniami (nebari),
  // esowaty pień i gałęzie wychodzące z jego wnętrza (bez widocznych łączeń).
  const wood = [
    limb([[0.02, -0.03, 0], [-0.03, 0.10, 0.02], [-0.10, 0.27, 0.05], [-0.03, 0.44, 0.09], [0.06, 0.58, 0.10], [0.05, 0.76, 0.06]],
      [0.115, 0.082, 0.066, 0.052, 0.036, 0.016], { radial: 16, seg: 40, rough: 0.16 }),
    limb([[-0.09, 0.25, 0.05], [-0.20, 0.31, 0.12], [-0.33, 0.33, 0.20]], [0.036, 0.026, 0.012], { seg: 14 }),
    limb([[-0.05, 0.42, 0.09], [-0.17, 0.52, 0.03], [-0.31, 0.57, -0.05]], [0.034, 0.024, 0.011], { seg: 14 }),
    limb([[-0.02, 0.45, 0.09], [0.14, 0.52, 0.13], [0.31, 0.54, 0.18]], [0.036, 0.025, 0.012], { seg: 14 }),
    limb([[0.05, 0.58, 0.10], [0.14, 0.64, 0.00], [0.22, 0.67, -0.12]], [0.026, 0.018, 0.009], { seg: 12 }),
  ];
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + rnd(-0.2, 0.2), L = rnd(0.15, 0.23), c = Math.cos(a), s = Math.sin(a);
    wood.push(limb([[c * 0.04, 0.05, s * 0.04], [c * L * 0.6, 0.022, s * L * 0.6], [c * L, -0.02, s * L]], [0.034, 0.022, 0.008], { seg: 10, radial: 8 }));
  }
  tree.add(new THREE.Mesh(merge(wood), BARK));

  // Płaskie, rozłożyste "poduchy" listowia — charakterystyczne dla bonsai
  const pads = [
    [-0.36, 0.37, 0.21, 0.19, 0.075, 0.17, 1200], [-0.33, 0.62, -0.05, 0.22, 0.085, 0.19, 1450],
    [0.34, 0.59, 0.19, 0.23, 0.085, 0.20, 1500], [0.23, 0.73, -0.13, 0.17, 0.07, 0.15, 1000],
    [0.04, 0.83, 0.05, 0.25, 0.115, 0.22, 1900],
  ];
  tree.add(new THREE.Mesh(merge(pads.map((p) => foliage(...p))), NEEDLES));

  scene.add(g);
  return g;
}

// --- Lamele na futrynach obu przejść (od podłogi do sufitu, obie strony ściany) ---
// Listwy jednego koloru są scalone w jedną siatkę (mniej draw calli), a każda
// ma własny odcień i przesunięcie słojów.
function lamellas(scene, count, colors, place) {
  const group = new THREE.Group(), parts = [[], []];
  for (let i = 0; i < count; i++) {
    const k = rnd(0.80, 1.18);
    parts[i % 2].push(tint(place(i), k, k * rnd(0.95, 1.02), k * rnd(0.90, 1.03)));
  }
  parts.forEach((p, i) => { if (p.length) group.add(new THREE.Mesh(merge(p), woodMaterial(colors[i]))); });
  scene.add(group);
  return group;
}
// Tekstura słojów jest jaśniejsza niż biel materiału — ciemny kolor kompensujemy
const lamellaTone = (hex) => new THREE.Color(hex).multiplyScalar(1.7).getHex();
const slatGeo = (w, h, d) => metricUV(new RoundedBoxGeometry(w, h, d, 1, 0.004), 'y');

export function buildLamellaJamb(scene, wallX, doorEdgeZ, zDir, xDir, depth, height, slatThickness, colorDark, colorLight) {
  // wallX: x powierzchni ściany (strona pokoju); doorEdgeZ: krawędź otworu drzwiowego (±DOOR_HALF_WIDTH)
  // zDir: kierunek w głąb pokoju wzdłuż Z (+1/-1); xDir: kierunek "na zewnątrz" ściany (+1/-1)
  const slatDepth = 0.05;
  const count = Math.max(2, Math.round(depth / slatThickness)), actualT = depth / count;
  return lamellas(scene, count, [lamellaTone(colorDark), lamellaTone(colorLight)], (i) =>
    slatGeo(slatDepth, height, actualT * 0.94)
      .translate(wallX + xDir * slatDepth / 2, height / 2, doorEdgeZ + zDir * (actualT * (i + 0.5))));
}

// Lamele na wewnętrznej powierzchni framugi (krótki "łącznik" w grubości ściany,
// widoczny podczas przechodzenia przez otwór) — listwy ułożone wzdłuż X (grubość
// ściany), sterczące w stronę wnętrza przejścia, żeby wizualnie łączyły się
// z lamelami na ścianach po obu stronach zamiast urywać się na gołej framudze.
export function buildLamellaReveal(scene, doorEdgeZ, xCenter, width, height, slatThickness, colorDark, colorLight, protrudeDir) {
  const slatDepth = 0.05;
  const count = Math.max(2, Math.round(width / slatThickness)), actualT = width / count;
  // Odwrócona parzystość względem buildLamellaJamb: obie krawędzie tego panelu
  // muszą wypaść jasne, żeby w rogu spotykała się jedna ciemna listwa z jasną.
  return lamellas(scene, count, [lamellaTone(colorLight), lamellaTone(colorDark)], (i) =>
    slatGeo(actualT * 0.94, height, slatDepth)
      .translate(xCenter - width / 2 + actualT * (i + 0.5), height / 2, doorEdgeZ + protrudeDir * slatDepth / 2));
}
