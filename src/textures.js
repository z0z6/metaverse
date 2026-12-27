import * as THREE from 'three';

// Ta sama detekcja co w pozostałych plikach src/.
export const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  || (navigator.maxTouchPoints > 1 && window.innerWidth < 900);

const loader = new THREE.TextureLoader();
const cache = new Map();

// Na telefon idą pomniejszone kopie z textures/lite/ (generate_webp.py) —
// ok. 4x mniej pamięci karty i kilkukrotnie mniejsze pobieranie.
const resolve = (path) => (IS_MOBILE ? path.replace('textures/', 'textures/lite/') : path);

/** Wczytuje teksturę raz na (ścieżka, powtórzenie) — materiały o tej samej
 *  skali współdzielą obiekt, więc GPU dostaje ją tylko jeden raz. */
export function load(path, colorSpace, repeat = [1, 1]) {
  const key = `${path}|${repeat}`;
  if (cache.has(key)) return cache.get(key);
  const tex = loader.load(resolve(path));
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(...repeat);
  if (colorSpace) tex.colorSpace = colorSpace;
  // Filtrowanie anizotropowe poprawia ostrość tekstur widzianych pod kątem
  // (podłoga, ściany), ale kosztuje próbkowań GPU proporcjonalnie do
  // poziomu — na mobile, zwłaszcza w VR (podwójne renderowanie stereo),
  // ograniczamy je zamiast maksować do 8x jak na desktopie.
  tex.anisotropy = IS_MOBILE ? 2 : 8;
  cache.set(key, tex);
  return tex;
}
