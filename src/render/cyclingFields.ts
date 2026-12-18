import * as THREE from 'three';
import { BARRIERS, BENDS, BRIDGE_S, roadCurve, CYCLING_ROUTE, FARMS, HOUSES, LENGTH, LINE, RIVER, RIVER_BANK, VILLAGE, roadAt, roadDir, terrainHeight } from '../sim/sports/cyclingRoute';
import { alpine, coast, distanceToRoad, landmark, meadows, onGrass, shore, special } from '../sim/sports/cyclingMeadows';
import { inside, poly, seeded, type V2 } from '../sim/sports/shapes';
import { canvasTexture, grained, surfaceMaterial, textCanvas } from './outdoor';
import { wind } from './foliage';
import floraURL from '../assets/world/july-flora.webp?url';
import julyURL from '../assets/world/july.webp?url';

const smooth = THREE.MathUtils.smoothstep;
export const lakeY = terrainHeight(-505, 211) - 6;
const lakeRadius = (x: number, z: number) => Math.hypot((x + 505) / 57, (z - 211) / 39);
export const hill = (x: number, z: number) => Math.hypot(x - landmark[0], z - landmark[1]);
const top = coast ? 37 : alpine ? terrainHeight(landmark[0], landmark[1]) : 60;
export const river = RIVER.pts.slice(0, (RIVER.pts.length - 14) / 2).map(([x, z], i) => {
  const [u, v] = RIVER.pts[RIVER.pts.length - 8 - i];
  // Solo il pelo libero varia entro il greto esistente. Presso il ponte resta la sezione originale.
  const taper = smooth(Math.abs(z - roadAt(BRIDGE_S).z), 24, 78);
  const shift = taper * Math.sin(z * .047) * 1.24;
  const delta = taper * (2.54 * Math.sin(z * .063 + 1.2) - 1.45 + .62 * Math.cos(z * .22));
  return { x: (x + u) / 2 + shift, z: (z + v) / 2, width: Math.hypot(x - u, z - v) / 2 + delta, shift, delta };
});
export const channel = poly(RIVER.pts.map(([x,z],i): V2 => {
  const section = river[Math.min(i, RIVER.pts.length - 8 - i)];
  if (!section) return [x,z];
  return [x + section.shift + Math.sign(x - section.x) * section.delta, z];
}));
export const island = river.reduce((a,b) => {
  const target = roadAt(BRIDGE_S).z + 92;
  return Math.abs(a.z - target) < Math.abs(b.z - target) ? a : b;
});

// Le creste restano fuori dai tornanti.
function massif(x: number, z: number) {
  const edge = Math.max(smooth(Math.abs(z), 435, 738), smooth(-x, 905, 1100));
  const spur = 1 - smooth(Math.hypot((x + 368) / 138, (z - 275) / 159), .04, 1);
  const a = .5 + .5 * Math.sin(x / 39 + z / 48), b = Math.cos(z / 18 - x / 21);
  const crest = .53 + .34 * a + .17 * b + .16 * Math.sin(x * .33 - z * .15);
  return (edge * 240 + spur * 193) * crest;
}
export function elevation(x: number, z: number) {
  let y = terrainHeight(x, z);
  const outer = smooth(Math.max(Math.abs(x) - 870, Math.abs(z) - 465), 0, 237);
  const ridge = 0.51 + 0.19 * Math.cos(x * .018 + z * .009) + .21 * Math.sin(z * .023 - x * .014) + .08 * Math.cos(x * .052 + z * .029);
  y += outer * (alpine ? 179 : 92) * ridge;
  if (coast) y = THREE.MathUtils.lerp(-2, y + 1.8 * (1 - smooth(z, -348, -319)), smooth(z - shore(x), -6, 9));
  if (alpine) {
    y += massif(x, z);
    y = THREE.MathUtils.lerp(lakeY - 5, y, smooth(lakeRadius(x, z), .75, 1.37));
  } else y = THREE.MathUtils.lerp(top, y, smooth(hill(x, z), 38, coast ? 82 : 123));
  if (Math.abs(x - 145) < 125 && z >= -565 && z <= 605) {
    const r = river[Math.round(THREE.MathUtils.clamp((z + 560) / 1160, 0, 1) * (river.length - 1))];
    y = THREE.MathUtils.lerp(-5, y, smooth(Math.abs(x - r.x) - r.width, -4, 10));
  }
  return y;
}

