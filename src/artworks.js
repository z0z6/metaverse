import * as THREE from 'three';
import { generateWallSlots } from './room.js';
import { load, IS_MOBILE } from './textures.js';
import { woodMaterial } from './materials.js';
import { mitredFrame, tint, rnd, reseed } from './detail.js';
import { addLight, applyLightGrid } from './lights.js';
import { assignToRoom, freeze, roomAt } from './optimize.js';

const loader = new THREE.TextureLoader();
const MAX_H = 2.0; // maksymalna wysokość obrazu (m)
const FRAME_PAD = 0.08; // szerokość ramy

// Profil listwy ramy: [odsunięcie od krawędzi obrazu, z] — wewnętrzny kant
// zachodzi 4 mm na płótno, dalej wałek, rowek i opadająca zewnętrzna krawędź.
const FRAME_PROFILE = [
  [-0.004, 0.012], [-0.004, 0.026], [0.004, 0.032], [0.014, 0.032], [0.019, 0.024],
  [0.030, 0.024], [0.060, 0.034], [0.072, 0.034], [FRAME_PAD, 0.026], [FRAME_PAD, -0.045],
];
// Ciemna bejca, ale przetarta: słoje i jaśniejsze miejsca zostają widoczne
const FRAME_MAT = woodMaterial(0x3a2c22, { normalScale: 1.1 });
const CANVAS_TILE = 0.16; // m — skala splotu płótna

function makeCaptionTexture(title, author) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#141414';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#f0f0f0';
  ctx.font = '500 30px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(title || 'Bez tytułu', 16, 12);
  if (author) {
    ctx.fillStyle = '#9a9a9a';
    ctx.font = '400 22px system-ui, sans-serif';
    ctx.fillText(author, 16, 54);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function placeholderTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#d8d4c8';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#a8a498';
  ctx.lineWidth = 6;
  ctx.strokeRect(20, 20, 472, 472);
  ctx.beginPath();
  ctx.moveTo(20, 20); ctx.lineTo(492, 492);
  ctx.moveTo(492, 20); ctx.lineTo(20, 492);
  ctx.stroke();
  ctx.fillStyle = '#8a8578';
  ctx.font = '500 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('wolne miejsce', 256, 460);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildFrame(group, texture, maxWidth, aspect, index) {
  reseed(index + 1); // obrazy wczytują się w losowej kolejności, rama ma zawsze ten sam rysunek
  let w = maxWidth;
  let h = w / aspect;
  if (h > MAX_H) { h = MAX_H; w = h * aspect; }

  const k = rnd(0.8, 1.25); // każda rama z trochę innej partii drewna
  group.add(new THREE.Mesh(tint(mitredFrame(w, h, FRAME_PROFILE), k, k * rnd(0.95, 1.02), k * rnd(0.9, 1.02)), FRAME_MAT));

  // Obraz: splot płótna jako normal w osobnym kanale UV (uv1, w metrach),
  // żeby nie ruszać mapowania samej pracy.
  // Na telefonie pomijany (LITE w materials.js).
  const imgGeo = new THREE.PlaneGeometry(w, h);
  const uv = imgGeo.attributes.uv, uv1 = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i++) { uv1[i * 2] = uv.getX(i) * w; uv1[i * 2 + 1] = uv.getY(i) * h; }
  imgGeo.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  const weave = load('textures/canvas_normal.jpg', undefined, [1 / CANVAS_TILE, 1 / CANVAS_TILE]);
  weave.channel = 1;
  const imgMat = new THREE.MeshStandardMaterial({
    map: texture, roughness: 0.62,
    ...(IS_MOBILE ? {} : { normalMap: weave, normalScale: new THREE.Vector2(0.35, 0.35) }),
  });
  const img = new THREE.Mesh(imgGeo, imgMat);
  img.position.z = 0.015;
  group.add(img);

  // Dedykowany spot punktowy na obraz — ten sam na Androidzie i na komputerze
  // (wcześniejsza wersja oświetlenia, sprzed pomijania go na mobile).
  const light = new THREE.PointLight(0xfff5e6, 8, 3, 2);
  light.position.set(0, h / 2 + 0.5, 0.6);
  addLight(light, group);

  return h;
}

export async function loadArtworks(scene) {
  const slots = generateWallSlots();
  let manifest = [];

  try {
    const res = await fetch('artworks.json', { cache: 'no-store' });
    if (!res.ok) {
      console.error(`[Artworks] artworks.json zwróciło status ${res.status} — sprawdź czy plik istnieje w katalogu głównym.`);
    } else {
      const text = await res.text();
      try {
        manifest = JSON.parse(text);
        if (!Array.isArray(manifest)) {
          console.error('[Artworks] artworks.json musi być tablicą [ ... ] — otrzymano:', manifest);
          manifest = [];
        } else {
          console.log(`[Artworks] Wczytano manifest: ${manifest.length} pozycji`, manifest);
        }
      } catch (parseErr) {
        console.error('[Artworks] BŁĄD SKŁADNI w artworks.json — plik nie jest poprawnym JSON-em:', parseErr.message);
        console.error('[Artworks] Zawartość pliku, którą próbowano wczytać:', text);
      }
    }
  } catch (fetchErr) {
    console.error('[Artworks] Nie udało się pobrać artworks.json (błąd sieci/ścieżki):', fetchErr);
  }

  const interactive = []; // meshe, na które można "spojrzeć" żeby zobaczyć podpis

  // Wywoływane po zbudowaniu ramy: podpina światła i zamraża macierze
  const finish = (group) => {
    applyLightGrid(group);
    freeze(group);
    assignToRoom(group, roomAt(group.position.x));
  };

  const pending = slots.map((slot, i) => new Promise((done) => {
    const group = new THREE.Group();
    group.position.set(...slot.pos);
    group.rotation.y = slot.rotY;

    scene.add(group);

    const entry = manifest[i];

    if (entry) {
      loader.load(
        entry.file,
        (tex) => {
          console.log(`[Artworks] OK: ${entry.file} (${tex.image.width}x${tex.image.height})`);
          tex.colorSpace = THREE.SRGBColorSpace;
          const aspect = tex.image.width / tex.image.height;
          const h = buildFrame(group, tex, slot.maxWidth, aspect, i);
          addCaption(group, entry, h);
          finish(group);
          done();
        },
        undefined,
        (err) => {
          console.error(`[Artworks] Błąd wczytywania ${entry.file}`, err);
          buildFrame(group, placeholderTexture(), slot.maxWidth, 1, i);
          finish(group);
          done();
        }
      );
    } else {
      buildFrame(group, placeholderTexture(), slot.maxWidth, 1, i);
      finish(group);
      done();
    }

    group.userData.caption = entry ? `${entry.title || ''}${entry.author ? ' — ' + entry.author : ''}` : 'Wolne miejsce — dodaj obraz w artworks.json';
    interactive.push(group);
  }));

  return { interactive, ready: Promise.all(pending) };
}

function addCaption(group, entry, imgHeight) {
  const tex = makeCaptionTexture(entry.title, entry.author);
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9 * (96 / 512)), mat);
  plate.position.set(0, -imgHeight / 2 - 0.18, 0.01);
  group.add(plate);
}
