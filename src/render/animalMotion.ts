import * as THREE from 'three';
import type { AnimalGround } from './animalGround';
import { BODY, type Animal, type Fauna } from '../sim/fauna';

const tau = Math.PI * 2;
const { sin, cos, hypot, atan2 } = Math;
const { smoothstep, lerp } = THREE.MathUtils;
type Walker = 'dog' | 'cow' | 'rabbit' | 'deer';

export function stride(species: Walker, speed: number) {
  switch (species) {
    case 'cow': return Math.max(1.48, speed / .98);
    case 'rabbit': return Math.max(1.14, speed / 3.42);
    case 'deer': return Math.max(1.92, speed / 2.45);
    case 'dog': return Math.max(.69, speed / 3.4, Math.min(1.48, .34 + speed * .37));
  }
}

// Integra i cicli dei tratti già percorsi. A un cambio di passo si interpola
// l'ampiezza, senza far ripartire la fase né conservare lo stato di un fotogramma.
export function routePose(fauna: Fauna, a: Animal, i: number, time: number, gait: number) {
  const { keys, species } = a, t = time - a.t0, body = BODY[species];
  const distance = (gait - i * .37) * Math.max(.2, body.len * 1.2);
  let speed = 0, move = 0, cycle = i * .37, walked = 0, pitch = 0, heading = 0;
  let flight = 0, graze = 0;
  for (let k = 1; k < keys.length; k++) {
    const start = keys[k-1], end = keys[k], len = end.p.distanceTo(start.p);
    const v = len / Math.max(1e-6, end.t - start.t);
    const from = k === 1 ? 1 : smoothstep(t, start.t - .18, start.t + .18);
    const to = k === keys.length - 1 ? 0 : smoothstep(t, end.t - .18, end.t + .18);
    if (!body.fly && v > .1) cycle += THREE.MathUtils.clamp(distance - walked, 0, len) / stride(species as Walker, v);
    walked += len;
    if (from <= to) continue;
    const h = fauna.at(a, i, a.t0 + (start.t + end.t) / 2).heading;
    heading += atan2(sin(h-heading), cos(h-heading)) * from;
    if (v <= .1) {
      if (species === 'cow' && i%4 !== 3) {
        const lower = start.t + .16*(i%3), raise = end.t - .13*((i+1)%3);
        graze = smoothstep(t,lower-.14,lower+.24)*(1-smoothstep(t,raise-.26,raise+.12));
      }
      continue;
    }
    const w = from - to;
    speed += v * w;
    move += w;
    const dy = end.p.y - start.p.y;
    if (body.fly && (species !== 'duck' || Math.max(start.p.y, end.p.y) > .4)) {
      flight += w;
      pitch += Math.asin(dy / len) * w;
    }
  }
  return { speed: move > 0 ? speed / move : 0, move, cycle, heading, pitch, flight, graze };
}

type Joint = THREE.Bone & { rest: THREE.Vector3 };
function segment(j: Joint, end: Joint, x: number, y: number, u: number, v: number, limit: number) {
  const dx = end.rest.x-j.rest.x, dy = end.rest.y-j.rest.y;
  j.position.set(x,y,j.rest.z);
  j.rotation.z = atan2(v-y,u-x) - atan2(dy,dx);
  j.scale.setScalar(Math.min(limit,hypot(v-y,u-x)/hypot(dx,dy)));
}

export class AnimalRig {
  private inverse = new THREE.Quaternion();
  private contact = new THREE.Vector3();
  readonly joints: Record<string, Joint> = {};
  constructor(model: THREE.Group) {
    model.traverse(o => {
      if ((o as THREE.Bone).isBone) this.joints[o.name] = Object.assign(o as THREE.Bone, {rest:o.position.clone()});
    });
  }

  gull(t: number, flight: number, brake: number) {
    const j = this.joints, fold = 1-flight;
    const flap = smoothstep(cos(t*2.7),-.64,.2), p = t*14;
    j.Root.position.y = -.15*flight;
    j.Neck.rotation.z = -.79*flight+.08*sin(t*3);
    j.Head.rotation.set(0,.63*fold*sin(t*2.5),.73*flight+.11*sin(t*4));
    j.Tail.rotation.z = brake*.33;
    for (const s of [-1,1]) {
      const arm=j['Wing'+s],tip=j['Tip'+s],leg=j['Leg'+s],foot=j['Foot'+s];
      arm.rotation.set(-s*flight*(.08+.68*flap*sin(p)+brake*.93),0,0,'YXZ');
      tip.rotation.x=s*flight*(.18+.48*flap*cos(p));
      leg.position.y=leg.rest.y+.033*(flight-brake);
      leg.rotation.z = -1.58*flight + brake*1.97;
      foot.rotation.z = -1.55*flight+brake*1.16;
    }
  }

