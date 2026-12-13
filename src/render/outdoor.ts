/**
 * MONDI ALL'APERTO (golf, ciclismo, vela): cielo del tardo pomeriggio, sole che fa ombra dove guardi,
 * nuvole, colline lontane, terreno, alberi, acqua che riflette il cielo, scie e piccoli effetti, animali.
 * Ogni sport aggiunge il suo (percorso, strada, campo di regata) e chiama update() a ogni fotogramma.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG, SPORT } from '../config';
import { terrainHeight } from '../sim/sports/cyclingRoute';
import type { Match } from '../sim/match';
import type { Effect } from '../sim/sports/types';
import { seeded, type Poly } from '../sim/sports/shapes';
import { radialTexture } from './stage';
import { surfaceGrain } from './surfaces';
import { ambientReflections, panorama, photoDetail } from './atmosphere';
import { horizonHills, wind } from './foliage';
import dayURL from '../assets/world/sky-day.webp?url';
import meadowURL from '../assets/world/meadow.webp?url';
import turfURL from '../assets/world/turf.webp?url';
import asphaltURL from '../assets/world/asphalt.webp?url';
import { FaunaViews } from './fauna';

const DEG = Math.PI / 180;
/** Direzione del sole: basso, da ovest-sud-ovest. */
const SUN = new THREE.Vector3(-0.62, 0.36, 0.42).normalize();

export function canvasTexture(canvas: HTMLCanvasElement, renderer: THREE.WebGLRenderer, repeat = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function textCanvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  draw(g);
  return c;
}

/** Erba, sabbia, asfalto... che si ripete senza cuciture: colore, strisce, macchie tenui, grana. */
export function turf(renderer: THREE.WebGLRenderer, base: string, stripe: string | null, stripes: number, grain: number, seed: number) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  if (stripe) for (let i = 1; i < stripes; i += 2) { g.fillStyle = stripe; g.fillRect(0, (i * 256) / stripes, 256, 256 / stripes); }
  const rnd = seeded(seed);
  for (let i = 0; i < 60; i++) {
    // Appena accennate: il disegno si ripete ogni pochi metri e dall'alto le macchie forti facevano una griglia.
    const x = rnd() * 256, y = rnd() * 256, r = 6 + rnd() * 24, soft = 0.008 + rnd() * 0.014;
    g.fillStyle = rnd() < 0.5 ? `rgba(0,0,0,${soft})` : `rgba(255,255,200,${soft})`;
    // Ripetuta sui bordi, così la trama si ripete senza giunture.
    for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) { g.beginPath(); g.arc(x + dx, y + dy, r, 0, Math.PI * 2); g.fill(); }
  }
  surfaceGrain(g, grain, seed);
  return canvasTexture(c, renderer);
}

/** Increspature dell'acqua: somma di onde che si ripetono nel riquadro, già come mappa delle normali (scorre nel tempo, vedi update). */
function ripples() {
  const N = 128, data = new Uint8Array(N * N * 4), rnd = seeded(17);
  const waves = Array.from({ length: 14 }, () => { const k = [Math.round(rnd() * 10 - 5), Math.round(rnd() * 10 - 5) || 1]; return { k, phase: rnd() * 6.28, a: 1 / Math.hypot(...k) }; });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let dx = 0, dy = 0;
    for (const { k, phase, a } of waves) { const c = a * Math.cos((k[0] * x + k[1] * y) / N * Math.PI * 2 + phase); dx += k[0] * c; dy += k[1] * c; }
    const n = new THREE.Vector3(-dx * 0.16, -dy * 0.16, 1).normalize();
    data.set([n.x * 127 + 128, n.y * 127 + 128, n.z * 127 + 128, 255], (y * N + x) * 4);
  }
  const map = new THREE.DataTexture(data, N, N);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true; map.anisotropy = 4; map.repeat.set(1.5, 1.5); map.needsUpdate = true;
  return map;
}

