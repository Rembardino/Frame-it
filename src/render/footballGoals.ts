import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import type { Match } from '../sim/match';

const { goalWidth: width, goalHeight: height, length } = CONFIG.pitch;
const depth = 1.48;

function cord() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#59616b'; g.lineWidth = 3.8; g.strokeRect(0,0,64,64);
  g.strokeStyle = '#fffbed'; g.lineWidth = 2.7; g.strokeRect(0,0,64,64);
  g.fillStyle = '#eee9d9';
  for (const x of [0,64]) for (const y of [0,64]) {
    g.beginPath(); g.arc(x,y,3.8,0,2*Math.PI); g.fill();
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// Quattro pannelli cuciti. u va dalla linea alla rete di fondo, v da terra
// alla traversa, w dal palo sinistro al destro. Stessa funzione sui bordi comuni.
function pocket(side: number) {
  const points: number[] = [], uv: number[] = [], indices: number[] = [];
  function panel(nx: number, ny: number, coord: (a:number,b:number) => number[]) {
    const start = points.length/3;
    for (let j=0; j<=ny; j++) for (let i=0; i<=nx; i++) {
      const [u,v,w] = coord(i/nx,j/ny);
      const span = 4*w*(1-w), top = 4*u*(1-u), back = 4*v*(1-v);
      const x = u*(depth-.40*v) - back*u*(.06+.16*span);
      const y = v*(height - .12*u - .16*top - .14*u*span);
      const z = (w-.5)*(width + .12*top*back);
      points.push(side*x,y,z);
      uv.push(i,j);
      const k = start + i + j*(nx+1);
      if (i*j) indices.push(k-nx-2,k-1,k,k-nx-2,k,k-nx-1);
    }
  }
  panel(36,13,(w,v)=>[1,v,w]);
  panel(36,8,(w,u)=>[u,1,w]);
  for (const w of [0,1]) panel(8,13,(u,v)=>[u,v,w]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);
  return geo;
}

export class Goals extends THREE.Group {
  private hit = new THREE.Vector4(0,0,0,-10);
  private now = {value:0};

  constructor() {
    super();
    const cloth = new THREE.MeshBasicMaterial({map:cord(),side:THREE.DoubleSide,transparent:true,depthWrite:false,opacity:.87});
    cloth.forceSinglePass = true;
    cloth.onBeforeCompile = shader => {
      shader.uniforms.contact = {value:this.hit};
      shader.uniforms.seconds = this.now;
      shader.vertexShader = 'uniform vec4 contact; uniform float seconds;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float d = length(position.yz-contact.yz);
        float t = seconds-contact.w-.105-.047*d;
        if(t>0. && t<1.6 && modelMatrix[3].x*contact.x>0.){
          float loose = smoothstep(0.,.78,abs(position.x))*smoothstep(0.,.36,position.y);
          float kick = sin(17.*t)*exp(-4.1*t)*exp(-.95*d*d);
          float ripple = sin(22.*t-2.*d)*exp(-3.3*t-.68*d);
          transformed.x += sign(contact.x)*loose*(.84*kick+.18*ripple);
          transformed.y += loose*.13*ripple;
        }`);
    };
    const pieces: THREE.BufferGeometry[] = [];
    for (const side of [-1,1]) {
      const x = side*length/2;
      for (const z of [-width/2,width/2]) {
        pieces.push(new THREE.CylinderGeometry(.057,.057,height,16).translate(x,height/2,z));
        pieces.push(new THREE.CylinderGeometry(.027,.027,depth,8).rotateZ(Math.PI/2).translate(x+side*depth/2,.03,z));
      }
      pieces.push(new THREE.CylinderGeometry(.058,.058,width+.115,16).rotateX(Math.PI/2).translate(x,height,0));
      pieces.push(new THREE.CylinderGeometry(.027,.027,width,8).rotateX(Math.PI/2).translate(x+side*depth,.03,0));
      const net = new THREE.Mesh(pocket(side),cloth);
      net.position.x = x;
      this.add(net);
    }
    const posts = new THREE.Mesh(mergeGeometries(pieces)!,new THREE.MeshStandardMaterial({color:0xf9f8ef,roughness:.43}));
    posts.castShadow = true;
    this.add(posts);
  }

  strike(at: THREE.Vector3, time: number) {
    this.hit.set(at.x,Math.max(.26,at.y*.52),at.z*.93,time);
  }

  update(match: Match) {
    this.now.value = match.time;
    // Un replay ricostruito senza audio entra nella rete con la stessa traiettoria.
    const ball = match.ball.pos, past = Math.abs(ball.x)-length/2;
    if (past>0 && past<1.3 && Math.abs(ball.z)<width/2 && ball.y<height &&
        (match.time<this.hit.w || match.time-this.hit.w>1.8)) {
      this.strike(ball, match.time-past/5.2);
    }
  }
}