  walk(species: Walker, t: number, cycle: number, speed: number, move: number, index: number, root: THREE.Group, graze: number, ground?: AnimalGround) {
    const j = this.joints, p = cycle*tau, length = stride(species,speed) / (species==='deer' && index ? .89 : 1);
    const deer = species === 'deer', cow = species === 'cow', hare = species === 'rabbit';
    const run = deer ? smoothstep(speed,4.6,6.1) : hare ? 1 : cow ? 0 : smoothstep(speed, 2.8, 4.2), trot = cow ? 0 : smoothstep(speed, 1.3, 2);
    const bound = p-.37*tau;
    const bob = deer ? move*lerp(.024*cos(2*p),.042+.094*cos(bound)+.035*cos(2*bound),run) : hare ? -.06*(1-move)+move*(.006-.033*cos(p-.24)) : move * (.015 * cos(2*p) + run * .035 * cos(p-1.6));
    j.Root.position.y = bob;
    if (deer) {
      j.Chest.rotation.z = .021*sin(t*3)-.12*move*run*sin(bound);
      j.Neck.rotation.z = -.24*run*move+.05*sin(3*t);
      j.Head.rotation.set(0,.27*sin(2*t)*(1-move),.13*run*move+.045*sin(t*4));
      j.Tail.rotation.x = .18*sin(4*t);
    } else if (hare) {
      j.Chest.rotation.z = .54*(1-move) - .17*move*cos(p);
      j.Neck.rotation.z = -.57*move + .025*sin(4*t);
      j.Head.rotation.set(0,.27*sin(t*2)*(1-move),-.46+.99*move);
      j.Tail.rotation.z = .32*move;
      for (const s of [-1,1]) {
        j['Ear'+s].rotation.set(s*.05*sin(t*6+s),0,1.08*move+.08*sin(t*5+s));
      }
    } else if (cow) {
      const chew = sin(t*5.2+index*2);
      j.Chest.rotation.z = .008*sin(t*2);
      j.Neck.rotation.z = -.04 + .028*sin(t*2.7) - 1.22*graze;
      j.Head.rotation.set(0,.14*sin(t*1.6),.18*graze+.035*sin(t));
      j.Jaw.rotation.set(0,.023*graze*chew,-.021*graze*(1-chew));
      j.Tail.rotation.x = .33*sin(t*2.4);
      j.Brush.rotation.x = .42*sin(t*2.4-.7);
      for (const s of [-1,1]) j['Ear'+s].rotation.x = s*(.08*sin(t*3+s)+.32*Math.max(0,sin(2*t+s))**16);
    } else {
      j.Chest.rotation.z = .022*sin(t*2.7+index) + move*.065*sin(p);
      j.Neck.rotation.z = move*(-.52*run+.048*sin(p));
      j.Head.rotation.set(0,.35*sin(1.63*t)*(1-move),.04*sin(3*t)+move*.31*run);
      j.Jaw.rotation.z = -.015+.043*sin(6*t);
      j.Tail.rotation.set(0,.48*sin(6*t)*(1-.55*move),-.065-.43*move+.1*sin(p));
      j.Brush.rotation.y = .32*sin(6*t-.8);
      for (const s of [-1,1]) j['Ear'+s].rotation.x = s*(.08*sin(t*3+s)+.21*move*sin(p+.7));
    }

    if (ground) this.inverse.copy(root.quaternion).invert();
    for (let k=0;k<4;k++) {
      const front = k<2, hip=j['Hip'+k], knee=j['Knee'+k], heel=j['Heel'+k], foot=j['Foot'+k];
      const stagger = hare ? (front ? .72 : 0) : lerp(front ? 0 : lerp(.75,.5,trot), front ? .52 : deer ? .035 : 0, run);
      const lead = deer ? (front ? .09 : .049) : .105;
      const u = (cycle+2-stagger-(k%2)*(hare ? .025 : 1)*lerp(.5,lead,run))%1;
      const stance = deer ? Math.min(.42,lerp(.63,front ? .51 : .55,run)/length) : hare ? (front ? .19 : .30)/length : Math.min(lerp(.62,.44,trot), (cow ? .755 : lerp(.405,.325,run))/length);
      // In appoggio la zampa arretra esattamente della distanza percorsa dal corpo.
      const swing = Math.max(0,(u-stance)/(1-stance));
      const arc = sin(Math.PI*swing);
      const lift = deer ? lerp(arc*arc,arc,run) : arc*arc;
      const reach = (stance*.5-Math.min(u,stance)+stance*smoothstep(swing,0,1))*length
        - sin(tau*swing)*Math.min(.075,(1-stance)*length/tau);
      const track = front ? lerp(.16,.244,run) : lerp(-.655,-.69,run);
      let x = foot.rest.x + reach*move + (deer ? (track-foot.rest.x-run*(front ? .095 : .085)*sin(tau*swing))*move : 0) + (hare && !front ? (.045-.183*sin(Math.PI*swing)**3*(1-swing))*move : 0);
      let offset=0, z=foot.rest.z;
      if (ground) {
        const scale=deer && index ? .89 : 1;
        const at=this.contact.set(x,0,foot.rest.z).multiplyScalar(scale).applyQuaternion(root.quaternion).add(root.position);
        // Sposta il piede lungo la verticale del mondo, anche sul gradino della banchina.
        at.set(0,(ground.height(at.x,at.z)-at.y)/scale,0).applyQuaternion(this.inverse);
        x+=at.x;
        offset=at.y;
        z+=at.z;
      }
      const y = foot.rest.y+offset + (deer ? .16+run*(front ? .191 : .155) : hare ? (front ? .085 : .074) : .065+(front ? .058 : .031)*run)*lift*move - bob;
      const pitch = deer ? run*move*sin(bound) : 0;
      let hx = hip.rest.x + move*reach*(hare ? .34 : deer ? .24 : .17);
      let hy = hip.rest.y+(hare && front ? .063*(1-move) : 0) + pitch*(front ? -.048 : .055);
      const angle = move*(deer ? reach*1.1+(front ? -.79 : .32)*lift*arc-run*(front ? .32 : .57)*sin(tau*swing) : hare ? (front ? reach*3 : -1.25+reach*6.9) : cow ? reach*.78+.12*lift : reach*1.52+(front ? -.6 : .41)*lift-(front ? 0 : .68)*run*sin(tau*swing));
      const dx = heel.rest.x-foot.rest.x, dy = heel.rest.y-foot.rest.y;
      const ax = x + dx*cos(angle)-dy*sin(angle);
      const ay = Math.min(hare ? hy-.073 : Infinity,y+dx*sin(angle)+dy*cos(angle));
      const l = hip.rest.distanceTo(knee.rest), r = knee.rest.distanceTo(heel.rest);
      // Scapola e bacino accompagnano l'appoggio. Conserva la flessione del
      // ginocchio e la posizione dello zoccolo anche sui cambi di pendenza.
      if (!hare) {
        const distance = hypot(ax-hx,ay-hy);
        const travel = Math.max(0,1-(l+r)*.99/distance);
        hx += (ax-hx)*travel;
        hy += (ay-hy)*travel;
      }
      const d = Math.max(.001,hypot(ax-hx,ay-hy)), f = .5+(l*l-r*r)/(2*d*d);
      const bend = Math.sqrt(Math.max(0,l*l-(f*d)**2))*(front ? -1 : 1)/d;
      const kx = hx+(ax-hx)*f-(ay-hy)*bend, kneeY = hy+(ay-hy)*f+(ax-hx)*bend;
      // In raccolta il ginocchio della lepre resta sotto il bacino.
      const ky = hare && !front ? Math.min(hy-.027,kneeY) : kneeY;
      const limit = hare ? Infinity : 1.04;
      segment(hip,knee,hx,hy,kx,ky,limit);
      segment(knee,heel,kx,ky,ax,ay,limit);
      segment(heel,foot,ax,ay,x,y,limit);
      foot.position.set(x,y,z);
      foot.rotation.z = -lift*move*(cow ? .24 : .55);
    }
  }
}