/** Trama vera sopra una superficie: erba rasata, prato incolto, asfalto o ghiaia. */
const GRAIN = { turf: [turfURL, 2.4, 0.7, 0.4], meadow: [meadowURL, 3.4, 0.6, 1.1], asphalt: [asphaltURL, 2.2, 0.85, 0.5] } as const;
export const grained = <T extends THREE.Material>(material: T, kind: keyof typeof GRAIN, renderer: THREE.WebGLRenderer) => {
  const [url, metres, strength, patches] = GRAIN[kind];
  return photoDetail(material, url, renderer, metres, strength, patches);
};

export const surfaceMaterial = (map: THREE.Texture, color = 0xffffff, roughness = 0.95) => new THREE.MeshStandardMaterial({ map, color, roughness, metalness: 0 });

/** Un poligono come superficie orizzontale, con la trama in metri (le forme sovrapposte combaciano). */
function shapeGeometry(p: Poly, tile: number, y: number) {
  const g = new THREE.ShapeGeometry(new THREE.Shape(p.pts.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, y, 0);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / tile, pos.getZ(i) / tile);
  return g;
}

/**
 * Il terreno si disegna per primo, a strati in ordine fisso: prima il prato di base (che scrive la profondità,
 * così nasconde ciò che sta sottoterra), poi ogni strato sopra il precedente senza confrontare le profondità.
 * Superfici sovrapposte allo stesso livello non possono sfarfallare (col polygonOffset, su alcuni telefoni, sì).
 */
const GROUND = -100;
export function groundLayer<T extends THREE.Mesh<THREE.BufferGeometry, THREE.Material>>(mesh: T, order: number) {
  mesh.renderOrder = GROUND + order;
  Object.assign(mesh.material, { depthTest: false, depthWrite: false });
  return mesh;
}

/** Strato di superfici: order più alto = disegnato sopra. */
export function layer(polys: Poly[], material: THREE.MeshStandardMaterial, tile: number, order: number, y = 0) {
  const geometries = polys.map((p) => shapeGeometry(p, tile, y));
  const mesh = new THREE.Mesh(mergeGeometries(geometries)!, material);
  geometries.forEach((g) => g.dispose());
  mesh.receiveShadow = true;
  return groundLayer(mesh, order);
}

/** soft = versione chiara e quasi neutra, per i riflessi: col blu pieno asfalto, bianchi e pallina diventavano azzurri. */
function skyDome(radius: number, soft = false) {
  const geo = new THREE.SphereGeometry(radius, 32, 16), pos = geo.attributes.position, colors: number[] = [];
  const zenith = new THREE.Color(0x1f74d2), mid = new THREE.Color(0x6fb8f2), horizon = new THREE.Color(0xcfeafa), ground = new THREE.Color(0x77805f), c = new THREE.Color();
  if (soft) for (const tone of [zenith, mid, horizon]) tone.lerp(new THREE.Color(0xe9ebe6), 0.72);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / radius;
    if (soft && y < 0) c.copy(ground);
    else if (y < 0.02) c.copy(horizon);
    else if (y < 0.18) c.lerpColors(horizon, mid, (y - 0.02) / 0.16);
    else c.lerpColors(mid, zenith, Math.min(1, (y - 0.18) / 0.55));
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
}

/**
 * Nastro che segue una serie di punti, spesso px pixel sullo schermo: la scia della palla (verticale,
 * girata verso la camera) o la scia bianca di una barca sull'acqua (flat = sdraiata).
 */
export class Ribbon {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private col: Float32Array;
  private geo = new THREE.BufferGeometry();
  private side = new THREE.Vector3();
  private tangent = new THREE.Vector3();
  private toCam = new THREE.Vector3();

  /** map: trama di traverso al nastro (u = 0 un bordo, 1 l'altro), es. la schiuma della scia. */
  constructor(scene: THREE.Scene, private max: number, private flat = false, map: THREE.Texture | null = null) {
    this.pos = new Float32Array(max * 6); this.col = new Float32Array(max * 8);
    const index: number[] = [], uv = new Float32Array(max * 4);
    for (let i = 0; i < max - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    for (let i = 0; i < max; i++) uv.set([0, 0.5, 1, 0.5], i * 4);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geo.setIndex(index);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, depthTest: flat,
      side: THREE.DoubleSide, fog: false, toneMapped: false, polygonOffset: flat, polygonOffsetFactor: -10, polygonOffsetUnits: -20 }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    scene.add(this.mesh);
  }

