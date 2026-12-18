import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SeatRow } from './stage';

// The operator's bank is scenery only. Secret moments must remain in front of the camera.
export function operatorSeats(): SeatRow[] {
  const rows = [];
  for (let i=0; i<6; i++) for (let j=0; j<5; j++) {
    const x = -37 + j*15.02, y = .6+.5*i, z = 26.45+i*.9;
    rows.push({from:new THREE.Vector3(x,y,z),to:new THREE.Vector3(x+13.92,y,z),facing:Math.PI/2,team:-1});
  }
  return rows;
}

function banners() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 512;
  const g = canvas.getContext('2d')!;
  const labels = ['PORTO LUCE','RIVA NORD','ARCO ROSSO','VIA DEL FARO'];
  const strips: THREE.BufferGeometry[] = [];
  labels.forEach((text,i) => {
    const a = ['#fa772b','#1c2231','#a31234','#eee1bf'][i], b = ['#171c27','#ffa337','#fff6da','#202537'][i];
    g.fillStyle = a; g.fillRect(0,i*128,1024,128);
    g.fillStyle = b; g.font = '900 98px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text,512,i*128+69,688);
    for (let j=0; j<4; j++) for (let k=0; k<5; k++) if ((j+k)%2===0) {
      g.fillRect(k*32,i*128+j*32,32,32);
      g.fillRect(992-k*32,i*128+j*32,32,32);
    }
    for (let x=0; x<1024; x+=2) {
      g.fillStyle = 'rgba(0,0,0,'+(.11+.07*Math.sin(x*.087)+.04*Math.sin(x*.29))+')';
      g.fillRect(x,i*128,2,128);
    }
  });
  const put = (label:number,x:number,y:number,z:number,angle:number) => {
    const banner = new THREE.PlaneGeometry(8.7,1.08,36,3);
    const {position:p,uv} = banner.attributes;
    for (let i=0;i<p.count;i++) {
      const t = uv.getX(i);
      uv.setY(i,(3-label+.02+uv.getY(i)*.96)*.25);
      p.setY(i,p.getY(i)-.12*Math.sin(Math.PI*t));
      p.setZ(i,.051*Math.sin(t*46)+.029*Math.sin(t*83));
    }
    strips.push(banner.rotateY(angle).translate(x,y,z));
  };
  for (const side of [-1,1]) {
    for (const x of [-29,-8,8,29]) put(x<0 ? 0 : 1,x,1.19,side*25.8,side>0?Math.PI:0);
    for (const z of [-14,0,14]) put(side>0?2:0,side*35.8,1.22,z,-side*Math.PI/2);
    put(side>0?2:3,side*42.69,4.7,0,-side*Math.PI/2);
  }
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(mergeGeometries(strips)!,new THREE.MeshBasicMaterial({map}));
}

