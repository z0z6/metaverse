import * as THREE from 'three';
import { ROOMS, DEPTH, PARTITIONS, DOOR_HALF_WIDTH, WALL_THICKNESS, BOUNDS } from './collision.js';
import { load } from './textures.js';
import { pbr, withMacro, SKIRTING } from './materials.js';
import { metricUV, merge } from './detail.js';
import { addLight } from './lights.js';

const ROOM_TINTS = [0xfff0e0, 0xffffff, 0xe6f0ff]; // ciepły / neutralny / chłodny akcent światła

export const ROOM_HEIGHT = 5.5;
const RUG_TOP = 0.02; // grubość dywanu — meble stoją na nim (RUG_TOP w furniture.js)

export function buildRoom(scene) {
  const H = ROOM_HEIGHT;
  const totalWidth = BOUNDS.maxX - BOUNDS.minX;

  // Wszystkie UV w metrach (metricUV), więc skala tynku i betonu jest taka
  // sama na każdej ścianie — także na krótkich odcinkach przy przejściach.
  const floorMat = pbr('floor', {
    tile: [4, 4], rough: true, metalness: 0.05,
    macro: { size: 11, amount: 0.07, stain: 0.20, tint: [0.82, 0.78, 0.72], rough: 0.16 },
  });
  const wallMat = pbr('wall', {
    tile: [3, 3], rough: true, side: THREE.DoubleSide,
    macro: { size: 9, amount: 0.036, stain: 0.09, tint: [0.86, 0.80, 0.72], rough: 0.05, dirt: 0.16, dirtH: 0.30 },
  });
  const ceilMat = withMacro(new THREE.MeshStandardMaterial({
    map: load('textures/ceiling_color.webp', THREE.SRGBColorSpace, [1 / 4, 1 / 4]),
    normalMap: load('textures/wall_normal.jpg', undefined, [1 / 3, 1 / 3]),
    normalScale: new THREE.Vector2(0.5, 0.5), roughness: 1,
  }), { size: 9, amount: 0.05, stain: 0.08, tint: [0.88, 0.82, 0.72], rough: 0 });
  const wallPlane = (w) => metricUV(new THREE.PlaneGeometry(w, H));

  const big = (mesh, layer) => { mesh.userData.layer = layer; mesh.renderOrder = layer; }; // kolejność rysowania: patrz optimize.js

  // Podłoga i sufit — jedna wspólna płaszczyzna na całą bryłę
  const floor = new THREE.Mesh(metricUV(new THREE.PlaneGeometry(totalWidth, DEPTH), 'x', [0, 0]), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.name = 'floor';
  scene.add(floor);

  const ceiling = new THREE.Mesh(metricUV(new THREE.PlaneGeometry(totalWidth, DEPTH)), ceilMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  scene.add(ceiling);

  big(floor, 7);
  big(ceiling, 7);

  // Ściany zewnętrzne: północna i południowa (pełna długość, bez przerw)
  const northWall = new THREE.Mesh(wallPlane(totalWidth), wallMat);
  northWall.position.set(0, H / 2, -DEPTH / 2);
  northWall.name = 'wall';
  scene.add(northWall);

  const southWall = new THREE.Mesh(wallPlane(totalWidth), wallMat);
  southWall.position.set(0, H / 2, DEPTH / 2);
  southWall.rotation.y = Math.PI;
  southWall.name = 'wall';
  scene.add(southWall);

  // Ściany szczytowe (zachodnia i wschodnia)
  const westWall = new THREE.Mesh(wallPlane(DEPTH), wallMat);
  westWall.position.set(BOUNDS.minX, H / 2, 0);
  westWall.rotation.y = Math.PI / 2;
  westWall.name = 'wall';
  scene.add(westWall);

  const eastWall = new THREE.Mesh(wallPlane(DEPTH), wallMat);
  eastWall.position.set(BOUNDS.maxX, H / 2, 0);
  eastWall.rotation.y = -Math.PI / 2;
  eastWall.name = 'wall';
  scene.add(eastWall);

  for (const w of [northWall, southWall, westWall, eastWall]) big(w, 6);

  // Ściany działowe — bryły z realną grubością (nie płaszczyzny), z przejściem
  // (drzwiami) na środku. Grubość proporcjonalna do wymiarów sal.
  for (const px of PARTITIONS) {
    const segLen = (DEPTH - DOOR_HALF_WIDTH * 2) / 2;
    for (const side of [-1, 1]) {
      const zCenter = side * (DOOR_HALF_WIDTH + segLen / 2);
      const seg = new THREE.Mesh(metricUV(new THREE.BoxGeometry(WALL_THICKNESS, H, segLen), 'z'), wallMat);
      seg.position.set(px, H / 2, zCenter);
      seg.name = 'wall';
      big(seg, 2);
      scene.add(seg);
    }
    // odrzwia (wykończenie framugi) — teraz w pełni pokryte lamelami budowanymi
    // z main.js (buildLamellaReveal), więc bazowej płaskiej listwy tu nie potrzeba
  }

  buildSkirting(scene);

  // Oświetlenie
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3a42, 0.55));

  ROOMS.forEach((room, i) => {
    const cx = (room.minX + room.maxX) / 2;
    const spot = new THREE.SpotLight(ROOM_TINTS[i], 85, 16, Math.PI / 4, 0.45, 1.4);
    spot.position.set(cx, H - 0.1, 0);
    spot.target.position.set(cx, 0, 0);
    addLight(spot);

    // dodatkowe boczne punkty światła — łagodzą ostre cienie, doświetlają ściany.
    // Ta sama liczba świateł na Androidzie i na komputerze (wcześniejsza
    // wersja oświetlenia, sprzed ograniczenia do 1 światła na mobile).
    const fillOffsets = [-DEPTH / 3.2, DEPTH / 3.2];
    for (const zOff of fillOffsets) {
      const fill = new THREE.PointLight(0xfff6ea, 12, 9, 2);
      fill.position.set(cx, H - 1.2, zOff);
      addLight(fill);
    }
  });

  // Lampy punktowe i reflektory trafiają do siatki świateł (lights.js), nie do
  // sceny — inaczej three.js liczyłby je wszystkie dla każdego piksela.

  const rugs = [];

  // Dywan na środku każdej z sal — proporcjonalny do jej powierzchni,
  // odsunięty nieznacznie ponad podłogę (unika migotania z podłogą).
  // Kolor to jedna tekstura na cały dywan (bordiura, wytarcia), a runo —
  // drobny, powtarzany normal. Każdy dywan ma inne przebarwienia, bo te
  // zależą od miejsca w sali (withMacro).
  ROOMS.forEach((room, i) => {
    const w = (room.maxX - room.minX) * 0.5, d = DEPTH * 0.45, T = RUG_TOP;
    const rugMat = withMacro(new THREE.MeshStandardMaterial({
      map: load('textures/rug_color.webp', THREE.SRGBColorSpace),
      normalMap: load('textures/rug_normal.jpg', undefined, [w / 0.45, d / 0.45]),
      roughness: 0.97,
    }), { size: 4.2, amount: 0.12, stain: 0.22, tint: [0.70, 0.64, 0.58], rough: 0 });
    // Pudełko zamiast płaszczyzny: widać grubość dywanu na krawędzi
    const rug = new THREE.Mesh(new THREE.BoxGeometry(w, T, d), rugMat);
    rug.rotation.y = i % 2 ? Math.PI : 0; // wytarta strona raz z jednej, raz z drugiej
    rug.position.set((room.minX + room.maxX) / 2, T / 2, 0);
    rug.userData.layer = 1;
    scene.add(rug);
    rugs.push(rug);
  });

  return { floorMesh: floor, rugs };
}

