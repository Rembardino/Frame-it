import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import type { Match } from '../sim/match';
import { propObject, withProps } from './props';
import { surfaceGrain } from './surfaces';

function print(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const sheet = document.createElement('canvas');
  sheet.width = w; sheet.height = h;
  draw(sheet.getContext('2d')!);
  const texture = new THREE.CanvasTexture(sheet);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function insignia(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size);
  ctx.fill(new Path2D('M-1 -0.7H-.48L0 .05L.48 -.7H1L0 .94Z M-.3 -.7H.3L0 -.2Z'));
  ctx.restore();
}

function apron() {
  return print(1024, 128, ctx => {
    ctx.fillStyle = '#13182a'; ctx.fillRect(0, 0, 1024, 128);
    ctx.textAlign = 'center'; ctx.fillStyle = '#e2b057';
    for (const x of [90, 934]) insignia(ctx, x, 64, 46);
    for (const y of [5, 120]) ctx.fillRect(0, y, 1024, 3);
    ctx.font = 'italic 900 78px Arial'; ctx.fillStyle = '#fff2de';
    ctx.fillText('FRAME IT', 512, 92);
    ctx.fillStyle = '#deb26c'; ctx.font = 'italic 900 32px Arial';
    for (const x of [221, 803]) ctx.fillText('VYRON', x, 76);
    for (let x = 0; x < 1024; x++) {
      ctx.fillStyle = 'rgba(0,0,9,' + (.18 + .09*Math.cos(x*.17) + .09*Math.sin(x*.31)) + ')';
      ctx.fillRect(x, 0, 1, 128);
    }
    surfaceGrain(ctx);
  });
}

function pad(colour: string, neutral: boolean) {
  return print(256, 768, ctx => {
    ctx.fillStyle = colour; ctx.fillRect(0, 0, 256, 768);
    ctx.fillStyle = neutral ? '#333240' : '#ffe4b9';
    insignia(ctx, 128, 132, 72);
    ctx.save(); ctx.translate(95, 445); ctx.rotate(Math.PI/2);
    ctx.textAlign = 'center'; ctx.font = 'italic 900 90px Arial'; ctx.fillText('VYRON', 0, 0, 398);
    ctx.restore();
    for (const d of [22, 27]) {
      ctx.strokeStyle = d === 22 ? '#210f1b91' : '#f0d7b79c'; ctx.lineWidth = 2;
      if (d === 27) ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.roundRect(d, d, 256-2*d, 768-2*d, 23); ctx.stroke();
    }
    for (let i = 0; i < 460; i++) {
      const t = Math.sin(i*53.7), x = (i%2 ? 28 : 228) + 10*t;
      ctx.fillStyle = '#ffeacc66'; ctx.fillRect(x, 384 + 352*Math.sin(i*31), t*6, .5+2*t);
    }
    surfaceGrain(ctx, .105);
  });
}

/** Il logo e le macchie ricevono la stessa trama. La quota della tela non cambia. */
export function wear(ctx: CanvasRenderingContext2D) {
  let seed = 907;
  const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  ctx.save();
  const w = ctx.canvas.width;
  ctx.scale(w/1000, w/1000);
  for (let n = 0; n < 4; n++) {
    ctx.translate(1000, 0); ctx.rotate(Math.PI/2);
    for (let i = 0; i < 56; i++) {
      const x = rand()*1000, length = 28 + rand()*108;
      ctx.save(); ctx.translate(x, 0); ctx.rotate(.8*(rand()-.5));
      const ripple = ctx.createLinearGradient(-7, 0, 7, 0);
      ripple.addColorStop(0, '#0f162000'); ripple.addColorStop(.38, '#0f162051');
      ripple.addColorStop(.61, '#cad5ee1a'); ripple.addColorStop(1, '#cad5ee00');
      ctx.fillStyle = ripple; ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(14, 0);
      ctx.lineTo(0, length); ctx.fill(); ctx.restore();
    }
    ctx.strokeStyle = '#afbdc34d'; ctx.lineWidth = 2; ctx.strokeRect(77, 77, 846, 846);
  }
  for (let i = 0; i < 155; i++) {
    ctx.save(); ctx.translate(112+rand()*776, 112+rand()*776); ctx.rotate(rand()*6.28);
    if (i < 44) {
      for (let j = 0; j < 8; j++) {
        const x = rand()*45, y = rand()*24, r = 2+rand()*14;
        const wet = ctx.createRadialGradient(x, y, 0, x, y, r);
        wet.addColorStop(0, '#1016292f'); wet.addColorStop(.64, '#171e3221'); wet.addColorStop(1, '#10162900');
        ctx.fillStyle = wet; ctx.fillRect(x-r, y-r, r*2, r*2);
      }
    } else {
      ctx.fillStyle = i%2 ? '#17172f2e' : '#eee8d91e';
      for (let j = 0; j < 11; j++) ctx.fillRect(rand()*7, rand()*13, 5+rand()*26, .5+rand());
    }
    ctx.restore();
  }
  ctx.fillStyle = '#d2daf009';
  for (let i = 0; i < 1000; i += 3) { ctx.fillRect(i,0,1,1000); ctx.fillRect(0,i,1000,1); }
  ctx.restore();
  surfaceGrain(ctx, .04);
}

