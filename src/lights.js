import * as THREE from 'three';
import { BOUNDS, DEPTH } from './collision.js';

// Siatka świateł (tzw. clustered forward).
//
// Standardowo three.js liczy KAŻDE światło dla KAŻDEGO piksela. Przy 33 lampach
// (24 nad obrazami + 9 w salach) to był główny koszt klatki — mimo że lampa nad
// obrazem sięga 3 m i nie ma żadnego wpływu na 95% sceny.
//
// Tu rzut budynku dzielimy na kratki 1x1 m i dla każdej zapisujemy w małej
// teksturze numery lamp, które do niej sięgają. Shader czyta numer kratki
// z pozycji piksela i liczy tylko te kilka lamp, tymi samymi wzorami three.js.
// Pominięte lampy i tak miałyby wkład równy zero, więc obraz się nie zmienia.
//
// Dodatkowa korzyść: three.js "nie widzi" tych świateł, więc doczytywanie
// kolejnych obrazów nie zmienia ich liczby i nie wymusza rekompilacji shaderów.

const CELL = 1;             // m
const MAX_LIGHTS = 64;      // cała galeria
const PER_CELL = 12;        // lamp na kratkę (3 teksele RGBA po 4 numery)
const ROWS = PER_CELL / 4;
const NX = Math.ceil((BOUNDS.maxX - BOUNDS.minX) / CELL);
const NZ = Math.ceil(DEPTH / CELL);

const list = [];
const data = new Float32Array(MAX_LIGHTS * 4 * 4);
const cells = new Uint8Array(NX * NZ * ROWS * 4);

const dataTex = new THREE.DataTexture(data, 4, MAX_LIGHTS, THREE.RGBAFormat, THREE.FloatType);
const cellTex = new THREE.DataTexture(cells, NX, NZ * ROWS, THREE.RGBAFormat, THREE.UnsignedByteType);
const uniforms = { uLightData: { value: dataTex }, uLightCells: { value: cellTex } };

// Bardzo stare przeglądarki bez WebGL2 nie znają texelFetch — wtedy wracamy do
// zwykłych świateł three.js (wolniej, ale obraz jest taki sam).
let fallbackScene = null;
export function useSceneLights(scene) { fallbackScene = scene; }

/** Rejestruje THREE.PointLight / THREE.SpotLight (statyczne) w siatce.
 *  Światła NIE dodajemy do sceny; `parent` to obiekt, w którego układzie jest ustawione. */
export function addLight(light, parent = null) {
  if (fallbackScene) {
    (parent || fallbackScene).add(light);
    if (light.target) (parent || fallbackScene).add(light.target);
    return;
  }
  if (list.length >= MAX_LIGHTS - 1) { console.warn('[Światła] przekroczony limit', MAX_LIGHTS); return; }
  const toWorld = (v) => { if (parent) { parent.updateWorldMatrix(true, false); v.applyMatrix4(parent.matrixWorld); } return v; };
  const pos = toWorld(light.position.clone());
  const spot = light.isSpotLight === true;
  const dir = spot ? pos.clone().sub(toWorld(light.target.position.clone())).normalize() : new THREE.Vector3();
  // Zasięg w rzucie z góry: dla reflektora świecącego pionowo w dół to promień plamy na podłodze
  const reach = spot && dir.y > 0.999 ? Math.min(light.distance, pos.y * Math.tan(light.angle) + 0.05) : light.distance;
  list.push({ pos, reach });

  const o = list.length * 16; // wiersz 0 zostaje pusty: numer 0 w kratce = "koniec listy"
  data.set([pos.x, pos.y, pos.z, light.distance], o);
  data.set([light.color.r * light.intensity, light.color.g * light.intensity, light.color.b * light.intensity, light.decay], o + 4);
  data.set([dir.x, dir.y, dir.z, spot ? 1 : 0], o + 8);
  if (spot) data.set([Math.cos(light.angle), Math.cos(light.angle * (1 - light.penumbra))], o + 12);
  dataTex.needsUpdate = true;
  insert(list.length, pos, reach);
}