  /** width: px (camera) o metri (flat). color(u) → [r, g, b, a], u = 0 coda, 1 testa. */
  draw(points: THREE.Vector3[], camera: THREE.PerspectiveCamera, width: number, color: (u: number) => [number, number, number, number]) {
    const n = Math.min(points.length, this.max);
    this.mesh.visible = n >= 2;
    if (n < 2) return;
    const k = (Math.tan((camera.fov * DEG) / 2) * width) / innerHeight;
    for (let i = 0; i < n; i++) {
      const p = points[points.length - n + i];
      this.tangent.subVectors(points[points.length - n + Math.min(n - 1, i + 1)], points[points.length - n + Math.max(0, i - 1)]);
      if (this.flat) this.side.set(-this.tangent.z, 0, this.tangent.x).normalize().multiplyScalar(width * (0.3 + 0.7 * (1 - i / n)));
      else {
        this.toCam.subVectors(camera.position, p);
        this.side.crossVectors(this.tangent, this.toCam).normalize().multiplyScalar(this.toCam.length() * k);
      }
      this.pos.set([p.x + this.side.x, p.y + this.side.y, p.z + this.side.z, p.x - this.side.x, p.y - this.side.y, p.z - this.side.z], i * 6);
      const c = color(i / (n - 1));
      this.col.set([...c, ...c], i * 8);
    }
    this.geo.setDrawRange(0, (n - 1) * 6);
    this.geo.attributes.position.needsUpdate = this.geo.attributes.color.needsUpdate = true;
  }
}

/** Particelle degli effetti: la spinta di ognuna è fissa (seme), la posizione dipende solo dal tempo. */
const FX: Record<Effect['kind'], { life: number; n: number; speed: [number, number]; up: [number, number]; g: number; color: number }> = {
  sand: { life: 1.1, n: 36, speed: [1.5, 4], up: [2.5, 6], g: 9.8, color: 0xe8d6a6 },
  turf: { life: 0.9, n: 14, speed: [1, 3], up: [1.5, 4], g: 9.8, color: 0x5d7a3a },
  splash: { life: 1.3, n: 36, speed: [0.5, 2.2], up: [3.5, 8], g: 9.8, color: 0xe9f5ff },
  leaves: { life: 2.4, n: 24, speed: [0.3, 1.2], up: [-0.5, 0.8], g: 1.6, color: 0x4f7a2e },
  spray: { life: 1, n: 30, speed: [2, 6], up: [1.5, 4], g: 9.8, color: 0xf2f8ff },
  dust: { life: 1.6, n: 24, speed: [0.5, 2], up: [0.5, 1.5], g: 1, color: 0xb8a68a },
};

