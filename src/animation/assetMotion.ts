import { CONFIG, SPORT } from '../config';
import type { Actor, Pose } from '../sim/match';
import { SPIKE, TACKLE_HIT, TENNIS_SERVE } from './motion';

/** Recordings store this: catalog 2 = original clips, 3 = RPG additions, 4 = head/body hits and stride-matched locomotion pools,
 * 5 = raised boxing ring (venue floor one metre lower) and the court-sport clips keyed in Blender,
 * 6 = volleyball and basketball gestures keyed in Blender (dig, set, block, serve, dunk, pass, catch), no looped "turn" clip,
 * 7 = tennis forehand, backhand and serve, boxing slips keyed in Blender; staff walk instead of side-stepping,
 * 8 = football wind-up keyed in Blender: the player keeps running until the last stride before the kick,
 * 9 = basketball, football and boxing footwork and finishes. */
export const ANIMATION_CATALOG = 9;
/** Length of the football wind-up clip (last stride and backswing): it ends when the kick starts. */
const WIND_UP = .5;

/**
 * travel = metres covered (from the simulated gait phase), so in-place loops can keep the planted foot still.
 * weight < 1: the rest is the procedural pose. mix: a second gait cross-faded in near a speed or direction threshold.
 */
export interface AssetMotion { group: string; variant: number; time: number; duration: number; contact: number; loop: boolean; side?: number; catalog?:number; travel?: number;
  weight?: number; mix?: { motion: AssetMotion; weight: number };
  /** Played at the clip's own speed, cut by the pose: a practice swing has no ball to meet. */
  natural?: boolean;
  /** A looping gait or idle chosen from the actor's speed and direction: the renderer cross-fades these in time. */
  gait?: boolean }

/** Clocks of a looping gait: strides advance with the distance covered, slow shuffles and idles with the clock. */
function gaitClock(g: string, a: Actor, time: number, moving: boolean) {
  if (g === 'boxingCorner') return { time: time / 1.4 + a.id * .37 };
  if (g === 'boxingFootGuard') return { time: time * (a.id % 2 ? 1.16 : 1) + a.id * .37 };
  const stride = STRIDES.test(g) && moving;
  // Same cadence the simulation uses to advance runPhase, evaluated at the speed typical of the gait.
  const cadence = SPORT === 'boxe' ? 5 : /^(run|turn|football(Jog|Run|Sprint|Cut|Dribble|Wings|Ref)|basket(Jog|Burst|Cut)|basketHandle(Jog|Drive))/.test(g) ? 2.12 : 2.5;
  return { time: g.endsWith('Slow') || g === 'celebrationDance' ? time + a.id * .37 : stride ? a.runPhase / (Math.PI * 2) : time * .3 + a.id * .17,
    travel: stride && !g.endsWith('Slow') ? a.runPhase / cadence : undefined };
}

/** A gait that is fading out keeps moving with the actor instead of freezing on its last frame. */
export function advanceGait(m: AssetMotion, a: Actor, time: number): AssetMotion {
  return m.gait && m.loop ? { ...m, ...gaitClock(m.group, a, time, m.travel !== undefined || Math.hypot(a.vel.x, a.vel.z) > .05) } : m;
}

const BASKET_GESTURES: Partial<Record<Pose, string>> = { dunk: 'basketDunk', throw: 'basketPass', receive: 'basketCatch' };
const VOLLEY_GESTURES: Partial<Record<Pose, string>> = { receive: 'volleyDig', set: 'volleySet', block: 'volleyBlock', serve: 'volleyServe' };
const TENNIS_GESTURES: Partial<Record<Pose, string>> = { racket: 'tennisForehand', backhand: 'tennisBackhand', serve: 'tennisServe' };
/** Gaits that advance with the distance covered (the others loop on the clock). */
const STRIDES = /^(run|walk|backward|step|turn|keeperStep|football(Walk|Jog|Run|Sprint|Back|Cut|Step|Keeper|Close|Dribble|Wings|Ref)|boxingCornerWalk|boxingFoot|boxingStep|boxingWalk|mascotWalk|basket(Walk|Jog|Burst|Cut)|basketHandle(Walk|Jog|Drive)|basketSlide|basketRetreat|keeperCarry)/;
/** Half-widths of the cross-fade around a gait threshold: m/s, and radians of travel direction. */
const BLEND_SPEED = .35, BLEND_ANGLE = .22;