// Listwy przypodłogowe — jedna scalona siatka. Przy przejściach kończą się tam,
// gdzie zaczynają się lamele (LAMELLA = głębokość pasa lameli z main.js).
function buildSkirting(scene) {
  const h = 0.11, t = 0.018, LAMELLA = 0.85, parts = [];
  const add = (x0, x1, z0, z1) => {
    const w = Math.max(x1 - x0, t), d = Math.max(z1 - z0, t);
    const body = new THREE.BoxGeometry(w, h, d);
    // sfazowana górna krawędź
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) {
      if (w < d) p.setX(i, p.getX(i) * 0.45); else p.setZ(i, p.getZ(i) * 0.45);
    }
    body.computeVertexNormals();
    body.translate((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
    parts.push(metricUV(body));
  };
  const hw = WALL_THICKNESS / 2, D = DEPTH / 2;
  ROOMS.forEach((room, i) => {
    const x0 = room.minX + (i > 0 ? hw : 0), x1 = room.maxX - (i < ROOMS.length - 1 ? hw : 0);
    for (const s of [-1, 1]) add(x0, x1, s * (D - t / 2) - t / 2, s * (D - t / 2) + t / 2);
  });
  add(BOUNDS.minX, BOUNDS.minX + t, -D, D);
  add(BOUNDS.maxX - t, BOUNDS.maxX, -D, D);
  for (const px of PARTITIONS) for (const xs of [-1, 1]) for (const zs of [-1, 1]) {
    const a = DOOR_HALF_WIDTH + LAMELLA, x = px + xs * (hw + t / 2);
    add(x - t / 2, x + t / 2, zs > 0 ? a : -D, zs > 0 ? D : -a);
  }
  scene.add(new THREE.Mesh(merge(parts), SKIRTING));
}

// Generuje sloty na obrazy: dla każdej z trzech sal — jej odcinek ściany
// północnej i południowej, a skrajne sale dodatkowo swoją ścianę szczytową.
export function generateWallSlots() {
  const margin = 0.1;
  const eyeY = 1.6;
  const slotsPerWall = 3;
  const slots = [];

  ROOMS.forEach((room, i) => {
    const w = room.maxX - room.minX;
    const spacing = w / slotsPerWall;
    for (let k = 0; k < slotsPerWall; k++) {
      const x = room.minX + spacing * (k + 0.5);
      slots.push({ pos: [x, eyeY, -DEPTH / 2 + margin], rotY: 0, maxWidth: spacing * 0.8 });
      slots.push({ pos: [x, eyeY, DEPTH / 2 - margin], rotY: Math.PI, maxWidth: spacing * 0.8 });
    }
    if (i === 0) {
      const zSpacing = DEPTH / 3;
      for (let k = 0; k < 3; k++) {
        const z = -DEPTH / 2 + zSpacing * (k + 0.5);
        slots.push({ pos: [room.minX + margin, eyeY, z], rotY: Math.PI / 2, maxWidth: zSpacing * 0.8 });
      }
    }
    if (i === ROOMS.length - 1) {
      const zSpacing = DEPTH / 3;
      for (let k = 0; k < 3; k++) {
        const z = -DEPTH / 2 + zSpacing * (k + 0.5);
        slots.push({ pos: [room.maxX - margin, eyeY, z], rotY: -Math.PI / 2, maxWidth: zSpacing * 0.8 });
      }
    }
  });

  return slots;
}
