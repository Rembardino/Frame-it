import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { Bone } from 'three';
import type { riding } from '../animation/motion';

export const riderBuild = (id: number) => [-1,0,1,0,1,-1,0,1,-1,0,-1,1,0,1][id%14];

type Ride = ReturnType<typeof riding>;
type Joint = {name:string; bone:Bone; world:Quaternion; position:Vector3; parent:Quaternion};
const V=Vector3, Q=Quaternion;
const forward=new Q().setFromAxisAngle(new V(0,1,0),Math.PI/2);
const tilt=(pitch:number,roll=0,yaw=0)=>new Q().setFromEuler(new Euler(roll,yaw,-pitch,'XYZ'));

/** Work in the actor frame. Parent turns are absolute changes from the bind
 * pose, so neither the road coordinates nor the previous frame enter IK. */
export class CyclingRig {
  private bones: Record<string,{bone:Bone; rest:Quaternion; offset:Vector3; parent:Quaternion}>={};

  constructor(joints:Joint[],private scale:number,id=0) {
    const build=riderBuild(id);
    for(const j of joints){
      const parent=forward.clone().multiply(j.parent.clone().invert());
      // Change the reach at the spine and clavicles. Use exactly the
      // same lengths for the skeleton and the analytic chain.
      const factor=/^Spine[12]$/.test(j.name)?.135:/^(Left|Right)Arm$/.test(j.name)?.175:0;
      j.bone.position.copy(j.position).multiplyScalar(1+factor*build);
      this.bones[j.name]={bone:j.bone,rest:forward.clone().multiply(j.world),parent,
        offset:j.bone.position.clone().multiplyScalar(scale).applyQuaternion(parent)};
    }
  }

  private turn(name:string,parent:Quaternion,delta:Quaternion) {
    const b=this.bones[name];
    b.bone.quaternion.copy(parent).multiply(b.parent).invert().multiply(delta).multiply(b.rest);
  }

