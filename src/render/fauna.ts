/** Animali di scena e stormi. I pool sono riutilizzati anche nei replay. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BODY, type Species } from '../sim/fauna';
import type { Match } from '../sim/match';
import {makeFlock,importedAnimal,loadAnimalModels,type AnimalModel} from './animalModels';
import { routePose } from './animalMotion';
import { SPORT } from '../config';
import { AnimalGround, prepareGround } from './animalGround';

type Part = [THREE.BufferGeometry, number];
const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
const ball = (rx: number, ry: number, rz: number, x: number, y: number, z: number) => new THREE.SphereGeometry(1, 9, 6).scale(rx, ry, rz).translate(x, y, z);
const stick = (r: number, len: number, x: number, y: number, z: number, rotZ = 0) =>
  new THREE.CylinderGeometry(r * 0.8, r, len, 6).translate(0, -len / 2, 0).rotateZ(rotZ).translate(x, y, z);

function mesh(parts: Part[]) {
  const geometries = parts.map(([g, color]) => {
    const flat = g.toNonIndexed(); g.dispose();
    const c = new THREE.Color(color), values = new Float32Array(flat.attributes.position.count * 3);
    for (let i = 0; i < values.length; i += 3) { values[i] = c.r; values[i + 1] = c.g; values[i + 2] = c.b; }
    flat.setAttribute('color', new THREE.BufferAttribute(values, 3));
    return flat;
  });
  const m = new THREE.Mesh(mergeGeometries(geometries)!, material);
  geometries.forEach((g) => g.dispose());
  m.castShadow = true;
  return m;
}

interface View { root: THREE.Group; legs: THREE.Object3D[]; asset?: AnimalModel }

/** Quadrupede: corpo, collo e testa, quattro zampe che oscillano. */
function quadruped(species: Species): View {
  const P = { leg: 0.24, neck: 0.1, head: 0.09, color: 0xd2691e, belly: 0xf3eadb };
  const L = BODY[species].len, y = P.leg + L * 0.17, root = new THREE.Group();
  const front = L * 0.42, headY = y + P.neck + P.head * 0.6;
  const parts: Part[] = [
    [ball(L * 0.5, L * 0.19, L * 0.16, 0, y, 0), P.color],
    [ball(L * 0.38, L * 0.1, L * 0.12, 0, y - L * 0.08, 0), P.belly],
    [stick(L * 0.07, P.neck + 0.05, front, headY - P.head * 0.4, 0, 0.5), P.color],
    [ball(P.head * 1.6, P.head, P.head, front + P.head, headY, 0), P.color],
    [ball(P.head * 0.6, P.head * 0.55, P.head * 0.55, front + P.head * 2.4, headY - P.head * 0.3, 0), 0x2a2420],
  ];
  for (const s of [-1, 1]) {
    const ear = 0.06;
    parts.push([ball(0.02, ear, 0.03, front + P.head * 0.6, headY + P.head + ear * 0.7, s * P.head * 0.5), P.color]);
  }
  parts.push([ball(0.22, 0.07, 0.07, -L * 0.62, y, 0), P.color], [ball(0.07, 0.05, 0.05, -L * 0.82, y - 0.02, 0), 0xf3eadb]);
  root.add(mesh(parts));
  const legs: THREE.Object3D[] = [];
  for (const [x, z] of [[L * 0.3, L * 0.1], [L * 0.3, -L * 0.1], [-L * 0.3, L * 0.1], [-L * 0.3, -L * 0.1]]) {
    const leg = new THREE.Group(); leg.position.set(x, P.leg, z);
    leg.add(mesh([[stick(L * 0.045, P.leg, 0, 0, 0), P.color], [ball(L * 0.04, 0.025, L * 0.04, 0, -P.leg + 0.02, 0), 0x2a2420]]));
    root.add(leg); legs.push(leg);
  }
  return { root, legs };
}

/** Delfino o balena: corpo affusolato, pinna dorsale, coda. */
function swimmer(species: Species): View {
  const L = BODY[species].len, whale = species === 'whale', dark = whale ? 0x2c3640 : 0x7d8b99, root = new THREE.Group();
  root.add(mesh([
    [ball(L * 0.5, L * 0.12, L * 0.12, 0, 0, 0), dark],
    [ball(L * 0.36, L * 0.07, L * 0.09, 0.02, -L * 0.06, 0), 0xe6e9ec],
    [new THREE.ConeGeometry(L * 0.05, L * 0.12, 4).translate(-L * 0.05, L * 0.15, 0), dark],
    [new THREE.BoxGeometry(L * 0.08, 0.04 * L / 2.4, L * 0.32).translate(-L * 0.55, 0, 0), dark],
    [ball(L * 0.08, L * 0.03, L * 0.04, L * 0.52, -L * 0.02, 0), dark],
    ...(whale ? [-1, 1].map((s): Part => [new THREE.BoxGeometry(L * 0.18, 0.15, L * 0.06).translate(L * 0.15, -L * 0.07, s * L * 0.13), dark]) : []),
  ]));
  return { root, legs: [] };
}

export class FaunaViews {
  private ground = new WeakMap<object,AnimalGround>();
  private groundReady = false;
  private flock?: ReturnType<typeof makeFlock>;
  private transform = new THREE.Object3D();
  private pools = new Map<Species, View[]>();
  readonly ready=loadAnimalModels();

