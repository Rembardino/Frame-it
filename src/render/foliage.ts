/**
 * Alberi, siepi e ciuffi d'erba dei mondi all'aperto. La chioma è fatta di cartoncini con rami e foglie veri (immagini in
 * src/assets/world) girati in ogni direzione: pochi triangoli, ma da vicino si vedono le foglie. La luce li tratta come
 * un volume tondo (le normali escono dal centro della chioma). Il vento li muove appena.
 */
import * as THREE from 'three';
import { seeded, type Tree } from '../sim/sports/shapes';
import { propMaterial, withProps } from './props';
import oakURL from '../assets/world/leaf-oak.webp?url';
import birchURL from '../assets/world/leaf-birch.webp?url';
import pineURL from '../assets/world/leaf-pine.webp?url';
import tuftURL from '../assets/world/grass-tuft.webp?url';

/** Tempo del vento, in secondi: lo aggiorna il mondo a ogni fotogramma (anche nei replay). */
export const wind = { value: 0 };

interface Card { at: THREE.Vector3; turn: THREE.Quaternion; w: number; h: number; normal: THREE.Vector3; shade: number; /** Il cartoncino parte dal punto `at` (ramo) invece di esserne centrato. */ rooted?: boolean }
function cards(list: Card[]) {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = [], v = new THREE.Vector3();
  list.forEach((c, i) => {
    for (const [x, y] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) {
      v.set(x * c.w, (c.rooted ? y : y - 0.5) * c.h, 0).applyQuaternion(c.turn).add(c.at);
      position.push(v.x, v.y, v.z); normal.push(c.normal.x, c.normal.y, c.normal.z); uv.push(x + 0.5, y); color.push(c.shade, c.shade, c.shade);
    }
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}

/** Chioma tonda: gusci di rametti su una o più palle (centro, raggi), più scuri dentro e in basso. Alta 1 in tutto. */
function crown(seed: number, count: number, size: number, balls: [THREE.Vector3, THREE.Vector3][]) {
  const rnd = seeded(seed), list: Card[] = [], z = new THREE.Vector3(0, 0, 1), centre = new THREE.Vector3();
  balls.forEach(([c]) => centre.addScaledVector(c, 1 / balls.length));
  const low = Math.min(...balls.map(([c, r]) => c.y - r.y)), high = Math.max(...balls.map(([c, r]) => c.y + r.y));
  // Chiome alte e strette (cipressi): la luce arriva di lato, altrimenti la metà bassa guarda in giù e resta nera.
  const upright = Math.min(1, 2 * Math.max(...balls.map(([, r]) => r.x)) / (high - low));
  for (let i = 0; i < count; i++) {
    const [c, r] = balls[i % balls.length], inner = i % 4 === 0 ? 0.45 : 0.82;
    // Spirale regolare sulla sfera, con un po' di disordine.
    const k = (Math.floor(i / balls.length) + 0.5) / (count / balls.length), y = 1 - 2 * k, a = i * 2.39996 + rnd() * 0.7, ring = Math.sqrt(1 - y * y);
    const out = new THREE.Vector3(Math.cos(a) * ring, y, Math.sin(a) * ring);
    const at = c.clone().add(out.clone().multiply(r).multiplyScalar(inner));
    const face = out.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.1)).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(z, face).multiply(new THREE.Quaternion().setFromAxisAngle(z, rnd() * 6.28));
    const normal = at.clone().sub(centre).multiply(new THREE.Vector3(1, upright * upright, 1)).normalize().lerp(new THREE.Vector3(0, 1, 0), 0.25).normalize();
    const height = (at.y - low) / (high - low), s = size * (0.8 + rnd() * 0.45);
    list.push({ at, turn, w: s, h: s, normal, shade: (inner < 0.6 ? 0.5 : 0.78) + height * 0.34 });
  }
  return cards(list);
}