export function verge(s: number, off: number): V2 {
  const p = roadAt(s), d = roadDir(s);
  return [p.x - off * d.z, p.z + off * d.x];
}

// Girasoli e mais su piani incrociati. Gli altri filari si inclinano verso l'obiettivo in quota.
// Un solo atlante, nessun orientamento CPU verso la camera.
class Cards {
  pos: number[] = [];
  uv: number[] = [];
  tone: number[] = [];
  centre: number[] = [];
  index: number[] = [];
  add(x: number, y: number, z: number, kind: number, h: number, w: number, angle: number, light: number, single = false) {
    for (let k = 0; k < (!single && (kind === 0 || kind === 3) ? 2 : 1); k++) {
      const a = angle + k * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), i = this.pos.length / 3;
      for (let t = 0; t <= 1; t++) for (let u = 0; u <= 1; u++) {
        const d = (u - .5) * w, lean = (t - .35) * w * .22;
        this.centre.push(x, y, z, d);
        this.pos.push(x + c * d - s * lean, y + (t - .082) * h, z + s * d + c * lean);
        this.uv.push((kind % 4 + .033 + u * .934) / 4, 1 - (Math.floor(kind % 16 / 4) + .965 - t * .924) / 4);
        const v = light * (t ? 1.1 : .55);
        this.tone.push(v, kind, h, t + (!single && (kind === 0 || kind === 3) ? 2 : 0));
      }
      this.index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    }
  }
  mesh(material: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('centre', new THREE.Float32BufferAttribute(this.centre, 4));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.tone, 4));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.matrixAutoUpdate = false;
    return mesh;
  }
}

