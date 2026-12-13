import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import manifest from '../assets/characters/animations.json';
import animationURL from '../assets/characters/animations.bin.gz?url';
import { CONFIG, SPORT } from '../config';
import type { Actor } from '../sim/match';
import type { Athlete } from './athlete';
import { advanceGait, assetMotion, type AssetMotion } from '../animation/assetMotion';
import { netContactPoint } from '../animation/motion';
import { dressUniform, changeUniform } from './uniforms';
import { boxingBoot } from './boxingBoots';
import { boxingGlove } from './equipment';
import { REACH as BOX_REACH } from '../sim/sports/boxing';
import type { TeamKit } from '../teams';
import { styleSkin } from './skin';
import { staffLook } from './staff';
import { riderKit } from './cyclingKit';
import { PlayerAppearance, playerLook } from './playerAppearance';
import { gearBinder, gearGeometry, outfitFor } from './gear';

const urls = import.meta.glob('../assets/characters/*.glb', { eager: true, query: '?url', import: 'default' }) as Record<string,string>;
const loader = new GLTFLoader();
const templates = new Map<string,Promise<THREE.Group>>();
/** Written by scripts/annotate-clips.mjs: loop ground travel, striking hand, catalog where a clip enters or leaves a group. */
type Clip = Omit<typeof manifest.clips[number],'hits'> & { cycle?: number; travel?: number[]; hand?: string; hits?: [number, string][]; since?: number; retired?: Record<string,number>; added?: Record<string,number> };
const pools = new Map<string,Clip[]>();
for (const clip of manifest.clips as unknown as Clip[]) for (const group of clip.groups) pools.set(group,[...(pools.get(group) ?? []),clip]);
/**
 * Boxing: the reaction follows the punch that landed. Before, one of a dozen head hits was picked at random, so a light jab
 * could stagger like a knockout hook and an uppercut could look like a slap from the side.
 */
const HIT_REACTIONS: Record<string,string[]> = {
  // Chosen by eye on artifacts/recoil-sheet.mjs; the generic RPG hits drop the guard and the flailing ones read as a knockout.
  boxingHitLight: ['light_hit_to_head','medium_hit_to_head','medium_hit_to_head_2_'],
  boxingHitSide: ['head_hit_1_','head_hit_2_'],
  boxingHitUpper: ['receive_uppercut_to_the_face','receiving_an_uppercut'],
  boxingHitBody: ['hit_to_body','rib_hit_1_'],
  boxingHitKidney: ['kidney_hit','big_kidney_hit'],
};
for (const [group, ids] of Object.entries(HIT_REACTIONS)) pools.set(group, ids.map(id=>(manifest.clips as unknown as Clip[]).find(c=>c.id===id)).filter((c): c is Clip=>!!c));
export function resolveAssetClip(m: AssetMotion | null) {
  if(!m)return undefined;
  // A saved replay keeps the pool of its own catalog, so the modulo below picks the same clip it did when recorded.
  const catalog=m.catalog??3,pool=(pools.get(m.group)??[]).filter(c=>Math.max(c.since??2,c.added?.[m.group]??0)<=catalog&&!((c.retired?.[m.group]??Infinity)<=catalog));
  return pool.length?pool[((m.variant%pool.length)+pool.length)%pool.length]:undefined;
}
/** The punch of a clip closest to the present moment: seconds into the gesture, and the hand that throws it. */
function nearestHit(clip: Clip|undefined, m: AssetMotion): {at:number;side:'Left'|'Right'}|undefined {
  const side=(hand: string)=>hand.startsWith('Left')?'Left':'Right';
  if(!clip?.hits?.length)return clip?.hand?{at:m.contact*m.duration,side:side(clip.hand)}:undefined;
  const hits=clip.hits.map(([t,hand])=>({at:t*m.duration/clip.duration,side:side(hand)} as const));
  return hits.reduce((a,b)=>Math.abs(m.time-b.at)<Math.abs(m.time-a.at)?b:a);
}
/** Played at their own speed around the contact instead of squeezing the whole clip into the gesture. */
const STRIKES=['boxingJab','boxingHook','boxingBodyJab','footballShot','footballPass','footballFall'];
const REACTIONS=['boxingRecoil','boxingRecoilHead','boxingRecoilBody','boxingBlock',...Object.keys(HIT_REACTIONS)];
/** Expressive gestures keep close to their own pace (at most 1.4× faster or 0.6× slower) instead of filling the pose exactly. */
const NATURAL=/^(celebration|golfVictory|dejected|golfBad|keeperDirect|officialYes|officialPoint|talk|phone|shove|refCount|trip|mascotReact|boxingEntry|entry|footballEntry|footballReceive|footballTrick|footballTurn)$/;
/** Groups whose feet stay on the floor: the root follows the lowest sole. */
const PLANTED=/^(golfDrive|golfChip|golfPutt|idle|sidelineIdle|talk|officialYes|shove|footballIdle|footballWindUp|footballPass|footballShot|boxingJab|boxingBodyJab|boxingHook|boxingCombo|boxingRecoil|boxingRecoilHead|boxingRecoilBody|boxingBlock|boxingSlip|walk|backward|stepLeft|stepRight|backwardSlow|stepLeftSlow|stepRightSlow|keeperIdle|keeperStep|keeperCarry)$/;
/** Seconds a gait takes to fade into the next one (walk, strafe, backpedal, idle...). */
const GAIT_FADE=.24;
const GAIT_POSES=['normal','guard','sprint','celebrate','dance'];
/**
 * Gestures keyed in Blender whose hands are tied to the ball of the simulation (Character.touchBall). both = the two hands (else the
 * striking one, the rig's left); hold = on the ball from the start to the release, always = for the whole gesture (else only around
 * the contact); grip = half the distance between the hands in metres (else the procedural wrists, a shoulder width apart).
 */
const TOUCH: Record<string,{both?:boolean;hold?:boolean;always?:boolean;grip?:number;racket?:boolean}>={
  basketShoot:{both:true,hold:true,grip:.15},basketDunk:{both:true,hold:true,grip:.15},basketPass:{both:true,hold:true,grip:.15},
  basketCatch:{both:true,always:true,grip:.15},
  volleySpike:{},volleyServe:{},volleyBlock:{both:true},volleyDig:{both:true,grip:.05},volleySet:{both:true,grip:.125},
  // racket = the hand also takes the procedural wrist's turn: the strings face the ball the simulation hits.
  tennisForehand:{racket:true},tennisBackhand:{racket:true},tennisServe:{racket:true}};
const live=new WeakMap<Actor,Character>();
/** Kicking foot of each shot/pass clip, measured once on the rig (the supplied kicks mix left- and right-footed takes). */
const kickFeet=new Map<string,'Left'|'Right'>();
const KICKS=/^(footballShot|footballPass)$/;
/**
 * Slerp along the path chosen when the blend started (sign = +1 or -1 on b), without three's "shortest path" test each frame:
 * an arm going from down at the side to overhead turns almost half a circle, and with the test the path flipped half-way
 * through the blend (the arm jumped to the other side of the body). out may be b.
 */
function slerpPath(a: THREE.Quaternion, b: THREE.Quaternion, t: number, sign: number, out: THREE.Quaternion) {
  const bx=b.x*sign,by=b.y*sign,bz=b.z*sign,bw=b.w*sign;
  const cos=THREE.MathUtils.clamp(a.x*bx+a.y*by+a.z*bz+a.w*bw,-1,1);
  if(Math.abs(cos)>.9995)return out.set(a.x+(bx-a.x)*t,a.y+(by-a.y)*t,a.z+(bz-a.z)*t,a.w+(bw-a.w)*t).normalize();
  const theta=Math.acos(cos),sin=Math.sin(theta),wa=Math.sin((1-t)*theta)/sin,wb=Math.sin(t*theta)/sin;
  return out.set(a.x*wa+bx*wb,a.y*wa+by*wb,a.z*wa+bz*wb,a.w*wa+bw*wb).normalize();
}
export const isHumanModel=(name: string)=>['footballer','rpg-boxer','athlete-tee','athlete-polo'].includes(name);
function modelForActor(a: Actor) {
  if(a.look==='mascot')return FANTASY[(a.appearance??a.id)%FANTASY.length];
  const athlete=!['ref','coach','fan','steward','spectator'].includes(a.role);
  if(athlete&&SPORT==='boxe')return 'rpg-boxer';
  // Football kit only for football: T-shirt and shorts elsewhere, polo and trousers for golfers and officials.
  if(athlete&&SPORT==='golf')return 'athlete-polo';
  if(athlete&&SPORT!=='calcio')return 'athlete-tee';
  // Allenatori vestiti per sport (render/staff.ts): giacca, tuta, polo, maglione, secondi della boxe.
  const staff=staffLook(a);if(staff)return staff.model;
  if(a.role==='spectator'||a.role==='fan')return a.id%4===0?'athlete-polo':'athlete-tee';
  if(a.role==='coach'||a.role==='steward'||(a.role==='ref'&&SPORT!=='calcio'))return 'athlete-polo';
  return 'footballer';
}
let animationData: Int16Array;
let library: Promise<void> | undefined;
export function loadAnimations() {
  return library ??= (async () => {
    const response = await fetch(animationURL);
    if (!response.ok) throw new Error(`Animation assets: ${response.status}`);
    const bytes = await response.arrayBuffer(), header=new Uint8Array(bytes,0,2);
    // Static servers may already decompress Content-Encoding:gzip; embedded mobile data URLs do not.
    if(header[0]===0x1f&&header[1]===0x8b){
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      animationData = new Int16Array(await new Response(stream).arrayBuffer());
    } else animationData=new Int16Array(bytes);
  })();
}
export function characterTemplate(name: string) {
  let promise = templates.get(name);
  if (!promise) {
    const url = urls[`../assets/characters/${name}.glb`];
    if (!url) throw new Error(`Unknown character: ${name}`);
    promise = loader.loadAsync(url).then(g => g.scene); templates.set(name,promise);
  }
  return promise;
}

const SHOES = [0xf4efdb,0x20273a,0xff5a1f,0x3ddc84,0xffe14a,0x1fa7ff,0xff3b9a];
const FANTASY = Array.from({length:14},(_,i)=>`human-${i}`);
const facing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/2);
const inverseFacing = facing.clone().invert();
const down = new THREE.Vector3(0,-1,0);
const AXIS_X = new THREE.Vector3(1,0,0);
const hood=(inwards: number)=>{
  const along=new THREE.Vector3(.95,-.31,0).normalize(),palm=new THREE.Vector3(0,-.6,.8*inwards).addScaledVector(along,.6*along.y).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(along.clone().cross(palm),along,palm));
};
const hoodLeft=hood(1),hoodRight=hood(-1);
/** Fascia dei pantaloncini da boxe: chiara sui colori scuri, scura su quelli chiari. */
const bandColour=(shorts: number,gloves?: number)=>{
  const far=gloves!==undefined&&Math.abs((gloves>>16)-(shorts>>16))+Math.abs(((gloves>>8)&255)-((shorts>>8)&255))+Math.abs((gloves&255)-(shorts&255))>90;
  // Del colore dei guantoni quando si stacca dai pantaloncini; altrimenti chiara sugli scuri e scura sui chiari.
  return far?gloves!:((shorts>>16)*.3+((shorts>>8)&255)*.59+(shorts&255)*.11)>150?0x1b1e26:0xf3f0e6;
};
const physiques=new Map<string,THREE.BufferGeometry>();

