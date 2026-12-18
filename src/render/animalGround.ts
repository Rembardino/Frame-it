import * as THREE from 'three';
import { terrainHeight } from '../sim/sports/cyclingRoute';

// Riquadro (minimo e massimo di x e z) di ogni gruppo di triangoli vicini: quando appare un
// animale si leggono solo i gruppi attorno al percorso, non i 400.000 triangoli della tappa.
const GROUP = 128 * 3;
const bounds = new WeakMap<THREE.BufferGeometry, Float32Array>();
function groups(g: THREE.BufferGeometry) {
  let box = bounds.get(g);
  if (box) return box;
  const v = g.getAttribute('position').array, ids = g.index?.array, count = ids?.length ?? v.length/3;
  bounds.set(g,box = new Float32Array(Math.ceil(count/GROUP)*4));
  for (let k=0; k<box.length; k+=4) {
    let x0=Infinity, x1=-Infinity, z0=Infinity, z1=-Infinity;
    for (let i=k/4*GROUP, end=Math.min(count,i+GROUP); i<end; i++) {
      const a=(ids ? ids[i] : i)*3, x=v[a], z=v[a+2];
      if(x<x0)x0=x; if(x>x1)x1=x; if(z<z0)z0=z; if(z>z1)z1=z;
    }
    box[k]=x0; box[k+1]=x1; box[k+2]=z0; box[k+3]=z1;
  }
  return box;
}
// Il terreno è segnato con userData.ground da chi lo costruisce (render/cycling.ts).
const surfaces = (scene: THREE.Scene) => scene.children.filter(o => o.userData.ground) as THREE.Mesh[];
/** Da chiamare una volta, prima della gara. */
export const prepareGround = (scene: THREE.Scene) => surfaces(scene).forEach(m => groups(m.geometry));

// Il prato è triangolato ogni 10 m, più in basso della funzione analitica.
// Indicizza solo i triangoli attorno al percorso, compresi ghiaia e asfalto.
export class AnimalGround {
  private cells = new Map<number, number[]>();

  constructor(scene: THREE.Scene, keys: {p: THREE.Vector3}[]) {
    const box = new THREE.Box3().setFromPoints(keys.map(k=>k.p)).expandByScalar(8);
    for (const {geometry: g} of surfaces(scene)) {
      const v = g.getAttribute('position').array, ids = g.index?.array, count = ids?.length ?? v.length/3, near = groups(g);
      for (let k=0; k<near.length; k+=4) if (near[k]<=box.max.x && near[k+1]>=box.min.x && near[k+2]<=box.max.z && near[k+3]>=box.min.z)
      for (let i=k/4*GROUP, end=Math.min(count,i+GROUP); i<end; i+=3) {
        const a = (ids ? ids[i] : i)*3, b = (ids ? ids[i+1] : i+1)*3, c = (ids ? ids[i+2] : i+2)*3;
        const x0 = Math.min(v[a],v[b],v[c]), x1 = Math.max(v[a],v[b],v[c]);
        if (x1<box.min.x || x0>box.max.x) continue;
        const z0 = Math.min(v[a+2],v[b+2],v[c+2]), z1 = Math.max(v[a+2],v[b+2],v[c+2]);
        if (z1<box.min.z || z0>box.max.z) continue;
        for (let x=Math.floor(x0/4);x<=Math.floor(x1/4);x++) for(let z=Math.floor(z0/4);z<=Math.floor(z1/4);z++){
          const key=x*4096+z, cell=this.cells.get(key)??[];
          cell.push(v[a],v[a+1],v[a+2],v[b]-v[a],v[b+1]-v[a+1],v[b+2]-v[a+2],v[c]-v[a],v[c+1]-v[a+1],v[c+2]-v[a+2]);
          this.cells.set(key,cell);
        }
      }
    }
  }

  height(x: number, z: number) {
    const cell = this.cells.get(Math.floor(x/4)*4096+Math.floor(z/4));
    let y = -Infinity;
    if (cell) for (let i=0;i<cell.length;i+=9) {
      const dx=x-cell[i], dz=z-cell[i+2], det=cell[i+3]*cell[i+8]-cell[i+6]*cell[i+5];
      const u=(dx*cell[i+8]-dz*cell[i+6])/det, v=(dz*cell[i+3]-dx*cell[i+5])/det;
      if (u>=-1e-6 && v>=-1e-6 && u+v<=1.000001) y=Math.max(y,cell[i+1]+u*cell[i+4]+v*cell[i+7]);
    }
    return y===-Infinity ? terrainHeight(x,z) : y;
  }

  align(root: THREE.Group, h: number) {
    const {x,z}=root.position, dx=Math.cos(h)*.5, dz=Math.sin(h)*.5;
    const pitch=Math.atan(this.height(x+dx,z+dz)-this.height(x-dx,z-dz));
    const roll=Math.atan(this.height(x+dz,z-dx)-this.height(x-dz,z+dx));
    root.rotation.set(roll,-h,pitch);
    root.position.y=this.height(x,z);
  }
}