export function createOutdoor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, ground = '#3d6a31', rocky = false) {
  camera.far = 6000;
  scene.background = new THREE.Color(0xa9d3ee);
  scene.fog = new THREE.Fog(0xb4d0da, 500, 3600);
  scene.add(new THREE.HemisphereLight(0xe2ecf6, 0x7b8559, 0.95));
  const sun = new THREE.DirectionalLight(0xffedcf, 3.1);
  sun.castShadow = CONFIG.render.shadows;
  sun.shadow.mapSize.setScalar(CONFIG.render.shadowMapSize);
  // L'ombra copre solo la zona inquadrata (il mondo è enorme): la luce segue la camera.
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 700 });
  sun.shadow.normalBias = 0.04; sun.shadow.bias = -0.0003; sun.shadow.intensity = 0.55;
  const fill = new THREE.DirectionalLight(0xa9c8ff, 0.6);
  fill.position.set(1, 0.6, -0.8);
  scene.add(sun, sun.target, fill);

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('255,240,214'), blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.7, transparent: true }));
  glow.position.copy(SUN).multiplyScalar(2700); glow.scale.setScalar(620);
  const around = new THREE.Scene(); around.add(skyDome(50, true));
  ambientReflections(renderer, scene, around, 0.5);
  scene.add(panorama(dayURL, 2900, skyDome(2900), 70), glow, horizonHills(rocky ? 760 : 330, rocky));

  const rough = turf(renderer, ground, null, 0, 0.09, 3);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2), grained(new THREE.MeshStandardMaterial({ map: rough, roughness: 1 }), 'meadow', renderer));
  rough.repeat.set(1000, 1000);
  floor.receiveShadow = true;
  floor.renderOrder = GROUND;
  scene.add(floor);
  // L'acqua riflette il cielo (una piccola mappa d'ambiente fatta dallo stesso cielo).
  let env: THREE.Texture | undefined;
  const waves = ripples();
  const water = (color = 0x34748a) => {
    if (!env) {
      const envScene = new THREE.Scene(); envScene.add(skyDome(50, true));
      // Le rive: di taglio l'acqua specchia boschi e colline, non l'orizzonte bianco (sembrava ghiaccio).
      envScene.add(new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 16, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0x3f7080, side: THREE.BackSide })));
      const generator = new THREE.PMREMGenerator(renderer); env = generator.fromScene(envScene, 0.03).texture; generator.dispose();
    }
    return new THREE.MeshStandardMaterial({ color, roughness: 0.09, metalness: 0.2, envMap: env, envMapIntensity: 0.5, normalMap: waves, normalScale: new THREE.Vector2(0.26, 0.26) });
  };

  const PARTS = 36, MAXP = 8 * PARTS;
  const pPos = new Float32Array(MAXP * 3), pCol = new Float32Array(MAXP * 3), pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage));
  const particles = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.3, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
  particles.frustumCulled = false;
  scene.add(particles);
  const fauna = new FaunaViews(scene);

  const aim = new THREE.Vector3(), look = new THREE.Vector3(), color = new THREE.Color();
  return {
    rough, water, sun,
    /** A ogni fotogramma (anche nei replay): ombre attorno a ciò che si inquadra, effetti, animali. */
    update(match: Match) {
      wind.value = match.time; waves.offset.set(match.time * 0.05 % 1, match.time * 0.08 % 1);
      camera.updateMatrixWorld();
      camera.getWorldDirection(look);
      if (look.y < -0.05) aim.copy(camera.position).addScaledVector(look, Math.min(110, -camera.position.y / look.y));
      else aim.copy(camera.position).addScaledVector(look.setY(0).normalize(), 60);
      aim.set(Math.round(aim.x / 2) * 2, 0, Math.round(aim.z / 2) * 2);
      if (SPORT === 'ciclismo') aim.y = terrainHeight(aim.x, aim.z);
      sun.target.position.copy(aim);
      sun.position.copy(aim).addScaledVector(SUN, 320);
      fauna.update(match);
      let count = 0;
      for (const e of match.sportSimulation?.effects ?? []) {
        const fx = FX[e.kind], age = match.time - e.t;
        if (age < 0 || age > fx.life) continue;
        const c = color.set(fx.color), r = seeded(Math.floor(e.t * 977) + 1);
        for (let j = 0; j < fx.n && count < MAXP; j++) {
          const a = r() * Math.PI * 2, sp = fx.speed[0] + r() * (fx.speed[1] - fx.speed[0]), up = fx.up[0] + r() * (fx.up[1] - fx.up[0]);
          const sway = e.kind === 'leaves' ? Math.sin(age * 3 + j) * 0.6 : 0;
          const y = e.at.y + up * age - 0.5 * fx.g * age * age;
          pPos.set([e.at.x + Math.cos(a) * (sp * age + sway), y < 0 ? -5 : y, e.at.z + Math.sin(a) * (sp * age + sway)], count * 3);
          const shade = 0.8 + r() * 0.3;
          pCol.set([c.r * shade, c.g * shade, c.b * shade], count * 3);
          count++;
        }
      }
      particles.visible = count > 0;
      pGeo.setDrawRange(0, count);
      pGeo.attributes.position.needsUpdate = pGeo.attributes.color.needsUpdate = true;
    },
  };
}