function insert(id, pos, reach) {
  for (let cz = 0; cz < NZ; cz++) for (let cx = 0; cx < NX; cx++) {
    const x0 = BOUNDS.minX + cx * CELL, z0 = -DEPTH / 2 + cz * CELL;
    const dx = pos.x - THREE.MathUtils.clamp(pos.x, x0, x0 + CELL);
    const dz = pos.z - THREE.MathUtils.clamp(pos.z, z0, z0 + CELL);
    if (dx * dx + dz * dz >= reach * reach) continue;
    let k = 0;
    const at = (n) => ((cz * ROWS + (n >> 2)) * NX + cx) * 4 + (n & 3);
    while (k < PER_CELL && cells[at(k)] !== 0) k++;
    if (k < PER_CELL) cells[at(k)] = id;
    else console.warn(`[Światła] za dużo lamp w kratce ${cx},${cz} — zwiększ PER_CELL`);
  }
  cellTex.needsUpdate = true;
}

const HEAD = `
uniform highp sampler2D uLightData;
uniform highp sampler2D uLightCells;
`;

const LOOP = `
{
  vec3 gridPos = geometryPosition * mat3( viewMatrix ) + cameraPosition; // widok -> świat
  ivec2 cell = clamp( ivec2( floor( ( gridPos.xz - vec2( ${BOUNDS.minX.toFixed(1)}, ${(-DEPTH / 2).toFixed(1)} ) ) / ${CELL.toFixed(1)} ) ), ivec2( 0 ), ivec2( ${NX - 1}, ${NZ - 1} ) );
  IncidentLight gridLight;
  bool more = true;
  for ( int row = 0; row < ${ROWS} && more; row ++ ) {
    vec4 ids = texelFetch( uLightCells, ivec2( cell.x, cell.y * ${ROWS} + row ), 0 );
    for ( int k = 0; k < 4; k ++ ) {
      int id = int( ids[ k ] * 255.0 + 0.5 );
      if ( id == 0 ) { more = false; break; }
      vec4 posDist = texelFetch( uLightData, ivec2( 0, id ), 0 );
      vec3 toLight = ( viewMatrix * vec4( posDist.xyz, 1.0 ) ).xyz - geometryPosition;
      float dist = length( toLight );
      if ( dist >= posDist.w ) continue;
      gridLight.direction = toLight / dist;
      if ( dot( geometryNormal, gridLight.direction ) <= 0.0 ) continue; // tyłem do lampy
      vec4 colDecay = texelFetch( uLightData, ivec2( 1, id ), 0 );
      float att = getDistanceAttenuation( dist, posDist.w, colDecay.w );
      vec4 axis = texelFetch( uLightData, ivec2( 2, id ), 0 );
      if ( axis.w > 0.5 ) {
        vec2 cone = texelFetch( uLightData, ivec2( 3, id ), 0 ).xy;
        att *= getSpotAttenuation( cone.x, cone.y, dot( gridLight.direction, ( viewMatrix * vec4( axis.xyz, 0.0 ) ).xyz ) );
        if ( att <= 0.0 ) continue;
      }
      gridLight.color = colDecay.rgb * att;
      gridLight.visible = true;
      RE_Direct( gridLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    }
  }
}
`;

/** Podpina siatkę świateł do wszystkich materiałów PBR w poddrzewie `root`.
 *  Wywołaj po dodaniu czegokolwiek nowego do sceny — bez tego obiekt będzie ciemny. */
export function applyLightGrid(root) {
  if (fallbackScene) return;
  root.traverse((o) => {
    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!mat?.isMeshStandardMaterial || mat.userData.lightGrid) continue;
      mat.userData.lightGrid = true;
      const before = mat.onBeforeCompile, ownKey = Object.hasOwn(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey() : 'std';
      mat.onBeforeCompile = (s, r) => {
        before.call(mat, s, r);
        Object.assign(s.uniforms, uniforms);
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>' + HEAD)
          .replace('#include <lights_fragment_begin>', '#include <lights_fragment_begin>' + LOOP);
      };
      mat.customProgramCacheKey = () => ownKey + '|siatka';
    }
  });
}
