import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BARRIERS, BRIDGE_S, CYCLING_ROUTE, FARMS, FINISH_S, HOUSES, SUMMIT_S, VILLAGE, roadAt, roadDir, terrainHeight } from '../sim/sports/cyclingRoute';
import { alpine, coast, distanceToRoad, landmark, onGrass, shore, special } from '../sim/sports/cyclingMeadows';
import { seeded } from '../sim/sports/shapes';
import { elevation, island, lakeY, river, verge } from './cyclingFields';
import { canvasTexture, grained, textCanvas } from './outdoor';
import { propGeometry, propMaterial, withProps } from './props';
import { wind } from './foliage';
import fansURL from '../assets/world/july-fans.webp?url';

const up = new THREE.Vector3(0, 1, 0);
// Coordinate di facciata nello spazio locale, pietra e coppi in metri sul piano della faccia.
function finishSurface(g: THREE.BufferGeometry, local: THREE.BufferGeometry, model: string, group: string, variant: number) {
  const pos = local.attributes.position, normal = local.attributes.normal;
  const data = new Float32Array(pos.count * 3);
  const surface = model === 'hamlet' ? group === 'wall' ? variant + 1 : 4 :
    model === 'boulder' ? 6 : ['fort', 'castle', 'span', 'chapel'].includes(model) ? 5 : 0;
  if (surface) for (let i = 0; i < pos.count; i++) {
    const u = Math.abs(normal.getX(i)) > .7 ? pos.getZ(i) / 7 : pos.getX(i) / 9;
    data[3*i] = .5 + u;
    data[3*i+1] = pos.getY(i) / 6;
    data[3*i+2] = surface;
  }
  g.setAttribute('finishUV', new THREE.BufferAttribute(data, 3));
  return g;
}