/** Abete: giri di rami che partono dal tronco e pendono, sempre più corti verso la punta. Alto 1. */
function fir(seed: number) {
  const rnd = seeded(seed), list: Card[] = [], x = new THREE.Vector3(1, 0, 0), yAxis = new THREE.Vector3(0, 1, 0), z = new THREE.Vector3(0, 0, 1), tiers = 9;
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1), y = 0.15 + 0.74 * k ** 0.92, length = 0.31 * (1 - k) ** 0.85 + 0.055, n = 8 - Math.floor(k * 4);
    for (let i = 0; i < n; i++) {
      const a = ((i + (t % 2) * 0.5) / n) * Math.PI * 2 + (rnd() - 0.5) * 0.4, droop = -0.38 + k * 0.85 + (rnd() - 0.5) * 0.2;
      const turn = new THREE.Quaternion().setFromAxisAngle(yAxis, a).multiply(new THREE.Quaternion().setFromAxisAngle(x, Math.PI / 2 - droop)).multiply(new THREE.Quaternion().setFromAxisAngle(yAxis, (rnd() - 0.5) * 0.9));
      const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      list.push({ at: new THREE.Vector3(0, y, 0), turn, w: length * 0.95, h: length * (0.9 + rnd() * 0.25), normal: out.clone().add(new THREE.Vector3(0, 0.8, 0)).normalize(), shade: 0.66 + k * 0.42, rooted: true });
    }
  }
  for (let i = 0; i < 3; i++) list.push({ at: new THREE.Vector3(0, 0.82, 0), turn: new THREE.Quaternion().setFromAxisAngle(yAxis, i * Math.PI / 3), w: 0.1, h: 0.18, normal: z.clone().applyAxisAngle(yAxis, i).add(yAxis).normalize(), shade: 1.1, rooted: true });
  return cards(list);
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type Kind = 'tree_oak' | 'tree_round' | 'tree_pine' | 'tree_cypress' | 'bush';
const SHAPES: Record<Kind, { url: string; make: () => THREE.BufferGeometry }> = {
  tree_oak: { url: oakURL, make: () => crown(11, 76, 0.3, [[V(0, 0.7, 0), V(0.24, 0.21, 0.24)], [V(0.2, 0.66, 0.07), V(0.17, 0.15, 0.17)], [V(-0.18, 0.65, -0.1), V(0.17, 0.15, 0.17)], [V(0.02, 0.83, -0.02), V(0.16, 0.13, 0.16)]]) },
  tree_round: { url: birchURL, make: () => crown(23, 64, 0.26, [[V(0, 0.78, 0), V(0.19, 0.2, 0.19)], [V(0.03, 0.58, 0.04), V(0.21, 0.17, 0.21)]]) },
  tree_pine: { url: pineURL, make: () => fir(5) },
  tree_cypress: { url: oakURL, make: () => crown(31, 44, 0.17, [[V(0, 0.28, 0), V(0.085, 0.2, 0.085)], [V(0, 0.52, 0), V(0.085, 0.22, 0.085)], [V(0, 0.78, 0), V(0.05, 0.19, 0.05)]]) },
  bush: { url: oakURL, make: () => crown(41, 26, 0.78, [[V(0.2, 0.45, 0), V(0.5, 0.38, 0.4)], [V(-0.4, 0.36, 0.05), V(0.42, 0.3, 0.36)]]) },
};

const loader = new THREE.TextureLoader(), textures = new Map<string, THREE.Texture>();
/** Foglie ritagliate dall'immagine: luce morbida su tutte e due le facce, niente assottigliamento da lontano, vento. */
function leafMaterial(url: string, sway: number) {
  let map = textures.get(url);
  if (!map) { map = loader.load(url); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 2; textures.set(url, map); }
  const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = wind;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float windTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float gust = windTime * 1.5 + instanceMatrix[3].x * 0.11 + instanceMatrix[3].z * 0.07;
        float bend = position.y * position.y * ${sway.toFixed(4)};
        transformed.x += bend * (sin(gust) + 0.4 * sin(gust * 2.7 + position.x * 9.0));
        transformed.z += bend * 0.7 * cos(gust * 0.8 + position.z * 7.0);
      #endif`);
    shader.fragmentShader = shader.fragmentShader
      // Nelle mipmap lontane l'alfa si media e la chioma svanirebbe: si rinforza in base al livello usato.
      .replace('#include <map_fragment>', `#include <map_fragment>
      { vec2 texel = vMapUv * 256.0; vec2 dx = dFdx(texel), dy = dFdy(texel);
        diffuseColor.a *= 1.0 + 0.3 * max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)) + 1e-6)); }`)
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
  };
  material.customProgramCacheKey = () => `leaf-${sway}`;
  return material;
}