// One batch for concrete, coloured trim and steel, and one for the luminous surfaces.
export function terraces(halo: THREE.Texture) {
  const group = new THREE.Group();
  const solid: THREE.BufferGeometry[] = [], bright: THREE.BufferGeometry[] = [], glows: THREE.BufferGeometry[] = [];
  const steel = 0x576473, dark = 0x212937, cement = 0x676863, rail = 0xbac0bd;
  function paint(geo: THREE.BufferGeometry, tint: number, lit = false) {
    const rgb = new THREE.Color(tint), colours = new Float32Array(geo.attributes.position.count*3);
    for (let i=0;i<colours.length;i+=3) rgb.toArray(colours,i);
    geo.setAttribute('color',new THREE.BufferAttribute(colours,3));
    (lit ? bright : solid).push(geo);
  }
  const box = (tint:number,x:number,y:number,z:number,w:number,h:number,d:number,lit=false) =>
    paint(new THREE.BoxGeometry(w,h,d).translate(x,y,z),tint,lit);
  function bar(tint:number, r:number, x:number,y:number,z:number, x1:number,y1:number,z1:number) {
    const dir = new THREE.Vector3(x1-x,y1-y,z1-z);
    const beam = new THREE.BoxGeometry(r,dir.length(),r);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());
    paint(beam.applyQuaternion(q).translate((x+x1)/2,(y+y1)/2,(z+z1)/2),tint);
  }

  for (let i=0;i<6;i++) {
    const top = .6+.5*i;
    box(cement,0,top/2,26.45+i*.9,76,top,.9);
  }
  box(steel,0,2.4,32.1,76,4.8,1.4);
  box(rail,0,1.6,26,76,.055,.055);
  for (let x=-38;x<=38;x+=2) box(rail,x,1.1,26,.046,1,.046);

  // Back wall, warm light spilling above the exits.
  box(0x41434c,0,6.98,-35.92,76,2.52,.23);
  for (let j=0;j<12;j++) {
    const x=-35.75+j*6.5;
    box(0x242932,x,5.51,-35.48,2.18,1.77,.08);
    box(0x605049,x,5.47,-35.42,1.83,1.69,.06);
    box(0x1d2434,x,5.37,-35.37,1.54,1.46,.06);
    glows.push(new THREE.PlaneGeometry(5.2,3.8).translate(x,6.34,-35.25));
  }

  // The roof is open over the operator. The opposite bank has deep cantilevers.
  box(steel,0,8.35,-30.8,78,.2,11.6);
  box(dark,0,7.63,-25.1,78,.15,.22);
  box(steel,0,8.17,-25.1,78,.27,.25);
  box(0x87c3e3,0,8.18,-24.95,78,.045,.04,true);
  for (let j=0;j<=12;j++) {
    const x=-39+6.5*j;
    box(steel,x,5,-35.8,.22,6.6,.24);
    bar(steel,.14,x,6.83,-35.7,x,7.65,-25.1);
    bar(steel,.12,x,6.83,-35.7,x,8.28,-30);
    box(dark,x,7.86,-25.09,.11,.68,.18);
    if (j===12) break;
    for (let i=0;i<4;i++) {
      const a=x+i*1.625;
      bar(rail,.065,a,i%2?8.16:7.66,-25.1,a+1.625,i%2?7.66:8.16,-25.1);
    }
    box(dark,x+3.25,7.51,-24.94,2.25,.43,.27);
    for (let k=0;k<5;k++) box(0xe4f6ff,x+2.42+.415*k,7.48,-24.78,.34,.27,.09,true);
    glows.push(new THREE.PlaneGeometry(5.1,2.8).translate(x+3.25,7.48,-24.69));
    box(0xffcb82,x+3.25,6.34,-35.43,1.35,.13,.16,true);
    box(steel,x,6.37,-35.39,.14,3.24,.17);
    box(steel,x,7.77,-29.85,.1,.11,9.52);
  }
  for (let k=0;k<5;k++) box(steel,0,8.16,-26.4-k*1.85,78,.15,.1);

  for (const s of [-1,1]) {
    // End stands, upper guardrails and floodlit exits.
    box(steel,s*43.03,5.53,0,.24,.34,44);
    box(rail,s*42.96,5.78,0,.05,.055,44);
    for (let z=-21; z<22; z+=6) {
      box(steel,s*42.94,4.39,z,.14,2.82,.14);
      box(0xffcc89,s*42.82,5.36,z, .22,.16,1.24,true);
    }
    for (const z of [-7.18,7.18]) {
      bar(rail,.06,s*36.46,1.36,z,s*40.95,3.86,z);
      for (let j=0;j<6;j++) box(0xe1b469,s*(36.06+.9*j),.62+.5*j,z,.09,.04,1.03);
    }
    for (const x of [-22.53,-7.51,7.51,22.53]) {
      const n = s>0?6:9;
      bar(rail,.065,x,1.37,s*26.45,x,1.37+.5*(n-1),s*(26.45+.9*(n-1)));
      for (let j=0;j<n;j++) {
        const y=.6+.5*j, z=s*(26.45+j*.9);
        box(0xd9b570,x,y+.05,z-s*.38,1.04,.04,.11);
        if (j%3===0 || j===n-1) box(rail,x,y+.38,z,.055,.79,.055);
      }
    }

    // Ribbed dugouts and padded seats, on the apron between the LEDs and grass.
    const bx=s*18;
    for (let i=-3;i<=3;i++) {
      const x=bx+i*.95;
      box(steel,x,.56,-25.06,.05,1.12,.05);
      for (let j=0;j<6;j++) {
        const a=j*Math.PI/6, b=a+Math.PI/6;
        bar(rail,.046,x,1.05+1.06*Math.sin(a),-24+1.06*Math.cos(a),x,1.05+1.06*Math.sin(b),-24+1.06*Math.cos(b));
      }
    }
    box(dark,bx,2.04,-23.53,5.84,.23,.09);
    box(s<0?0xfd7927:0xdd3044,bx,2.15,-23.5,5.84,.058,.08);
    for (let k=-3;k<=3;k++) box(s<0?0xc95818:0xb12b3a,bx+k*.74,.99,-24.24,.57,.72,.24);

    for (const z of [-14,12]) {
      box(dark,s*31.7,.22,z,.39,.44,.38);
      box(0xff9623,s*31.7,.47,z,.43,.085,.42);
      for (let j=0;j<7;j++) bar(0x181921,.034,s*(32.3+.16*Math.sin(j)),.025,z+j*.82,
        s*(32.3+.16*Math.sin(j+1)),.025,z+(j+1)*.82);
    }
    // Close the corners behind the end banks, below the line of sight.
    for (const z of [-1,1]) {
      box(cement,s*40.35,1.49,z*24.1,6,2.98,4.35);
      box(steel,s*39.5,3.7,z*26.24,7.6,1.48,.24);
      box(steel,s*43.18,3.7,z*24,.23,1.48,4.64);
      box(rail,s*39.65,3.74,z*22.2,6.8,.05,.06);
      for (let k=0;k<4;k++) box(rail,s*(36.29+k*2.24),3.36,z*22.2,.045,.76,.045);
      box(steel,s*39.65,2.2,z*21.88,6.8,.92,.16);
      box(0xe9a456,s*39.65,2.63,z*21.77,6.8,.065,.09,true);
    }
  }
  // The passage opens at the corner beside the end bank, off the sightlines to the first row.
  const entrance = solid.length, light = bright.length;
  for (const s of [-1,1]) {
    // Backlit tunnel and its retractable ribs.
    box(dark,s*1.75,1.35,-24.74,.22,2.7,2.85);
    for (let j=0;j<5;j++) box(steel,s*1.56,1.33,-25.9+j*.63,.15,2.68,.17);
  }
  box(dark,0,2.72,-24.74,3.72,.26,2.85);
  box(0x070b12,0,1.28,-25.85,3.41,2.56,.09);
  box(0xffad48,0,2.54,-23.32,3.52,.092,.1,true);
  box(0x4bd697,0,2.79,-23.28,.65,.2,.08,true);
  for (const item of [...solid.slice(entrance), ...bright.slice(light)]) {
    item.translate(0,0,24.74).rotateY(-Math.PI/4).translate(34.62,0,-22.42);
  }
  group.add(new THREE.Mesh(mergeGeometries(solid)!, new THREE.MeshLambertMaterial({vertexColors:true,emissive:0x151926})),
    new THREE.Mesh(mergeGeometries(bright)!, new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false})),
    new THREE.Mesh(mergeGeometries(glows)!, new THREE.MeshBasicMaterial({map:halo,color:0xbce0ff,opacity:.54,
      transparent:true,blending:THREE.AdditiveBlending,depthWrite:false})),banners(),cityBlocks());
  return group;
}

