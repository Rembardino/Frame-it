/**
 * La tappa di ciclismo: campi a scacchiera (grano, erba medica, terra arata, girasoli), il fiume col ponte,
 * il paese con la chiesa e la gente ai lati, il bosco, il rettilineo d'arrivo con transenne, tribuna e striscione.
 * Le forme vengono da sim/sports/cyclingRoute.ts; cielo, luce, animali ed effetti da render/outdoor.ts.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BARRIERS, BENDS, CYCLING_ROUTE, FARMS, FINISH_S, HOUSES, LENGTH, LINE, LINE_S, RIVER_BANK, ROAD, ROAD_EDGE, ROAD_HALF, SUMMIT_S, VILLAGE, roadAt, roadCurve, roadDir, terrainHeight,
} from '../sim/sports/cyclingRoute';
import { poly, strip } from '../sim/sports/shapes';
import type { SeatRow } from './stage';
import { canvasTexture, createOutdoor, layer as flatLayer, grained, surfaceMaterial as mat, textCanvas, turf } from './outdoor';
import stoneURL from '../assets/world/july-stone.webp?url';
import { banks, scenery } from './cyclingScenery';
import { distanceToRoad } from '../sim/sports/cyclingMeadows';
import { channel, countryside } from './cyclingFields';
import { liftTerrain } from './terrain';
import { propGeometry, propMaterial, withProps, type PropPack } from './props';
import { t } from '../i18n';

/** Un parallelepipedo orientato lungo la strada (dir = angolo) con i suoi colori per vertice. */
function block(w: number, h: number, d: number, x: number, y: number, z: number, angle: number, color: number) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed().rotateY(-angle).translate(x, y, z);
  const c = new THREE.Color(color), values = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < values.length; i += 3) { values[i] = c.r; values[i + 1] = c.g; values[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(values, 3));
  return g;
}
const painted = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
/** Una geometria qualsiasi (cilindro, cono) colorata per vertice, pronta da unire ai parallelepipedi. */
function tinted(geometry: THREE.BufferGeometry, color: number) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const c = new THREE.Color(color), values = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < values.length; i += 3) { values[i] = c.r; values[i + 1] = c.g; values[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(values, 3));
  return g;
}
const SHUTTERS = [0x3f6b4f, 0x6b3f2f, 0x2f4f6b, 0x7a2f2f, 0x4f5a3a];
const AWNINGS = [0xc8452f, 0x2f6fb0, 0xd9a53a, 0x3f8a5a];
/**
 * Case, chiesa, piazza, lampioni e auto di country.py uniti per isolato.
 * Una casa = piano terra + piani + tetto impilati, allargati alla sua pianta, coi muri, il tetto e le persiane tinti.
 */