/**
 * Alberi a centinaia, a riquadri (camera e ombre disegnano solo i boschi inquadrati): abeti, due latifoglie e, dove
 * cypress > 0 (quota di latifoglie sostituite), cipressi. Ognuno ha altezza, larghezza e sfumatura di verde sue.
 */
export function forest(scene: THREE.Scene, trees: Tree[], elevation = (_x: number, _z: number) => 0, cypress = 0, only?: 'bush') {
  const kindOf = (tr: Tree): Kind => only ?? (tr.pine ? 'tree_pine' : (tr.tint * 7) % 1 < cypress ? 'tree_cypress' : (tr.tint * 13) % 1 < 0.45 ? 'tree_round' : 'tree_oak');
  const groups = new Map<string, Tree[]>();
  for (const tr of trees) {
    const key = `${Math.floor(tr.x / 300)},${Math.floor(tr.z / 300)},${kindOf(tr)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(tr);
  }
  const made = new Map<Kind, { geometry: THREE.BufferGeometry; material: THREE.Material }>();
  const matrices = (list: Tree[], kind: Kind) => {
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    return list.map((tr) => {
      const h = kind === 'tree_pine' ? tr.h : kind === 'tree_cypress' ? tr.h * 1.05 : kind === 'bush' ? tr.h * 0.9 : tr.h * 0.85, wide = h * (0.9 + ((tr.tint * 29) % 1) * 0.3);
      return new THREE.Matrix4().compose(new THREE.Vector3(tr.x, elevation(tr.x, tr.z), tr.z), q.setFromAxisAngle(up, tr.tint * 40), new THREE.Vector3(wide, h, wide));
    });
  };
  const color = new THREE.Color();
  for (const [key, list] of groups) {
    const kind = key.split(',')[2] as Kind;
    if (!made.has(kind)) made.set(kind, { geometry: SHAPES[kind].make(), material: leafMaterial(SHAPES[kind].url, kind === 'bush' ? 0.01 : 0.012) });
    const { geometry, material } = made.get(kind)!, tops = new THREE.InstancedMesh(geometry, material, list.length);
    matrices(list, kind).forEach((m, i) => {
      tops.setMatrixAt(i, m);
      // Le immagini sono già verdi: la tinta sposta appena verso il giallo, il verde freddo o lo scuro.
      const u = list[i].tint, birch = kind === 'tree_round', light = kind === 'tree_cypress' ? 0.62 : kind === 'tree_pine' ? 0.95 + u * 0.35 : birch ? 0.62 + ((u * 17) % 1) * 0.25 : 0.9 + ((u * 17) % 1) * 0.4;
      tops.setColorAt(i, color.setRGB(light * (birch ? 0.62 : 0.8) * (1 + ((u * 5) % 1) * 0.4), light, light * (0.8 + ((u * 11) % 1) * 0.25), THREE.LinearSRGBColorSpace));
    });
    tops.name = kind; tops.castShadow = true; tops.computeBoundingSphere(); scene.add(tops);
  }
  if (only) return;
  // I tronchi sono i modelli di Blender.
  withProps('country', (props) => {
    for (const [key, list] of groups) {
      const kind = key.split(',')[2] as Kind, trunk = props[kind]?.trunk;
      if (!trunk) continue;
      const trunks = new THREE.InstancedMesh(trunk, propMaterial('trunk'), list.length);
      matrices(list, kind).forEach((m, i) => trunks.setMatrixAt(i, m));
      trunks.castShadow = true; trunks.computeBoundingSphere(); scene.add(trunks);
    }
  });
}

/** Ciuffi d'erba alta nei punti dati [x, y, z], a riquadri di 120 m. height in metri. */
export function tufts(scene: THREE.Scene, points: [number, number, number][], height = 0.42, tint = 0xffffff) {
  const up = new THREE.Vector3(0, 1, 0), list: Card[] = [0, 1].map((i) => ({ at: V(0, -0.03, 0), turn: new THREE.Quaternion().setFromAxisAngle(up, i * Math.PI / 2 + 0.3), w: 1.15, h: 1, normal: up, shade: 1, rooted: true }));
  const geometry = cards(list), material = leafMaterial(tuftURL, 0.09), rnd = seeded(91), groups = new Map<string, [number, number, number][]>();
  for (const p of points) {
    const key = `${Math.floor(p[0] / 120)},${Math.floor(p[2] / 120)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), color = new THREE.Color(), base = new THREE.Color(tint);
  for (const list of groups.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach(([x, y, z], i) => {
      const h = height * (0.6 + rnd() * 0.8);
      mesh.setMatrixAt(i, m.compose(V(x, y, z), q.setFromAxisAngle(up, rnd() * 6.28), V(h, h, h)));
      mesh.setColorAt(i, color.copy(base).multiplyScalar(0.8 + rnd() * 0.4));
    });
    mesh.name = 'tufts'; mesh.computeBoundingSphere(); scene.add(mesh);
  }
}

/** Colline (o montagne con roccia e neve) tutto attorno al mondo: un anello di terreno ondulato, boschi più scuri a chiazze. */
export function horizonHills(height: number, rocky = false) {
  const RINGS = 16, SEG = 260, R0 = 1380, R1 = 2650;
  const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x: number, y: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), u = x - ix, v = y - iy, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    return (hash(ix, iy) * (1 - a) + hash(ix + 1, iy) * a) * (1 - b) + (hash(ix, iy + 1) * (1 - a) + hash(ix + 1, iy + 1) * a) * b;
  };
  const position: number[] = [], color: number[] = [], index: number[] = [], c = new THREE.Color();
  const meadow = new THREE.Color(0x7da05a), wood = new THREE.Color(0x587f4b), rock = new THREE.Color(0x8b8f90), snow = new THREE.Color(0xf4f7fa), haze = new THREE.Color(0x9db8a8);
  for (let r = 0; r <= RINGS; r++) for (let s = 0; s < SEG; s++) {
    const u = r / RINGS, a = (s / SEG) * Math.PI * 2, d = R0 + (R1 - R0) * u, x = Math.cos(a) * d, z = Math.sin(a) * d;
    const broad = noise(x / 620 + 9, z / 620 + 4), mid = noise(x / 230 + 31, z / 230 + 17), fine = noise(x / 95 + 3, z / 95 + 71);
    const ridge = rocky ? 1 - Math.abs(2 * mid - 1) : mid;
    const y = -14 + height * THREE.MathUtils.smoothstep(u, 0, 0.62) * (0.22 + 0.78 * u) * (broad * 0.62 + ridge * 0.36 + fine * (rocky ? 0.2 : 0.07));
    position.push(x, y, z);
    c.copy(meadow).lerp(wood, THREE.MathUtils.smoothstep(noise(x / 120 + 50, z / 120 + 8) * 0.7 + fine * 0.3, 0.3, 0.64) * 0.6);
    c.lerp(haze, 0.08 + 0.3 * u);
    if (rocky) c.lerp(rock, THREE.MathUtils.smoothstep(y / height, 0.3, 0.46)).lerp(snow, THREE.MathUtils.smoothstep(y / height + fine * 0.12, 0.58, 0.68));
    color.push(c.r, c.g, c.b);
    if (r < RINGS) { const n = (s + 1) % SEG, p = r * SEG; index.push(p + s, p + n, p + SEG + s, p + n, p + SEG + n, p + SEG + s); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.name = rocky ? 'cycling-alpine-peaks' : 'horizon-hills';
  return mesh;
}
