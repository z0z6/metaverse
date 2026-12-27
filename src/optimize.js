import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROOMS, PARTITIONS, DOOR_HALF_WIDTH, WALL_THICKNESS } from './collision.js';
import { ROOM_HEIGHT } from './room.js';

// --- 1. Scalanie statycznych siatek ---

/** Scala wszystkie siatki z podanych grup w jedną na materiał (mniej draw calli). */
export function mergeStatic(scene, roots) {
  const byMat = new Map();
  for (const root of roots) {
    root.updateWorldMatrix(true, true);
    root.traverse((o) => {
      if (!o.isMesh) return;
      if (!byMat.has(o.material)) byMat.set(o.material, []);
      byMat.get(o.material).push(o.geometry.clone().applyMatrix4(o.matrixWorld));
      o.geometry.dispose();
    });
    root.removeFromParent();
  }
  const out = [];
  for (const [mat, list] of byMat) {
    const indexed = list.every((g) => g.index);
    const geo = mergeGeometries(indexed ? list : list.map((g) => (g.index ? g.toNonIndexed() : g)));
    const m = new THREE.Mesh(geo, mat);
    scene.add(m);
    out.push(m);
  }
  return out;
}

/** Obiekty, które nigdy się nie ruszają, nie muszą co klatkę przeliczać macierzy. */
export function freeze(root) {
  root.updateWorldMatrix(true, true);
  root.traverse((o) => { o.matrixAutoUpdate = false; });
}

// --- 2. Widoczność sal ---
// Sąsiednią salę widać tylko przez przejście. Jeżeli otwór nie mieści się
// w kadrze, jej wyposażenia nie wysyłamy do karty graficznej w ogóle.

const roomContent = ROOMS.map(() => []);
const doors = PARTITIONS.map((px) => new THREE.Box3(
  new THREE.Vector3(px - WALL_THICKNESS / 2, 0, -DOOR_HALF_WIDTH),
  new THREE.Vector3(px + WALL_THICKNESS / 2, ROOM_HEIGHT, DOOR_HALF_WIDTH),
));
const _frustum = new THREE.Frustum(), _m = new THREE.Matrix4(), _p = new THREE.Vector3();
const seen = ROOMS.map(() => true);
let lastRoom = -1;

export const roomAt = (x) => {
  const i = ROOMS.findIndex((r) => x < r.maxX);
  return i < 0 ? ROOMS.length - 1 : i;
};

/** Przypisuje obiekt do sali (dla widoczności i kolejności rysowania). */
export function assignToRoom(object, room) {
  roomContent[room].push(object);
  lastRoom = -1; // wymusza ponowne ustalenie kolejności
}

function updateRooms(camera) {
  _p.setFromMatrixPosition(camera.matrixWorld);
  const here = roomAt(_p.x);
  _frustum.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  // Tuż przy ścianie działowej (stoimy w przejściu) otwór uznajemy za widoczny zawsze
  const open = (d) => Math.abs(_p.x - PARTITIONS[d]) < 0.8 || _frustum.intersectsBox(doors[d]);

  seen.fill(false);
  seen[here] = true;
  for (let i = here; i < ROOMS.length - 1 && open(i); i++) seen[i + 1] = true;
  for (let i = here; i > 0 && open(i - 1); i--) seen[i - 1] = true;
  roomContent.forEach((objs, i) => { for (const o of objs) o.visible = seen[i]; });

  // Kolejność: najpierw to, co blisko i zasłania, na końcu wielkie płaszczyzny.
  // Karta nie cieniuje wtedy podłogi i ścian w miejscach zasłoniętych meblami.
  if (here !== lastRoom) {
    lastRoom = here;
    roomContent.forEach((objs, i) => {
      for (const o of objs) o.traverse((c) => { if (c.isMesh) c.renderOrder = (c.userData.layer || 0) + (i === here ? 0 : 3); });
    });
  }
}

/** layer: 0 = przedmioty, 1 = dywany (w obrębie sali), 2 = ściany działowe, 6–7 = duże płaszczyzny */
export function installRoomCulling(scene) {
  // onBeforeRender dostaje kamerę każdego renderowania, więc w VR
  // widoczność liczy się osobno dla lewego i prawego oka.
  scene.onBeforeRender = (_r, _s, camera) => updateRooms(camera);
}

// --- 3. Rozdzielczość dopasowana do urządzenia ---

/** Gdy klatki trwają za długo, stopniowo obniża pixelRatio; gdy jest zapas — przywraca. */
export class AdaptiveResolution {
  constructor(renderer, { min, max, targetFps = 50 }) {
    Object.assign(this, { renderer, min, max, ceiling: max, ratio: max, slow: 1 / targetFps });
    this.steps = 0;       // obniżki z rzędu
    this.before = 0;      // czas klatki przed pierwszą z nich
    this.locked = false;
    this.reset();
    renderer.setPixelRatio(max);
  }

  reset() { this.avg = 0; this.wait = 0; this.good = 0; }

  _set(r) {
    this.ratio = r;
    this.renderer.setPixelRatio(r);
    this.reset();
  }

  /** rawDt: rzeczywisty czas od poprzedniej klatki (s) */
  tick(rawDt) {
    if (this.locked || rawDt > 0.5) return; // > 0,5 s: powrót z innej karty itp.
    this.wait += rawDt;
    if (this.wait < 0.5) return; // po zmianie chwila na ustabilizowanie
    this.avg = this.avg ? this.avg * 0.95 + rawDt * 0.05 : rawDt;
    if (this.wait < 2) return;

    if (this.avg > this.slow) {
      this.good = 0;
      if (this.steps === 0) this.before = this.avg;
      // Dwie obniżki bez efektu = to nie rozdzielczość jest wąskim gardłem
      // (np. telefon w trybie oszczędzania ma sztywne 30 kl./s). Wracamy
      // do ostrego obrazu i nie próbujemy więcej.
      if (this.steps >= 2 && this.avg > this.before * 0.9) {
        this.locked = true;
        this._set(this.max);
      } else if (this.ratio > this.min) {
        this.ceiling = this.ratio * 0.95; // ten poziom był za wysoki — nie wracamy do niego
        this.steps++;
        this._set(Math.max(this.min, this.ratio * 0.85));
      }
    } else {
      this.steps = 0;
      if (this.avg < this.slow * 0.88 && this.ratio * 1.1 <= this.ceiling) {
        this.good += rawDt;
        if (this.good > 6) this._set(this.ratio * 1.1);
      } else this.good = 0;
    }
  }
}
