/**
 * Cielo, riflessi e trame fotografiche comuni a stadi e mondi all'aperto.
 * Le immagini stanno in src/assets/world (generate, vedi docs/grafica-dicembre.md): se una non si carica restano i disegni nel codice.
 */
import * as THREE from 'three';

const loader = new THREE.TextureLoader();

/**
 * Cielo panoramico. L'immagine copre mezzo giro e si ripete specchiata (nessuna giuntura), dall'orizzonte a `top` gradi;
 * sopra continua la sua ultima riga, che scripts/prepare-world-art.mjs sfuma in tinta unita.
 */
export function panorama(url: string, radius: number, fallback: THREE.Mesh, top = 62) {
  loader.load(url, (map) => {
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.MirroredRepeatWrapping;
    map.repeat.set(2, 180 / top); map.offset.set(0.25, -90 / top);
    map.anisotropy = 4;
    const old = fallback.material as THREE.Material;
    fallback.geometry.dispose(); fallback.geometry = new THREE.SphereGeometry(radius, 48, 32);
    // L'immagine è già "come in TV": niente curva dei toni, che la scurirebbe.
    fallback.material = new THREE.MeshBasicMaterial({ map, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false });
    old.dispose();
  });
  return fallback;
}

/** Riflessi d'ambiente per tutti i materiali, ricavati da una piccola scena (cielo, o lampade di un palazzetto). */
export function ambientReflections(renderer: THREE.WebGLRenderer, scene: THREE.Scene, surroundings: THREE.Scene, intensity: number) {
  const generator = new THREE.PMREMGenerator(renderer);
  scene.environment = generator.fromScene(surroundings, 0.02).texture;
  scene.environmentIntensity = intensity;
  generator.dispose();
}

/** Ambiente di un palazzetto: sala scura e file di lampade, che sul parquet lucidato diventano riflessi. */
export function hallSurroundings(lamp: number, wall: number) {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(40, 14, 40), new THREE.MeshBasicMaterial({ color: wall, side: THREE.BackSide })));
  const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(lamp).multiplyScalar(9) });
  for (const x of [-12, -4, 4, 12]) for (const z of [-12, -4, 4, 12]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.2, 1.2), light);
    panel.position.set(x, 6.4, z); scene.add(panel);
  }
  return scene;
}

/** Colore medio di un'immagine, in spazio lineare: la trama si divide per questo, così cambia il dettaglio ma non la tinta scelta. */
function meanColour(image: CanvasImageSource) {
  const c = document.createElement('canvas'); c.width = c.height = 16;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, 16, 16);
  const px = g.getImageData(0, 0, 16, 16).data, sum = new THREE.Color(0, 0, 0), one = new THREE.Color();
  for (let i = 0; i < px.length; i += 4) sum.add(one.setRGB(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, THREE.SRGBColorSpace));
  return sum.multiplyScalar(4 / px.length);
}

const tiles = new Map<string, { map: { value: THREE.Texture | null }; mean: { value: THREE.Color } }>();
function tile(url: string, renderer: THREE.WebGLRenderer) {
  let t = tiles.get(url);
  if (!t) {
    const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true;
    const made = t = { map: { value: blank as THREE.Texture | null }, mean: { value: new THREE.Color(1, 1, 1) } };
    tiles.set(url, t);
    loader.load(url, (map) => {
      map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      made.mean.value = meanColour(map.image); made.map.value = map;
    });
  }
  return t;
}

/**
 * Trama fotografica sopra una superficie già colorata: da vicino si vedono i fili d'erba o i granuli dell'asfalto.
 * Si misura in metri del mondo e si campiona a due scale ruotate, così la ripetizione non si nota.
 * strength: 0 = solo il disegno, 1 = trama piena. patches: macchie larghe (chiaro e scuro) per i prati grandi.
 */
export function photoDetail<T extends THREE.Material>(material: T, url: string, renderer: THREE.WebGLRenderer, metres: number, strength: number, patches = 0) {
  const t = tile(url, renderer);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { detailTile: t.map, detailMean: t.mean });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vDetailXZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvDetailXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vDetailXZ; uniform sampler2D detailTile; uniform vec3 detailMean;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec2 p = vDetailXZ / ${metres.toFixed(3)};
        vec3 near = texture2D(detailTile, p).rgb;
        vec3 wide = texture2D(detailTile, vec2(p.y * 0.83 - p.x * 0.55, p.x * 0.83 + p.y * 0.55) * 0.61 + 0.37).rgb;
        vec3 both = mix(near, wide, 0.42);
        const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
        // Soprattutto chiaro e scuro, solo un'ombra di colore: i canali quasi vuoti (il blu dell'erba) farebbero rumore.
        vec3 grain = mix(vec3(dot(both, luma) / dot(detailMean, luma)), both / max(detailMean, vec3(0.04)), 0.25);
        diffuseColor.rgb *= mix(vec3(1.0), clamp(grain, 0.25, 2.2), ${strength.toFixed(3)});
        ${patches ? `// Macchie: la stessa immagine ingrandita e sfocata (livello di mipmap alto), così non si vedono fili giganti.
        float patchy = dot(textureLod(detailTile, p * 0.0137 + 0.11, 5.0).rgb + textureLod(detailTile, p.yx * 0.0371 + 0.53, 5.0).rgb, luma * 0.5) / dot(detailMean, luma);
        diffuseColor.rgb *= 1.0 + clamp((patchy - 1.0) * ${(patches * 3).toFixed(3)}, -0.24, 0.24);` : ''}
      }`);
  };
  material.customProgramCacheKey = () => `photo-detail-${metres}-${strength}-${patches}`;
  return material;
}