// Corde e cuscini condividono lo stesso programma, anche per la dissolvenza vicino alla lente.
function vinylMaterial(map: THREE.Texture, roughness: number) {
  const vinyl = new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: .0018, vertexColors: true, roughness, transparent: true });
  vinyl.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      diffuseColor.a *= smoothstep(.57, 1.07, length(vViewPosition));
      if (diffuseColor.a < .01) discard;
      #include <opaque_fragment>`);
  };
  return vinyl;
}

function ropes(radius: number) {
  const map = print(256, 64, ctx => {
    ctx.fillStyle = '#e6e1de'; ctx.fillRect(0, 0, 256, 64);
    for (let x = -64; x < 256; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 32, 64);
      ctx.strokeStyle = '#483c4259'; ctx.lineWidth = 3; ctx.stroke();
      ctx.translate(2, 0); ctx.strokeStyle = '#ffffffab'; ctx.lineWidth = 2; ctx.stroke(); ctx.translate(-2, 0);
    }
    surfaceGrain(ctx, .12);
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const vinyl = vinylMaterial(map, .34);
  const pieces: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, colour: number, side: number) => {
    const n = g.attributes.position.count, c = new THREE.Color(colour), rgb = new Float32Array(3*n);
    for (let i = 0; i < n; i++) c.toArray(rgb, 3*i);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    pieces.push(g.rotateY(side*Math.PI/2));
  };
  const end = radius - .105;
  const sag = (x: number) => .058 * (1-(x/end)**2);
  for (let s = 0; s < 4; s++) {
    for (const x of [-1.04, 1.04]) {
      for (const dz of [-.029, .029]) add(new THREE.BoxGeometry(.061, .962, .007).translate(x, .9-sag(x), radius+dz), 0x171929, s);
    }
    for (const [k, colour] of [0x234aab, 0xe7dcca, 0xe7dcca, 0xac162f].entries()) {
      const y = .45 + .3*k;
      const path = new THREE.CatmullRomCurve3([-end, -end*.5, 0, end*.5, end].map(x => new THREE.Vector3(x, y-sag(x), radius)));
      const tube = new THREE.TubeGeometry(path, 20, .024, 12, false);
      const uv = tube.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i)*32);
      add(tube, colour, s);
      for (const sign of [-1, 1]) {
        for (const [d, length, r, tint] of [[.17,.23,.033,colour],[.313,.055,.029,0xe9dcc3],[.045,.019,.036,0xe8c78b]]) {
          const x = sign*(end-d);
          add(new THREE.CylinderGeometry(r,r,length,12).rotateZ(Math.PI/2 + sign*.036).translate(x, y-sag(x), radius), tint, s);
        }
        const x = sign*1.04;
        add(new THREE.BoxGeometry(.066,.065,.069).translate(x,y-sag(x),radius),0x21202c,s);
        add(new THREE.BoxGeometry(.043,.008,.071).translate(x,y-sag(x),radius),0xe5b466,s);
      }
    }
  }
  const geo = mergeGeometries(pieces)!;
  pieces.forEach(p => p.dispose());
  const mesh = new THREE.Mesh(geo, vinyl);
  const pos = geo.attributes.position, rest = pos.clone();
  const top: number[] = [];
  for (let i = 0; i < pos.count; i++) if (rest.getY(i) > 1.21) top.push(i);
  let active = false;
  function update(match: Match) {
    const contact = match.actors.find(a => a.pose !== 'fall' && Math.max(Math.abs(a.pos.x), Math.abs(a.pos.z)) > radius-.39);
    if (!active && !contact) return;
    active = !!contact;
    const wave = contact ? .024*Math.sin(43*match.time) : 0;
    for (const i of top) {
      const dx = rest.getX(i) - (contact?.pos.x ?? 0), dz = rest.getZ(i) - (contact?.pos.z ?? 0);
      pos.setY(i, rest.getY(i) + wave/(1 + dx*dx + dz*dz));
    }
    pos.needsUpdate = true;
  }
  return { mesh, update };
}