// A low skyline hides the outside edge of the service yard in elevated shots.
function cityBlocks() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d')!;
  let seed = 59;
  const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  for (let layer=0;layer<3;layer++) {
    for (let x=0;x<c.width;) {
      const w = 34+Math.floor(random()*75), y = 16+Math.floor(random()*65)+layer*53;
      g.fillStyle = ['#414265','#30334d','#242c43'][layer];
      g.fillRect(x,y,w,256-y);
      g.fillRect(x+6,y-9,w*.37,9);
      g.fillStyle = '#22283e'; g.fillRect(x+w*.68,y,w*.32,256-y);
      for (let i=5;i<w-9;i+=10) for (let j=y+8;j<250;j+=13) {
        const lamp = random();
        g.fillStyle = lamp<.035?'#dfa474':lamp<.11?'#8f8091':'#202537';
        g.fillRect(x+i,j,5,6);
      }
      x+=w;
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping; map.repeat.x=6; map.colorSpace = THREE.SRGBColorSpace;
  const city = new THREE.Mesh(new THREE.CylinderGeometry(82,82,17,48,1,true),
    new THREE.MeshBasicMaterial({map,side:THREE.BackSide,alphaTest:.4,fog:false,toneMapped:false}));
  city.position.y=7.8;
  return city;
}
