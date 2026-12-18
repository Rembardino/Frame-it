/** Scene views: articulated motion, contact shadows and the existing ball rotation. */
import * as THREE from 'three';
import { CONFIG, SPORT } from '../config';
import { Match, type Actor, BALL_RADIUS, FINAL_WHISTLE_SEC } from '../sim/match';
import { terrainHeight } from '../sim/sports/cyclingRoute';
import { radialTexture } from './stage';
import { createAthlete, type Athlete } from './athlete';
import { createBall } from './ball';
import { actorMotion, riding, stanceOffset } from '../animation/motion';
import { mouthPose } from '../audio/speech';
import { Character } from './characters';
import type { TeamKit } from '../teams';

interface Contact { ankle: THREE.Object3D; toe: THREE.Object3D; mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> }
interface PlayerView extends Athlete { contacts?: Contact[]; actor: Actor; root: THREE.Group; shadow: THREE.Mesh; character?: Character; characterChoices?: Character[] }

export class ActorViews {
  readonly ready: Promise<void>;
  readonly group = new THREE.Group();
  private views: PlayerView[] = [];
  private ball: THREE.Mesh;
  /** Il pivot porta posizione e schiacciamento; la palla dentro ruota su se stessa. */
  private ballPivot = new THREE.Group();
  private ballShadow: THREE.Mesh;
  private squash = 0;

  constructor(scene: THREE.Scene, private match: Match) {
    scene.add(this.group);
    const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({ map: radialTexture('0,0,0'), transparent: true, depthWrite: false, opacity: 0.6 });
    const loading: Promise<void>[] = [];
    for (const actor of [...match.actors, ...match.extras]) {
      const root = new THREE.Group(); root.scale.setScalar(actor.role === 'spectator' ? CONFIG.visuals.spectatorScale : CONFIG.visuals.playerScale);
      const athlete = createAthlete(actor); root.add(athlete.body);
      if (athlete.bike) { loading.push(athlete.bike.ready); root.add(athlete.bike.group); root.rotation.order = 'YZX'; }
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      const view: PlayerView = { actor, root, ...athlete, shadow };
      this.group.add(root, shadow); this.views.push(view);
      if(actor.look==='mascot') {
        loading.push(Promise.all(Array.from({length:14},(_,appearance)=>Character.create({...actor,appearance},athlete))).then(choices=>{
          view.characterChoices=choices;choices.forEach(c=>{c.root.visible=false;root.add(c.root);});
          view.character=choices[(actor.appearance??actor.id)%choices.length];view.character.root.visible=true;
        }));
      } else loading.push(Character.create(actor,athlete).then(character=>{
        view.character=character; root.add(character.root);
        if (character.name === 'boxing-player') {
          view.contacts = ['Left', 'Right'].map(side => {
            const mesh = new THREE.Mesh(shadowGeo, shadowMat.clone());
            this.group.add(mesh);
            return { mesh, ankle: character.root.getObjectByName(side+'Foot')!, toe: character.root.getObjectByName(side+'ToeBase')! };
          });
        }
      }));
    }
    this.ball = createBall(); this.ball.castShadow = true; this.ballPivot.add(this.ball);
    this.ballShadow = new THREE.Mesh(shadowGeo, shadowMat); this.group.add(this.ballPivot, this.ballShadow);
    this.ballPivot.visible = this.ballShadow.visible = SPORT !== 'boxe';
    this.ready=Promise.all(loading).then(()=>{this.update(0);});
  }

  /** La palla tocca terra: si schiaccia un istante e torna tonda. */
  bounce() { this.squash = 1; }

  async setTeams(teams: TeamKit[]) {
    await this.ready;
    await Promise.all(this.views.filter(v=>v.character&&!['ref','coach','steward','fan','spectator'].includes(v.actor.role))
      .map(v=>v.character!.setKit(teams[v.actor.team],v.actor)));
  }

  update(dt: number) {
    // The passer or shooter remains in the recorded pose during release.
    // Use only data that is present in saved frames as well as live play.
    const offence = SPORT === 'calcio' ? this.match.ball.holder?.team ??
      this.match.actors.find(a => a.active && a.pose === 'kick')?.team : SPORT === 'basket' ? this.match.ball.holder?.team ??
      this.match.actors.find(a => a.active && ['throw','shoot','dunk'].includes(a.pose))?.team : undefined;
    for (const view of this.views) {
      for (const { mesh } of view.contacts ?? []) mesh.visible = view.actor.active;
      view.root.visible = view.shadow.visible = view.actor.active;
      if (view.actor.active) this.apply(view, offence !== undefined && view.actor.team !== offence);
    }
    const b = this.match.ball;
    this.ballPivot.position.copy(b.pos); this.ball.rotation.set(0, 0, -b.spin);
    this.squash = Math.max(0, this.squash - dt * 9);
    const s = Math.sin(this.squash * Math.PI) * 0.28;
    this.ballPivot.scale.set(1 + s * 0.6, 1 - s, 1 + s * 0.6);
    this.ballShadow.position.set(b.pos.x, 0.015, b.pos.z);
    // Palla in buca o in acqua: niente ombra.
    this.ballShadow.visible = SPORT !== 'boxe' && b.pos.y > 0;
    this.ballShadow.scale.setScalar((BALL_RADIUS * 4) / (1 + b.pos.y * 0.4));
  }