  private solve(names:string[],base:Vector3,parent:Quaternion,target:Vector3,pole:Vector3,end:Quaternion) {
    const [upper,lower,tip]=names;
    const start=this.bones[upper].offset.clone().applyQuaternion(parent).add(base);
    const a=this.bones[lower].offset,b=this.bones[tip].offset;
    const dir=target.clone().sub(start),d=Math.min(dir.length(),a.length()+b.length()-.0002);
    dir.normalize();
    const along=(a.lengthSq()-b.lengthSq()+d*d)/(2*d);
    pole.addScaledVector(dir,-pole.dot(dir)).normalize();
    const bend=dir.multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,a.lengthSq()-along*along)));
    const q1=new Q().setFromUnitVectors(a.clone().normalize(),bend.clone().normalize());
    // Pronation follows the palm. Solve the forearm direction from that
    // orientation to avoid a half-turn across the wrist seam.
    const twist=tip.endsWith('Hand')?end:new Q();
    const q2=new Q().setFromUnitVectors(b.clone().applyQuaternion(twist).normalize(),
      target.sub(start).sub(bend).normalize()).multiply(twist);
    this.turn(upper,parent,q1);this.turn(lower,q1,q2);
    this.turn(tip,q2,end);
  }

  pose(id:number,r:Ride,root:Vector3,modelY:number) {
    const {stand,attack,stop,win,fall,trunk,phase}=r;
    const rock=tilt(0,r.rock);
    const hip=new V(.048-.016*riderBuild(id)*(1-stand)+.142*stand+.031*attack+.137*stop-.095*fall+.106*r.plant,1.088+r.lift,
      r.side*((.091-.014*riderBuild(id))*fall-.089*r.push+.064*r.plant));
    hip.z+=r.rock*(1-stand)-(.025*stand+.009*attack)*Math.cos(phase);
    root.copy(hip).sub(this.bones.Hips.offset);root.y-=modelY*this.scale;
    const pelvis=tilt(trunk*.64,r.rock*.4);
    this.turn('Hips',new Q(),pelvis);
    const yaw=r.glance*(id%2?1:-1);
    const point=hip.clone();
    let turn=pelvis;
    for(const [name,w] of [['Spine',.4],['Spine1',.78],['Spine2',1]] as const){
      point.add(this.bones[name].offset.clone().applyQuaternion(turn));
      const next=tilt(trunk*(.64+.57*w),r.sway*w,.17*yaw*w+.106*attack*Math.sin(phase)*w+r.side*(.43*fall+.12*r.push)*w);
      this.turn(name,turn,next);turn=next;
    }
    const neck=tilt(.81*trunk,-.32*r.corner,.6*yaw+r.side*.52*r.check);
    this.turn('Neck',turn,neck);
    this.turn('Head',neck,tilt(r.gaze,-r.corner-.27*r.side*r.check,1.55*yaw+r.side*.84*r.check));

    for(const s of [-1,1]){
      const side=s<0?'Left':'Right';
      const angle=-phase+(s<0?Math.PI:0);
      // Fold the unweighted leg, then put the downhill shoe on the road.
      const upper=s===-r.side?fall:0;
      const plant=s===r.side?r.plant:0;
      const ground=s>0?stop:0;
      const ankle=tilt(0,-r.lean*plant).multiply(tilt((.14-.13*Math.cos(angle)+.09*Math.sin(angle))*(1-ground)*(1-plant)));
      const foot=new V(.16+.17*Math.cos(angle),.30+.17*Math.sin(angle),s*.119);
      foot.lerp(new V(.23,0,.255),ground);
      foot.lerp(new V(-.09+.15*r.push,.38+.1*r.check,s*.118),upper);
      if(s===r.side){
        foot.lerp(new V(.10,.24,s*.142),fall);
        const road=new V(.25,.013-.258*fall**3,s*.35).applyQuaternion(tilt(0,-r.lean));
        foot.lerp(road,plant);
      }
      foot.add(new V(-.125,.115,0).multiplyScalar(this.scale).applyQuaternion(ankle)).applyQuaternion(rock);
      const knee=new V(1,0,s*(.015+.65*Math.max(0,r.corner*s)));
      this.solve([side+'UpLeg',side+'Leg',side+'Foot'],hip,pelvis,foot,knee,rock.clone().multiply(ankle));

      const shoulder=point.clone().add(this.bones[side+'Shoulder'].offset.clone().applyQuaternion(turn));
      const clavicle=turn.clone().multiply(tilt(0,s*.14*win,s*.17*(1-win)));
      this.turn(side+'Shoulder',turn,clavicle);
      const grip=new V(.743,.935,s*.202).lerp(new V(.646,.915,s*.132),r.tops)
        .lerp(new V(.752,.807,s*.202),r.drops);
      const release=s>0?stop:r.stretch;
      const along=new V(.96,-.27-.32*r.drops,0).normalize();
      const palm=new V(0,-.55-.42*r.tops,-s*(.84-.68*r.tops));
      palm.addScaledVector(along,-palm.dot(along)).normalize();
      const hand=new Q().setFromRotationMatrix(new Matrix4().makeBasis(along.clone().cross(palm),along,palm));
      const wrist=grip.addScaledVector(along,-.089).addScaledVector(palm,-.022);
      wrist.applyQuaternion(rock);
      // The free hand arcs outside the hip and rests across the lumbar
      // panel. Follow the lower spine rather than a fixed world point.
      if(s>0)wrist.lerp(new V(.41,1.79,.44),stop);
      else if(release){
        const back=tilt(trunk*.8);
        wrist.lerp(new V(-.132,.147,-.112).applyQuaternion(back).add(hip),release);
        wrist.z-=.105*Math.sin(Math.PI*release);
        const across=new Q().setFromRotationMatrix(new Matrix4().makeBasis(
          new V(0,1,0),new V(0,0,1),new V(1,0,0)));
        hand.slerp(back.multiply(across),release);
      }
      wrist.z+=s*.17*Math.sin(Math.PI*Math.max(release,win));
      wrist.lerp(new V(.19,1.81+(id%2)*.12,s*(.62-.12*(id%2))),win);
      const brace=s===r.side?fall:0;
      wrist.lerp(new V(.58-.14*r.push,1.12-.07*r.push,s*.219),brace);
      if(s===r.side)wrist.z+=s*.13*r.plant;
      const up=tilt(-1.66, s*(.34*win+.16*stop)).multiply(hand);
      hand.premultiply(rock).slerp(up,Math.max(win,s>0?stop:0));
      if(brace){
        // Palm down, fingers pointing along the road.
        hand.slerp(new Q().setFromRotationMatrix(new Matrix4().makeBasis(
          new V(0,-s,0),new V(1,0,0),new V(0,0,s))),brace);
      }
      const pole=new V(-1,-.82,s*(.19+1.29*attack-.13*r.downhill+.23*win));
      if(s===(id%2?-1:1))pole.z+=s*.98*r.flick;
      if(s<0)pole.lerp(new V(-.75,-.45,-1.25),release);
      pole.lerp(new V(-1,-.6,s*(-.25-.02*riderBuild(id)-.28*r.push)),brace);
      this.solve([side+'Arm',side+'ForeArm',side+'Hand'],shoulder,clavicle,wrist,pole,
        hand.multiply(this.bones[side+'Hand'].rest.clone().invert()));
    }
  }
}