function townModels(props: PropPack, church: THREE.Vector3 | null, churchAngle: number) {
  const alpine = CYCLING_ROUTE.style === 'alpine', coastal = CYCLING_ROUTE.style === 'coastal';
  const cells = new Map<number, THREE.BufferGeometry[]>(), tone = (hex: number) => new THREE.Color(hex);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const put = (name: string, x: number, y: number, z: number, angle: number, tints: Record<string, THREE.Color> = {}, scale = one, local?: THREE.Matrix4) => {
    const key = Math.floor(x / 32) * 100 + Math.floor(z / 32);
    if (!cells.has(key)) cells.set(key, []);
    const built = cells.get(key)!;
    m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, -angle), scale);
    if (local) m.multiply(local);
    for (const [group, geometry] of Object.entries(props[name])) built.push(propGeometry(geometry, m, tints[group]));
  };
  const home = (x: number, z: number, a: number, w: number, d: number, floors: number, style: string, wall: number, roof: number, pick: number) => {
    const y = terrainHeight(x, z), scale = new THREE.Vector3(w / 9.5, 1, d / 8);
    const tints = { wall: tone(wall), roof: tone(roof), shutter: tone(SHUTTERS[pick % SHUTTERS.length]), awning: tone(AWNINGS[pick % AWNINGS.length]) };
    put(`${style}_ground`, x, y, z, a, tints, scale);
    for (let k = 0; k < floors; k++) put(style === 'village' && (pick + k) % 3 === 0 ? 'village_upper_b' : `${style}_upper`, x, y + 2.5 + 2.8 * k, z, a, tints, scale);
    put(`${style}_roof`, x, y + 2.5 + 2.8 * floors, z, a, tints, scale);
    // Una bottega ogni tanto: tenda a righe sopra la porta, sui due fronti.
    if (style !== 'alpine' && pick % 4 === 0) for (const turn of [0, Math.PI]) put('awning', x, y, z, a, tints, scale, new THREE.Matrix4().makeRotationY(turn).multiply(new THREE.Matrix4().makeTranslation(0, 0, 4)));
  };
  const style = alpine ? 'alpine' : coastal ? 'coastal' : 'village';
  const cosA = Math.cos(churchAngle), sinA = Math.sin(churchAngle);
  /** Dal riferimento della chiesa (facciata verso -z, la strada) al mondo. */
  const square = (lx: number, lz: number) => new THREE.Vector3(church!.x + lx * cosA - lz * sinA, 0, church!.z + lx * sinA + lz * cosA);
  HOUSES.forEach(([x, z, a, w, d, floors], i) => {
    if (church) {
      // Davanti alla chiesa la piazza resta aperta verso la strada: niente case sopra la chiesa o sul sagrato.
      const dx = x - church.x, dz = z - church.z, lx = dx * cosA + dz * sinA, lz = -dx * sinA + dz * cosA;
      if (lx > -15 && lx < 16 && lz > -19 && lz < 21) return;
    }
    if (distanceToRoad(x, z).d > 19) return;
    home(x, z, a, w, d, floors, style, CYCLING_ROUTE.walls[Math.floor((x * 7 + z * 3) % 5 + 5) % 5], CYCLING_ROUTE.roof, i);
  });
  const CARS = [0xd92f3a, 0x2f6fde, 0xf2c230, 0xf4f4f0, 0x2b2f36, 0x3f8a5a];
  // Cascine fra i campi: casa, fienile, un'auto nel cortile.
  FARMS.forEach(([x, z, a], i) => {
    home(x, z, a, 12, 8, 1, alpine ? 'alpine' : 'village', alpine ? 0x8d694d : 0xe3d2b0, alpine ? 0x39414a : 0x9c4f37, Math.round(x) + 1);
    const bx = x + Math.cos(a) * 3 - Math.sin(a) * 15, bz = z + Math.sin(a) * 3 + Math.cos(a) * 15;
    put('barn', bx, terrainHeight(bx, bz), bz, a + Math.PI / 2);
    const cx = x + Math.cos(a) * 10 - Math.sin(a) * 6, cz = z + Math.sin(a) * 10 + Math.cos(a) * 6;
    put('car', cx, terrainHeight(cx, cz), cz, a + 0.5 + i, { tint: tone(CARS[i % CARS.length]) });
  });
  if (church) {
    const floor = terrainHeight(church.x, church.z);
    put('church', church.x, floor, church.z, churchAngle, { roof: tone(CYCLING_ROUTE.roof) });
    const fountain = square(-7, -12); put('fountain', fountain.x, floor + 0.14, fountain.z, churchAngle);
    [[6, -9.5, 0xc8452f], [9.8, -13, 0xf4efe2], [5.7, -13.2, 0x2f6fb0]].forEach(([lx, lz, color]) => { const p = square(lx, lz); put('parasol', p.x, floor + 0.14, p.z, churchAngle + lx, { tint: tone(color) }); });
    for (const lx of [-13, 13]) for (const lz of [-7.5, -13.6]) { const p = square(lx, lz); put('lamp', p.x, floor + 0.14, p.z, churchAngle + (lx > 0 ? -Math.PI / 2 : Math.PI / 2)); }
  }
  // Lampioni lungo la via del paese, col braccio verso la strada.
  for (let s = VILLAGE[0] + 12, k = 0; s < VILLAGE[1] - 8; s += 26, k++) {
    const side = k % 2 ? 1 : -1, p = roadAt(s), d = roadDir(s), nx = -d.z * side, nz = d.x * side;
    put('lamp', p.x + nx * (ROAD_HALF + 3.08), p.y + 0.1, p.z + nz * (ROAD_HALF + 3.08), Math.atan2(nx, -nz));
  }
  // Ammiraglie parcheggiate dopo il traguardo, con le bici sul tetto.
  const fd = roadDir(FINISH_S), fn = new THREE.Vector3(-fd.z, 0, fd.x);
  for (let k = 0; k < 5; k++) {
    const s = FINISH_S + 14 + k * 8.5;
    if (s > LENGTH - 5) break;
    const p = roadAt(s).addScaledVector(fn, ROAD_HALF + 4.2), a = Math.atan2(fd.z, fd.x) + 0.12;
    put('car', p.x, terrainHeight(p.x, p.z), p.z, a, { tint: tone(CARS[k % CARS.length]) });
    put('roof_rack', p.x, terrainHeight(p.x, p.z), p.z, a);
  }
  const facade = propMaterial('paint').clone();
  facade.transparent = true;
  facade.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      diffuseColor.a *= 1. - smoothstep(63., 85., length(vViewPosition));
      #include <opaque_fragment>
    `);
  };
  return [...cells.values()].map(built => {
    const mesh = new THREE.Mesh(mergeGeometries(built)!, facade);
    built.forEach(g => g.dispose());
    mesh.geometry.computeBoundingSphere();
    mesh.name = 'cycling-town-models'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    return mesh;
  });
}

export function cyclingWorld(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  const alpine = CYCLING_ROUTE.style === 'alpine', coastal = CYCLING_ROUTE.style === 'coastal';
  const world = createOutdoor(renderer, scene, camera, alpine ? '#7f9668' : coastal ? '#8aa85e' : '#6b9a45', alpine);
  scene.fog = new THREE.Fog(0x8fb8d1, 295, 2080);
  world.sun.color.setHex(0xffdfae); world.sun.shadow.intensity = .84;
  for (const o of scene.children) if (o.renderOrder === -100) o.position.y = -10;
  const stone = new THREE.TextureLoader().load(stoneURL);
  stone.colorSpace = THREE.SRGBColorSpace;
  const fields = countryside(scene, renderer, stone);
  const cheer = scenery(scene, renderer, stone);
  let cells: THREE.Mesh[] = [];
  camera.near = .3;
  const layer: typeof flatLayer = (polys, material, tile, order, y = 0) => {
    const mesh = flatLayer(polys, material, tile, order, y);
    // I due lati di strip hanno gli stessi campioni, in ordine inverso.
    if (order >= 4.5 && order < 8) {
      mesh.geometry.dispose();
      const position: number[] = [], uv: number[] = [], ids: number[] = [];
      for (const { pts } of polys) {
        const n = (pts.length - 14) / 2, base = position.length / 3;
        for (const [x, z] of pts) {
          position.push(x, terrainHeight(x, z) + .16 + order * .006 + (order >= 7 ? .04 : 0), z);
          uv.push(x / tile, z / tile);
        }
        const tri = (i: number, j: number, k: number) => ids.push(base+i, base+j, base+k);
        for (let i = 0; i < n-1; i++) {
          const j = pts.length - 8 - i;
          tri(i, i+1, j); tri(j, i+1, j-1);
        }
        for (let i = 1; i <= 7; i++) {
          tri(n-1, n-1+i, n+i);
          tri(0, pts.length-8+i-1, pts.length-8+i);
        }
      }
      const g = mesh.geometry = new THREE.BufferGeometry();
      g.setIndex(ids); g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
    } else if (order === 3 || order === 4) {
      mesh.geometry.translate(0, order === 4 ? -3.4 : -3.53, 0);
    } else mesh.geometry = liftTerrain(mesh.geometry, terrainHeight, .248);
    material.depthTest = material.depthWrite = true;
    mesh.matrixAutoUpdate = false;
    // The gravel apron must not occlude the asphalt when their terrain tessellations differ.
    if (order === 5 || order === 4.5) material.depthWrite = false;
    if (order >= 7) { material.depthWrite = false; material.polygonOffset = true; material.polygonOffsetFactor = -1; material.polygonOffsetUnits = -2; }
    if (order === 4) {
      material.normalScale.set(.08, .065);
      const uv = mesh.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.77 + .16 * Math.sin(uv.getY(i)), uv.getY(i) * 1.49);
    }
    if (order === 4) { mesh.name = 'cycling-river'; mesh.receiveShadow = false; }
    if (order === 3) mesh.name = 'cycling-riverbank';
    mesh.userData.ground = order < 7; // le zampe degli animali poggiano qui (render/animalGround.ts), non sulle strisce dipinte
    return mesh;
  };
  banks(scene, world.water, renderer, stone);
  const asphalt = turf(renderer, '#55585c', null, 0, 0.05, 24);
  // Selciato del paese: pietre sfalsate attorno alla via, fino alle soglie delle case.
  const cobbles = canvasTexture(textCanvas(256, 256, (g) => {
    g.fillStyle = '#8f8778'; g.fillRect(0, 0, 256, 256);
    let seed = 19; const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let row = 0; row < 16; row++) for (let col = 0; col < 8; col++) {
      const l = 168 + Math.floor(random() * 44), x = (col * 32 + (row % 2) * 16) % 256;
      g.fillStyle = `rgb(${l},${l - 8},${l - 24})`;
      g.fillRect(x + 1, row * 16 + 1, 30, 14);
      if (x + 31 > 256) g.fillRect(x - 255, row * 16 + 1, 30, 14);
    }
  }), renderer);
  scene.add(
    layer([strip(LINE, LINE_S, VILLAGE[0] - 8, VILLAGE[1] + 8, () => ROAD_HALF + 8.5)], mat(cobbles), 3.2, 4.5),
    layer([RIVER_BANK], grained(mat(world.rough, 0xc3b091), 'meadow', renderer), 9, 3),
    layer([channel], world.water(0x267d80), 10, 4),
    layer([ROAD_EDGE], grained(mat(turf(renderer, '#9c9384', null, 0, 0.08, 25)), 'asphalt', renderer), 4, 5),
    layer([ROAD], grained(mat(asphalt, 0xffffff, 0.82), 'asphalt', renderer), 6, 6),
  );
  // Linea di mezzeria tratteggiata, linee continue ai bordi e linea d'arrivo.
  const dashes = [];
  for (let s = 4; s < LENGTH - 4; s += 9) dashes.push(strip(LINE, LINE_S, s, s + 4, () => 0.07));
  for (const side of [-1, 1]) {
    const edge = LINE.map((p, k) => { const d = roadDir(LINE_S[k]); return p.clone().add(new THREE.Vector3(-d.z * side * (ROAD_HALF - 0.3), 0, d.x * side * (ROAD_HALF - 0.3))); });
    dashes.push(strip(edge, LINE_S, 0, LENGTH, () => 0.07));
  }
  scene.add(layer(dashes, mat(turf(renderer, '#f4f4f0', null, 0, 0.02, 26)), 2, 7));
  // Linea d'arrivo: un rettangolo di traverso alla strada (una striscia avrebbe le estremità tonde larghe quanto la strada).
  const fl = roadAt(FINISH_S), fdir = roadDir(FINISH_S), corner = (a: number, b: number): [number, number] => [fl.x + fdir.x * a - fdir.z * b, fl.z + fdir.z * a + fdir.x * b];
  scene.add(layer([poly([corner(-0.35, -ROAD_HALF), corner(0.35, -ROAD_HALF), corner(0.35, ROAD_HALF), corner(-0.35, ROAD_HALF)])], mat(turf(renderer, '#ffffff', null, 0, 0.02, 27)), 2, 8));

  // ---------------------------------------------------------------- ponte, case, chiesa
  const parts: THREE.BufferGeometry[] = [];
  // Silo delle cascine (case e fienili sono nei modelli, più sotto).
  for (const [x, z, a] of FARMS) {
    const sx = x - Math.cos(a) * 11, sz = z - Math.sin(a) * 11, sy = terrainHeight(sx, sz);
    parts.push(tinted(new THREE.CylinderGeometry(2.1, 2.1, 9, 12).translate(sx, sy + 4.5, sz), 0xc9ced2), tinted(new THREE.ConeGeometry(2.3, 1.6, 12).translate(sx, sy + 9.8, sz), 0x8e979d));
  }
  // Lungo la strada: paracarri bianchi, guardrail all'esterno delle curve strette, muretti di pietra all'ingresso del paese.
  const beside = (s: number, side: number, off: number) => { const p = roadAt(s), d = roadDir(s); return { p: p.add(new THREE.Vector3(-d.z * side * off, 0, d.x * side * off)), a: Math.atan2(d.z, d.x) }; };
  for (let s = 20; s < BARRIERS[0] - 10; s += 30) {
    if (s > VILLAGE[0] - 100 && s < VILLAGE[1] + 90) continue;
    for (const side of [-1, 1]) {
      const { p, a } = beside(s, side, ROAD_HALF + 1.75);
      parts.push(block(0.14, 0.8, 0.14, p.x, p.y + 0.4, p.z, a, 0xf1f1ec), block(0.15, 0.16, 0.15, p.x, p.y + 0.7, p.z, a, 0xd63a2f));
    }
  }
  for (const bend of BENDS) {
    const outer = -Math.sign(roadCurve(bend)) || 1;
    for (let s = bend - 26; s < bend + 26; s += 2.4) {
      const { p, a } = beside(s, outer, ROAD_HALF + 1.85);
      parts.push(block(2.5, 0.3, 0.07, p.x, p.y + 0.62, p.z, a, 0xb8bec4));
      if (Math.round((s - bend) / 2.4) % 2 === 0) parts.push(block(0.1, 0.75, 0.1, p.x, p.y + 0.37, p.z, a, 0x8e969d));
    }
  }
  for (const [from, to] of [[VILLAGE[0] - 95, VILLAGE[0] - 4], [VILLAGE[1] + 4, VILLAGE[1] + 85]]) for (let s = from; s < to; s += 2.5) for (const side of [-1, 1]) {
    const { p, a } = beside(s, side, ROAD_HALF + 1.9);
    parts.push(block(2.56, 0.85, 0.45, p.x, p.y + 0.3, p.z, a, Math.round(s / 2.5) % 3 ? 0x9a917f : 0x8a8272));
  }
  const mid = roadAt((VILLAGE[0] + VILLAGE[1]) / 2), md = roadDir((VILLAGE[0] + VILLAGE[1]) / 2), ma = Math.atan2(md.z, md.x);
  const church = mid.clone().add(new THREE.Vector3(-md.z * 22, 0, md.x * 22));
  const churchFloor = terrainHeight(church.x, church.z);
  if (coastal) {
    const lighthouse = new THREE.Group(); lighthouse.name = 'cycling-lighthouse';
    for (let i = 0; i < 5; i++) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(1.5 - i * 0.12, 1.62 - i * 0.12, 3.2, 10), new THREE.MeshLambertMaterial({ color: i % 2 ? 0xd34f3e : 0xf1f1e6 }));
      band.position.y = 1.6 + i * 3.2; lighthouse.add(band);
    }
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.1, 2, 10), new THREE.MeshLambertMaterial({ color: 0x244553 })); cap.position.y = 17; lighthouse.add(cap);
    lighthouse.position.set(church.x, churchFloor, church.z); scene.add(lighthouse);
  } else {
    // Sagrato lastricato davanti alla chiesa, aperto verso la strada (chiesa, fontana e tavolini sono nei modelli).
    parts.push(block(24, 0.3, 8, 0, 0, 0, 0, 0xcfc6b2).translate(0, 0, -10.5).rotateY(-ma).translate(church.x, churchFloor, church.z));
  }
  withProps('country', props => {
    cells = townModels(props, coastal ? null : church, ma);
    scene.add(...cells);
  });
  // Transenne del rettilineo d'arrivo.
  for (let s = FINISH_S - 28; s < BARRIERS[1] - 2; s += 2.5) {
    const p = roadAt(s), d = roadDir(s), a = Math.atan2(d.z, d.x);
    for (const side of [-1, 1]) parts.push(block(2.4, 1.1, 0.08, p.x - d.z * side * (ROAD_HALF + 1.38), p.y + 0.55, p.z + d.x * side * (ROAD_HALF + 1.38), a, s % 5 < 2.5 ? 0xf4f4f0 : 0x2f6fde));
  }
  const town = new THREE.Mesh(mergeGeometries(parts)!, painted);
  town.name = `cycling-town-${CYCLING_ROUTE.style}`; town.userData.town = CYCLING_ROUTE.town;
  town.receiveShadow = true; town.matrixAutoUpdate = false;
  scene.add(town);
  const entry = roadAt(VILLAGE[0] - 15), entryDir = roadDir(VILLAGE[0] - 15);
  entry.x -= entryDir.z * (ROAD_HALF + 4.1); entry.z += entryDir.x * (ROAD_HALF + 4.1); entry.y = terrainHeight(entry.x, entry.z);
  const nameTexture = canvasTexture(textCanvas(512, 128, g => { g.fillStyle = '#eff0df'; g.fillRect(0, 0, 512, 128); g.strokeStyle = '#384e46'; g.lineWidth = 12; g.strokeRect(8, 8, 496, 112); g.fillStyle = '#233a35'; g.font = 'bold 58px Arial'; g.fillText(CYCLING_ROUTE.town, 256, 68, 470); }), renderer, false);
  const townSign = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.2, 4.8), new THREE.MeshLambertMaterial({ map: nameTexture }));
  townSign.name = 'cycling-town-sign'; townSign.position.copy(entry).add(new THREE.Vector3(0, 2.1, 0)); townSign.rotation.y = -Math.atan2(entryDir.z, entryDir.x); scene.add(townSign);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.7, 0.13), new THREE.MeshLambertMaterial({ color: 0x45514a }));
    post.position.copy(entry).add(new THREE.Vector3(-entryDir.z * side * 1.7, 0.85, entryDir.x * side * 1.7)); scene.add(post);
  }

  // ---------------------------------------------------------------- pubblico: ai lati nel paese e all'arrivo, tribuna
  const rows: SeatRow[] = [], benches: THREE.BufferGeometry[] = [];
  const crowdAlong = (s0: number, s1: number, off: number) => {
    for (let s = s0; s < s1; s += 12) for (const side of [-1, 1]) {
      const p = roadAt(s + 6), d = roadDir(s + 6), n = new THREE.Vector3(-d.z * side, 0, d.x * side), at = p.clone().addScaledVector(n, off);
      // In piedi dietro una transenna bassa, appena più indietro del bordo.
      const back = at.clone().addScaledVector(n, 0.6);
      if (side > 0 && s >= FINISH_S - 132 && Math.round((s - s0)/12) % 3 === 0) rows.push({ from: back.clone().addScaledVector(d, -1), to: back.clone().addScaledVector(d, 1), facing: -Math.atan2(-n.z, -n.x), team: -1, standing: true });
      if (s < BARRIERS[0]) for (let k = 1; k < 12; k += 2) {
        const { p: post, a } = beside(s + k, side, off + .28);
        benches.push(block(2, .92, .12, post.x, post.y + .43, post.z, a, 0x8a7a64));
      }
    }
  };
  crowdAlong(VILLAGE[0] + 20, VILLAGE[1] - 20, ROAD_HALF + 1.6);
  crowdAlong(BARRIERS[0] + 10, FINISH_S - 30, ROAD_HALF + 1.6);
  // Gran premio della montagna: ala di folla negli ultimi metri di salita.
  if (SUMMIT_S > 0) crowdAlong(SUMMIT_S - 96, SUMMIT_S + 12, ROAD_HALF + 1.6);
  const fp = roadAt(FINISH_S), fd = roadDir(FINISH_S), fa = Math.atan2(fd.z, fd.x), fn = new THREE.Vector3(fd.z, 0, -fd.x);
  const stand: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const top = 0.6 + i * 0.5, c = fp.clone().addScaledVector(fn, ROAD_HALF + 3 + i * 0.9);
    stand.push(block(40, top, 0.9, c.x, c.y + top / 2, c.z, fa, 0xdfe3e6));
  }
  scene.add(new THREE.Mesh(mergeGeometries([...benches, ...stand])!, painted));

  // ---------------------------------------------------------------- striscione d'arrivo e flamme rouge
  const banner = (s: number, text: string, bg: string, fg: string) => {
    const p = roadAt(s), d = roadDir(s), n = new THREE.Vector3(-d.z, 0, d.x), a = Math.atan2(d.z, d.x);
    const tex = canvasTexture(textCanvas(512, 96, (g) => { g.fillStyle = bg; g.fillRect(0, 0, 512, 96); g.fillStyle = fg; g.font = 'bold 60px Arial'; g.fillText(text, 256, 52, 490); }), renderer, false);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.6, ROAD_HALF * 2 + 3), new THREE.MeshStandardMaterial({ map: tex }));
    top.name = 'cycling-banner'; top.position.copy(p).add(new THREE.Vector3(0, 5.6, 0)); top.rotation.y = -a;
    scene.add(top);
    if (s === FINISH_S) return;
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 6.4, 8), new THREE.MeshStandardMaterial({ color: 0x2b2f36 }));
      pole.position.copy(p).addScaledVector(n, side * (ROAD_HALF + 1.6)).y += 3.2;
      scene.add(pole);
    }
  };
  banner(FINISH_S, `${t('ARRIVO')} · FRAME IT`, '#d92f3a', '#ffffff');
  banner(FINISH_S - 1000, t('ULTIMO KM'), '#e0352b', '#ffffff');
  if (SUMMIT_S > 0) banner(SUMMIT_S, 'GPM · FRAME IT', '#2f8f4a', '#ffffff');
  // Festoni di bandierine sopra la via del paese: è giorno di corsa.
  {
    const positions: number[] = [], colors: number[] = [], flag = new THREE.Color(), palette = [0xe23b3b, 0xf2c230, 0x2f6fde, 0x3fa35a, 0xf4f4f0];
    for (let s = VILLAGE[0] + 8; s < VILLAGE[1] - 8; s += 15) {
      const p = roadAt(s), d = roadDir(s), span = ROAD_HALF + 5;
      for (let k = 0; k < 13; k++) {
        const u = (k + 0.5) / 13 * 2 - 1, y = p.y + 6.2 - (1 - u * u) * 0.9, cx = p.x - d.z * u * span, cz = p.z + d.x * u * span, half = span / 13 * 0.8;
        positions.push(cx + d.z * half, y, cz - d.x * half, cx - d.z * half, y, cz + d.x * half, cx, y - 0.75, cz);
        flag.setHex(palette[(k + Math.round(s / 15)) % palette.length]);
        for (let v = 0; v < 3; v++) colors.push(flag.r, flag.g, flag.b);
      }
    }
    const bunting = new THREE.BufferGeometry();
    bunting.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); bunting.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const flags = new THREE.Mesh(bunting, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    flags.name = 'cycling-bunting'; scene.add(flags);
  }

  for (const obj of scene.children) if (obj instanceof THREE.Mesh && obj.renderOrder >= -100 && obj.name !== 'cycling-chalk') {
    obj.updateMatrix(); obj.matrixAutoUpdate = false;
  }
  return { seatRows: rows, update(match: Parameters<typeof world.update>[0]) {
    world.update(match); fields(camera); cheer(match.ball.pos);
    for (const mesh of cells) {
      const d = mesh.geometry.boundingSphere!.distanceToPoint(camera.position);
      mesh.visible = d < 86;
      mesh.castShadow = d < 8;
    }
  } };
}
