import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Match } from '../sim/match';

const { length: L, width: W } = CONFIG.pitch;

// La direzione della falciatura cambia la luce riflessa verso la telecamera.
// La grana sposta anche il bordo della vernice di pochi millimetri.
export function mowing(material: THREE.MeshStandardMaterial) {
  const tile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    tile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      vec2 pGrass = vDetailXZ;
      float fibre = texture2D(detailTile,pGrass*.79).g - detailMean.g;
      diffuseColor *= texture2D(map, vMapUv + vec2(.0014,.0019)*fibre);
      vec2 eye = normalize(cameraPosition.xz-pGrass+vec2(.0001));
      vec2 bands = sin((pGrass+.18*fibre)*vec2(.73304,.62832));
      bands = smoothstep(vec2(-.34),vec2(.34),bands)*2.-1.;
      float nap = bands.x*(.165+.117*eye.x) + bands.y*.065*eye.y;
      float edge = smoothstep(.72,1.08,max(abs(pGrass.x)/30.,abs(pGrass.y)/20.));
      diffuseColor.rgb *= (1. + nap) * (1.-.31*edge);
      float goalWear = length(vec2((abs(pGrass.x)-29.25)*.46,pGrass.y*.31));
      float wear = max(1.-goalWear,.57-.24*length(pGrass));
      float dirt = smoothstep(.04,.98,wear + fibre*2.7);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.21,.127,.046),dirt*.65*(1.-smoothstep(.15,.43,diffuseColor.r)));
    `);
  };
  material.customProgramCacheKey = () => 'football-mown';
}

// Un tappeto di lamelle attorno all'obiettivo. Le radici restano fisse nel mondo
// e le punte si abbassano a distanza, prima di riapparire dietro la camera.
export function shortGrass(map: THREE.Texture) {
  const positions = [], uv = [], blades = [];
  let seed = 267;
  const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  // Ogni triangolo contiene un ciuffo sottile, piegato nella direzione del taglio.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  for (let i = 0; i < 17; i++) {
    const x = 14+6*i, h = 26+rand()*55, tip = x+(64-x)*.39+(rand()-.5)*16;
    const light = 128+Math.floor(rand()*127);
    g.fillStyle = 'rgb('+light+','+light+','+light+')';
    g.beginPath(); g.moveTo(x-2,128); g.quadraticCurveTo(x-2,128-h*.65,tip,128-h);
    g.quadraticCurveTo(x+2,128-h*.74,x+2,128); g.fill();
  }
  const tuft = new THREE.CanvasTexture(canvas);
  for (let i = 0; i < 14000; i++) {
    const x = rand()*12, z = rand()*12, w = .026+rand()*.013, a = rand()*Math.PI;
    const dx = Math.cos(a)*w, dz = Math.sin(a)*w;
    positions.push(-dx,0,-dz, dx,0,dz, .011+dz*.23,.041+.035*rand(),dx*.23);
    const u = i < 10000 ? -x : x;
    uv.push(u,z,u,z,u,z);
    blades.push(0,0,1,0,.5,1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setAttribute('blade',new THREE.Float32BufferAttribute(blades,2));
  const mat = new THREE.ShaderMaterial({
    uniforms: { turf: {value:map}, tuft: {value:tuft} }, side:THREE.DoubleSide,
    vertexShader: `
      uniform sampler2D turf;
      attribute vec2 blade;
      varying vec2 leaf;
      varying vec3 colour;
      void main(){
        leaf = blade;
        float radius = uv.x < 0. ? 1.65 : 5.;
        vec2 d = mod(abs(uv)-cameraPosition.xz+radius,2.*radius)-radius;
        vec2 root = cameraPosition.xz+d;
        vec3 p = vec3(root.x,0.,root.y)+position;
        p.y *= (.67+.24*fract(uv.x*11.))*(1.-smoothstep(.46*radius,radius,length(vec3(d,cameraPosition.y))));
        p.y *= smoothstep(.5,2.1,length(vec2(abs(root.x)-29.,root.y)));
        if (abs(root.x)>34.8 || abs(root.y)>24.8) p.y=0.;
        colour = texture2D(turf,p.xz/vec2(70.,-50.)+.5).rgb * (1.03+position.y*12.);
        gl_Position = projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `varying vec3 colour;
      varying vec2 leaf;
      uniform sampler2D tuft;
      void main(){
        vec4 sampleLeaf = texture2D(tuft,leaf);
        if (sampleLeaf.a < .46) discard;
        gl_FragColor=vec4(colour*(.36+.84*sampleLeaf.r),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const grass = new THREE.Mesh(geo,mat);
  grass.frustumCulled = false;
  grass.onBeforeRender = (_, __, camera) => geo.setDrawRange(0, camera.position.y >= 5 ? 0 : Infinity);
  return grass;
}

// Ombre secondarie dei quattro gruppi di proiettori, un unico disegno morbido.
export function lightShadows(scene: THREE.Scene, texture: THREE.Texture) {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({map:texture,transparent:true,opacity:.22,depthWrite:false}), 4*32);
  mesh.name = 'floodlight-shadows';
  mesh.frustumCulled = false;
  scene.add(mesh);
  const marker = new THREE.Object3D();
  return (match: Match) => {
    let n = 0;
    for (const a of match.actors) {
      if (!a.active || a.pos.y > .18 || Math.abs(a.pos.z)>W/2+1 || Math.abs(a.pos.x)>L/2+1) continue;
      for (const x of [-1,1]) for (const z of [-1,1]) {
        const dx = (a.pos.x-x*40)*.028, dz = (a.pos.z-z*33)*.028;
        marker.position.set(a.pos.x+dx*.6,.011,a.pos.z+dz*.6);
        marker.rotation.y = Math.atan2(dx,dz);
        marker.scale.set(.92,1,1.85*Math.hypot(dx,dz)+.5);
        marker.updateMatrix();
        mesh.setMatrixAt(n++,marker.matrix);
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  };
}