/** Fingers: share of a full fist that each joint bends (radians at 1), from the knuckle to the tip. */
const CURL: Record<string,number[]>={Thumb:[.3,.5,.6],Index:[1.2,1.45,.8],Middle:[1.3,1.5,.85],Ring:[1.38,1.5,.9],Pinky:[1.45,1.5,.9]};
/**
 * How closed the hands are (0 = flat, 1 = fist) wherever no clip moves the fingers: relaxed at rest, tighter while running, open to play a ball.
 * hold: around a racket, a club or the bars, whatever the clip does with the fingers.
 */
function handShape(a: Actor, carrying: boolean) {
  const athlete=!['ref','coach','fan','steward','spectator'].includes(a.role),v=a.gaitVel??a.vel;
  let left=.27+.4*THREE.MathUtils.smoothstep(Math.hypot(v.x,v.z),1.5,6),right=left,holdLeft=false,holdRight=false;
  if(athlete&&SPORT==='ciclismo'){if(a.pose!=='celebrate'&&a.pose!=='fall'){left=right=.72;holdLeft=holdRight=true;}}
  else if(athlete&&SPORT==='boxe')left=right=1;
  else if(athlete&&SPORT==='tennis'){left=.86;holdLeft=true;}
  else if(athlete&&SPORT==='golf'){left=.9;holdLeft=true;if(['address','swing','practice','putt'].includes(a.pose)){right=.9;holdRight=true;}}
  else if(athlete&&(a.role==='gk'||carrying&&SPORT!=='calcio'||['receive','set','block','spike','shoot','dunk','throw'].includes(a.pose)))left=right=.16;
  return {left,right,holdLeft,holdRight};
}

/**
 * Keeper gloves: the hands of the body mesh padded outwards, so every finger is inside and bends with them. The palm (which faces
 * the floor in the rest pose) is pale latex, the back takes the colour of the material.
 */
function keeperGloves(body: THREE.SkinnedMesh, pad: number) {
  const names=body.skeleton.bones.map(b=>/Hand/.test(b.name)),source=body.geometry,skin=source.getAttribute('skinIndex'),weight=source.getAttribute('skinWeight');
  const inHand=(i: number)=>{let w=0;for(let k=0;k<4;k++)if(names[skin.getComponent(i,k)])w+=weight.getComponent(i,k);return w>.45;};
  const all=source.index!,kept: number[]=[];
  for(let i=0;i<all.count;i+=3){const t=[all.getX(i),all.getX(i+1),all.getX(i+2)];if(t.every(inHand))kept.push(...t);}
  let g=new THREE.BufferGeometry();
  // Plain copies: the model's attributes are interleaved and quantized, and mergeVertices cannot rewrite those.
  for(const [name,size]of [['position',3],['skinIndex',4],['skinWeight',4]] as const){
    const from=source.getAttribute(name),values=kept.flatMap(i=>Array.from({length:size},(_,k)=>from.getComponent(i,k)));
    g.setAttribute(name,new THREE.BufferAttribute(name==='skinIndex'?new Uint16Array(values):new Float32Array(values),size));
  }
  g=mergeVertices(g,1e-5);g.computeVertexNormals();
  const p=g.getAttribute('position'),n=g.getAttribute('normal'),colour=new Float32Array(p.count*3),up=new THREE.Vector3(),toWorld=new THREE.Matrix3().getNormalMatrix(body.matrixWorld);
  for(let i=0;i<p.count;i++){
    up.fromBufferAttribute(n,i);p.setXYZ(i,p.getX(i)+up.x*pad,p.getY(i)+up.y*pad,p.getZ(i)+up.z*pad);
    const palm=up.applyMatrix3(toWorld).normalize().y<-.25;colour.set(palm?[.93,.93,.88]:[1,1,1],i*3);
  }
  g.setAttribute('color',new THREE.BufferAttribute(colour,3));
  return g;
}

interface Joint { bone: THREE.Bone; name: string; rest: THREE.Quaternion; world: THREE.Quaternion; parent: THREE.Quaternion;
  procedural: THREE.Quaternion; source?: THREE.Object3D; position: THREE.Vector3 }

export class Character {
  readonly root = new THREE.Group();
  readonly model: THREE.Group;
  readonly name: string;
  private joints: Joint[] = [];
  private norm: number;
  private q0=new THREE.Quaternion(); private q1=new THREE.Quaternion();
  private modelInverse=new THREE.Quaternion(); private driverInverse=new THREE.Quaternion();
  private poseQ: THREE.Quaternion[] = [];
  /** Procedural pose (with limbs fitted to its contact points) and the previous gesture, for cross-fades. */
  private procQ: THREE.Quaternion[] = [];
  private prevQ: THREE.Quaternion[] = [];
  private hip?: Joint;
  private hipHeight=0;
  private hipUp=new THREE.Vector3(0,1,0);
  private mappings=new Map<string,Map<string,number>>();
  private golfSocket?: THREE.Group;
  private golfClub?: THREE.Object3D;
  private defaultGrip?: THREE.Quaternion;
  private golfGrips=new Map<string,{rotation:THREE.Quaternion;length:number}>();
  private phone?: THREE.Mesh;
  private ankleHeight=0;
  private soles: { mesh:THREE.SkinnedMesh; indices:number[] }[]=[];
  private bootSoles: THREE.Mesh[]=[];
  private wardrobe: Promise<void>[]=[];
  private scale=1;
  private appearance?: PlayerAppearance;
  /** Looping gaits with their weight smoothed in time: the selection (assetMotion) switches at thresholds of speed and direction. */
  private gaits=new Map<string,{motion:AssetMotion;w:number;target:number}>();
  private gaitPose=false;
  private dribble=0;
  private grasp=0;
  /** Where the held ball was last, in the actor's own space: losing it lets the hands go gradually. */
  private held=new THREE.Vector3();
  /** Boxing: the hand of the last punch thrown ('Left' | 'Right'), read by the opponent to know which side the blow came from. */
  private strikeHand: 'Left'|'Right'|undefined;
  /** World turn of the racket hand in the procedural pose (the one whose strings meet the ball), for the tennis clips. */
  private racketGrip=new THREE.Quaternion();
  private fingers: {joint:Joint;index:number;base:THREE.Quaternion;left:boolean;bend:number}[]=[];
  private curled=[-1,-1];
  private gear?: {source:THREE.Group;mesh?:THREE.SkinnedMesh};
  /** What was on screen in the last frame: a new gesture blends in from there, whatever was half-way through. */
  private shownQ: THREE.Quaternion[] = [];
  private fromQ: THREE.Quaternion[] = [];
  /** Per joint: which way round the blend from fromQ goes (0 = not chosen yet), and the signed target of the last frame. */
  private fromSign: number[] = [];
  private fromTarget: THREE.Quaternion[] = [];
  private shown={time:NaN,hip:0,floor:0,blend:Infinity};
  private from={mode:0,hip:0,floor:0};
  /** The live memory, set aside while a recorded frame is shown (replay, album thumbnail, photo of a missed moment). */
  private aside: {time:number;gaits:Map<string,{motion:AssetMotion;w:number;target:number}>;shownQ:THREE.Quaternion[];fromQ:THREE.Quaternion[];
    shown:Character['shown'];from:Character['from'];gaitPose:boolean}|null=null;

  static async create(actor: Actor, driver: Athlete) {
    const name = modelForActor(actor);
    // Capi modellati in Blender sul modello: canotta, ginocchiere, calzini, polsini, suole; per lo staff giacca, tuta, cravatta... (render/gear.ts).
    const dressed=(name==='athlete-tee'||name==='athlete-polo')&&!!outfitFor(actor,CONFIG.teams[actor.team])?.pieces.length;
    const [template,,gear] = await Promise.all([characterTemplate(name),loadAnimations(),dressed?characterTemplate(name.replace('athlete-','gear-')):undefined]);
    const character=new Character(template,name,actor,driver,gear);
    await Promise.all(character.wardrobe);
    return character;
  }