export function boxingRing(scene: THREE.Scene, camera: THREE.Camera) {
  const radius = CONFIG.pitch.length / 2;
  const ropeset = ropes(radius);
  const corners: THREE.Group[] = [];
  scene.add(ropeset.mesh);
  const map = apron();
  const skirt = new THREE.MeshBasicMaterial({ map, color: 0x9494a2 });
  const panels = [0,1,2,3].map(i => new THREE.PlaneGeometry(7.16, .84).translate(0,-.57,3.58).rotateY(i*Math.PI/2));
  scene.add(new THREE.Mesh(mergeGeometries(panels)!, skirt));
  panels.forEach(panel => panel.dispose());
  withProps('ringside', props => {
    const base = propObject(props.platform);
    for (const part of base.children) part.castShadow = false;
    (base.getObjectByName('brass') as THREE.Mesh).material = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .56, roughness: .27 });
    scene.add(base);
    const cover = props.corner.cover;
    const p = cover.attributes.position, uv = new Float32Array(2*p.count);
    for (let i = 0; i < p.count; i++) {
      uv[i*2] = .5+p.getX(i)/.42; uv[i*2+1] = (p.getY(i)-.3)/1.18;
    }
    cover.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const neutral = pad('#c4bcb2', true);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const corner = propObject(props.corner);
      const map = sx === sz ? neutral : pad(sx < 0 ? '#a20e29' : '#1c4aab', false);
      corner.getObjectByName('paint')!.castShadow = false;
      const shell = corner.getObjectByName('cover') as THREE.Mesh;
      shell.material = vinylMaterial(map, .39);
      corner.position.set(sx*2.965, 0, sz*2.965); corner.rotation.y = Math.atan2(-sx, -sz);
      corners.push(corner); scene.add(corner);
    }
  });
  // Un punto per flash, tempo relativo alla caduta anche nel replay.
  const burst = new THREE.BufferGeometry();
  const flashes = new THREE.Float32BufferAttribute(new Float32Array(24*3), 3);
  burst.setAttribute('position', flashes);
  const flash = print(64,64, ctx => {
    const light = ctx.createRadialGradient(32,32,0,32,32,32);
    light.addColorStop(0,'white'); light.addColorStop(.13,'#fff'); light.addColorStop(.2,'#acddff99'); light.addColorStop(1,'#448aff00');
    ctx.fillStyle = light; ctx.fillRect(0,0,64,64);
    ctx.fillStyle = '#ffffff88'; ctx.fillRect(31,5,2,54); ctx.fillRect(5,31,54,2);
  });
  const points = new THREE.Points(burst, new THREE.PointsMaterial({ size: .85, map: flash,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(points); points.frustumCulled = false;
  return (match: Match) => {
    const down = match.actors.find(a => a.pose === 'fall');
    const tick = Math.floor((down?.poseTime ?? match.time)*11);
    points.visible = !!down || tick%9 === 0;
    if (points.visible) {
      burst.setDrawRange(0, down ? 18 : 3);
      for (let i=0; i<burst.drawRange.count; i++) {
        const row = (i*3+tick)%4, t = 2*((i*.381966+tick*.71828)%1)-1, d = 6.55+.9*row;
        flashes.setXYZ(i, i%2 ? 9*t : i%4 ? d : -d, .72+row*.5, i%2 ? -d : 4.3*t);
      }
      flashes.needsUpdate = true;
    }
    // Solo l'angolo tra obiettivo e azione, quando la camera sfiora il palo.
    for (const corner of corners) {
      const dx = camera.position.x-corner.position.x, dz = camera.position.z-corner.position.z;
      corner.visible = camera.position.y > 2.45 || dx*dx+dz*dz > 2.25 || dx*corner.position.x+dz*corner.position.z < 0;
    }
    ropeset.update(match);
  };
}

/** Copie delle pose del pubblico. Attributi e materiale sono gli stessi della tribuna. */
export function ringsideStaff(scene: THREE.Scene, meshes: THREE.InstancedMesh[], press: Float32Array[], looks: THREE.InstancedBufferAttribute) {
  const desks = [-1, 1].flatMap(s => [-1, 0, 1].map(z => [s*5.45, z, s > 0 ? Math.PI : 0]));
  const cameras = [[-2.25,-3.95], [2.26,-3.95], [.92,3.95], [-1.84,3.95]].map(([x,z]) => [x,z,Math.sign(z)*Math.PI/2]);
  const dummy = new THREE.Object3D();
  for (const places of [desks, cameras]) {
    const photo = places === cameras;
    const pose = new THREE.InstancedBufferAttribute(new Float32Array(places.length*4),4);
    for (const part of [0, 2, 3]) {
      const source = meshes[part], geo = source.geometry.clone();
      geo.setAttribute('fanState', pose);
      geo.setAttribute('fanLook', looks);
      if (photo) geo.setAttribute('seatedPosition', new THREE.BufferAttribute(press[part],3));
      const staff = new THREE.InstancedMesh(geo, source.material, places.length);
      places.forEach(([x,z,angle], i) => {
        dummy.position.set(x, photo ? -.985 : -1, z);
        dummy.rotation.y = angle + (photo ? 0 : -.12*z*Math.sign(x));
        dummy.scale.setScalar(photo ? 2.12 : 1.99+.045*(i%3)); dummy.updateMatrix();
        staff.setMatrixAt(i, dummy.matrix);
        staff.setColorAt(i, new THREE.Color(photo ? 0x343a4b : x < 0 ? 0xe9dfd4 : 0x425878));
        pose.setZ(i, photo ? 0 : .19*(i%4));
      });
      scene.add(staff);
    }
  }
}