  constructor(private scene: THREE.Scene) {}

  private take(species: Species, used: Map<Species, number>) {
    const pool = this.pools.get(species) ?? [];
    this.pools.set(species, pool);
    const k = used.get(species) ?? 0;
    used.set(species, k + 1);
    if (!pool[k]) {
      const asset = importedAnimal(species);
      const v = asset ? { root: asset.root, legs: [], asset } : BODY[species].swim ? swimmer(species) : species === 'fox' ? quadruped(species) : undefined;
      if (!v) { used.set(species,k); return; }
      v.root.rotation.order = 'YXZ';
      this.scene.add(v.root);
      pool[k] = v;
    }
    pool[k].root.visible = true;
    return pool[k];
  }

  update(match: Match) {
    const used = new Map<Species, number>(), fauna = match.fauna, time = match.time;
    if (!this.groundReady) { this.groundReady = true; prepareGround(this.scene); }
    if(this.flock)this.flock.mesh.visible=false;
    for (const a of fauna.list) {
      if(a.species==='birds'){
        if(time<a.t0 || time>fauna.end(a))continue;
        if(!this.flock || this.flock.mesh.instanceMatrix.count<a.n){
          if(this.flock){this.scene.remove(this.flock.mesh);this.flock.mesh.dispose();this.flock.mesh.material.dispose();}
          this.flock=makeFlock(Math.max(22,a.n));
          if(!this.flock)continue;
          this.scene.add(this.flock.mesh);
        }
        const {mesh,clock}=this.flock;
        const p=fauna.at(a,0,time),pose=routePose(fauna,a,0,time,p.gait);
        this.transform.rotation.set(0,-pose.heading,pose.pitch,'YXZ');
        for(let i=0;i<a.n;i++){
          this.transform.position.copy(i?fauna.at(a,i,time).pos:p.pos);
          this.transform.updateMatrix();
          mesh.setMatrixAt(i,this.transform.matrix);
        }
        clock.value=time-a.t0;
        mesh.count=a.n;
        mesh.visible=mesh.instanceMatrix.needsUpdate=true;
        continue;
      }
      for (let i = 0; i < a.n; i++) {
        const p = fauna.at(a,i,time);
        if (!p.visible) continue;
        const v = this.take(a.species,used);
        if (!v) continue;
        v.root.position.copy(p.pos);
        if (!v.asset) {
          const q = fauna.at(a,i,time+.08).pos, moving = q.distanceTo(p.pos)>.01;
          const pitch = BODY[a.species].swim ? Math.atan2(q.y-p.pos.y,Math.max(.01,Math.hypot(q.x-p.pos.x,q.z-p.pos.z))) : 0;
          v.root.rotation.set(0,-p.heading,THREE.MathUtils.clamp(pitch,-1.2,1.2));
          const phase = p.gait*Math.PI*2;
          v.legs.forEach((leg,k)=>{ leg.rotation.z = moving ? Math.sin(phase+[0,Math.PI,Math.PI,0][k])*.5 : 0; });
          if (a.species==='fox') v.root.position.y += Math.abs(Math.sin(phase))*BODY.fox.h*.04;
          continue;
        }
        const t=time-a.t0, pose=routePose(fauna,a,i,time,p.gait);
        let flight=pose.flight, brake=0, bank=0;
        if (a.species==='gull') {
          const stop=a.keys.findIndex((key,k)=>k>0 && key.p.distanceTo(a.keys[k-1].p)<.01);
          if (stop>0) {
            const land=a.keys[stop-1].t,leave=a.keys[stop].t;
            flight=1-THREE.MathUtils.smoothstep(t,land-.28,land);
            if (stop<a.keys.length-1) flight+=THREE.MathUtils.smoothstep(t,leave,leave+.28);
            // La chiave indica 1,92 m nominali. In posa d'attesa i capelli dello
            // spettatore arrivano circa 7 cm più in basso del riferimento.
            if (stop<a.keys.length-1) v.root.position.y-=.07*(1-flight);
            if (t<=land) brake=THREE.MathUtils.smoothstep(t,land-.55,land-.20)*flight;
          }
        } else if (a.species==='eagle') {
          const turn=routePose(fauna,a,i,time+.5,p.gait).heading-routePose(fauna,a,i,time-.5,p.gait).heading;
          bank=.41*Math.sin(turn)+.042*Math.sin(2*t);
        }
        v.root.rotation.set(bank,-pose.heading,pose.pitch*flight*(1-brake)+brake*.13);
        // Il cane delle tribune segue invece la quota del corridoio.
        let ground;
        if (SPORT==='ciclismo' && (a.species==='cow' || a.species==='deer' || (a.species==='dog' && a.keys.length===3)) && match.sportSimulation) {
          ground=this.ground.get(a);
          if (!ground) this.ground.set(a,ground=new AnimalGround(this.scene,a.keys));
          ground.align(v.root,pose.heading);
        }
        v.asset.sample(t,pose.cycle,pose.move>0,flight>0,pose.speed,pose.move,i,flight,brake,ground,pose.graze);
      }
    }
    for (const [species, pool] of this.pools) pool.forEach((v, k) => { if (k >= (used.get(species) ?? 0)) v.root.visible = false; });
  }
}