  private constructor(template: THREE.Group, name: string, actor: Actor, driver: Athlete, gear?: THREE.Group) {
    this.name=name; this.model=clone(template) as THREE.Group;
    this.model.updateMatrixWorld(true);
    const box=new THREE.Box3().setFromObject(this.model);
    const player=!['ref','coach','fan','steward','spectator'].includes(actor.role);
    const height=player&&['basket','pallavolo'].includes(SPORT)?[.94,1.015,1.065,.98,1.045,.96,1.025,1.085,.99,1.055,.97,1.035,1,1.075][actor.id%14]:1;
    this.norm=1.92*height/(box.max.y-box.min.y);
    // Bone rotations remain in the source's +Z-forward space; only this outer group changes basis.
    this.root.quaternion.copy(facing);this.root.add(this.model);
    this.root.scale.setScalar(this.norm);this.model.position.y=-box.min.y;
    this.model.updateMatrixWorld(true);
    const rootInv=this.model.getWorldQuaternion(new THREE.Quaternion()).invert();
    const source: Record<string,THREE.Object3D> = {Hips:driver.body,Spine:driver.torso,Head:driver.head,
      LeftArm:driver.armR,LeftForeArm:driver.elbowR,LeftHand:driver.wristR,
      RightArm:driver.armL,RightForeArm:driver.elbowL,RightHand:driver.wristL,
      LeftUpLeg:driver.legR,LeftLeg:driver.kneeR,RightUpLeg:driver.legL,RightLeg:driver.kneeL};
    this.model.traverse(o=>{
      if((o as THREE.Bone).isBone){
        const world=o.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootInv);
        const parent=o.parent!.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootInv).invert();
        const joint={bone:o as THREE.Bone,name:o.name,rest:o.quaternion.clone(),world,parent,procedural:world.clone(),source:source[o.name],position:o.position.clone()};
        this.joints.push(joint);if(o.name==='Hips')this.hip=joint;
      }
    });
    for(const side of ['Left','Right']) {
      const upper=this.joints.find(j=>j.name===`${side}Arm`);
      if(!upper)continue;
      const direction=new THREE.Vector3(0,1,0).applyQuaternion(upper.world).normalize();
      const correction=new THREE.Quaternion().setFromUnitVectors(direction,down);
      for(const joint of this.joints.filter(j=>[`${side}Arm`,`${side}ForeArm`,`${side}Hand`].includes(j.name))) joint.procedural.premultiply(correction);
    }
    this.joints.forEach((joint,index)=>{
      const part=/^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([123])$/.exec(joint.name);
      if(part)this.fingers.push({joint,index,base:joint.rest.clone(),left:part[1]==='Left',bend:CURL[part[2]][Number(part[3])-1]});
    });
    this.poseQ=this.joints.map(()=>new THREE.Quaternion());
    this.procQ=this.joints.map(()=>new THREE.Quaternion());
    this.prevQ=this.joints.map(()=>new THREE.Quaternion());
    this.shownQ=this.joints.map(()=>new THREE.Quaternion());
    this.fromQ=this.joints.map(()=>new THREE.Quaternion());
    this.fromTarget=this.joints.map(()=>new THREE.Quaternion());
    if(this.hip){
      this.hipHeight=this.hip.bone.getWorldPosition(new THREE.Vector3()).applyMatrix4(this.model.matrixWorld.clone().invert()).y;
      this.hipUp.applyQuaternion(this.hip.parent);
    }
    const ankle=this.joints.find(j=>j.name==='LeftFoot');
    if(ankle)this.ankleHeight=ankle.bone.getWorldPosition(new THREE.Vector3()).y;
    if(gear)this.wear(gear,actor);
    this.style(actor);
    if(isHumanModel(name))this.appearance=new PlayerAppearance(this.model,this.norm,actor,
      player&&SPORT==='ciclismo'?riderKit(actor,CONFIG.teams[actor.team]).shirt:undefined);
    // La calotta rasata del modello semplificato affondava a chiazze nella testa: la rasatura è dipinta sul cuoio capelluto (skin.ts).
    if(name==='rpg-boxer')this.model.traverse(o=>{if(/Hair_Buzzed/.test(o.name))o.visible=false;});
    if(name.startsWith('rpg-'))this.model.traverse(o=>{
      if(!(o as THREE.SkinnedMesh).isSkinnedMesh||!o.visible||!/Shoes/.test(o.name))return;
      const mesh=o as THREE.SkinnedMesh,positions=mesh.geometry.getAttribute('position');let lowest=Infinity;
      for(let i=0;i<positions.count;i++)lowest=Math.min(lowest,positions.getY(i));
      this.soles.push({mesh,indices:Array.from({length:positions.count},(_,i)=>i).filter(i=>positions.getY(i)<lowest+.04)});
    });
    this.socket('LeftHand',driver.wristR.children.slice());
    this.socket('RightHand',driver.wristL.children.slice());
    this.socket('Head',driver.head.children.slice());
    const torsoProps=driver.torso.children.filter(o=>!(o instanceof THREE.Group));
    for(const prop of torsoProps)prop.position.y-=.25;
    this.socket('Spine2',torsoProps);
    driver.body.visible=false;
    this.root.userData.character=name;
    live.set(actor,this);
  }

  private socket(name: string, props: THREE.Object3D[]) {
    const joint=this.joints.find(j=>j.name===name);if(!joint||!props.length)return;
    const socket=new THREE.Group();
    socket.quaternion.copy(joint.procedural).invert().multiply(inverseFacing);
    socket.scale.setScalar(1/this.norm);joint.bone.add(socket);
    props.forEach(p=>socket.add(p));
    const club=props.find(p=>p.name==='golf-club');
    if(club){this.golfSocket=socket;this.golfClub=club;this.defaultGrip=socket.quaternion.clone();}
  }

  /** Accessories are authored in metres; source skeletons can be in metres, centimetres or hundredths of a metre. */
  private accessory(name: string, object: THREE.Object3D, align=false) {
    const joint=this.joints.find(j=>j.name===name);if(!joint)return;
    const frame=new THREE.Group();frame.name='metre-accessory';frame.scale.setScalar(1/this.norm);
    if(align)frame.quaternion.copy(joint.world).invert();
    joint.bone.add(frame);frame.add(object);
  }

  /** Before style(): the vest and the shoulders are then painted, shaped and numbered like the shirt and the skin they replace. */
  private wear(gear: THREE.Group, actor: Actor) {
    const kit=riderKit(actor,CONFIG.teams[actor.team]),outfit=outfitFor(actor,kit),add=gearBinder(this.model,gear);
    if(!outfit||!add)return;
    if(outfit.tank&&add('Shirt_Tank')&&add('Body_Shoulders')){const shirt=this.model.getObjectByName('Shirt');shirt?.parent?.remove(shirt);}
    this.gear={source:gear,mesh:add('Gear',gearGeometry(gear,outfit.pieces),new THREE.MeshStandardMaterial({vertexColors:true,roughness:.8}))};
    this.model.updateMatrixWorld(true);
  }

  /** belly 0..1: pancia (allenatori e staff). */
  private physique(mesh: THREE.Mesh, id: number, belly=0) {
    if(!/Body|Shirt|Shorts|Pants|Hair|Brow|Eyes|Eyelash|Gear/.test(mesh.name))return;
    const key=`${mesh.geometry.uuid}:${id%14}:${belly}`;let geometry=physiques.get(key);
    if(!geometry){
      geometry=mesh.geometry.clone();
      const frame=new THREE.Matrix4().copy(this.model.matrixWorld).invert().multiply(mesh.matrixWorld),inverse=frame.clone().invert();
      const positions=geometry.getAttribute('position'),point=new THREE.Vector3();
      const breadth=[.90,1.08,.97,1.13,1.02,.94,1.06,.98,1.11,.92,1.04,1.15,.96,1.01][id%14];
      const face=[.91,1.07,1,.96,1.1,1.03,.95,1.12,1.02,.93,1.08,.98,1.05,.90][id%14];
      const jaw=[1.08,.93,1.02,1.13,.94,1.06,1.12,.96,1.05,.97,1.1,.92,1.04,1.14][id%14];
      const depth=[1.04,.94,1.08,.98,1.03,.92,1.1,.96,1.01,1.07,.95,1.05,.93,1.09][id%14],gearMesh=mesh.name==='Gear';
      for(let i=0;i<positions.count;i++){
        point.fromBufferAttribute(positions,i).applyMatrix4(frame);
        const y=point.y*this.norm,head=THREE.MathUtils.smoothstep(y,1.48,1.66),torso=1-THREE.MathUtils.smoothstep(Math.abs(point.x*this.norm),.22,.48);
        const lowerFace=1-THREE.MathUtils.smoothstep(y,1.74,1.84);
        // Le suole seguono le scarpe, che non cambiano con la corporatura.
        const build=1+(breadth-1)*(gearMesh?THREE.MathUtils.smoothstep(y,.04,.12):1);
        point.x*=THREE.MathUtils.lerp(1+(build-1)*torso,face*(1+(jaw-1)*lowerFace),head);
        point.z*=1+(build-1)*.32*(1-head)+(depth-1)*head;
        if(belly){
          // Pancia: in avanti sul davanti del busto, un po' più larga ai fianchi.
          const around=Math.exp(-(((y-1.1)/.15)**2)),front=THREE.MathUtils.smoothstep(point.z*this.norm,-.04,.06)*(1-THREE.MathUtils.smoothstep(Math.abs(point.x*this.norm),.1,.24));
          point.z+=belly*.075*around*front/this.norm;point.x*=1+belly*.09*Math.exp(-(((y-1.02)/.16)**2))*torso;
        }
        point.applyMatrix4(inverse);positions.setXYZ(i,point.x,point.y,point.z);
      }
      geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();physiques.set(key,geometry);
    }
    mesh.geometry=geometry;
  }

  /** Fascia in vita e gamba dei pantaloncini da boxe, dipinte sul corpo attorno ai pantaloncini (corti e a vita bassa) del modello. */
  private trunks(kit: TeamKit) {
    let top=1.02;
    this.model.updateWorldMatrix(true,true);
    this.model.traverse(o=>{
      if(!(o as THREE.Mesh).isMesh||!/Shorts/.test(o.name))return;
      const mesh=o as THREE.Mesh;mesh.geometry.computeBoundingBox();
      top=mesh.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().copy(this.model.matrixWorld).invert().multiply(mesh.matrixWorld)).max.y*this.norm;
    });
    return {top,color:new THREE.Color(kit.shorts),band:new THREE.Color(bandColour(kit.shorts,kit.shirt))};
  }

  async setKit(kit: TeamKit, actor: Actor) {
    kit=riderKit(actor,kit);
    const updates: Promise<void>[]=[];
    this.model.traverse(o=>{
      if(!(o as THREE.Mesh).isMesh)return;const mesh=o as THREE.Mesh,mat=mesh.material as THREE.MeshStandardMaterial;
      if(mat.userData.club)updates.push(changeUniform(mat,kit));
      if(mesh.name==='team-glove')mat.color.setHex(kit.shirt);
      if(mat.userData.trunks){mat.userData.trunks.color.setHex(kit.shorts);mat.userData.trunks.band.setHex(bandColour(kit.shorts,kit.shirt));}
      if(mesh.name==='cycling-helmet-shell')mat.color.setHex(kit.shirt);
      if(/Socks/.test(mesh.name)&&actor.role!=='ref')mat.color.setHex(kit.socks);
    });
    // I pezzi piccoli hanno il colore nei vertici: calzini e polsini cambiano con la squadra.
    const outfit=this.gear?.mesh&&outfitFor(actor,kit);
    if(outfit){this.gear!.mesh!.geometry=gearGeometry(this.gear!.source,outfit.pieces);this.physique(this.gear!.mesh!,actor.id);}
    await Promise.all(updates);
  }

  private style(a: Actor) {
    if(!isHumanModel(this.name))return;
    const kit=riderKit(a,CONFIG.teams[a.team]), id=a.id;
    const look=playerLook(a);
    const player=!['ref','coach','fan','steward','spectator'].includes(a.role);
    const boxer=player&&SPORT==='boxe';
    const staff=staffLook(a);
    const costume=a.role==='spectator'&&a.look?({banana:0xffd83a,dino:0x3fa34d,clown:0xff3b3b,astronaut:0xeef0f2} as Record<string,number>)[a.look]:undefined;
    const shirt=a.role==='ref'?CONFIG.visuals.referee.shirt:a.role==='steward'?CONFIG.visuals.steward.shirt
      :a.role==='fan'?CONFIG.visuals.fan.shirt:a.role==='gk'?kit.keeper:staff?staff.shirt:a.role==='coach'?kit.socks
      :a.role==='spectator'?costume??[0xff3b5c,0xffd400,0x00c2ff,0xff7a00,0x39e639,0xff4fd8][id%6]:kit.shirt;
    this.model.traverse(o=>{
      if(!(o as THREE.Mesh).isMesh)return;const mesh=o as THREE.Mesh;
      const original=mesh.material as THREE.MeshStandardMaterial;const mat=original.clone();mesh.material=mat;
      mat.roughness=.85;mat.metalness=0;mesh.castShadow=true;
      if(player||staff)this.physique(mesh,id,staff?.belly);
      if(/Shirt/i.test(mesh.name))mat.color.setHex(shirt);
      else if(/Shorts|Pants|Skirt/i.test(mesh.name))mat.color.setHex(a.role==='ref'?CONFIG.visuals.referee.shorts:staff?staff.legs:a.role==='coach'?0x202938:costume??kit.shorts);
      else if(/Socks/i.test(mesh.name))mat.color.setHex(a.role==='ref'?CONFIG.visuals.referee.socks:kit.socks);
      else if(/Shoes/i.test(mesh.name)){mat.color.setHex(staff?.shoes??SHOES[id%SHOES.length]);if(player&&SPORT==='boxe')mesh.visible=false;}
      else if(/Body/i.test(mesh.name)){mat.color.setHex(look.skin);mat.roughness=boxer?.48:.64;}
      else if(/Brow/i.test(mesh.name))mat.color.setHex(look.hair);
      else if(/Beard/.test(mesh.name)){mat.color.setHex(look.hair);mat.alphaTest=.45;mat.transparent=false;mesh.visible=false;}
      else if(/Hair/i.test(mesh.name)) {
        mat.color.setHex(look.hair);mat.alphaTest=.45;mat.transparent=false;
        mesh.visible=false;
      }
      if(/Eyelashes/i.test(mesh.name)){mat.alphaTest=.4;mat.transparent=false;}
      // Capelli e barba dei pugili sono geometria piena: col ritaglio alfa restavano a chiazze sulla testa.
      if(this.name==='rpg-boxer'&&/Hair|Beard/.test(mesh.name))mat.alphaTest=0;
      // Lo staff: barba dipinta (id%3===1) solo se il suo tipo la prevede, mai tatuaggi.
      if(/Body|Hair/.test(mesh.name))styleSkin(mat,mesh,this.model,this.norm,staff?(staff.beard?1:2):id,look.hair,
        boxer&&/Body/.test(mesh.name)?this.trunks(kit):undefined,this.name==='rpg-boxer'&&/Body/.test(mesh.name)?(look.style===1?.82:.55):0);
      if(player&&/Shirt/.test(mesh.name))this.wardrobe.push(dressUniform(mesh,this.model,kit,
        ['calcio','basket','pallavolo','ciclismo'].includes(SPORT)?id%99+1:0,['basket','pallavolo'].includes(SPORT),a.role==='gk'));
      if(player&&/Shorts/.test(mesh.name))this.wardrobe.push(dressUniform(mesh,this.model,kit,0,false,false,true));
      // A bounding box from the bind pose is invalid for a dive or a knockdown.
      mesh.frustumCulled=false;
    });
    const head=this.joints.find(j=>j.name==='Head')?.bone;
    if(head&&costume!==undefined){
      const hat=new THREE.Group();this.accessory('Head',hat);
      const part=(geometry:THREE.BufferGeometry,color:number,x:number,y:number,z:number)=>{
        const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color,roughness:.85}));mesh.position.set(x,y,z);hat.add(mesh);
      };
      if(a.look==='banana'){
        part(new THREE.ConeGeometry(.09,.4,10),costume,0,.33,0);part(new THREE.SphereGeometry(.025,8,6),0x5a3d1a,0,.53,0);
      }else if(a.look==='dino'){
        part(new THREE.SphereGeometry(.14,10,7),costume,0,.12,0);
        for(let n=0;n<3;n++)part(new THREE.ConeGeometry(.035,.09,4),0x246b30,0,.23-n*.035,-.03-n*.05);
      }else if(a.look==='clown'){
        for(const side of [-1,1])part(new THREE.SphereGeometry(.08,9,7),0xff8c1a,side*.12,.11,0);
        part(new THREE.SphereGeometry(.035,9,7),0xff2020,0,.04,.14);
      }else if(a.look==='astronaut'){
        const helmet=new THREE.Mesh(new THREE.SphereGeometry(.17,12,9),new THREE.MeshStandardMaterial({color:0xd8f0ff,transparent:true,opacity:.28,roughness:.15}));
        helmet.position.y=.08;hat.add(helmet);part(new THREE.TorusGeometry(.13,.025,7,14).rotateX(Math.PI/2),0xeef0f2,0,-.05,0);
      }
    }
    if(a.role==='ref'&&SPORT==='boxe'){
      // Arbitro del ring: camicia azzurra (config), capelli grigi (playerLook) e papillon nero, come in TV.
      const tie=new THREE.Group(),black=new THREE.MeshStandardMaterial({color:0x111111,roughness:.6});
      for(const s of [-1,1]){const wing=new THREE.Mesh(new THREE.ConeGeometry(.032,.06,4).rotateZ(s*Math.PI/2),black);wing.position.x=s*.03;tie.add(wing);}
      tie.add(new THREE.Mesh(new THREE.SphereGeometry(.014,6,4),black));
      tie.position.set(0,-.01,.075);this.accessory('Neck',tie,true);
    }
    if(a.role==='coach'){
      this.phone=new THREE.Mesh(new THREE.BoxGeometry(.065,.12,.012),new THREE.MeshStandardMaterial({color:0x101827,roughness:.35}));
      this.phone.position.set(0,.07,.02);this.phone.visible=false;this.accessory('LeftHand',this.phone);
    }
    const visor=this.model.getObjectByName('Cap');
    if(visor)visor.visible=player||a.role==='spectator';
    if((SPORT==='boxe'&&!['ref','coach','fan','steward','spectator'].includes(a.role))||a.role==='gk') {
      const boxing=SPORT==='boxe';
      const mat=new THREE.MeshStandardMaterial({color:boxing?kit.shirt:0xe4f349,roughness:boxing?.42:.7});
      const wrap=new THREE.MeshStandardMaterial({color:0xf4f0dd,roughness:.9});
      for(const name of ['LeftHand','RightHand']) {
        const hand=this.joints.find(j=>j.name===name)?.bone;if(!hand)continue;
        if(boxing){
          const glove=boxingGlove(mat,wrap,name==='LeftHand'?1:-1);glove.traverse(o=>{o.castShadow=true;});this.accessory(name,glove);continue;
        }
        const cuff=new THREE.Mesh(new THREE.CylinderGeometry(.045,.04,.05,10),wrap);cuff.position.y=-.015;this.accessory(name,cuff);
      }
    }
    if(a.role==='gk'){
      const body=this.model.getObjectsByProperty('isSkinnedMesh',true).find(o=>/Body/.test(o.name)) as THREE.SkinnedMesh|undefined;
      if(body){
        this.model.updateMatrixWorld(true);
        const unit=new THREE.Vector3().setFromMatrixScale(body.matrixWorld).x;
        const glove=new THREE.SkinnedMesh(keeperGloves(body,.009/unit),new THREE.MeshStandardMaterial({color:kit.shirt,vertexColors:true,roughness:.7}));
        glove.name='team-glove';glove.castShadow=true;glove.frustumCulled=false;
        glove.position.copy(body.position);glove.quaternion.copy(body.quaternion);glove.scale.copy(body.scale);
        body.parent!.add(glove);glove.bind(body.skeleton,body.bindMatrix);
      }
    }
    if(player&&SPORT==='boxe')for(const side of ['Left','Right']){
      const boot=boxingBoot(id%2?0x252c3d:0x6c2630);this.accessory(`${side}Foot`,boot.group,true);this.bootSoles.push(boot.sole);
    }
  }

  private sample(m: AssetMotion | null, target: THREE.Quaternion[], weight=1): number | null {
    const clip=resolveAssetClip(m);if(!m||!clip)return null;
    // Kicks: the procedural wind-up loads the right leg, so a left-footed take is mirrored into a right-footed one.
    const mirror=KICKS.test(m.group)?this.kickFoot(clip)==='Left':!!m.side&&(m.group==='keeperStep'?!!clip.travel&&Math.sign(clip.travel[0])!==m.side
      :!!clip.direction&&m.side!==clip.direction&&/keeper(Dive|Block)/.test(m.group));
    let u=m.loop?m.time%1:Math.min(1,Math.max(0,m.time/Math.max(.001,m.duration)));
    if(m.loop&&m.travel!==undefined&&clip.cycle)u=((m.travel/(clip.cycle*this.scale))%1+1)%1;
    else if(m.loop&&(m.group.endsWith('Slow')||m.group==='celebrationDance'))u=m.time/clip.duration%1;
    else if((STRIKES.includes(m.group)||m.group==='footballTackle'&&(m.catalog??3)>=8)&&Number.isFinite(m.duration)){
      u=THREE.MathUtils.clamp((clip.contact+m.time-m.contact*m.duration)/clip.duration,0,1);
    }
    else if(REACTIONS.includes(m.group))u=Math.min(1,m.time*1.25/clip.duration);
    else if(!m.loop&&(m.natural||NATURAL.test(m.group))){
      const pace=m.natural||!Number.isFinite(m.duration)?1:THREE.MathUtils.clamp(clip.duration/Math.max(.001,m.duration),.6,1.4);
      u=Math.min(1,Math.max(0,m.time*pace/clip.duration));
    }
    else if(!m.loop&&['golfDrive','golfChip','golfPutt'].includes(m.group)) {
      const impact=clip.contact/clip.duration, split=THREE.MathUtils.clamp(m.contact,.05,.95);
      u=u<split?u/split*impact:impact+(u-split)/(1-split)*(1-impact);
    }
    const frame=u*(clip.frames-1), lo=Math.floor(frame),hi=Math.min(clip.frames-1,lo+1), mix=frame-lo;
    let indices=this.mappings.get(clip.id);
    if(!indices){
      indices=new Map(clip.bones.map((n,i)=>[n,i]));this.mappings.set(clip.id,indices);
      // Most supplied clips animate three fingers: the ring and the little finger follow the middle one instead of staying straight.
      for(const side of ['Left','Right'])for(const n of [1,2,3]){
        const middle=indices.get(`${side}HandMiddle${n}`);
        if(middle!==undefined)for(const finger of ['Ring','Pinky'])if(!indices.has(`${side}Hand${finger}${n}`))indices.set(`${side}Hand${finger}${n}`,middle);
      }
    }
    for(let i=0;i<this.joints.length;i++) {
      const joint=this.joints[i], name=mirror?joint.name.replace(/Left|Right/,s=>s==='Left'?'Right':'Left'):joint.name;
      const index=indices.get(name);if(index===undefined)continue;
      this.q0.fromArray(animationData,clip.offset+lo*clip.stride+index*4).normalize();
      this.q1.fromArray(animationData,clip.offset+hi*clip.stride+index*4).normalize();
      this.q0.slerp(this.q1,mix);
      if(mirror)this.q0.set(this.q0.x,-this.q0.y,-this.q0.z,this.q0.w);
      this.q0.premultiply(joint.parent).multiply(joint.world);
      if(weight===1)target[i].copy(this.q0);else target[i].slerp(this.q0,weight);
    }
    const y=clip.bones.length*4;
    return THREE.MathUtils.lerp(animationData[clip.offset+lo*clip.stride+y],animationData[clip.offset+hi*clip.stride+y],mix)/manifest.hipScale;
  }

  /** Which foot strikes the ball in a kick clip: the one that moves most in the last tenth of a second before the contact. */
  private kickFoot(clip: Clip) {
    let foot=kickFeet.get(clip.id);if(foot)return foot;
    const indices=new Map(clip.bones.map((n,i)=>[n,i])),saved=this.joints.map(j=>j.bone.quaternion.clone());
    const feet=(frame: number)=>{
      for(const joint of this.joints){
        const index=indices.get(joint.name);if(index===undefined)continue;
        this.q0.fromArray(animationData,clip.offset+frame*clip.stride+index*4).normalize().premultiply(joint.parent).multiply(joint.world);
        joint.bone.quaternion.copy(this.q0);
      }
      this.model.updateWorldMatrix(true,true);
      // In the model's own space (+z forwards), where the feet are measured against the hips, not the ground.
      return ['LeftFoot','RightFoot'].map(n=>this.model.worldToLocal(this.joints.find(j=>j.name===n)!.bone.getWorldPosition(new THREE.Vector3())));
    };
    const contact=Math.round(clip.contact/clip.duration*(clip.frames-1)),before=Math.max(0,contact-Math.max(2,Math.round(.1/clip.duration*(clip.frames-1))));
    const [l0,r0]=feet(before),[l1,r1]=feet(contact);
    // The kicking foot swings forwards into the ball; the standing foot is planted (or, in a run-up, moves back under the body).
    foot=l1.z-l0.z>r1.z-r0.z?'Left':'Right';kickFeet.set(clip.id,foot);
    this.joints.forEach((j,i)=>j.bone.quaternion.copy(saved[i]));this.model.updateWorldMatrix(true,true);
    return foot;
  }

  private calibrateGolf(m: AssetMotion, actor: Actor, time: number, actorRoot: THREE.Group) {
    if(!this.golfSocket||!this.golfClub||!this.hip)return;
    const clip=resolveAssetClip(m);if(!clip)return;
    // A practice swing (natural pace) passes its clip's contact frame over the club head of the address; own entry, so strokes keep theirs.
    const key=m.natural?`${clip.id}:practice`:clip.id;
    let grip=this.golfGrips.get(key);
    if(!grip){
      const contact=this.joints.map(j=>j.rest.clone()), y=this.sample({...m,time:m.natural?clip.contact:m.duration*m.contact},contact), liveHip=this.hip.bone.position.clone();
      this.joints.forEach((j,i)=>j.bone.quaternion.copy(contact[i]));this.hip.bone.position.copy(this.hip.position).addScaledVector(this.hipUp,(y??0)*this.hipHeight);
      this.model.updateWorldMatrix(true,true);
      const hand=this.golfSocket.getWorldPosition(new THREE.Vector3());
      const target=netContactPoint(actor,time,m.natural?0:m.duration*m.contact), direction=target.sub(hand);
      const length=THREE.MathUtils.clamp(direction.length()/actorRoot.scale.y/.975,.7,1.4);
      const desired=new THREE.Quaternion().setFromUnitVectors(down,direction.normalize());
      const rotation=this.golfSocket.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(desired);
      grip={rotation,length};this.golfGrips.set(key,grip);
      this.joints.forEach((j,i)=>j.bone.quaternion.copy(this.poseQ[i]));this.hip.bone.position.copy(liveHip);
    }
    this.golfSocket.quaternion.copy(grip.rotation);this.golfClub.scale.y=grip.length;
  }

  /** Fit the imported limb lengths to the simulation's hand/foot contact points. */
  private reach(upperName: string, lowerName: string, endName: string, target: THREE.Vector3, endRotation?: THREE.Quaternion) {
    const upper=this.joints.find(j=>j.name===upperName)?.bone,lower=this.joints.find(j=>j.name===lowerName)?.bone,end=this.joints.find(j=>j.name===endName)?.bone;
    if(!upper||!lower||!end)return;
    this.model.updateWorldMatrix(true,true);
    const start=upper.getWorldPosition(new THREE.Vector3()),mid=lower.getWorldPosition(new THREE.Vector3()),tip=end.getWorldPosition(new THREE.Vector3());
    const keep=endRotation??end.getWorldQuaternion(new THREE.Quaternion());
    const l1=start.distanceTo(mid),l2=mid.distanceTo(tip),direction=target.clone().sub(start),distance=THREE.MathUtils.clamp(direction.length(),.001,l1+l2-.001);
    direction.normalize();
    const pole=mid.clone().sub(start).addScaledVector(direction,-mid.clone().sub(start).dot(direction));
    if(pole.lengthSq()<1e-6)pole.set(0,0,1).addScaledVector(direction,-direction.z);
    pole.normalize();const along=(l1*l1+distance*distance-l2*l2)/(2*distance);
    const bend=start.clone().addScaledVector(direction,along).addScaledVector(pole,Math.sqrt(Math.max(0,l1*l1-along*along)));
    const rotate=(bone: THREE.Bone,from: THREE.Vector3,to: THREE.Vector3)=>{
      const q=new THREE.Quaternion().setFromUnitVectors(from.normalize(),to.normalize()).multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
      bone.quaternion.copy(bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
      this.model.updateWorldMatrix(true,true);
    };
    rotate(upper,mid.sub(start),bend.clone().sub(start));
    const elbow=lower.getWorldPosition(new THREE.Vector3());
    rotate(lower,end.getWorldPosition(new THREE.Vector3()).sub(elbow),target.clone().sub(elbow));
    end.quaternion.copy(end.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(keep));
  }

  /** Turns a bone about an axis of the model (x = the character's left, y = up, z = forwards), on top of its pose. */
  private turnBone(name: string, axis: THREE.Vector3, angle: number) {
    const bone=this.joints.find(j=>j.name===name)?.bone;if(!bone||!angle)return;
    this.model.updateWorldMatrix(true,true);
    const inverse=this.model.getWorldQuaternion(new THREE.Quaternion()).invert();
    const world=bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(inverse).premultiply(this.q1.setFromAxisAngle(axis,angle));
    const parent=bone.parent!.getWorldQuaternion(new THREE.Quaternion()).premultiply(inverse).invert();
    bone.quaternion.copy(parent.multiply(world));
  }

  /**
   * The physical answer to a blow, on top of the reaction clip: the head snaps away from the punch (back for a straight, round
   * for a hook, up for an uppercut) or the trunk folds on a body shot, peaks after 70 ms and settles back with a damped rebound.
   * It reads only the pose and its clock (and the punching hand), so a replay shows it the same.
   */
  private hitSnap(actor: Actor) {
    const g=actor.gesture??'';if(g==='boxingBlock')return;
    const t=actor.poseTime,tau=.07,k=(t/tau)*Math.exp(1-t/tau)-.18*Math.sin(Math.min(Math.PI,Math.max(0,(t-.16)/.3*Math.PI)));
    if(Math.abs(k)<.005)return;
    const X=new THREE.Vector3(1,0,0),Y=new THREE.Vector3(0,1,0),Z=new THREE.Vector3(0,0,1);
    const from=actor.faceTarget?live.get(actor.faceTarget)?.strikeHand:undefined;
    // A blow from the attacker's left lands on this boxer's right: the head turns (and tilts) to his left.
    const side=from==='Left'?1:from==='Right'?-1:0;
    if(/Body|Kidney/.test(g)){
      this.turnBone('Spine',X,.22*k);this.turnBone('Spine1',X,.16*k);this.turnBone('Head',X,.12*k);
      this.turnBone('Spine1',Z,-side*.12*k);
    }else{
      const hook=/Side/.test(g),upper=/Upper/.test(g);
      this.turnBone('Spine2',X,-(upper?.16:.09)*k);
      this.turnBone('Neck',X,-(upper?.42:hook?.12:.3)*k);
      this.turnBone('Head',Y,side*(hook?.55:.14)*k);
      this.turnBone('Head',Z,-side*(hook?.22:.06)*k);
    }
  }

  /** Around the contact frame the punching glove meets the opponent's face (or body) instead of the clip's empty air. */
  private landPunch(m: AssetMotion, actor: Actor) {
    const clip=resolveAssetClip(m),target=actor.faceTarget,opponent=target&&live.get(target);
    if(!opponent||['crouch','fall','getUp'].includes(target.pose)||actor.pos.distanceTo(target.pos)>BOX_REACH)return;
    // A combination has its own list of punches; a single one lands at the contact of the gesture.
    const punch=nearestHit(clip,m);if(!punch)return;
    const w=1-THREE.MathUtils.smootherstep(Math.abs(m.time-punch.at),0,clip?.hits?.length?.19:.24);if(w<=0)return;
    const side=punch.side,hand=this.joints.find(j=>j.name===`${side}Hand`)?.bone;
    const aim=opponent.joints.find(j=>j.name===(m.group==='boxingBodyJab'?'Spine1':'Head'))?.bone;if(!hand||!aim)return;
    this.model.updateWorldMatrix(true,true);
    const from=hand.getWorldPosition(new THREE.Vector3()),point=aim.getWorldPosition(new THREE.Vector3());
    if(m.group!=='boxingBodyJab')point.y+=.08*this.scale;
    // The glove is centred .08 along the hand bone and .145 long: stop its front, not the wrist, on the target.
    const glove=.225*this.scale;
    point.addScaledVector(point.clone().sub(from).normalize(),-glove);
    this.reach(`${side}Arm`,`${side}ForeArm`,`${side}Hand`,from.lerp(point,w));
  }

  /**
   * Clips keyed in Blender give the body; the simulation still decides where the ball is. So the hands go to the wrists of the
   * procedural rig (the points the ball is tied to): both hands until the release of a jump shot, the striking hand around a spike.
   */
  private touchBall(m: AssetMotion, driver: Athlete, blend: number) {
    const contact=m.contact*m.duration,touch=TOUCH[m.group];
    // blend: while the gesture is still fading in, the hands travel to the ball with it instead of snapping there.
    const w=blend*(touch.always?1:touch.hold?1-THREE.MathUtils.smoothstep(m.time,contact+.02,contact+.16):1-THREE.MathUtils.smoothstep(Math.abs(m.time-contact),.05,.2));
    if(w<=0)return;
    const left=driver.wristR.getWorldPosition(new THREE.Vector3()),right=driver.wristL.getWorldPosition(new THREE.Vector3());
    if(touch.grip){
      // The ball is at the middle of the two procedural wrists: the hands close on it (joined for a dig, on its sides for a set or a shot).
      const middle=left.clone().add(right).multiplyScalar(.5),half=left.clone().sub(middle).setLength(touch.grip);
      left.copy(middle).add(half);right.copy(middle).sub(half);
    }
    for(const [side,target]of (touch.both?[['Left',left],['Right',right]]:[['Left',left]]) as [string,THREE.Vector3][]){
      const hand=this.joints.find(j=>j.name===`${side}Hand`)?.bone;if(!hand)continue;
      this.model.updateWorldMatrix(true,true);
      // Held between the palms: the wrist stays behind the ball, by the length of the palm.
      if(touch.grip&&touch.grip>.1)target.addScaledVector(new THREE.Vector3(0,1,0).applyQuaternion(hand.getWorldQuaternion(this.q0)),-.085*this.scale);
      const turn=touch.racket?hand.getWorldQuaternion(new THREE.Quaternion()).slerp(this.racketGrip,w):undefined;
      this.reach(`${side}Arm`,`${side}ForeArm`,`${side}Hand`,hand.getWorldPosition(new THREE.Vector3()).lerp(target,w),turn);
    }
  }

  /** Closes the fingers of the rest pose: every clip without fingers and every procedural pose then shows a living hand. */
  private curlHands(left: number, right: number) {
    const before=this.curled;if(Math.abs(before[0]-left)+Math.abs(before[1]-right)<.004)return;
    this.curled=[left,right];
    for(const f of this.fingers)f.joint.rest.copy(f.base).multiply(this.q0.setFromAxisAngle(AXIS_X,f.bend*(f.left?left:right)));
  }

  /** Procedural pose: hands and feet on the choreography's contact points (ball, bike, racket). */
  private fitLimbs(actor: Actor, driver: Athlete, actorRoot: THREE.Group) {
    const riding=!!driver.bike&&actor.pose!=='celebrate'&&actor.pose!=='fall',turn=(driver.bike?.group??actorRoot).getWorldQuaternion(new THREE.Quaternion());
    if(riding){
      // A rider's back is a bow, not a board; the neck lifts the eyes back to the road.
      for(const [name,angle]of [['Spine',.1],['Spine1',.13],['Spine2',.12],['Neck',-.22],['Head',-.16]] as const)this.turnBone(name,AXIS_X,angle);
    }
    for(const [side,wrist,knee]of [['Left',driver.wristR,driver.kneeR],['Right',driver.wristL,driver.kneeL]] as const){
      // On the brake hoods: fingers forwards, palms turned in and down (bone: y along the fingers, z out of the palm).
      const hand=riding?driver.bike!.group.localToWorld(new THREE.Vector3(.69,1,side==='Left'?-.205:.205)):wrist.getWorldPosition(new THREE.Vector3());
      this.reach(`${side}Arm`,`${side}ForeArm`,`${side}Hand`,hand,riding?turn.clone().multiply(side==='Left'?hoodLeft:hoodRight):undefined);
      const foot=this.joints.find(j=>j.name===`${side}Foot`);
      const rotation=driver.bike&&foot?turn.clone().multiply(facing)
        // The ankle works with the stroke: toes down while the pedal comes up, flat while it is pushed.
        .multiply(new THREE.Quaternion().setFromAxisAngle(AXIS_X,.16-.2*Math.cos(actor.runPhase+(side==='Left'?Math.PI:0)))).multiply(foot.world):undefined;
      this.reach(`${side}UpLeg`,`${side}Leg`,`${side}Foot`,knee.localToWorld(new THREE.Vector3(0,-.4,0)),rotation);
    }
  }

  /**
   * Moves every gait's weight towards the share the selection gives it now, at most 1/GAIT_FADE per second. A gait that leaves the
   * selection fades out while still walking; the share no clip covers is the procedural pose. Returns the total weight of the clips.
   */
  private fadeGaits(m: AssetMotion|null, actor: Actor, time: number, dt: number) {
    for(const g of this.gaits.values())g.target=0;
    const snap=!Number.isFinite(dt);
    if(m){
      const s=m.weight??1,other=m.mix?s*m.mix.weight:0;
      for(const [motion,w]of [[m,s*(1-other)],[m.mix?.motion,other]] as [AssetMotion|undefined,number][]){
        if(!motion)continue;
        // By group and clip: returning to "normal" may pick another run from the same pool, and one clip can serve two gaits on different clocks.
        const key=motion.group+':'+resolveAssetClip(motion)?.id,g=this.gaits.get(key);
        if(g){g.motion=motion;g.target+=w;}else this.gaits.set(key,{motion,w:snap?w:0,target:w});
      }
    }
    // The clips' total share moves at the same pace towards its own target: two gaits fading out while one fades in
    // would otherwise leave a gap, and the procedural pose would show through for a moment.
    let before=0,wanted=0,total=0;
    for(const g of this.gaits.values()){before+=g.w;wanted+=g.target;}
    for(const [key,g]of this.gaits){
      g.w=snap?g.target:g.w+THREE.MathUtils.clamp(g.target-g.w,-dt/GAIT_FADE,dt/GAIT_FADE);
      if(g.w<=1e-4&&!g.target){this.gaits.delete(key);continue;}
      if(!g.target)g.motion=advanceGait(g.motion,actor,time);
      total+=g.w;
    }
    const share=snap?wanted:Math.min(1,before+THREE.MathUtils.clamp(wanted-before,-dt/GAIT_FADE,dt/GAIT_FADE));
    if(total>1e-4&&Math.abs(total-share)>1e-5){for(const g of this.gaits.values())g.w*=share/total;total=share;}
    return total;
  }

  /** ball = where the ball is while this actor holds it. */
  update(actor: Actor, time: number, carrying: boolean, driver: Athlete, actorRoot: THREE.Group, ball?: THREE.Vector3) {
    this.appearance?.apply(actor);
    this.root.position.y=0;this.scale=actorRoot.scale.y;
    actorRoot.updateWorldMatrix(true,true);
    actorRoot.getWorldQuaternion(this.driverInverse).invert();
    this.model.getWorldQuaternion(this.modelInverse).invert();
    const hands=handShape(actor,carrying);this.curlHands(hands.left,hands.right);
    // Procedural sport choreography still drives the imported skeleton where no supplied clip exists.
    for(const joint of this.joints){joint.bone.quaternion.copy(joint.rest);joint.bone.position.copy(joint.position);}
    for(const joint of this.joints){
      if(joint.source){
        joint.source.getWorldQuaternion(this.q0).premultiply(this.driverInverse);
        this.q0.premultiply(inverseFacing).multiply(facing).multiply(joint.procedural);
        joint.bone.parent!.getWorldQuaternion(this.q1).premultiply(this.modelInverse).invert();
        joint.bone.quaternion.copy(this.q0).premultiply(this.q1);joint.bone.updateWorldMatrix(false,false);
      }
    }
    const current=assetMotion(actor,time,carrying), previous=assetMotion(actor,time,carrying,true);
    if(current&&TOUCH[current.group]?.racket){
      this.model.updateWorldMatrix(true,true);this.joints.find(j=>j.name==='LeftHand')?.bone.getWorldQuaternion(this.racketGrip);
    }
    // Strikes start already near contact: a long blend from the previous pose would land the boot or glove late.
    // Pugni: un po' più lunga (il guantone va comunque sul bersaglio all'impatto, landPunch), altrimenti il braccio scattava a metà colpo.
    const blend=THREE.MathUtils.smoothstep(actor.poseBlendTime,0,current&&STRIKES.includes(current.group)?(SPORT==='boxe'?.14:.08):CONFIG.visuals.poseBlendSec);
    const share=(m: AssetMotion|null)=>m?m.weight??1:0;
    // Looping gaits are cross-faded in time; a new gesture blends in from what was on screen when it started.
    const gaitNow=GAIT_POSES.includes(actor.pose)&&(!current||!!current.gait);
    const near=(from: number)=>time-from>=0&&time-from<.25;
    if(!near(this.shown.time)){
      if(this.aside&&near(this.aside.time)){
        // Back from a recorded frame to the live match: carry on as if nothing had been shown in between.
        const live=this.aside;this.aside=null;
        this.gaits=live.gaits;this.shown=live.shown;this.from=live.from;this.gaitPose=live.gaitPose;
        live.shownQ.forEach((q,i)=>this.shownQ[i].copy(q));live.fromQ.forEach((q,i)=>this.fromQ[i].copy(q));
      }else if(!this.aside&&Number.isFinite(this.shown.time))this.aside={time:this.shown.time,gaits:new Map([...this.gaits].map(([k,g])=>[k,{...g}])),
        shownQ:this.shownQ.map(q=>q.clone()),fromQ:this.fromQ.map(q=>q.clone()),shown:{...this.shown},from:{...this.from},gaitPose:this.gaitPose};
    }
    const elapsed=time-this.shown.time,continuous=near(this.shown.time);
    const gaitShare=gaitNow?this.fadeGaits(current,actor,time,continuous&&this.gaitPose?elapsed:Infinity):0;
    if(!gaitNow)this.gaits.clear();
    // 0 = no memory (first frame, replay seek): blend from the previous pose as it would be now. 1 = from the last frame shown.
    // 2 = one gait pose into another (normal -> celebrate): the gait weights already carry the transition.
    if(!continuous)this.from.mode=0;
    else if(actor.poseBlendTime<this.shown.blend-1e-6){
      this.from.mode=gaitNow&&this.gaitPose?2:1;this.from.hip=this.shown.hip;this.from.floor=this.shown.floor;
      for(let i=0;i<this.joints.length;i++){this.fromQ[i].copy(this.shownQ[i]);this.fromSign[i]=0;}
    }
    this.gaitPose=gaitNow;
    const fade=this.from.mode===2?1:blend;
    // Every target is a cross-fade over the procedural pose: previous gesture -> current gesture, gait -> nearby gait.
    const procHip=(driver.body.position.y-.94)/this.norm;
    // Tennis: l'apertura del colpo (busto e braccia, procedurali) si vede anche mentre le gambe corrono su una ripresa.
    const upper=SPORT==='tennis'&&actor.pose==='normal'?Math.min(1,Math.abs(actor.poseDir)):0;
    if((gaitNow?gaitShare:share(current))<.999||(fade<1&&!this.from.mode&&share(previous)<1)||upper>0){
      if(this.hip)this.hip.bone.position.copy(this.hip.position).addScaledVector(this.hipUp,procHip);
      this.fitLimbs(actor,driver,actorRoot);
    }
    for(let i=0;i<this.joints.length;i++)this.procQ[i].copy(this.joints[i].bone.quaternion);
    const compose=(m: AssetMotion|null,target: THREE.Quaternion[])=>{
      target.forEach((q,i)=>q.copy(this.procQ[i]));
      let hip=procHip;const s=share(m);if(!m)return hip;
      const y=this.sample(m,target,s);if(y!==null)hip=THREE.MathUtils.lerp(hip,y*this.hipHeight,s);
      if(m.mix){const y2=this.sample(m.mix.motion,target,s*m.mix.weight);if(y2!==null)hip=THREE.MathUtils.lerp(hip,y2*this.hipHeight,s*m.mix.weight);}
      if(upper>0&&m===current)for(let i=0;i<target.length;i++)if(/Spine|Neck|Head|Shoulder|Arm|Hand/.test(this.joints[i].name))target[i].slerp(this.procQ[i],upper);
      return hip;
    };
    const planted=(m: AssetMotion|null)=>m?share(m)*((PLANTED.test(m.group)?1:0)*(1-(m.mix?.weight??0))+(m.mix&&PLANTED.test(m.mix.motion.group)?m.mix.weight:0)):0;
    let gaitFloor=0;
    const composeGaits=(target: THREE.Quaternion[])=>{
      target.forEach((q,i)=>q.copy(this.procQ[i]));
      let hip=procHip,sum=Math.max(0,1-gaitShare);gaitFloor=0;
      for(const g of this.gaits.values()){
        if(g.w<=0)continue;
        const part=g.w/(sum+g.w);sum+=g.w;
        const y=this.sample(g.motion,target,part);if(y!==null)hip=THREE.MathUtils.lerp(hip,y*this.hipHeight,part);
        if(PLANTED.test(g.motion.group))gaitFloor+=g.w;
      }
      if(upper>0)for(let i=0;i<target.length;i++)if(/Spine|Neck|Head|Shoulder|Arm|Hand/.test(this.joints[i].name))target[i].slerp(this.procQ[i],upper);
      return hip;
    };
    let hipOffset=gaitNow?composeGaits(this.poseQ):compose(current,this.poseQ),floorWeight=gaitNow?gaitFloor:planted(current);
    if(fade<1&&this.from.mode===1){
      for(let i=0;i<this.joints.length;i++){
        // The way round is chosen on the first frame; after that the target only keeps the sign closest to its last frame
        // (clip samples can flip between q and -q, the same turn).
        const sign=this.fromSign[i]?(this.poseQ[i].dot(this.fromTarget[i])>=0?1:-1):(this.fromQ[i].dot(this.poseQ[i])>=0?1:-1);
        const q=this.poseQ[i];this.fromSign[i]=sign;this.fromTarget[i].set(q.x*sign,q.y*sign,q.z*sign,q.w*sign);
        slerpPath(this.fromQ[i],q,fade,sign,q);
      }
      hipOffset=THREE.MathUtils.lerp(this.from.hip,hipOffset,fade);floorWeight=THREE.MathUtils.lerp(this.from.floor,floorWeight,fade);
    }else if(fade<1){
      const before=compose(previous,this.prevQ);
      for(let i=0;i<this.joints.length;i++)this.poseQ[i].copy(this.prevQ[i].slerp(this.poseQ[i],fade));
      hipOffset=THREE.MathUtils.lerp(before,hipOffset,fade);floorWeight=THREE.MathUtils.lerp(planted(previous),floorWeight,fade);
    }
    if(hands.holdLeft||hands.holdRight)for(const f of this.fingers)if(f.left?hands.holdLeft:hands.holdRight)this.poseQ[f.index].copy(f.joint.rest);
    for(let i=0;i<this.joints.length;i++)this.joints[i].bone.quaternion.copy(this.poseQ[i]);
    if(this.hip)this.hip.bone.position.copy(this.hip.position).addScaledVector(this.hipUp,hipOffset);
    if(floorWeight>0){
      const feet=this.joints.filter(j=>j.name==='LeftFoot'||j.name==='RightFoot');
      const lowest=Math.min(...feet.map(j=>j.bone.getWorldPosition(new THREE.Vector3()).y));
      if(Number.isFinite(lowest))this.root.position.y=-(lowest-actorRoot.position.y-this.ankleHeight*actorRoot.scale.y)/actorRoot.scale.y;
      if(this.soles.length||this.bootSoles.length){
        // updateMatrixWorld also refreshes bindMatrixInverse; a stale one from the last render accumulated the previous offset every frame.
        this.root.position.y=0;this.root.updateMatrixWorld(true);let floor=Infinity;const point=new THREE.Vector3();
        for(const {mesh,indices}of this.soles){mesh.skeleton.update();for(const i of indices){mesh.getVertexPosition(i,point);point.applyMatrix4(mesh.matrixWorld);floor=Math.min(floor,point.y);}}
        for(const sole of this.bootSoles)floor=Math.min(floor,new THREE.Box3().setFromObject(sole).min.y);
        if(Number.isFinite(floor))this.root.position.y=-(floor-actorRoot.position.y)/actorRoot.scale.y;
      }
      // Partly planted (fading into a run or a procedural gesture): only that share of the correction.
      this.root.position.y*=floorWeight;
      this.root.updateWorldMatrix(true,true);
    }
    if(current&&(STRIKES.includes(current.group)||current.group==='boxingCombo'))this.strikeHand=nearestHit(resolveAssetClip(current),current)?.side??this.strikeHand;
    if(SPORT==='boxe'&&actor.pose==='recoil')this.hitSnap(actor);
    if(current&&/^boxing(Jab|BodyJab|Hook|Combo)$/.test(current.group))this.landPunch(current,actor);
    if(current&&TOUCH[current.group])this.touchBall(current,driver,blend);
    // Basket: la mano dal lato della palla accompagna il palleggio (su con la palla, ferma all'altezza del fianco quando scende).
    const bouncing=SPORT==='basket'&&carrying&&actor.pose==='normal'&&!!ball;
    this.dribble=continuous?THREE.MathUtils.clamp(this.dribble+(bouncing?1:-1)*elapsed/.2,0,1):bouncing?1:0;
    if(this.dribble>0&&ball){
      const hand=this.joints.find(j=>j.name==='RightHand')?.bone;
      if(hand){
        this.model.updateWorldMatrix(true,true);
        const target=new THREE.Vector3(ball.x,Math.max(ball.y+CONFIG.visuals.ballRadius*CONFIG.visuals.ballScale+.03,actorRoot.position.y+.74*this.scale),ball.z);
        this.reach('RightArm','RightForeArm','RightHand',hand.getWorldPosition(new THREE.Vector3()).lerp(target,this.dribble*this.dribble*(3-2*this.dribble)));
      }
    }
    // A ball that is held, not bounced, stays between the palms through every change of gesture.
    const holding=SPORT==='basket'&&carrying&&!!ball;
    this.grasp=continuous?THREE.MathUtils.clamp(this.grasp+(holding&&!bouncing?1:-1)*elapsed/.12,0,1):holding&&!bouncing?1:0;
    if(holding)actorRoot.worldToLocal(this.held.copy(ball!));
    // A shot or a pass: the gesture itself carries the hands on from the release.
    else if(current&&TOUCH[current.group])this.grasp=0;
    if(this.grasp>0){
      const middle=actorRoot.localToWorld(this.held.clone()),side=new THREE.Vector3(0,0,1).applyQuaternion(actorRoot.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(CONFIG.visuals.ballRadius*CONFIG.visuals.ballScale+.015);
      for(const [name,s]of [['Left',-1],['Right',1]] as const){
        const hand=this.joints.find(j=>j.name===`${name}Hand`)?.bone;if(!hand)continue;
        this.model.updateWorldMatrix(true,true);
        const target=middle.clone().addScaledVector(side,s).addScaledVector(new THREE.Vector3(0,1,0).applyQuaternion(hand.getWorldQuaternion(this.q0)),-.085*this.scale);
        this.reach(`${name}Arm`,`${name}ForeArm`,`${name}Hand`,hand.getWorldPosition(new THREE.Vector3()).lerp(target,this.grasp*this.grasp*(3-2*this.grasp)));
      }
    }
    if(current&&/^golf(Drive|Chip|Putt)$/.test(current.group))this.calibrateGolf(current,actor,time,actorRoot);
    else if(!current&&this.golfSocket&&this.defaultGrip){this.golfSocket.quaternion.copy(this.defaultGrip);this.golfClub!.scale.y=1;}
    if(this.phone)this.phone.visible=actor.gesture==='phone';
    for(let i=0;i<this.joints.length;i++)this.shownQ[i].copy(this.joints[i].bone.quaternion);
    this.shown.time=time;this.shown.hip=hipOffset;this.shown.floor=floorWeight;this.shown.blend=actor.poseBlendTime;
    this.root.userData.motion=current?.group??'procedural';
    this.root.userData.clip=resolveAssetClip(current)?.id;
    this.root.userData.variant=actor.gestureVariant??0;
  }
}

export const animationStats = () => ({ clips:manifest.clips.length, groups:Object.fromEntries([...pools].map(([k,v])=>[k,v.length])) });

/** Colori dei tifosi: carnagioni (moltiplicano la pelle normalizzata), capelli, pantaloni, calze e scarpe. */
const FAN_SKIN = [0xe0b08a,0xc99670,0xb07c56,0x8f6243,0x6e4a33,0xd9a47c,0x553828,0xbd8a62];
const FAN_LEGS = [0x2f4368,0x1d2330,0x4a5568,0x6b5a45,0x243b55,0x8a8f98,0x3d4a3a,0x1b2a4a,0x7a6a58];
const FAN_SOCKS = [0xe8e8e2,0x23262e,0xcfd4d6,0x3a4660];
const FAN_SHOES = [0xf1ede0,0x20232b,0xb23b3b,0x2f5fa8,0x5b5e66,0xd9d2c0];

/**
 * Sette pose del tifoso cotte una volta sola: migliaia di spettatori condividono gli stessi buffer.
 * fanState per tifoso: x = in piedi (0..1), y = braccia alzate, z = applauso (parte intera, sedicesimi) + chiacchiera (decimali),
 * w = verso dell'alzata (segno) e braccio usato (1 = tutte e due, 2 = destro, 3 = sinistro).
 */
export async function createCrowdHumans(count: number, shirts: number[]) {
  const [template]=await Promise.all([characterTemplate('crowd'),loadAnimations()]);
  const model=clone(template) as THREE.Group;
  const bones=new Map<string,THREE.Bone>();model.traverse(o=>{if((o as THREE.Bone).isBone)bones.set(o.name,o as THREE.Bone);});
  model.updateMatrixWorld(true);
  const rest=new Map([...bones].map(([n,b])=>[n,b.quaternion.clone()]));
  const importedRest=new Map([...bones].map(([name,bone])=>[name,{world:bone.getWorldQuaternion(new THREE.Quaternion()),parent:bone.parent!.getWorldQuaternion(new THREE.Quaternion()).invert(),position:bone.position.clone()}]));
  function importedPose(group: string, phase: number) {
    const clip=pools.get(group)?.[0];if(!clip)return false;
    const frame=Math.min(clip.frames-1,Math.round(phase*(clip.frames-1))),q=new THREE.Quaternion();
    clip.bones.forEach((name,i)=>{
      const bone=bones.get(name),r=importedRest.get(name);if(!bone||!r)return;
      q.fromArray(animationData,clip.offset+frame*clip.stride+i*4).normalize();bone.quaternion.copy(q.premultiply(r.parent).multiply(r.world));
    });
    const hip=bones.get('Hips'),p=importedRest.get('Hips')?.position;
    if(hip&&p)hip.position.copy(p).setY(p.y*(1+animationData[clip.offset+frame*clip.stride+clip.stride-1]/manifest.hipScale));
    return true;
  }
  function turn(name: string, axis: THREE.Vector3, angle: number) {
    const b=bones.get(name);if(!b)return;
    const parent=b.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
    const world=b.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(axis,angle));
    b.quaternion.copy(parent).multiply(world);model.updateMatrixWorld(true);
  }
  /** Punta un osso verso una direzione del modello (x = sinistra del tifoso, y = su, z = avanti). */
  function aim(name: string, child: string, x: number, y: number, z: number) {
    const b=bones.get(name),c=bones.get(child);if(!b||!c)return;
    model.updateMatrixWorld(true);
    const from=c.getWorldPosition(new THREE.Vector3()).sub(b.getWorldPosition(new THREE.Vector3())).normalize();
    const world=b.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromUnitVectors(from,new THREE.Vector3(x,y,z).normalize()));
    b.quaternion.copy(b.parent!.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(world);model.updateMatrixWorld(true);
  }
  const z=new THREE.Vector3(0,0,1), x=new THREE.Vector3(1,0,0);
  // 0 seduto, 1 in piedi, 2 braccia al cielo, 3 seduto che chiacchiera, 4-5 mentre ci si alza o ci si siede, 6 applauso.
  function pose(state: number) {
    for(const [name,b] of bones){b.quaternion.copy(rest.get(name)!);b.position.copy(importedRest.get(name)!.position);}
    model.updateMatrixWorld(true);
    const motion=state===0?['crowdSit',.35]:state===3?['crowdSitTalk',.5]:state===4?['crowdSitIn',.5]:state===5?['crowdSitOut',.5]:['sidelineIdle',.1];
    if(!importedPose(motion[0] as string,motion[1] as number)){
      turn('LeftArm',z,-1.4);turn('RightArm',z,1.4);
      if(state===0){turn('LeftUpLeg',x,-1.35);turn('RightUpLeg',x,-1.35);turn('LeftLeg',x,1.5);turn('RightLeg',x,1.5);}
    }
    // Braccia: gomiti un po' piegati, non due aste a V; l'applauso porta le mani davanti al petto.
    for(const [side,s] of [['Left',1],['Right',-1]] as const){
      if(state===2){aim(side+'Arm',side+'ForeArm',.5*s,.82,.18);aim(side+'ForeArm',side+'Hand',.1*s,.97,.14);}
      if(state===6){aim(side+'Arm',side+'ForeArm',.3*s,-.8,.5);aim(side+'ForeArm',side+'Hand',-.66*s,.22,.72);}
    }
    model.updateMatrixWorld(true);
    model.traverse(o=>{if((o as THREE.SkinnedMesh).isSkinnedMesh)(o as THREE.SkinnedMesh).skeleton.update();});
  }
  // Capelli e occhi sono dipinti nello shader della testa (le ciocche del modello semplificato erano macchie nere): due disegni in meno per tribuna.
  const skinned: THREE.SkinnedMesh[]=[];model.traverse(o=>{if((o as THREE.SkinnedMesh).isSkinnedMesh&&!/Eyelash|Hair/.test(o.name))skinned.push(o as THREE.SkinnedMesh);});
  const positions=skinned.map(()=>[] as Float32Array[]);
  const box=new THREE.Box3().setFromObject(model), scale=.85/(box.max.y-box.min.y), v=new THREE.Vector3();
  for(const state of [0,1,2,3,4,5,6]) {
    pose(state);
    skinned.forEach((mesh,i)=>{
      const attr=mesh.geometry.getAttribute('position'), points=new Float32Array(attr.count*3);
      for(let n=0;n<attr.count;n++){
        mesh.getVertexPosition(n,v);v.applyMatrix4(mesh.matrixWorld);v.y-=box.min.y;v.multiplyScalar(scale).applyQuaternion(facing);v.toArray(points,n*3);
      }
      positions[i][state]=points;
    });
  }
  // Mano destra a braccio alzato (z locale positiva): lì sta il telefono di chi riprende il cielo.
  const hand=new THREE.Vector3(0,-1,0);
  positions.forEach(states=>{const p=states[2];for(let n=0;n<p.length;n+=3)if(p[n+2]>0&&p[n+1]>hand.y)hand.set(p[n],p[n+1],p[n+2]);});
  // Viso misurato sulla posa in piedi: x = dove comincia la faccia, y = altezza degli occhi, z = mezza distanza fra gli occhi.
  const bodyIndex=skinned.findIndex(mesh=>/Body/.test(mesh.name)),face=new THREE.Vector3(0,.79,.016);
  if(bodyIndex>=0){
    const p=positions[bodyIndex][1];let top=0,front=-1;
    for(let n=0;n<p.length;n+=3)top=Math.max(top,p[n+1]);
    for(let n=0;n<p.length;n+=3)if(p[n+1]>top-.09)front=Math.max(front,p[n]);
    face.set(front-.03,top-.057,.017);
  }
  const fanState=new THREE.InstancedBufferAttribute(new Float32Array(count*4),4);
  const pick=(palette: number[],n: number,step: number)=>palette[(n*step+(n>>3))%palette.length];
  const meshes=skinned.map((source,i)=>{
    const geo=source.geometry.clone();geo.deleteAttribute('skinIndex');geo.deleteAttribute('skinWeight');
    geo.setAttribute('position',new THREE.BufferAttribute(positions[i][1],3));geo.computeVertexNormals();
    geo.setAttribute('seatedPosition',new THREE.BufferAttribute(positions[i][0],3));
    geo.setAttribute('cheeringPosition',new THREE.BufferAttribute(positions[i][2],3));geo.setAttribute('fanState',fanState);
    geo.setAttribute('talkingPosition',new THREE.BufferAttribute(positions[i][3],3));
    geo.setAttribute('enterPosition',new THREE.BufferAttribute(positions[i][4],3));
    geo.setAttribute('exitPosition',new THREE.BufferAttribute(positions[i][5],3));
    geo.setAttribute('clapPosition',new THREE.BufferAttribute(positions[i][6],3));
    const mat=(source.material as THREE.MeshStandardMaterial).clone();
    const isBody=/Body/.test(source.name),isSocks=/Socks/.test(source.name);
    if(isBody||isSocks)mat.map=null;
    mat.onBeforeCompile=shader=>{
      shader.vertexShader='attribute vec3 seatedPosition; attribute vec3 cheeringPosition; attribute vec3 talkingPosition; attribute vec3 enterPosition; attribute vec3 exitPosition; attribute vec3 clapPosition; attribute vec4 fanState;\n'+shader.vertexShader;
      // Braccia come spostamenti rispetto alla posa in piedi: valgono anche da seduti. L'alzata fa un arco in avanti,
      // così a metà strada il braccio non si accorcia.
      shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`
        float fanClap = floor(fanState.z) / 16.0, fanTalk = fract(fanState.z), fanArm = abs(fanState.w);
        vec3 seated = mix(seatedPosition, talkingPosition, fanTalk);
        vec3 middle = fanState.w > 0.0 ? exitPosition : enterPosition;
        vec3 transformed = fanState.x < 0.5 ? mix(seated, middle, fanState.x * 2.0) : mix(middle, position, (fanState.x - 0.5) * 2.0);
        vec3 lift = cheeringPosition - position;
        float raise = fanState.y * (fanArm < 1.5 ? 1.0 : fanArm < 2.5 ? step(0.0, position.z) : step(position.z, 0.0));
        transformed += lift * raise + (clapPosition - position) * fanClap * (1.0 - raise);
        transformed.x += length(lift) * 0.3 * sin(raise * 3.14159);`);
      if(isBody){
        // seed per tifoso: calvo, corto o lungo, e il colore dei capelli. L'attaccatura scende verso la nuca e le tempie.
        const hairline=`uniform vec3 fanFace; varying vec3 vFan; varying float vFanSeed;
          float fanHair(vec3 p) {
            float back = clamp((fanFace.x - 0.006 - p.x) / 0.05, 0.0, 1.0);
            return step(fanFace.y + 0.026 - back * (0.064 + 0.035 * step(0.7, vFanSeed)) - abs(p.z) * 0.25, p.y) * step(0.08, vFanSeed);
          }\n`;
        shader.uniforms.fanFace={value:face};
        shader.vertexShader=hairline+shader.vertexShader.replace('vec3 lift =',`vFan = position; vFanSeed = fract(sin(float(gl_InstanceID) * 12.9898) * 43758.5453);
          transformed += normal * 0.008 * fanHair(position) * (0.6 + step(0.45, vFanSeed));
          vec3 lift =`);
        shader.fragmentShader=hairline+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
          float fanHead = fanHair(vFan);
          vec3 fanHairColor = vFanSeed < 0.34 ? vec3(0.02, 0.017, 0.015) : vFanSeed < 0.58 ? vec3(0.09, 0.05, 0.03) : vFanSeed < 0.74 ? vec3(0.22, 0.13, 0.06)
            : vFanSeed < 0.87 ? vec3(0.5, 0.38, 0.17) : vec3(0.35, 0.34, 0.33);
          float fanEye = (1.0 - smoothstep(0.0048, 0.0076, length(vec2((vFan.y - fanFace.y) * 1.5, abs(vFan.z) - fanFace.z)))) * step(fanFace.x, vFan.x);
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.03), fanEye), fanHairColor, fanHead);`);
      }
    };
    mat.customProgramCacheKey=()=>'human-crowd-poses-v4'+(isBody?'-head':'');
    const mesh=new THREE.InstancedMesh(geo,mat,count);mesh.frustumCulled=false;mesh.name='crowd-'+source.name;
    const color=new THREE.Color();
    for(let n=0;n<count;n++)mesh.setColorAt(n,color.setHex(/Shirt/.test(source.name)?shirts[n]:isBody?pick(FAN_SKIN,n,7)
      :/Shorts/.test(source.name)?pick(FAN_LEGS,n,11)
      // Calzettoni del colore dei pantaloni = pantaloni lunghi; del colore della pelle = gambe nude; gli altri restano calze.
      :isSocks?(n%7<4?pick(FAN_LEGS,n,11):n%7<6?pick(FAN_SKIN,n,7):pick(FAN_SOCKS,n,3)):pick(FAN_SHOES,n,13)));
    return mesh;
  });
  return {meshes,fanState,hand};
}