  private apply(v: PlayerView, defending: boolean) {
    const a = v.actor, p = actorMotion(a, this.match.time, this.match.ball.holder === a);
    if(v.characterChoices){
      const selected=v.characterChoices[(a.appearance??a.id)%v.characterChoices.length];
      if(selected!==v.character){v.character!.root.visible=false;v.character=selected;selected.root.visible=true;}
    }
    // y: gli spettatori in tribuna stanno sul loro gradone.
    v.root.position.set(a.pos.x, a.pos.y, a.pos.z); v.root.rotation.y = -a.heading;
    if (v.bike) {
      v.root.rotation.z = a.terrainPitch ?? 0;
      const ride=v.ride=riding(a,this.match.time);
      // On its side the rider extends well across the road. Follow the
      // local cross slope too, keeping the bracing hand above the surface.
      let bank=0;
      if(ride.fall||ride.stop){
        const dx=-Math.sin(a.heading),dz=Math.cos(a.heading),{x,z}=a.pos;
        bank=Math.atan((terrainHeight(x+dx,z+dz)-terrainHeight(x-dx,z-dz))*.5);
      }
      v.root.rotation.x=ride.lean-bank*(ride.fall+ride.stop);
      v.bike.group.rotation.x=ride.rock;
      v.bike.crank.rotation.z=-ride.phase;
      v.root.position.y+=.258*ride.fall**3*v.root.scale.y;
    }
    v.shadow.position.set(a.pos.x, a.pos.y + 0.02, a.pos.z);
    v.shadow.scale.setScalar(1.15 * CONFIG.visuals.playerScale / (1 + Math.max(0, p.lift) * 0.3));
    // Rotate a falling body at the hips. Other gestures bend only the torso, keeping feet planted.
    v.body.rotation.set(p.tiltSide * p.bodyWeight, 0, p.lean * p.bodyWeight);
    v.torso.rotation.set(p.tiltSide * (1 - p.bodyWeight), p.turn, p.lean * (1 - p.bodyWeight));
    v.head.position.y = 0.74 + p.headUp;
    // Bocca: segue le sillabe della frase; chi esulta la tiene un po' aperta anche in silenzio.
    const m = mouthPose(a.say, this.match.time);
    const open = Math.max(m.open, a.pose === 'celebrate' ? 0.3 : 0);
    v.mouth.scale.set(1, 1 + open * 3.4, m.wide);
    v.head.rotation.set(0, -p.turn * 0.35, -p.lean * 0.25 * (1 - p.bodyWeight));
    if(v.ride){
      v.torso.rotation.z=-v.ride.trunk;v.head.rotation.z=v.ride.trunk-v.ride.gaze;
    }
    const left = p.legSwing + p.legL, right = -p.legSwing + p.legR;
    v.legL.rotation.set(-p.legSpread + p.strideSide, 0, left);
    v.legR.rotation.set(p.legSpread - p.strideSide, 0, right);
    v.kneeL.rotation.z = p.kneeL; v.kneeR.rotation.z = p.kneeR;
    // In bici i piedi stanno sui pedali, non a terra.
    v.body.position.y = 0.94 + p.lift + (v.bike && a.pose !== 'fall' ? 0 : stanceOffset(p));
    v.armL.rotation.set(-p.raiseL, 0, p.armL); v.armR.rotation.set(p.raiseR, 0, p.armR);
    v.elbowL.rotation.z = p.elbowL; v.elbowR.rotation.z = p.elbowR;
    v.wristL.rotation.set(0, p.wristL, p.wristFlexL); v.wristR.rotation.set(0, p.wristR, p.wristFlexR);
    if (v.ring) {
      v.ring.visible = a.pose === 'kneel';
      v.sparkle!.scale.setScalar(0.32 + 0.12 * Math.sin(this.match.time * 9));
    }
    if (v.card) v.card.visible = a.pose === 'card' && a.poseDur !== FINAL_WHISTLE_SEC;
    const carrying = this.match.ball.holder === a, ball = this.match.ball.pos;
    let play;
    if (SPORT === 'calcio' && (a.animationCatalog ?? 3) >= 9) {
      let pressure = 0, nearest = 2.2, partner: Actor | undefined;
      if (carrying || a.pose === 'dance') for (const other of this.match.actors) {
        if (!other.active || a === other) continue;
        const dx = other.pos.x - a.pos.x, dz = other.pos.z - a.pos.z, gap = Math.hypot(dx,dz);
        if (gap >= nearest) continue;
        if (carrying && other.team !== a.team) {
          pressure = Math.sign(dx*Math.sin(a.heading)-dz*Math.cos(a.heading)) * (2.2-gap);
          nearest = gap;
        } else if (a.pose === 'dance' && other.team === a.team && other.pose === 'dance' && gap < 1.2 &&
                   dx*Math.cos(a.heading)+dz*Math.sin(a.heading) > .25*gap) {
          partner = other;
          nearest = gap;
        }
      }
      play = { distance: a.pos.distanceTo(ball), pressure, partner };
    }
    v.character?.update(a,this.match.time,carrying,v,v.root,ball,defending,play,this.match.score);
    if (v.contacts) {
      const tip = new THREE.Vector3();
      for (const { ankle, toe, mesh } of v.contacts) {
        ankle.getWorldPosition(mesh.position); toe.getWorldPosition(tip);
        const lift = Math.max(0, Math.min(tip.y - .04, mesh.position.y - .1));
        mesh.rotation.y = Math.atan2(tip.x - mesh.position.x, tip.z - mesh.position.z);
        mesh.position.lerp(tip, .54).setY(.006);
        mesh.scale.set(.32 + lift, 1, .61 + lift);
        mesh.material.opacity = .96 / (1 + 16 * lift);
      }
    }
    if(v.character?.root.position.x||v.character?.root.position.z){
      const offset=v.character.root.position.clone().setY(0).multiply(v.root.scale).applyQuaternion(v.root.quaternion);
      v.shadow.position.add(offset);
    }
  }
}