function masonry(atlas: THREE.Texture) {
  const mat = propMaterial('paint').clone();
  mat.onBeforeCompile = shader => {
    shader.uniforms.stoneMap = { value: atlas };
    shader.vertexShader = 'attribute vec3 finishUV; varying vec3 vSurface, vPoint;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = finishUV; vPoint = position;');
    shader.fragmentShader = 'uniform sampler2D stoneMap; varying vec3 vSurface, vPoint;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float face = vSurface.z;
        if (face > .5 && face < 3.5 && vSurface.y < 0.) face = 5.;
        if (face > .5 && face < 3.5) {
          vec2 st = vec2(face-1.,1.) + clamp(vSurface.xy,.012,.988);
          diffuseColor.rgb = texture2D(stoneMap,st/vec2(3.,2.)).rgb * vec3(1.,.96,.89);
        } else if (face > 3.5) {
          vec3 n = abs(cross(dFdx(vPoint),dFdy(vPoint)));
          vec2 plane = n.y > max(n.x,n.z) ? vPoint.xz : vec2(n.x > n.z ? vPoint.z : vPoint.x, vPoint.y);
          vec2 uv = plane / (face > 5.5 ? 7. : 3.5);
          vec2 st = (vec2(face-4.,0.) + .02 + fract(uv)*.96) / vec2(3.,2.);
          vec3 texel = textureGrad(stoneMap, st, dFdx(uv)/vec2(3.,2.), dFdy(uv)/vec2(3.,2.)).rgb;
          diffuseColor.rgb *= .48 + 1.58 * dot(texel,vec3(.3,.56,.14));
        }
      `);
  };
  return mat;
}

export function scenery(scene: THREE.Scene, renderer: THREE.WebGLRenderer, stone: THREE.Texture) {
  const rand = seeded(CYCLING_ROUTE.seed + 321);
  const crowd: THREE.BufferGeometry[] = [], boards: THREE.BufferGeometry[] = [], chalk: THREE.BufferGeometry[] = [];
  const fans = new THREE.TextureLoader().load(fansURL); fans.colorSpace = THREE.SRGBColorSpace;
  const bunch = seeded(CYCLING_ROUTE.seed + 784);
  const pack = { value: new THREE.Vector2() };
  function supporters(start: number, off: number, count: number, rise = 0) {
    for (let i = 0; i < count; i++) {
      const s = start + (i - (count - 1) / 2) * 1.34 + bunch() * .14;
      const [x, z] = verge(s, off + (bunch() - .5) * .28), d = roadDir(s);
      const n = Math.sign(off), cell = Math.floor(bunch() * 4);
      const height = (cell % 2 ? 2.12 : 1.96) * (.93 + .1 * bunch());
      const mirror = bunch() > .5 ? 1 : -1, phase = bunch() * 6.28;
      const floor = roadAt(s).y + rise;
      function piece(flag: boolean) {
        const g = new THREE.PlaneGeometry(1.48, height, flag ? 3 : cell % 2 ? 1 : 4, flag || cell % 2 ? 1 : 2);
        const info = [], base = [];
        for (let j = 0; j < g.attributes.position.count; j++) {
          info.push(d.z * n, -d.x * n, mirror * (cell + 1), phase);
          if (!flag && g.attributes.uv.getY(j) === .5) g.attributes.uv.setY(j, .68);
          base.push(x, floor, z, flag ? -1 : height);
        }
        g.translate(x, floor + height / 2, z);
        g.setAttribute('fan', new THREE.Float32BufferAttribute(info, 4));
        g.setAttribute('foot', new THREE.Float32BufferAttribute(base, 4));
        crowd.push(g);
      }
      piece(false);
      if (cell % 2 && bunch() < .29) piece(true);
    }
  }
  function panel(parts: THREE.BufferGeometry[], s: number, offset: number, w: number, h: number, y: number) {
    const [x, z] = verge(s, offset), d = roadDir(s);
    const g = new THREE.PlaneGeometry(w, h).rotateY(-Math.atan2(d.z, d.x) + (offset > 0 ? Math.PI : 0));
    g.translate(x, 0, z);
    const v = g.attributes.position;
    for (let i = 0; i < v.count; i++) {
      const along = (v.getX(i) - x) * d.x + (v.getZ(i) - z) * d.z;
      v.setY(i, v.getY(i) + roadAt(s + along).y + h / 2 + y);
    }
    parts.push(g);
  }
  for (const [from, to] of [[VILLAGE[0]+20, VILLAGE[1]-20], [BARRIERS[0]+5, FINISH_S-24], [SUMMIT_S-92, SUMMIT_S+10]]) {
    if (from < 0) continue;
    for (let s = from; s < to; s += 9) for (const side of [-1, 1]) {
      supporters(s, side * 6.68, 6);
      if (s >= BARRIERS[0]) panel(boards, s, side * 4.96, 9.02, 1.05, 0);
    }
  }
  for (let j = 0; j < 17; j++) {
    supporters(FINISH_S - 145 + j * 9, 8.18, 5);
    if (j % 3) supporters(FINISH_S - 145 + j * 9, 9.48, 4);
  }
  for (let row = 0; row < 5; row++) for (let j = -2; j <= 2; j++)
    supporters(FINISH_S + j * 7.8, -7.3 - row * .9, 6, .56 + row * .5);
  for (let s = (SUMMIT_S > 0 ? SUMMIT_S : VILLAGE[0]) - 135; s < (SUMMIT_S > 0 ? SUMMIT_S : VILLAGE[0]) - 20; s += 24) {
    const p = roadAt(s), d = roadDir(s);
    const g = new THREE.PlaneGeometry(5.4, 1.8).rotateX(-Math.PI / 2).rotateY(Math.PI / 2 - Math.atan2(d.z, d.x)).translate(p.x, 0, p.z);
    const v = g.attributes.position;
    for (let k = 0; k < v.count; k++) v.setY(k, terrainHeight(v.getX(k), v.getZ(k)) + .231);
    chalk.push(g);
  }
  const ad = canvasTexture(textCanvas(1024, 128, g => {
    g.fillStyle = '#164357'; g.fillRect(0, 0, 1024, 128);
    g.fillStyle = '#c83929'; g.fillRect(512, 0, 512, 128);
    g.fillStyle = '#fff4d8'; g.font = 'italic 900 79px Arial';
    g.fillText('» VELÙRA', 256, 67); g.fillText('ROCCANTO', 768, 67, 470);
  }), renderer, false);
  const paint = canvasTexture(textCanvas(512, 170, g => {
    g.font = 'italic bold 82px cursive'; g.fillStyle = '#fff4ad'; g.fillText('↑  ZIRÒ  ↑', 256, 90);
    g.strokeStyle = '#fff'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(55, 142); g.lineTo(403, 137); g.lineTo(489, 146); g.stroke();
  }), renderer, false);
  for (const [parts, map] of [[crowd, fans], [boards, ad], [chalk, paint]] as const) {
    const mesh = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, alphaTest: .43 }));
    if (parts === crowd) {
      mesh.material.alphaTest = .82;
      mesh.material.transparent = mesh.material.forceSinglePass = true;
      mesh.material.onBeforeCompile = shader => {
        shader.uniforms.pack = pack;
        shader.uniforms.clockTime = wind;
        shader.vertexShader = `
          uniform vec2 pack;
          uniform float clockTime;
          attribute vec4 foot, fan;
          varying vec4 shade;
        ` + shader.vertexShader.replace('#include <begin_vertex>', `
          vec2 eye = cameraPosition.xz - foot.xz;
          vec2 right = normalize(vec2(eye.y,-eye.x) + vec2(.0001));
          float back = step(dot(eye,fan.xy),0.);
          float cell = abs(fan.z) - 1.;
          float flip = sign(fan.z);
          float t = clockTime * (5. + fan.w * .31) + fan.w;
          float cheer = 1. - smoothstep(9., 67., length(pack - foot.xz));
          float lift = max(0.,sin(t)) * (.025 + .21 * cheer);
          float sway = sin(t*.63) * (.04 + .08 * cheer);
          float w = (uv.x-.5)*1.48 + sway*uv.y;
          float h = uv.y*foot.w;
          // La fila intermedia di vertici muove le mani all'altezza del petto.
          float clap = sin(2.7*t)*(.022 + .05*cheer);
          w += sin(uv.x*6.283) * clap * (1.-step(.1,abs(uv.y-.68))) * (1.-mod(cell,2.));
          vMapUv = (vec2(cell,1.-back) + vec2(.5+flip*(uv.x-.5)*.995,uv.y*.991+.004)) * vec2(.25,.5);
          shade = vec4(.83+.17*cos(fan.w+vec3(0.,2.,4.)),0.);
          if (foot.w < 0.) {
            w = flip * (.02 + uv.x*.72) + sway*(1.+uv.y);
            h = 1.96 + .46*uv.y + .09*sin(5.*uv.x-t)*uv.x + sway*.55;
            shade = vec4(mix(vec3(.94,.065,.022),vec3(.015,.24,.8),step(2.,cell)),1.);
            vMapUv = uv;
          }
          vec3 transformed = foot.xyz + vec3(right.x*w,h+lift,right.y*w);
        `);
        shader.fragmentShader = 'varying vec4 shade;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
          if (shade.w > .5) diffuseColor.rgb = mix(shade.rgb,vec3(1.),step(.33,vMapUv.y)*step(vMapUv.y,.66));
          else diffuseColor *= texture2D(map,vMapUv,-1.35) * vec4(shade.rgb,1.);
        `).replace('#include <alphatest_fragment>', `
          #include <alphatest_fragment>
          diffuseColor.a = smoothstep(6.6,7.4,1./gl_FragCoord.w);
          if (diffuseColor.a < .01) discard;
        `);
      };
    }
    if (parts === boards) mesh.material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        vec2 st = vMapUv;
        if (!gl_FrontFacing) st.x = 1. - st.x;
        diffuseColor *= texture2D(map, st);
      `);
    };
    mesh.matrixAutoUpdate = false; mesh.name = parts === crowd ? 'cycling-fans' : parts === boards ? 'cycling-ads' : 'cycling-chalk';
    scene.add(mesh);
  }
  withProps('july', props => {
    const finishMaterial = masonry(stone);
    const matrix = new THREE.Matrix4(), q = new THREE.Quaternion();
    const parts: THREE.BufferGeometry[] = [];
    function put(name: string, x: number, z: number, a = 0, y = elevation(x, z), w = 1, h = w, d = w, roof?: number) {
      matrix.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, -a), new THREE.Vector3(w, h, d));
      for (const [group, geometry] of Object.entries(props[name])) {
        const built = propGeometry(geometry, matrix, group === 'roof' && roof ? new THREE.Color(roof) : undefined);
        parts.push(finishSurface(built, geometry, name, group, Math.floor(Math.abs(x*5 + z*7)) % 3));
      }
    }
    const finish = (name: string) => {
      if (!parts.length) return;
      const mesh = new THREE.Mesh(mergeGeometries(parts)!, finishMaterial);
      mesh.name = name; mesh.matrixAutoUpdate = false; mesh.receiveShadow = true;
      scene.add(mesh); parts.length = 0;
    };
    const [lx, lz] = landmark;
    put(coast ? 'fort' : alpine ? 'chapel' : 'castle', lx, lz, coast ? -.36 : alpine ? 2.71 : .32, elevation(lx, lz), alpine ? 1 : 1.15, alpine ? 1 : 1.45, alpine ? 1 : 1.15);
    if (!alpine) for (let i = 0; i < 28; i++) {
      const a = i * 2.4, r = (coast ? 54 : 86) + i * (coast ? .69 : 1.25), x = lx + Math.cos(a) * r, z = lz + Math.sin(a) * r;
      if (coast && z < -380) continue;
      put('hamlet', x, z, a, elevation(x, z) - 1, 1.15, 1.5, 1.1);
    }
    if (!alpine) for (let i = 0; i < 75; i++) {
      const a = i * 2.4, r = (coast ? 62 : 54) + rand() * 12, x = lx + Math.cos(a) * r, z = lz + Math.sin(a) * r;
      put('boulder', x, z, a, elevation(x, z) - 2, 6 + rand() * 9, 7 + rand() * 10, 9);
    }
    if (alpine) {
      for (let j = 0; j < 42; j++) {
        const a = j * 2.4;
        put('boulder', -505 + Math.cos(a)*52, 211 + Math.sin(a)*37, a, lakeY, 1+rand()*4, 1+rand()*2, 4);
      }
    }
    if (coast) {
      for (let i = 0; i < 38; i++) {
        const a = i * .041;
        put('boulder', -560 + 71*(1-Math.cos(a)) + rand()*1.8, -346 - 86*Math.sin(a), a, -.24, 4.7, 1.65 + rand(), 4.1);
      }
      for (let i = 0; i < 19; i++) {
        const x = -539 + (i % 6) * 13 + rand()*3, z = -383 - Math.floor(i/6) * 12 + rand()*4;
        put('skiff', x, z, 1.23 + rand() * .48, .1, 1 + rand()*.44);
      }
      for (let i = 0; i < 8; i++) put('skiff', -747 + 84*i, -476 - rand()*79, i, 0, 1.8);
      for (let i = 0; i < 60; i++) {
        const x = -746 + rand() * 110;
        put('boulder', x, shore(x) + rand()*6, i, 0, 3.8, 2.3 + rand()*6, 4.1);
      }
    }
    finish('cycling-landmark');
    // BRIDGE_S è l'ingresso in acqua. L'impalcato segue la curva campionata.
    for (let s = BRIDGE_S - 5; s <= BRIDGE_S + 35; s += 10) {
      const p = roadAt(s), d = roadDir(s);
      put('span', p.x, p.z, Math.atan2(d.z, d.x), p.y - .06, 1, 1, 1.072);
    }
    const shingle = seeded(913);
    for (const side of [-1,1]) for (let j = 0; j < 23; j++) {
      const z = roadAt(BRIDGE_S + 14).z + shingle()*56-28;
      const r = river.reduce((a,b) => Math.abs(a.z-z)<Math.abs(b.z-z) ? a : b);
      const off = shingle()*2.68;
      put('boulder',r.x+side*(r.width+off-.67),z,j,-3.24+off*.34,.24+shingle()*.56,.22+shingle()*.33,.56);
    }
    for (const k of [-40, 42]) {
      const centre = roadAt(BRIDGE_S);
      const r = river.reduce((best,p) => Math.abs(p.z-centre.z-k)<Math.abs(best.z-centre.z-k)?p:best);
      for (let i = 0; i < 13; i++) put('boulder', r.x + (i % 2 ? -1 : 1) * (r.width-1.6+Math.sin(i)), r.z + i, i, -3.18, 1 + .45 * Math.sin(i), .91, 1.64);
      put('skiff', r.x + 3, r.z + 7, .69, -3.42, .79);
    }
    for (let k = 0; k < river.length; k += 4) {
      const r = river[k];
      if (coast && r.z < -340 || distanceToRoad(r.x, r.z, 42).d < 40) continue;
      for (let j = 0; j < 3; j++) put('boulder', r.x + (j % 2 ? 1 : -1) * (r.width - rand() * 3), r.z + rand() * 6, rand() * 4, -3.27, .7 + rand() * 1.85, 1.4, 2.4);
      if (k % 64 === 0) put('skiff', r.x, r.z, 1.4, -3.4);
    }
    for (let i = 0; i < 13; i++) put('boulder', island.x + 2.4*Math.cos(i), island.z + 6*Math.sin(i), i, -3.2, .4 + .44*rand());
    finish('cycling-bridge');
    for (let s = 199; s < BARRIERS[0] - 25; s += 89) {
      if (s >= VILLAGE[0] - 32 && s < VILLAGE[1] + 30 || Math.abs(s - BRIDGE_S) < 70) continue;
      const d = roadDir(s), a = Math.atan2(d.z, d.x), side = Math.round((s - 199) / 89) % 2 ? 1 : -1;
      for (const [i, name] of ['camper', 'flag', 'tent'].entries()) {
        const [x, z] = verge(s + i * 6, side * (i === 1 ? 8.6 : 12.5));
        if (distanceToRoad(x, z, 15).d > (i === 1 ? 7.6 : 9) && !onGrass(x, z, 4) && !special(x, z)) put(name, x, z, a);
      }
    }
    const mid = (VILLAGE[0] + VILLAGE[1]) / 2, [cx, cz] = verge(mid, 22);
    for (const [x, z, a, w, d, floors] of HOUSES) {
      if (!coast && Math.hypot(x - cx, z - cz) < 21) continue;
      const back = distanceToRoad(x, z).d > 19;
      put('hamlet', x, z, a + Math.PI/2, terrainHeight(x, z) - (back ? 0 : .3), d / 10, (2.5 + floors * 2.8) / (back ? 6 : 8), w / 8.7, alpine ? 0x626979 : 0xd4bbaa);
    }
    for (const [x, z, a] of FARMS) put('hamlet', x, z, a);
    for (let i = 0; i < 40; i++) {
      const x = rand() * 2020 - 1010, z = (i % 2 && !coast ? -1 : 1) * (476 + rand() * 210);
      if (Math.abs(x - 135) > 102 && (!alpine || elevation(x,z) < 65 && Math.abs(elevation(x+8,z)-elevation(x-8,z)) + Math.abs(elevation(x,z+8)-elevation(x,z-8)) < 3)) put('hamlet', x, z, i, elevation(x, z), 1.4);
    }
    finish('cycling-villas');
    const fp = roadAt(FINISH_S);
    put('arch', fp.x, fp.z, Math.PI / 2, fp.y);
    const teams = [0xef4135, 0x1673bc, 0x189d88, 0xffc42b];
    const pad = (name: string, dx: number, dz: number, angle = 0, tint?: number) =>
      put(name, fp.x+dx, fp.z+dz, angle, elevation(fp.x+dx, fp.z+dz), 1, 1, 1, tint);
    pad('podium', -41, 13, Math.PI);
    const backdrop = canvasTexture(textCanvas(1024, 384, g => {
      g.fillStyle = '#164357'; g.fillRect(0,0,1024,384);
      g.fillStyle = '#fff2d6'; g.font = 'italic 900 79px Arial';
      g.fillText('GIRO DI VELÙRA', 512, 68);
      g.font = 'bold 29px Arial';
      for (let i=0; i<5; i++) for (let j=0; j<4; j++) {
        const odd = (i+j)%2;
        g.fillStyle = odd ? '#faf3e6' : '#dd382d';
        g.fillRect(13+200*i,128+62*j,194,56);
        g.fillStyle = odd ? '#164357' : '#fff';
        g.fillText(odd ? 'VELÙRA' : 'ROCCANTO',110+200*i,155+62*j);
      }
    }),renderer,false);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8.42,3.2),new THREE.MeshBasicMaterial({map:backdrop}));
    sign.rotation.y = Math.PI;
    sign.position.set(fp.x-41,elevation(fp.x-41,fp.z+13)+2.9,fp.z+13.93);
    sign.updateMatrix(); sign.matrixAutoUpdate = false; scene.add(sign);
    const reverse = sign.clone();
    reverse.position.z += .36; reverse.rotation.y = 0; reverse.updateMatrix(); scene.add(reverse);
    for (let i = 0; i < 6; i++) {
      pad('bus', -30 + 15*i, -22);
      pad('flag', -62 + 13*i, 9.5);
      pad('marquee', -114 + 10*i, 14 + i%2, 0, teams[i%4]);
      pad('teamcar', -117 + 9*i, 22, .21 + i*.12, teams[i%4]);
    }
    for (let i=0; i<3; i++) {
      pad('marquee', -25+11*i, 14, 0, teams[i+1]);
      pad('teamcar', -143+8*i, 12, .4-i*.35, teams[i]);
    }
    for (let i=0; i<3; i++) pad('teamcar', -37+10*i, 19, .23+i*.11, teams[i]);
    pad('tv', -55, 23, -.22);
    pad('generator', -44, 22);
    pad('tv', -19, 26, Math.PI*.43);
    // Bicicletta di balle vista dall'elicottero.
    const bx = fp.x - 113, bz = fp.z - 74;
    const bale = (x: number, z: number) => put('bale', bx + x, bz + z, 0, elevation(bx + x, bz + z), 1.35);
    for (const c of [-14, 14]) for (let k = 0; k < 23; k++) bale(c + Math.cos(k * 6.283 / 23) * 8, Math.sin(k * 6.283 / 23) * 8);
    for (const [a,b,c,d] of [[-14,0,-6,-12],[-6,-12,0,0],[0,0,-14,0],[0,0,10,-12],[10,-12,-6,-12],[14,0,8,-17],[-6,-12,-8,-16],[-11,-16,-5,-16],[8,-17,13,-17]]) {
      const n = Math.ceil(Math.hypot(a-c,b-d) / 2);
      for (let i = 0; i < n; i++) bale(a+(c-a)*i/n, b+(d-b)*i/n);
    }
    finish('cycling-finish');
  });
  return (pos: THREE.Vector3) => pack.value.set(pos.x, pos.z);
}

// Sezioni della riva condivise con la simulazione. La battigia risale dal pelo dell'acqua al prato.
export function banks(scene: THREE.Scene, water: (color: number) => THREE.MeshStandardMaterial, renderer: THREE.WebGLRenderer, stone: THREE.Texture) {
  function ribbon(name: string, rows: number[][][], material: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial) {
    const pos: number[] = [], uv: number[] = [], colors: number[] = [], ids: number[] = [];
    const c = new THREE.Color(), n = rows[0].length;
    rows.forEach((row, i) => row.forEach(([x, y, z, color], j) => {
      pos.push(x, y, z); uv.push((x + z * .4) / 9, (z - x * .26) / 12);
      c.setHex(color); colors.push(c.r, c.g, c.b);
      const k = n * i + j;
      if (i && j) ids.push(k-n-1, k-n, k, k, k-1, k-n-1);
    }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(ids); g.computeVertexNormals();
    material.side = THREE.DoubleSide; material.vertexColors = true;
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name; mesh.renderOrder = -96; mesh.userData.ground = true; mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  const gravel = grained(new THREE.MeshStandardMaterial(), 'asphalt', renderer);
  const sand = gravel.onBeforeCompile;
  gravel.customProgramCacheKey = () => 'july-gravel';
  gravel.onBeforeCompile = function(shader,renderer) {
    sand.call(this,shader,renderer);
    shader.uniforms.stoneMap = {value: stone};
    shader.fragmentShader = 'uniform sampler2D stoneMap;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 uv = vDetailXZ * .58;
      vec2 st = (vec2(2.02,.02) + fract(uv)*.96) / vec2(3.,2.);
      vec3 chips = textureGrad(stoneMap,st,dFdx(uv)/vec2(3.,2.),dFdy(uv)/vec2(3.,2.)).rgb;
      diffuseColor.rgb *= .53 + 1.66*chips;
    `);
  };
  for (const side of [-1, 1]) ribbon('cycling-gravel', river.filter(r => !coast || r.z > -345).map(({x,z,width}, i) => {
    const b = x + side * (width - .74 + .51 * Math.sin(z * .29)), p = b + side * 6;
    return [[b - side * .7, -3.55, z, 0x7bb3a6], [b, -3.32, z, 0x9e9c78],
      [b + side * 2.8, -2.37, z, i % 3 ? 0xb9a98b : 0x96826b],
      [p-side, -.28, z, 0x819447], [p, .06, z, 0x748641], [p+side*2, -.22, z, 0x698741]];
  }), gravel);
  ribbon('cycling-island', Array.from({length: 21}, (_,i) => {
    const a = i * Math.PI / 10, r = 1 + .21*Math.sin(3*a);
    return [0,.48,.83,1].map((k,j) => [island.x+Math.cos(a)*3.3*r*k, [-2.84,-3,-3.29,-3.6][j],
      island.z+Math.sin(a)*10*r*k, [0x888350,0xc0ad88,0xb7b39d,0x678881][j]]);
  }), gravel);
  // Piccole lingue di schiuma attorno alle pile in un'unica geometria.
  const foam: THREE.BufferGeometry[] = [];
  const ripple = seeded(113);
  for (let i = 0; i < 4; i++) for (const side of [-1,1]) {
    const s = BRIDGE_S + 10*i, d = roadDir(s), [x,z] = verge(s, side*5.87);
    for (let j = 0; j < 20; j++) {
      const strip = new THREE.PlaneGeometry(.12+ripple()*.49, .08+ripple()*.19).rotateX(-Math.PI/2);
      strip.rotateY(ripple()-.5-Math.atan2(d.z,d.x));
      const a = ripple()*Math.PI, r = .82 + ripple()*.68;
      const u = Math.cos(a)*r, v = side*(Math.sin(a)*r*.62 + ripple()**4*1.4);
      foam.push(strip.translate(x+d.x*u-d.z*v,-3.371,z+d.z*u+d.x*v));
    }
  }
  const wake = new THREE.Mesh(mergeGeometries(foam)!, new THREE.MeshBasicMaterial({ color: 0xddfffa, transparent: true, opacity: .76, depthWrite: false }));
  wake.matrixAutoUpdate = false;
  scene.add(wake);
  for (const side of [-1, 1]) ribbon('cycling-abutment', Array.from({length: 17}, (_, i) => {
    const s = BRIDGE_S + (side < 0 ? -10 - i : 40 + i);
    return [-8,-4.68,4.68,8].map((o, j) => {
      const [x,z] = verge(s, o);
      const y = j === 0 || j === 3 ? -4 : roadAt(s).y - .12;
      return [x, y, z, j === 1 || j === 2 ? 0x9d8b63 : 0x5d7430];
    });
  }), new THREE.MeshLambertMaterial());
  if (alpine) {
    const lake = water(0xffffff); lake.normalScale.set(.07, .08);
    ribbon('cycling-lake', Array.from({length: 66}, (_, i) => {
      const a = i * Math.PI * 2 / 65;
      return [0, .66, 1.07, 1.18].map((r, k) => [-505 + 57*r*Math.cos(a), lakeY, 211 + 39*r*Math.sin(a), [0x155975,0x197e90,0x54b99f,0x9cdbbc][k]]);
    }), lake);
  }
  if (coast) {
    const sea = water(0xffffff); sea.normalScale.set(.1,.085);
    ribbon('cycling-coast', Array.from({length: 381}, (_, i) => {
      const x = i * 6 - 1140;
      return [8, 3, 1, -3, -19, -63, -220, -880].map((d, k) => [x, .06, shore(x) + d + (k === 2 ? Math.cos(x * .69) : 0),
        [0x84cdbe,0xfffcf4,0xb5eeeb,0x4cd6d5,0x1db3bd,0x1688a6,0x14588a,0x16496a][k]]);
    }), sea);
  }
}