export interface FootballPlay { distance: number; pressure: number; partner?: Actor }

/** Pure selection: no renderer clock or random calls, including when seeking through a saved replay. */
export function assetMotion(a: Actor, time: number, carrying: boolean, previous = false, defending = false, play?: FootballPlay): AssetMotion | null {
  const pose: Pose = previous ? a.previousPose : a.pose;
  const pt = previous ? a.previousPoseTime : a.poseTime;
  const duration = previous ? a.previousPoseDur : a.poseDur;
  const variant = (previous ? a.previousGestureVariant : a.gestureVariant) ?? 0;
  const variation=variant+a.id+(a.appearance??0)*31;
  let group = previous ? a.previousGesture : a.gesture;
  const speed = Math.hypot(a.vel.x, a.vel.z);
  // Gait clips follow the smoothed velocity (catalog 4), so a sudden acceleration still cross-fades.
  const gv = (a.animationCatalog ?? 3) >= 4 && a.gaitVel ? a.gaitVel : a.vel, gaitSpeed = Math.hypot(gv.x, gv.z), gaitAngle = Math.atan2(gv.z, gv.x);
  const athlete = !['ref','coach','steward','fan','spectator'].includes(a.role);
  const football = SPORT === 'calcio' && (athlete || a.role === 'ref') && (a.animationCatalog ?? 3) >= 9;
  const boxing = SPORT === 'boxe' && athlete && (a.animationCatalog ?? 3) >= 9;
  const basketball = SPORT === 'basket' && athlete && (a.animationCatalog ?? 3) >= 9;
  const modern = (a.animationCatalog ?? 3) >= 3, byspeed = (a.animationCatalog ?? 3) >= 4;
  /** Which gait clip a given velocity (speed, direction in world) selects for this pose; undefined = procedural. */
  const party = pose === 'dance' || pose === 'celebrate';
  const gait = (sp: number, angle: number): string | undefined => {
    if (boxing && pose === 'normal') return sp < .32 ? 'boxingCorner' : 'boxingCornerWalk';
    if (boxing && pose === 'guard') {
      const delta = angle - a.heading, forward = Math.cos(delta);
      const side = Math.sin(delta) > 0 ? 'Right' : 'Left';
      return 'boxingFoot' + (sp < .32 ? 'Guard' : forward > .88 ? 'In' : forward < -.68 ? 'Out'
        : forward > .38 ? 'Circle' + side : side);
    }
    if (football && party) {
      if (pose === 'celebrate' || sp > 1.8) return 'footballWings';
      if (play?.partner) return 'footballHug';
      return ['footballSky','footballPunch','footballKnees'][variation % 3];
    }
    if (football) {
      const pace = sp / CONFIG.visuals.playerScale, delta = angle - a.heading;
      const side = Math.sin(delta) > 0 ? 'Right' : 'Left';
      if (a.role === 'ref') return sp < .3 ? 'footballIdle' : pace < 1.65 ? 'footballWalk' : 'footballRef';
      if (a.role === 'gk') {
        if (carrying && a.previousGesture === 'keeperCatch') return 'footballHold';
        if (sp <= .3) return 'footballSet';
        if (Math.abs(Math.sin(delta)) > .48) return 'footballKeeper' + side;
      }
      if (carrying && a.role !== 'gk' && sp > .3) return pace < 2.15 ? 'footballClose' : 'footballDribble';
      if (sp <= .3) {
        const habit = (a.id * 13 + (a.appearance ?? 0)) % 5, gap = play?.distance ?? Infinity;
        if (defending && gap < 7 + habit) return 'footballMark';
        if (carrying || gap < 10 + habit * 1.6) return 'footballAlert';
        return (Math.floor((time + a.id * 2.7) / (5 + habit)) + habit) % 3 === 0 ? 'footballScan' : 'footballIdle';
      }
      if (Math.cos(delta) < -.45) return 'footballBack';
      if (Math.abs(Math.sin(delta)) > .56) return (pace > 2.3 ? 'footballCut' : 'footballStep') + side;
      // Shorten the stride before the smoothed velocity has caught up with a stop.
      const braking = Math.max(0, gaitSpeed - speed - .45);
      const stride = pace - Math.min(1.2, braking * .55);
      return pace < 1.65 ? 'footballWalk' : stride < 2.8 ? 'footballJog' : stride < 4.6 ? 'footballRun' : 'footballSprint';
    }
    // Celebrating: run to the spot, celebrate (or dance, once there) standing still, never while sliding.
    if (party && sp <= .8) return pose === 'dance' ? 'celebrationDance' : SPORT === 'golf' && athlete ? 'golfVictory' : 'celebration';
    if (modern && a.look === 'mascot') return pose === 'normal' ? (sp > .3 ? 'mascotWalk' : 'mascotIdle') : undefined;
    if (modern && pose === 'normal' && !athlete && sp < .3) return 'sidelineIdle';
    if (SPORT === 'boxe' && athlete && pose === 'guard' && sp < 0.35) return 'idle';
    if (basketball && carrying && (pose === 'normal' || pose === 'sprint')) {
      const pace = sp / CONFIG.visuals.playerScale;
      return sp <= .3 ? 'basketHandleSet' : pace < 1.65 ? 'basketHandleWalk' : pace < 3.25 ? 'basketHandleJog' : 'basketHandleDrive';
    }
    if (basketball && !party) {
      if (sp <= .3) return defending ? 'basketGuard' : 'basketReady';
      const delta = angle - a.heading, pace = sp / CONFIG.visuals.playerScale;
      if (Math.cos(delta) < -.52) return 'basketRetreat';
      const side = Math.sin(delta);
      if (Math.abs(side) > .62) {
        if (defending) return side > 0 ? 'basketSlideRight' : 'basketSlideLeft';
        return side > 0 ? 'basketCutRight' : 'basketCutLeft';
      }
      return pace < 1.65 ? 'basketWalk' : pace < 3.25 ? 'basketJog' : 'basketBurst';
    }
    if (sp <= 0.3) return a.role === 'gk' && SPORT === 'calcio' ? modern&&carrying&&a.previousGesture==='keeperCatch'?'keeperCarry':'keeperIdle'
      : SPORT === 'calcio' && athlete ? 'footballIdle' : SPORT === 'boxe' && athlete ? 'idle'
      // Basket e pallavolo (dal catalogo 5): da fermi, in posizione d'attesa sulle gambe piegate, non dritti come pali.
      : (a.animationCatalog ?? 3) >= 5 && athlete && pose === 'normal' && !carrying && (SPORT === 'basket' || SPORT === 'pallavolo') ? 'keeperIdle' : undefined;
    const forward = Math.cos(angle - a.heading), side = Math.sin(angle - a.heading);
    // Chi non gioca (allenatori, steward, spettatori) cammina e basta: i passi laterali e all'indietro sono da atleta in guardia.
    const stroller = ['coach', 'steward', 'spectator', 'fan'].includes(a.role) && (a.animationCatalog ?? 3) >= 7;
    let g = stroller ? (sp > CONFIG.match.walkSpeed * 1.6 ? 'run' : 'walk') : forward < -0.35 ? 'backward' : Math.abs(side) > 0.65 ? (side > 0 ? 'stepRight' : 'stepLeft')
      : SPORT === 'boxe' && athlete ? (sp > 1 ? 'boxingWalk' : 'boxingStep')
      : sp > CONFIG.match.walkSpeed * 1.2 ? 'run' : 'walk';
    // Up to catalog 5 a diagonal run looped a "change of direction" clip: a cut-and-go manoeuvre, not a gait.
    if(forward>.15&&forward<.4&&sp>CONFIG.match.walkSpeed&&(a.animationCatalog??3)<6)g='turn';
    if (a.role === 'gk' && SPORT === 'calcio') g = 'keeperStep';
    if (carrying && SPORT === 'calcio' && a.role !== 'gk') g = 'footballDribble';
    // Clips chosen by how fast they naturally move (rig at 1.92 m), so none plays far from its own pace.
    const pace = sp / CONFIG.visuals.playerScale;
    if (byspeed && g === 'run') g = pace < 2.8 ? 'runJog' : pace < 4.6 ? 'runMid' : 'runSprint';
    if (byspeed && pace < 1 && ['backward','stepLeft','stepRight'].includes(g)) g += 'Slow';
    return g;
  };
  if (boxing) {
    if (group === 'boxingEntry' || group === 'entry') group = 'boxingArrival';
    if (party) group = duration > 2 ? 'boxingWin' : 'boxingVictory';
    if (pose === 'dejected') group = 'boxingLoss';
    if (pose === 'fall') group = 'boxingFall';
    if (pose === 'getUp') group = 'boxingRise';
    if (pose === 'uppercut') group = 'boxingUpper';
    if (pose === 'recoil' && group !== 'boxingBlock') {
      group = group?.startsWith('boxingHit') ? group.replace('boxingHit','boxingCatch') : 'boxingCatchHeavy';
    }
  }
  let walking = false;
  // Tennis: il giudice di sedia resta seduto sul seggiolone per tutta la partita.
  if (SPORT === 'tennis' && a.role === 'ref' && (a.animationCatalog ?? 3) >= 5) group = 'crowdSit';
  if (football) {
    if (pose === 'kick' && group === 'footballHeader') group = 'footballNod';
    if (pose === 'dive' && group === 'keeperCatch') group = 'footballHighSave';
    if (pose === 'tackle') group = 'footballSlide';
    if (pose === 'dejected') group = ['footballRegret','footballSink','footballAir'][variation % 3];
    if (pose === 'argue' || pose === 'protest') group = a.role === 'ref' ? 'footballWhistle' : 'footballProtest';
    if (a.role === 'ref') {
      if (pose === 'card') group = duration === 2 ? 'footballWhistle' : 'footballCard';
      if (group === 'officialPoint' || pose === 'count') group = 'footballPoint';
    }
  }
  if (!group) {
    if (basketball && pose === 'celebrate') group = ['basketPump','basketPoint','basketFlex'][variation % 3];
    else if (basketball && pose === 'dejected') group = 'basketRegret';
    else if(modern&&a.look==='mascot'&&['argue','wave'].includes(pose))group='mascotReact';
    else if(modern&&(pose==='argue'||pose==='protest'))group=a.role==='ref'?'officialYes':'talk';
    else if(modern&&pose==='shove')group='shove';
    else if (party && (!byspeed || SPORT === 'ciclismo' || SPORT === 'vela')) group = SPORT === 'golf' && athlete ? 'golfVictory' : 'celebration';
    else if (pose === 'dejected') group = SPORT === 'golf' && athlete ? 'golfBad' : 'dejected';
    else if (pose === 'getUp') group = 'getUp';
    else if (pose === 'count') group = 'refCount';
    else if (pose === 'stumble') group = 'trip';
    // Catalogo 8: nel calcio si cade per uno sgambetto, non per un pugno.
    else if (pose === 'fall') group = SPORT === 'calcio' && athlete && (a.animationCatalog ?? 3) >= 8 ? 'footballFall' : 'knockdown';
    else if (pose === 'kiss') return null; // Coupled secret moments keep their shared contact choreography.
    else if (SPORT === 'boxe' && athlete) {
      if (pose === 'jab') group = 'boxingJab';
      else if (pose === 'hook') group = 'boxingHook';
      else if (pose === 'combo') group = 'boxingCombo';
      else if (pose === 'recoil') group = 'boxingRecoil';
      // Catalogo 7: schivata animata in Blender alla durata vera del gesto (la clip di 2,2 s andava compressa 5 volte).
      else if (pose === 'crouch') group = (a.animationCatalog ?? 3) >= 7 ? 'boxingSlip' : 'boxingDodge';
    } else if (SPORT === 'calcio' && athlete) {
      if (pose === 'kick') group = a.role === 'gk' ? 'keeperPass' : 'footballShot';
      else if (pose === 'tackle') group = 'footballTackle';
      else if (pose === 'throw') group = a.role === 'gk' ? 'keeperThrow' : 'footballThrow';
      else if (pose === 'dive') group = 'keeperDive';
      else if (pose === 'crouch' && a.role === 'gk') group = 'keeperCatch';
    } else if (SPORT === 'golf' && athlete) {
      if (pose === 'swing' || pose === 'practice') group = 'golfDrive';
      else if (pose === 'putt') group = 'golfPutt';
    } else if (athlete && (a.animationCatalog ?? 3) >= 5) {
      // Gesti animati a mano in Blender (scripts/blender/clips.py): il corpo viene dalla ripresa, le mani restano sulla palla (Character.touchBall).
      if (SPORT === 'basket' && pose === 'shoot') {
        // The free-throw routine records a .7 s wind-up before each shot.
        group = basketball && a.previousPose === 'windUp' && a.previousPoseDur === .7 ? 'basketFree' : 'basketShoot';
      }
      else if (SPORT === 'pallavolo' && pose === 'spike') group = 'volleySpike';
      // Catalogo 6: schiacciata a canestro, passaggio e ricezione; bagher, alzata, muro e battuta.
      else if ((a.animationCatalog ?? 3) >= 6) group = (SPORT === 'basket' ? BASKET_GESTURES : SPORT === 'pallavolo' ? VOLLEY_GESTURES
        // Catalogo 7: dritto, rovescio e servizio del tennis (la racchetta va sulla palla all'impatto, Character.touchBall).
        : SPORT === 'tennis' && (a.animationCatalog ?? 3) >= 7 ? TENNIS_GESTURES : {})[pose];
    }
    if (!group && (pose === 'normal' || pose === 'guard' || pose === 'sprint' || party)) {
      if (athlete && (SPORT === 'ciclismo' || SPORT === 'vela') && a.look !== 'mascot') return null;
      walking = true;
      group = gait(gaitSpeed, gaitAngle);
    }
  }
  // The ball leaves the boot when the kick pose starts; punches land at 32% of the gesture (BoxingSimulation).
  const contact = SPORT === 'golf' ? (pose === 'putt' ? CONFIG.golf.puttImpact : CONFIG.golf.impact) / duration : pose === 'kick' ? .1
    // Gamba tesa quando arriva sull'avversario; chi cade, invece, perde l'appoggio subito.
    : (group === 'footballTackle' || group === 'footballSlide') && (a.animationCatalog ?? 3) >= 8 ? TACKLE_HIT / duration : group === 'footballFall' ? 0
    // The dunk lets go of the ball at 55% of the gesture (Match.launch).
    : SPORT === 'basket' && pose === 'dunk' ? .55 : SPORT === 'tennis' && pose === 'serve' ? TENNIS_SERVE.contact
    : SPORT === 'pallavolo' && pose === 'spike' && (a.animationCatalog ?? 3) >= 7 ? SPIKE.contact : .32;
  const make = (g: string): AssetMotion => {
    // A one-shot celebration plays once from the start of the pose; a dance loops.
    const looping = football && party ? g === 'footballWings' : (walking && !/^(celebration|golfVictory)$/.test(g)) || pose === 'dance';
    // From catalog 6 a stride keeps its place when the actor stops: switching to the wall clock made the fading gait jump.
    const clock = gaitClock(g, a, time, speed > .05 || (a.animationCatalog ?? 3) >= 6);
    // The high hand stays on the same side across changes of gesture.
    return { group: g, variant: g.startsWith('boxingFoot') || /^basket(Guard|SlideLeft|SlideRight|Retreat)$/.test(g) ? a.id : variation, time: looping ? clock.time : Math.max(0,pt), gait: walking || undefined,
      duration, contact, loop: looping, travel: looping ? clock.travel : undefined, natural: pose === 'practice' || undefined,
      // Dives: side of the dive. Keeper shuffles: lateral direction wanted from the clip (+1 = to the keeper's left).
      side:pose==='dive'?Math.sign(a.poseDir*Math.cos(a.heading)):g==='keeperStep'?-Math.sign(a.vel.z*Math.cos(a.heading)-a.vel.x*Math.sin(a.heading)):0,catalog:a.animationCatalog??3 };
  };
  // A get-up immediately follows a fall. Use the fall's counter, including on a replay seek.
  if (boxing && pose === 'getUp' && !previous && a.previousPose === 'fall') {
    return { ...make('boxingRise'), variant: variation - variant + (a.previousGestureVariant ?? 0) };
  }
  if (boxing && pose === 'fall' && pt >= duration*.62) {
    return { ...make('boxingDown'), time: (pt-duration*.62)/(duration*.38), loop: true };
  }
  if(!football&&group&&pose==='fall'&&Number.isFinite(duration)&&pt>duration*.62){
    // Down: the knockdown melts into lying on the floor, and that into getting up, instead of switching clip on one frame.
    const recover=SPORT!=='boxe'&&pt>duration*.8,ramp=(from: number)=>{const u=Math.min(1,Math.max(0,(pt-from)/.25));return u*u*(3-2*u);};
    const lying: AssetMotion={group:a.role==='fan'?'crawl':'fallenIdle',variant:variation,time:pt-duration*.62,duration:duration*.18,contact:.32,loop:true,catalog:a.animationCatalog??3};
    if(!recover){const k=ramp(duration*.62);return k<1?{...lying,mix:{motion:make(group),weight:1-k}}:lying;}
    const up: AssetMotion={group:'getUp',variant:variation,time:pt-duration*.8,duration:duration*.2,contact:.32,loop:false,catalog:a.animationCatalog??3},k=ramp(duration*.8);
    return k<1?{...up,mix:{motion:lying,weight:1-k}}:up;
  }
  if (SPORT === 'calcio' && athlete && pose === 'windUp' && !group && (a.animationCatalog ?? 3) >= 8 && Number.isFinite(duration)) {
    // The run goes on until there is just time for the last stride and the backswing; then the two melt into each other.
    const start = Math.max(0, duration - WIND_UP), k = start ? Math.min(1, Math.max(0, (pt - start + .06) / .18)) : 1;
    const swing: AssetMotion = { ...make('footballWindUp'), time: pt - start + (start ? 0 : Math.max(0, WIND_UP - duration)), duration: WIND_UP };
    // Even the shortest preparation gets the full downswing from the high heel.
    if (football && duration < .17) swing.time = WIND_UP - .17 + .17 * pt / Math.max(.001, duration);
    if (k >= 1) return swing;
    const run = gait(gaitSpeed, gaitAngle); if (!run) return swing;
    walking = true; const stride = { ...make(run), gait: undefined }, w = k * k * (3 - 2 * k);
    return w > 0 ? { ...stride, mix: { motion: { ...swing, time: Math.max(0, swing.time) }, weight: w } } : stride;
  }
  if (football && group === 'footballShot' && !previous && pt < duration * contact &&
      (a.previousPose !== 'windUp' || a.previousGesture || a.previousPoseTime < a.previousPoseDur - .03)) {
    // A first-time or interrupted strike has no advance notice. Bring the
    // high heel straight through to the same contact, blending from the
    // last displayed frame so the leg cannot teleport into the backswing.
    const u = pt / (duration * contact);
    const swing = { ...make('footballWindUp'), time: WIND_UP - .17 * (1 - u), duration: WIND_UP };
    return { ...make(group), mix: { motion: swing, weight: 1 - u } };
  }
  if (!walking) return group ? make(group) : null;
  // Near a threshold (walk/jog/run/sprint, straight/side/back, still/moving) cross-fade the two gaits instead of switching.
  const fade = (pick: (x: number) => string | undefined, x: number, half: number) => {
    const lo = pick(x - half), hi = pick(x + half);
    if (lo === hi) return null;
    let l = x - half, h = x + half;
    for (let i = 0; i < 8; i++) { const m = (l + h) / 2; if (pick(m) === lo) l = m; else h = m; }
    const u = Math.min(1, Math.max(0, (x - (l + h) / 2 + half) / (2 * half))), w = u * u * (3 - 2 * u);
    return { lo, hi, w };
  };
  const f = fade((s) => gait(Math.max(0, s), gaitAngle), gaitSpeed, BLEND_SPEED) ?? (gaitSpeed > .3 ? fade((t) => gait(gaitSpeed, t), gaitAngle, BLEND_ANGLE) : null);
  if (!f) return group ? make(group) : null;
  const [main, other, w] = f.lo === group ? [f.lo, f.hi, f.w] : [f.hi, f.lo, 1 - f.w];
  // A procedural side (net players standing still) becomes a partial weight on the clip.
  if (!main) return other ? { ...make(other), weight: w } : null;
  return other ? { ...make(main), mix: { motion: make(other), weight: w } } : { ...make(main), weight: 1 - w };
}
