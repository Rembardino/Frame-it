import * as THREE from 'three';
import {GLTFLoader, type GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import type {Species} from '../sim/fauna';
import type { AnimalGround } from './animalGround';
import { SPORT } from '../config';
import { AnimalRig } from './animalMotion';

const urls=import.meta.glob('../assets/animals/*.glb',{eager:true,query:'?url',import:'default'}) as Record<string,string>;
const templates=new Map<string,GLTF>();
type ImportedSpecies = Exclude<Species,'fox'|'whale'|'dolphin'>;
const pending = new Map<string,Promise<void>>();

// Anche i percorsi all'aperto hanno tribune per le sorprese.
function roster(): ImportedSpecies[] {
  const ids: ImportedSpecies[] = ['dog','gull'];
  if (SPORT === 'ciclismo') ids.push('cow','deer','birds','eagle');
  if (SPORT === 'golf') ids.push('rabbit','deer','birds','duck');
  return ids;
}

export function loadAnimalModels(ids = roster()) {
  return Promise.all(ids.map(id => {
    if (!pending.has(id)) {
      const url = urls[`../assets/animals/${id}.glb`];
      pending.set(id,new GLTFLoader().loadAsync(url).then(gltf => { templates.set(id,gltf); }));
    }
    return pending.get(id);
  }));
}

// Solo la casella del mantello cambia orientamento. Il muso resta rosa.
const coats: THREE.BufferGeometry[]=[];
function cowCoat(mesh:THREE.SkinnedMesh,index:number){
  const k=index%4;
  if(!coats[k]){
    const g=coats[k]=(coats[0]??mesh.geometry).clone(),uv=g.getAttribute('uv');
    for(let i=0;i<uv.count;i++){
      const u=uv.getX(i)*3,v=uv.getY(i)*4-1;
      if(u<1 && v>0 && v<1)uv.setXY(i,(k%2?1-u:u)/3,(1+(k>=2?1-v:v))/4);
    }
  }
  mesh.geometry=coats[k];
  const material=mesh.material as THREE.MeshStandardMaterial;
  if(!material.userData.coat){
    mesh.material=material.clone();
    mesh.material.userData.coat=true;
    mesh.material.onBeforeCompile=shader=>{
      shader.uniforms.brown=mesh.userData.brown;
      shader.fragmentShader='uniform float brown;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        if ((vMapUv.y>.25 && vMapUv.y<.5 || vMapUv.y>.75) && vMapUv.x<.66)
          diffuseColor.rgb += brown * (1.-smoothstep(.02,.4,diffuseColor.r)) * vec3(.24,.065,.016);`).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        if (vMapUv.x>.95 && vMapUv.y>.25 && vMapUv.y<.5) roughnessFactor=.28;`);
    };
    mesh.userData.brown={value:0};
  }
  mesh.userData.brown.value=k===2?1:0;
}

export class AnimalModel {
  readonly root=new THREE.Group();
  readonly model: THREE.Group;
  private deer?: THREE.SkinnedMesh;
  private fold?: number[];
  private coat?: THREE.SkinnedMesh;
  private variant = -1;
  private rig?: AnimalRig;
  private mixer?: THREE.AnimationMixer;
  private actions: THREE.AnimationAction[] = [];
  private feet: THREE.Bone[] = [];