function leafMaterial(map: THREE.Texture, flora: THREE.Texture, range: 'tree' | 'near' | 'far') {
  const mat = new THREE.MeshBasicMaterial({ map, alphaTest: .51, side: THREE.DoubleSide });
  mat.transparent = range !== 'tree';
  mat.forceSinglePass = true;
  mat.customProgramCacheKey = () => 'july-' + range;
  mat.onBeforeCompile = shader => {
    shader.uniforms.flora = { value: flora };
    shader.uniforms.windTime = wind;
    shader.vertexShader = 'uniform float windTime; attribute vec4 centre; attribute vec4 tint; varying vec3 vLeaf; varying float coverage;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      vec3 transformed = position;
      vLeaf = vec3(tint.xy,0.);
      if (tint.w < 1.5) {
        vec3 eye = normalize(cameraPosition - centre.xyz);
        vec3 across = normalize(vec3(eye.z, 0., -eye.x) + vec3(.0001,0.,0.));
        vec3 vertical = normalize(mix(vec3(0.,1.,0.), cross(eye, across), smoothstep(.07, .71, eye.y)));
        transformed = centre.xyz + centre.w * across + (position.y - centre.y) * vertical;
        float crown = tint.y >= 8. && (tint.y < 16. || tint.y >= 20.) ?
          smoothstep(.70, .875, viewMatrix[1][2]) : 0.;
        vLeaf.z = crown;
        if (crown > 0.) {
          // Chioma centrata sul tronco, ruotata sul terreno anche allo zenit.
          float radius = abs(centre.w) * (tint.y == 8. || tint.y == 14. ? .58 : .96);
          vec3 dx = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 dy = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 top = centre.xyz + vec3(0., tint.z*.68, 0.) +
            radius * (sign(centre.w) * dx + (2.*tint.w-1.) * dy);
          transformed = mix(transformed, top, crown);
        }
      }
      float gust = sin(windTime * 1.6 + position.x * .31 + position.z * .16);
      transformed.x += mod(tint.w, 2.) * gust * .052;
      float metres = distance(cameraPosition, centre.xyz);
      coverage = ${range === 'near' ? '1. - smoothstep(53., 85., metres)' : range === 'far' ? 'smoothstep(48., 79., metres) * (1. - smoothstep(250., 294., metres))' : '1.'};
    `);
    shader.fragmentShader = 'uniform sampler2D flora; varying vec3 vLeaf; varying float coverage;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
      vec2 localUV = fract(vMapUv * 4.);
      if (vLeaf.y >= 16.) {
        float v = vLeaf.y >= 20. ? .389 + localUV.y * .344 : .753 + localUV.y * .245;
        diffuseColor *= texture2D(flora, vec2(vMapUv.x, v), -.55);
      } else diffuseColor *= texture2D(map, vMapUv);
      if (vLeaf.z > 0.) {
        float col = vLeaf.y == 10. || vLeaf.y == 11. ? 1. :
          vLeaf.y == 12. || vLeaf.y == 13. ? 3. : 2.*mod(vLeaf.y,2.);
        vec2 st = vec2((col + localUV.x)*.25, .026 + localUV.y*.36);
        diffuseColor = mix(diffuseColor, texture2D(flora, st), vLeaf.z);
      }
      diffuseColor.rgb *= vLeaf.x;
    `);
    if (range !== 'tree') shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', `
      if (coverage < .005) discard;
      diffuseColor.a = min(1., diffuseColor.a * 1.28);
      #include <alphatest_fragment>
      diffuseColor.a = coverage;
    `);
  };
  return mat;
}

export function countryside(scene: THREE.Scene, renderer: THREE.WebGLRenderer, stone: THREE.Texture) {
  const random = seeded(CYCLING_ROUTE.seed + 532);
  const flora = new THREE.TextureLoader().load(floraURL);
  flora.colorSpace = THREE.SRGBColorSpace;
  const atlas = new THREE.TextureLoader().load(julyURL);
  atlas.colorSpace = THREE.SRGBColorSpace;
  // Sei lotti statici: il frustum può scartare intere macchie senza aggiornare gli alberi.
  const groves = Array.from({length: 6}, () => new Cards());
  const woodland = (x: number, z: number) => groves[(x < -350 ? 0 : x < 350 ? 1 : 2) + (z < 0 ? 0 : 3)];
  const avenueTrees = new Cards(), plots = new Map<number, Cards>(), distant = new Map<number, Cards>();
  const sample = seeded(CYCLING_ROUTE.seed + 11);
  const plot = (x: number, z: number) => {
    const cell = Math.floor(x / 56) * 100 + Math.floor(z / 56);
    if (!plots.has(cell)) plots.set(cell, new Cards());
    return plots.get(cell)!;
  };
  const plant = (x: number, z: number, kind: number, h: number, width: number, a: number) => {
    const y = elevation(x, z);
    if (kind < 5 && sample() < (kind === 4 ? .23 : .31)) {
      const farCell = Math.floor(x / 144) * 100 + Math.floor(z / 144);
      if (!distant.has(farCell)) distant.set(farCell, new Cards());
      distant.get(farCell)!.add(x, y, z, kind, h * 1.08, Math.min(width * 2.1, 2 * (distanceToRoad(x,z,10).d - 4.76)), a, .79 + sample() * .28, true);
    }
    plot(x,z).add(x, y, z, kind, h, width, a, .79 + .36 * (kind >= 16 ? sample() : random()));
  };
  const mask = textCanvas(3072, 2048, g => {
    g.scale(3072 / 2200, 2048 / 1500); g.translate(1100, 750);
    const grass = alpine ? '#627e47' : coast ? '#899b49' : '#658849';
    g.fillStyle = grass; g.fillRect(-1100, -750, 2200, 1500);
    const path = (pts: V2[]) => { g.beginPath(); for (const [x, z] of pts) g.lineTo(x, z); };
    const stroke = (pts: V2[], colour: string, w: number) => {
      path(pts); g.lineWidth = w; g.strokeStyle = colour; g.stroke();
    };
    const patch = (pts: V2[], colour: string) => { path(pts); g.closePath(); g.fillStyle = colour; g.fill(); };
    const palette = ['#daab3e', '#e3b958', '#8963a2', '#7a982d', '#668839', '#a8ac54', '#af7346', '#a4b758'];
    const edges: V2[] = [];
    // Appezzamenti in coordinate deformate. I solchi seguono lo stesso profilo.
    const warp = (x: number, z: number): V2 => [x + 32 * Math.sin(z / 79 + x / 230) + z * .29, z + 29 * Math.sin(x / 110 + z / 160) - x * .19];
    for (let v = -1130; v < 1100;) {
      const h = 47 + random() * 111;
      for (let u = -1500; u < 1500;) {
        const w = 55 + random() * 157, kind = Math.floor(random() * 8);
        const row = (o: number) => Array.from({ length: 10 }, (_, i) => warp(u + 3 + (w - 6) * i / 9, v + o));
        const first = row(3), last = row(h - 3);
        if (random() < .79) {
          patch([...first, ...last.reverse()], palette[kind]);
          for (let j = 5; j < h - 4; j += kind === 4 ? 4 : 2.8) stroke(row(j), kind === 4 ? '#293c23a0' : '#fff1aa3a', kind === 4 ? 1.8 : 1);
          if (random() < .4) stroke(row(0), '#d4af76', 2.5);
          if (random() < .67) edges.push(...first);
        }
        u += w;
      }
      v += h;
    }
    const route = LINE.map(p => [p.x, p.z] as V2);
    g.lineJoin = g.lineCap = 'round';
    stroke(route, grass, 114);
    stroke(river.map(r => [r.x, r.z]), '#729344', 51);
    if (alpine) {
      g.beginPath(); g.ellipse(-575, 190, 166, 93, 0, 0, Math.PI*2);
      g.fillStyle = '#698445'; g.fill();
    }
    for (const [x, z] of FARMS) {
      const { s } = distanceToRoad(x, z, 220);
      stroke([[x, z], [(x + roadAt(s).x) / 2 + 11, (z + roadAt(s).z) / 2], verge(s, 0)], '#ccb384', 3.4);
      stroke([[x, z], [x + 2, z]], '#b6a36e', 32);
    }
    if (coast) stroke(Array.from({ length: 221 }, (_, i) => [i * 10 - 1100, shore(i * 10 - 1100) + 7]), '#f5d490', 24);
    const town = (s: number) => s > VILLAGE[0] - 25 && s < VILLAGE[1] + 25;
    const farm = (x: number, z: number) => FARMS.some(([u, v]) => Math.abs(x - u) < 21 && Math.abs(z - v) < 21);
    // Filari a distanza costante dal ciglio. Si interrompono anche nelle curve di ritorno.
    for (const side of [-1, 1]) for (let start = 6, k = 0; start < LENGTH - 10; k++) {
      const end = Math.min(LENGTH, start + (k === 0 ? 172 : 52 + random() * 87));
      const kind = k === 0 || Math.abs(start - BRIDGE_S) < 195 ? side > 0 ? 0 : 2 : [1, 4, 2, 3, 0, 1, 4][(k + side + 1) % 7];
      const width = 17 + 27 * random(), base = start >= BARRIERS[0] - 90 ? 28 : 6.8 + random() * 2.5;
      for (let s = start; s < end; s += 1.27) {
        if (s > 187 && (s - 187) % 89 < 37 && side === ((Math.floor((s - 187) / 89) % 2) ? 1 : -1)) continue;
        if (alpine && s > 460 && s < 802) continue;
        if (town(s) || Math.abs(s - BRIDGE_S) < 43) continue;
        const lo = Math.max(6.85, base + 1.15 * Math.sin(s / 14)), hi = lo + width + 7 * Math.sin(s / 31);
        const d = roadDir(s), p = roadAt(s), a = Math.atan2(d.z, d.x);
        for (let off = lo; off < hi; off += kind === 4 ? 3.1 : 1.52) {
          const x = p.x - d.z * off * side, z = p.z + d.x * off * side;
          if (x > 645 && x < 713 && Math.abs(z - 76) < 24 || onGrass(x, z, 1.5) || special(x, z) || farm(x, z) || inside(RIVER_BANK, x, z)
            || coast && z < shore(x) + 9 || distanceToRoad(x, z, off + 1).d < off - .8) continue;
          g.fillStyle = ['#97932e','#d1ac51','#7c6386','#768b2e','#73873a'][kind]; g.fillRect(x - 1.1, z - 1.1, 2.2, 2.2);
          g.fillStyle = (Math.floor(s * 37 + off * 23) % 4) ? '#43392245' : '#f9e0896b';
          g.fillRect(x - .72, z - .48, 1.35, 1.1);
          const height = [1.85, 1.12, .96, 2.21, 1.52][kind] * (.83 + .23 * random());
          plant(x + (random() - .5) * .59, z + (random() - .5) * .59, kind, height, kind === 2 ? 1.86 : 1.92, kind === 0 ? 1.32 : a + random() * .24);
        }
      }
      start = end + 4 + random() * 10;
    }
    if (!alpine) {
      g.beginPath(); g.arc(landmark[0], landmark[1], coast ? 67 : 115, 0, Math.PI * 2);
      g.fillStyle = '#527435'; g.fill();
      if (coast) {
        g.beginPath(); g.arc(landmark[0], landmark[1], 91, 0, Math.PI * 2);
        g.fillStyle = '#948664'; g.fill();
      }
    }
    for (const m of meadows) {
      const corners = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([u, v]): V2 => [m.x + m.dx*u*m.w - m.dz*v*m.h, m.z + m.dz*u*m.w + m.dx*v*m.h]);
      patch(corners, grass);
    }
    for (const [x, z, a, w, d] of HOUSES) {
      g.save(); g.translate(x, z); g.rotate(a);
      g.fillStyle = '#699444'; g.fillRect(-w/2-2, -d/2-2, w+4, d+4);
      g.fillStyle = '#d6bc96'; g.fillRect(-w/2-2, d/2, w+4, 2.4);
      g.restore();
    }
    const species = alpine ? [10, 10, 11, 10, 11] : coast ? [12, 13, 14, 13, 12] : [8, 20, 9, 21, 9];
    const tree = (x: number, z: number, type: number, h: number, garden = false) => {
      if (coast && x > -648 && x < -481 && z > -345 && z < -211 && type !== 6) return;
      if (x > 692 && x < 867 && Math.abs(z - 150) < 34 || x > 645 && x < 713 && Math.abs(z - 76) < 24) return;
      if (!coast && !alpine && x > 163 && x < 233 && z > -35 && z < 80) return;
      if (alpine && (massif(x,z) > 24 || x > -644 && x < -570 && z > 99 && z < 165)) return;
      const width = h * (type === 6 ? 1.55 : type === 9 || type === 20 || type === 12 || type === 13 ? 1.12 : .84);
      if (x < -665 && z > 120 && distanceToRoad(x, z, 18).d < 17 && type !== 6) return;
      const safe = 5.2 + width * .59;
      if (distanceToRoad(x, z, safe + .5).d < safe || onGrass(x, z, width * .5) || farm(x, z)
        || inside(RIVER, x, z) || coast && z < shore(x) + 10 && hill(x, z) > 61
        || alpine && lakeRadius(x, z) < 1.2 || hill(x, z) < (alpine ? 15 : 41)
        || !garden && HOUSES.some(([u, v]) => Math.abs(x - u) < 8 && Math.abs(z - v) < 8)) return;
      const y = elevation(x, z);
      const near = distanceToRoad(x, z, 32).d < 30;
      (near ? avenueTrees : woodland(x,z)).add(x, y, z, type, h, width, near ? .94 : random() * Math.PI, .6 + random() * .58);
      // Ombra lunga impressa sulla parcella, anche fuori dalla mappa d'ombra del sole.
      const r = type === 8 || type === 14 ? .13 : .34;
      g.beginPath(); g.ellipse(x + h * .61, z - h * .41, h * .62, h * r, -.59, 0, Math.PI * 2);
      g.fillStyle = '#17352366'; g.fill();
    };
    for (const [x, z] of edges) {
      if (distanceToRoad(x, z, 54).d < 52 || Math.abs(z) > 730 || Math.abs(x) > 1090) continue;
      for (let k = 0; k < 4; k++) tree(x + random() * 11, z + random() * 4, 6, 2.4 + random() * 2.8);
    }
    for (let i = 0; i < 412; i++) {
      const x = random() * 2160 - 1080, z = random() * 1420 - 710;
      const n = alpine ? 23 : 17;
      for (let j = 0; j < n; j++) tree(x + (random() - .5) * 64, z + (random() - .5) * 45, species[Math.floor(random() * 5)], 7 + random() * 14);
    }
    for (const m of meadows) if (m.kind === 'peek') {
      for (let j = 0; j < 19; j++) {
        const a = random() * 31 - 16, b = m.side * (18 + random() * 12);
        tree(m.x + a*m.dx - b*m.dz, m.z + a*m.dz + b*m.dx, species[j % 5], 7 + random() * 7);
      }
    }
    // Fasce discontinue, con ciuffi più alti a ridosso di muretti, paracarri e guardrail.
    const edgeSeed = seeded(CYCLING_ROUTE.seed + 596);
    for (const side of [-1, 1]) for (let s = 5; s < LENGTH; s += .39 + edgeSeed() * .82) {
      if (Math.abs(s - BRIDGE_S) < 39 || s > VILLAGE[0] - 8 && s < VILLAGE[1] + 8) continue;
      const wall = s > VILLAGE[0] - 95 && s < VILLAGE[1] + 85;
      const foot = wall || s >= BARRIERS[0] || Math.abs((s + 25) % 30 - 15) < 1.45
        || BENDS.some(b => Math.abs(b - s) < 26 && side * roadCurve(b) < 0);
      if (!foot && edgeSeed() > .79 + .18 * Math.sin(s * .32 + side)) continue;
      const flowers = edgeSeed() < .57;
      const off = foot ? 4.94 + edgeSeed() * .35 : 5.03 + edgeSeed() * 2.12;
      const count = 2 + Math.floor(edgeSeed() * (foot ? 5 : 3));
      for (let j = 0; j < count; j++) {
        const [x,z] = verge(s + edgeSeed() * 1.26, side * (off + edgeSeed() * .68));
        if (onGrass(x,z)) continue;
        const h = .31 + edgeSeed() * (foot ? .55 : .51);
        const kind = flowers && j % 2 ? 17 + Math.floor(edgeSeed() * 3) : 16;
        const width = Math.min(h * (1.42 + edgeSeed() * .73), 2*(distanceToRoad(x,z,8).d - 4.74));
        if (width > .24) {
          plant(x,z,kind,h,width,0);
          g.fillStyle = j % 2 ? '#6d782f71' : '#9a9d3975';
          g.beginPath(); g.ellipse(x,z,width,.68*width,s,0,Math.PI*2); g.fill();
        }
      }
    }
    for (let s = 6; s < LENGTH; s += 1.7) {
      if (town(s) || Math.abs(s - BRIDGE_S) < 40) continue;
      for (const side of [-1, 1]) {
        if (Math.round(s / 1.7) % 6 === 0) {
          const avenue = Math.sin(s / 67) > .26;
          const [u, v] = verge(s, side * (s < BARRIERS[0] ? avenue ? 12 : 22 + random() * 22 : 32 + random() * 6));
          tree(u, v, avenue ? species[0] : species[Math.floor(random() * 5)], 8 + random() * 7);
          for (let j = 0; j < 4; j++) tree(u + random() * 8 - 4, v + random() * 7 - 3, 6, 1.1 + random() * 1.7);
        }
      }
    }
    if (alpine) {
      stroke([[-604,119],[-610,144],[-596,151],[-591,164]], '#ccb589', 3.2);
      for (let i = 0; i < 176; i++) {
        const a = i * 2.4, r = 1.22 + random() * .52;
        tree(-505 + Math.cos(a)*57*r,211 + Math.sin(a)*39*r, i%4 ? 10 : 11, 6+random()*11);
      }
      for (let i = 0; i < 70; i++) tree(-645 + random()*65, 174 + random()*31, i%4 ? 10 : 11, 6+random()*10);
      for (let i = 0; i < 270; i++) {
        const x = -636+random()*78, z = 134 + random()*57;
        if (distanceToRoad(x,z,9).d > 7 && !onGrass(x,z) && hill(x,z)>9) plant(x,z,16 + i%4, .45+random()*.49,1.22,random()*3);
      }
    }
    if (alpine) for (let j = 0; j < 220; j++) {
      const x = -355 + random()*170 - 85, z = 273 + random()*150 - 75;
      if (massif(x,z) < 70) tree(x,z,10,9+random()*11);
    }
    if (coast) {
      for (let j = 0; j < 108; j++) {
        const x = -820 + random() * 698;
        tree(x, shore(x) + 18 + random()*12, j % 3 ? 13 : 12, 4 + random()*8);
      }
    }
    if (!alpine && !coast) for (let i = 0; i < 74; i++) {
      const x = 225 + random() * 144, z = -93 + random() * 63;
      tree(x,z,i % 3 ? 9 : 8, 5 + random() * 8);
    }
    for (const [x, z, a, w] of HOUSES) tree(x + Math.cos(a) * (w / 2 + 1.6), z + Math.sin(a) * (w / 2 + 1.6), coast ? 14 : alpine ? 10 : 8, 7 + random() * 4, true);
    const strand = seeded(441);
    for (const r of river) for (const side of [-1, 1]) {
      if (coast && r.z < -340) continue;
      const lip = r.x + side * (r.width - .58);
      if (Math.sin(r.z*.093 + side*2) > -.43) for (let j = 0; j < 8; j++) {
        const h = .46 + strand() * 1.51;
        plot(lip,r.z).add(lip + side * strand() * 1.68, -3.49, r.z + strand()*4, 7, h, h*1.12, 0, .88);
      }
      for (let j = 0; j < 8; j++) {
        const x = lip + side*(5.2 + strand()*1.22), z = r.z + strand()*7;
        if (distanceToRoad(x,z,9).d > 7) plot(x,z).add(x, -.21, z, 16, .6 + strand()*.51, 1.37, 0, .78);
      }
      if (Math.cos(r.z*.049 + side*1.47) < -.31) continue;
      for (let j = 0; j < 3; j++) {
        const x = lip + side * (6 + strand()*11);
        if (distanceToRoad(x,r.z,25).d > 20) tree(x, r.z + strand()*9, strand() < .18 ? 15 : 6, 2 + strand()*8);
      }
    }
    for (let i = 0; i < 17; i++)
      plot(island.x,island.z).add(island.x + strand()*2-1, -3.12, island.z + strand()*6-3, 7, 1.13, 1.46, 1, .84);
    if (!alpine) for (let j = 0; j < 405; j++) {
      const a = random() * 6.28, r = 44 + random() * (coast ? 25 : 74);
      tree(landmark[0] + r * Math.cos(a), landmark[1] + r * Math.sin(a), species[j % 5], 7 + random() * 10);
    }
  });
  const branches = leafMaterial(atlas, flora, 'tree');
  for (const grove of groves) {
    const forest = grove.mesh(branches);
    forest.name = 'cycling-groves'; scene.add(forest);
  }
  const avenue = avenueTrees.mesh(branches);
  avenue.castShadow = true; avenue.name = 'cycling-avenues'; scene.add(avenue);
  const chunks: {mesh: THREE.Mesh, limit: number}[] = [];
  for (const [grid, range, limit] of [[plots, 'near', 86], [distant, 'far', 295]] as const) {
    const material = leafMaterial(atlas, flora, range);
    for (const batch of grid.values()) {
      const mesh = batch.mesh(material);
      mesh.renderOrder = range === 'far' ? -2 : -1;
      mesh.name = 'cycling-crops-' + range; scene.add(mesh);
      chunks.push({ mesh, limit });
    }
  }
  const ground = new THREE.PlaneGeometry(2200, 1500, 158, 100).rotateX(-Math.PI / 2);
  const p = ground.attributes.position, colours = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), h = elevation(x, z);
    let sag = 0;
    if (distanceToRoad(x, z, 17).d < 16) for (const [dx, dz] of [[7, 0], [0, 7.5], [7, 7.5], [7, -7.5]])
      sag = Math.max(sag, Math.abs((elevation(x + dx, z + dz) + elevation(x - dx, z - dz)) / 2 - h));
    p.setY(i, h - .105 - sag * 1.17);
    const v = .72 + .21 * Math.sin(x / 54 + z / 80) * Math.cos(z / 39) + .09 * Math.sin(z / 13 - x / 22);
    colours.set([v * 1.02, v, v * .87], 3 * i);
  }
  ground.computeVertexNormals();
  ground.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  const mat = grained(surfaceMaterial(canvasTexture(mask, renderer, false)), 'meadow', renderer);
  mat.vertexColors = true;
  // Il colore della maschera distingue prati, arato, stoppie e strade poderali.
  // Distorsione in metri, derivate originali per non sfocare il bordo dei campi.
  const meadow = mat.onBeforeCompile;
  mat.customProgramCacheKey = () => 'july-soil-' + alpine;
  mat.onBeforeCompile = function(shader, renderer) {
    meadow.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec2 m = vDetailXZ;
      float closeUp = 1. - smoothstep(25., 86., 1. / gl_FragCoord.w);
      vec2 noiseUV = texture2D(detailTile, m * .155).rg / max(detailMean.rg, vec2(.02)) - 1.;
      vec2 jitter = clamp(noiseUV, -.65, .65) * (.36 + .64*closeUp);
      vec4 field = textureGrad(map, vMapUv + jitter / vec2(2200., -1500.), dFdx(vMapUv), dFdy(vMapUv));
      float warm = smoothstep(.015,.12,field.r-field.g);
      float dirt = warm * (1.-smoothstep(.19,.27,field.g));
      float track = warm * smoothstep(.105,.205,field.b);
      float straw = warm * (1.-track) * (1.-dirt);
      float grooves = sin(15.*m.x + 4.*m.y + jitter.y*1.6);
      float ears = sin(42.*m.y - m.x*2. + jitter.x*5.);
      float detail = dirt * (.15*grooves + .31*noiseUV.y) + straw * (.065*ears + .19*noiseUV.x)
                   + track * (.42*abs(noiseUV.x) - .08);
      diffuseColor *= field;
      diffuseColor.rgb *= 1. + closeUp * detail;
    `);
  };
  if (alpine) {
    const snow = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), h = massif(x, z);
      snow.set([smooth(h, 1, 21), smooth(h + Math.cos(x*.17 - z*.15)*28, 106, 153)], i * 2);
    }
    ground.setAttribute('ridge', new THREE.BufferAttribute(snow, 2));
    mat.flatShading = true;
    const grain = mat.onBeforeCompile;
    mat.onBeforeCompile = function(shader, renderer) {
      grain.call(this, shader, renderer);
      shader.uniforms.stoneMap = { value: stone };
      shader.vertexShader = 'attribute vec2 ridge; varying vec3 vMountain; varying vec2 vRidge;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRidge = ridge; vMountain = position;');
      shader.fragmentShader = 'uniform sampler2D stoneMap; varying vec3 vMountain; varying vec2 vRidge;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        if (vRidge.x > .0) {
          vec3 n = abs(normalize(cross(dFdx(vMountain),dFdy(vMountain))));
          vec2 rock = n.y > max(n.z,n.x) ? vMountain.xz : vec2(n.x > n.z ? vMountain.z : vMountain.x,vMountain.y);
          vec2 uv = rock / 45.;
          vec2 layer = (vec2(2.02,.02) + fract(uv)*.96) / vec2(3.,2.);
          vec3 granite = textureGrad(stoneMap,layer,dFdx(uv)/vec2(3.,2.),dFdy(uv)/vec2(3.,2.)).rgb;
          float snow = smoothstep(.29,.64,vRidge.y + .3*granite.g + .13*n.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(granite*.84, vec3(.96,.97,1.), snow), vRidge.x);
        }
      `);
    };
  }
  const relief = new THREE.Mesh(ground, mat);
  relief.receiveShadow = true; relief.renderOrder = -100; relief.userData.ground = true;
  relief.matrixAutoUpdate = false; relief.name = 'cycling-fields'; scene.add(relief);
  return (camera: THREE.Camera) => {
    for (const { mesh, limit } of chunks) mesh.visible = mesh.geometry.boundingSphere!.distanceToPoint(camera.position) < limit;
  };
}
