import * as THREE from 'three';
import { load, IS_MOBILE } from './textures.js';

// Materiały PBR z przebarwieniami "w skali sali".
//
// Zwykła powtarzana tekstura zdradza się tym, że co metr wygląda tak samo.
// Dlatego każdy materiał dodatkowo próbkuje jedną wspólną mapę (grunge) po
// pozycji W ŚWIECIE: rozjaśnia/przyciemnia powierzchnię, zmienia jej połysk,
// dodaje plamy i lekki brud tuż przy podłodze. Koszt: 2 odczyty tekstury
// na piksel, bez dodatkowych draw calli.
//
// Na telefonie (LITE) zostaje jeden odczyt mapy przebarwień i odpadają mapy
// roughness — w VR scena rysuje się dwa razy na klatkę, a różnica jest tam
// praktycznie niewidoczna.
const LITE = IS_MOBILE;
const AVG_ROUGHNESS = { floor: 0.55, wall: 0.86, wood: 0.52, fabric: 0.86, ceramic: 0.45, cane: 0.85 };
const GRUNGE = load('textures/grunge_color.webp');

const FRAG_HEAD = `
uniform sampler2D uGrunge; uniform vec4 uMacro; uniform vec3 uStainTint; uniform vec2 uDirt; varying vec3 vMP; float macroV;
`;
const FRAG_COLOR = `
{
  vec2 muv = vMP.xz + vMP.y * vec2(0.71, -0.63);
  vec3 g1 = texture2D(uGrunge, muv * uMacro.x).rgb;
  ${LITE ? 'vec3 g2 = vec3(g1.g, g1.g, 0.0);' : 'vec3 g2 = texture2D(uGrunge, muv * uMacro.x * 3.7 + 0.37).rgb;'}
  macroV = (g1.r - 0.5) * 1.3 + (g2.g - 0.5) * 0.9;
  diffuseColor.rgb *= 1.0 + uMacro.y * 2.0 * macroV;
  diffuseColor.rgb *= mix(vec3(1.0), uStainTint, clamp((g1.b + 0.5 * g2.b) * uMacro.z, 0.0, 1.0));
  diffuseColor.rgb *= 1.0 - uDirt.x * exp(-max(vMP.y, 0.0) / uDirt.y) * (0.4 + 1.2 * g2.r);
}
`;

/** macro: { size (m), amount, stain, tint, rough, dirt, dirtH } */
export function withMacro(mat, macro) {
  const m = { size: 5, amount: 0.12, stain: 0.2, tint: [0.72, 0.66, 0.58], rough: 0.12, dirt: 0, dirtH: 0.2, ...macro };
  mat.userData.macro = m;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uGrunge = { value: GRUNGE };
    s.uniforms.uMacro = { value: new THREE.Vector4(1 / m.size, m.amount, m.stain, m.rough) };
    s.uniforms.uStainTint = { value: new THREE.Vector3(...m.tint) };
    s.uniforms.uDirt = { value: new THREE.Vector2(m.dirt, m.dirtH) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMP = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>' + FRAG_HEAD)
      .replace('#include <map_fragment>', '#include <map_fragment>' + FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + uMacro.w * 2.0 * macroV, 0.05, 1.0);');
  };
  mat.customProgramCacheKey = () => 'macro-v1';
  return mat;
}

/** Materiał z kompletu textures/<name>_{color.webp,normal.jpg,roughness.jpg}.
 *  tile = rozmiar kafla w metrach [u, v] (geometria musi mieć UV w metrach). */
export function pbr(name, { tile = [1, 1], rough = false, normalScale = 1, macro, ...params }) {
  const rep = [1 / tile[0], 1 / tile[1]];
  const mat = new THREE.MeshStandardMaterial({
    map: load(`textures/${name}_color.webp`, THREE.SRGBColorSpace, rep),
    normalMap: load(`textures/${name}_normal.jpg`, undefined, rep),
    normalScale: new THREE.Vector2(normalScale, normalScale),
    ...(rough && !LITE ? { roughnessMap: load(`textures/${name}_roughness.jpg`, undefined, rep) } : {}),
    roughness: rough && LITE ? AVG_ROUGHNESS[name] : 1,
    ...params,
  });
  return macro ? withMacro(mat, macro) : mat;
}

const FURN = { size: 2.2, amount: 0.13, stain: 0.16, dirt: 0.42, dirtH: 0.10 };

export const FABRIC = pbr('fabric', { tile: [0.5, 0.5], rough: true, macro: FURN });
export const FABRIC_ACCENT = pbr('fabric', { tile: [0.5, 0.5], rough: true, color: 0xc4c8cc, macro: FURN });

const woodCache = new Map();
/** Drewno: jedna neutralna tekstura słojów barwiona kolorem (stolik, ławka, lamele, ramy). */
export function woodMaterial(color, params = {}) {
  const key = color + JSON.stringify(params);
  if (!woodCache.has(key)) {
    woodCache.set(key, pbr('wood', {
      tile: [1.4, 0.5], rough: true, color, vertexColors: true, normalScale: 0.8,
      macro: { size: 3, amount: 0.12, stain: 0.18, rough: 0.10, dirt: 0.30, dirtH: 0.12 }, ...params,
    }));
  }
  return woodCache.get(key);
}
export const WOOD = woodMaterial(0x664a33);
export const BRASS = withMacro(
  new THREE.MeshStandardMaterial({ color: 0xa8803f, roughness: 0.36, metalness: 0.9 }),
  { size: 0.6, amount: 0.25, stain: 0.6, tint: [0.45, 0.36, 0.28], rough: 0.25 });
// Szkło: smugi i odciski palców widać jako różnice połysku
export const GLASS = withMacro(
  new THREE.MeshStandardMaterial({ color: 0xbfd4dc, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.32 }),
  { size: 0.9, amount: 0.03, stain: 0, rough: 0.035 });

export const CERAMIC = pbr('ceramic', { tile: [1, 1], rough: true, side: THREE.DoubleSide, macro: { size: 1.4, amount: 0.14, stain: 0.2, dirt: 0.35, dirtH: 0.06 } });
export const SOIL = pbr('soil', { tile: [0.32, 0.32], normalScale: 1.2 });
export const PEBBLE = new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true });
export const CANE = pbr('cane', { tile: [1, 1], rough: true, macro: { size: 1.2, amount: 0.16, stain: 0.25, rough: 0.05 } });
export const BARK = pbr('bark', { tile: [1, 1], roughness: 0.92, normalScale: 1.2 });
export const LEAF = pbr('leaf', { tile: [1, 1], roughness: 0.48, vertexColors: true, side: THREE.DoubleSide, macro: { size: 0.8, amount: 0.12, stain: 0.12, rough: 0.12 } });
export const NEEDLES = new THREE.MeshStandardMaterial({ roughness: 0.62, vertexColors: true, side: THREE.DoubleSide });

export const SKIRTING = withMacro(
  new THREE.MeshStandardMaterial({ color: 0xcfc8bc, roughness: 0.5 }),
  { size: 3, amount: 0.08, stain: 0.35, rough: 0.15, dirt: 0.35, dirtH: 0.035 });