  constructor(template: GLTF, private species: ImportedSpecies) {
    this.model = clone(template.scene) as THREE.Group;
    this.root.name = species === 'dog' ? 'trail-dog' : `animated-${species}`;
    this.root.userData.animal = species;
    this.model.traverse(o => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      mesh.castShadow = species !== 'birds';
      mesh.frustumCulled = false;
      if (species === 'cow') this.coat = mesh;
      if (species === 'gull') this.fold = mesh.morphTargetInfluences;
      if (species === 'deer') {
        this.deer = mesh;
        const source = mesh.geometry;
        mesh.geometry = new THREE.BufferGeometry();
        mesh.geometry.setIndex(source.index);
        for (const [key,attr] of Object.entries(source.attributes)) mesh.geometry.setAttribute(key,attr);
      }
      if (species === 'duck') (mesh.material as THREE.Material).alphaTest = .5;
    });
    if (species !== 'duck' && species !== 'eagle') {
      this.rig = new AnimalRig(this.model);
      this.root.add(this.model);
      return;
    }
    const duck = species === 'duck';
    this.mixer = new THREE.AnimationMixer(this.model);
    const clips = duck ? ['idleWater1','idleWaterGoToFly','fly_loop'].map(name=>template.animations.find(c=>c.name===name)!) : template.animations;
    this.actions = clips.map((clip,i) => this.mixer!.clipAction(clip).setEffectiveWeight(i ? 0 : 1).play());
    this.mixer.setTime(0);
    this.model.updateMatrixWorld(true);
    this.feet = (duck ? ['DUCK__L_Thigh','DUCK__R_Thigh'] : ['Bone005','Bone006']).map(n=>this.model.getObjectByName(n) as THREE.Bone);
    const bounds = new THREE.Box3().setFromObject(this.model), size = bounds.getSize(new THREE.Vector3());
    const fit = new THREE.Group();
    fit.scale.setScalar(duck ? .35/size.y : 2/Math.max(size.x,size.z));
    fit.rotation.y = Math.PI/2;
    this.model.position.sub(bounds.getCenter(new THREE.Vector3()));
    fit.add(this.model);
    this.root.add(fit);
  }

  sample(time: number, gait: number, moving: boolean, flying = true, speed = 3, move = +moving, index = 0, flight = +flying, brake = 0, ground?: AnimalGround, graze = 1-move) {
    const species = this.species;
    if (species === 'duck' || species === 'eagle') {
      const {smoothstep} = THREE.MathUtils;
      const t = time+index*.17;
      if (species === 'duck') {
        const rise = smoothstep(time,2.14,2.48)*(1-flight);
        const weights = [1-flight-rise,rise,flight];
        this.actions.forEach((action,i)=>{
          action.time = i===1 ? Math.max(0,time-2.14) : t%action.getClip().duration;
          action.setEffectiveWeight(weights[i]);
        });
      } else {
        const action = this.actions[0], beat = t%6.4;
        const u = smoothstep(beat,3.8,5.1);
        action.time = ((.935+u+.012*Math.sin(3*t))%1)*action.getClip().duration;
      }
      this.mixer!.update(0);
      for (const leg of this.feet) leg.scale.setScalar(species==='duck' ? 1-.77*flight : .29);
      return;
    }
    if (this.coat && this.variant !== index) {
      this.variant=index;
      cowCoat(this.coat,index);
    }
    if (this.deer) {
      this.model.scale.setScalar(index ? .89 : 1);
      this.deer.geometry.setDrawRange(0,index ? this.deer.userData.bodyCount : Infinity);
    }
    if (this.fold) this.fold[0]=1-flight;
    if (species==='gull') return this.rig!.gull(time,flight,brake);
    if (species==='birds') {
      const phase=time*34+index*2.1,beat=THREE.MathUtils.smoothstep(Math.sin(time*4+index),-.75,.18);
      for (const s of [-1,1]) {
        this.rig!.joints['Wing'+s].rotation.x=-s*(.12+beat*.93*Math.sin(phase));
        this.rig!.joints['Tip'+s].rotation.x=s*(.18+beat*.52*Math.cos(phase));
      }
      return;
    }
    this.rig!.walk(species,time+index*2.36,gait,speed,move,index,this.root,graze,ground);
  }
}

export function importedAnimal(species: Species) {
  const template=templates.get(species);
  if (template) return new AnimalModel(template,species as ImportedSpecies);
}

// Lo stormo usa solo la geometria a riposo del modello. Due cerniere per ala
// nello shader, un solo orologio per l'intero gruppo.
export function makeFlock(count:number) {
  const bird=templates.get('birds')?.scene.getObjectByProperty('isSkinnedMesh',true) as THREE.SkinnedMesh;
  if(!bird)return;
  const material=(bird.material as THREE.MeshStandardMaterial).clone();
  const mesh=new THREE.InstancedMesh(bird.geometry,material,count);
  mesh.name='animated-birds';
  mesh.frustumCulled=false;
  const clock={value:0};
  material.onBeforeCompile=shader=>{
    shader.uniforms.flightTime=clock;
    shader.vertexShader=`
      uniform float flightTime;
      mat2 flap(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
    `+shader.vertexShader.replace('#include <beginnormal_vertex>',`
      #include <beginnormal_vertex>
      float i=float(gl_InstanceID), s=sign(position.z);
      float t=flightTime*(1.+.043*sin(4.3*i));
      float phase=t*34.+i*2.1, beat=smoothstep(-.75,.18,sin(t*4.+i));
      float wing=step(-.075,position.x)*smoothstep(.026,.06,abs(position.z));
      mat2 arm=flap(-s*(.12+beat*.93*sin(phase))*wing);
      mat2 tip=flap(s*(.18+beat*.52*cos(phase))*step(.134,abs(position.z)));
      objectNormal.yz=arm*tip*objectNormal.yz;
    `).replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec2 elbow=vec2(.018,s*.133), shoulder=vec2(.005,s*.026);
      transformed.yz=shoulder+arm*(elbow-shoulder+tip*(position.yz-elbow));
    `);
  };
  return {mesh,clock};
}
