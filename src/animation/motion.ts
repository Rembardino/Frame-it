import * as THREE from 'three';
import { CONFIG, SPORT } from '../config';
import type { Actor, Pose } from '../sim/match';

export interface MotionPose {
  legSwing: number; legSpread: number; legL: number; legR: number; strideSide: number;
  armL: number; armR: number; raiseL: number; raiseR: number;
  kneeL: number; kneeR: number; elbowL: number; elbowR: number;
  wristL: number; wristR: number; wristFlexL: number; wristFlexR: number; turn: number;
  tiltSide: number; lean: number; lift: number; headUp: number; bodyWeight: number;
}

/** Dal polso al centro del piatto corde della racchetta (m): lì si colpisce la palla. */
export const RACKET_REACH = 0.46;
/** Schiacciata della pallavolo: durata del gesto e frazione dell'impatto (in cima al salto, dopo carica e stacco). */
export const SPIKE = { duration: 0.95, contact: 0.5 };
/** Scivolata: secondi dall'entrata al contatto con l'avversario. */
export const TACKLE_HIT = 0.35;
/** Durata del servizio nel tennis e frazione in cui la racchetta incontra la palla (prima: lancio di palla e caricamento). */
export const TENNIS_SERVE = { duration: 1.5, contact: 0.6 };

const clamp = THREE.MathUtils.clamp;
const ease = (u: number) => { const t = clamp(u, 0, 1); return t * t * (3 - 2 * t); };
type Key = [number, number];
function curve(u: number, keys: Key[]) {
  for (let i = 1; i < keys.length; i++) {
    if (u <= keys[i][0]) return THREE.MathUtils.lerp(keys[i - 1][1], keys[i][1], ease((u - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])));
  }
  return keys[keys.length - 1][1];
}

/**
 * Dritto e rovescio del tennis (il braccio "R" tiene la racchetta, dal lato −z): u = 0 apertura con le spalle girate,
 * 0,32 impatto davanti e di fianco al corpo, poi il finale sopra la spalla opposta e il ritorno in posizione.
 * La stessa funzione dà la preparazione mentre la palla arriva (u = 0), così il colpo parte senza scatti.
 */
function tennisStroke(p: MotionPose, backhand: boolean, u: number) {
  const knee = curve(u, [[0, -0.5], [0.32, -0.32], [0.62, -0.22], [1, -0.2]]);
  p.legSwing *= 0.12; p.strideSide *= 0.12; p.legSpread = 0.17; p.kneeL = p.kneeR = knee; p.legL = p.legR = -knee * 0.5;
  p.lean = curve(u, [[0, -0.1], [0.32, -0.17], [0.62, -0.08], [1, -0.06]]);
  p.wristR = 0; p.lift = 0;
  if (!backhand) {
    p.turn = curve(u, [[0, 0.95], [0.32, 0.05], [0.62, -0.75], [1, 0]]);
    p.armR = curve(u, [[0, -0.35], [0.2, 0.15], [0.32, 0.8], [0.62, 1.9], [1, 0.5]]);
    p.raiseR = curve(u, [[0, 0.95], [0.32, 0.6], [0.62, -0.35], [1, 0.08]]);
    p.elbowR = curve(u, [[0, 0.75], [0.32, 0.3], [0.62, 1.7], [1, 1.15]]);
    p.wristFlexR = curve(u, [[0, 0.5], [0.2, -0.35], [0.32, -0.12], [0.62, 0.3], [1, 0]]);
    // Il braccio libero punta la palla, poi si chiude sul petto.
    p.armL = curve(u, [[0, 1.25], [0.32, 0.6], [0.62, 0.45], [1, 0.55]]);
    p.raiseL = curve(u, [[0, 0.45], [0.32, 0.5], [1, 0.02]]); p.elbowL = curve(u, [[0, 0.25], [0.4, 1], [1, 1.05]]);
  } else {
    // Rovescio a due mani: la racchetta parte dal lato opposto, le due braccia attraversano insieme.
    p.turn = curve(u, [[0, -1], [0.32, -0.15], [0.62, 0.65], [1, 0]]);
    p.armR = curve(u, [[0, 0.35], [0.32, 0.85], [0.62, 1.7], [1, 0.5]]);
    p.raiseR = curve(u, [[0, -1], [0.32, -0.75], [0.62, 0.45], [1, 0.08]]);
    p.elbowR = curve(u, [[0, 0.9], [0.32, 0.25], [0.62, 1.25], [1, 1.15]]);
    p.wristFlexR = curve(u, [[0, 0.45], [0.2, -0.3], [0.32, -0.1], [0.62, 0.3], [1, 0]]);
    p.armL = curve(u, [[0, 0.75], [0.32, 1.1], [0.62, 1.75], [1, 0.55]]);
    p.raiseL = curve(u, [[0, 0.55], [0.32, 0.1], [0.62, -0.6], [1, 0.02]]); p.elbowL = curve(u, [[0, 1.1], [0.32, 0.55], [0.62, 1.2], [1, 1.05]]);
  }
}
const UPPER: (keyof MotionPose)[] = ['armL', 'armR', 'raiseL', 'raiseR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'wristFlexL', 'wristFlexR', 'turn', 'lean'];

/** Shared animation sampling keeps live gestures and replay timing identical. */
export function samplePose(a: Actor, time: number, pose: Pose = a.pose, pt = a.poseTime, duration = a.poseDur, carrying = false): MotionPose {
  const sp = Math.hypot(a.vel.x, a.vel.z), speed = clamp(sp / CONFIG.match.runSpeed, 0, 1);
  const swing = Math.sin(a.runPhase), amp = speed * 0.68;
  const forward = sp > 0.05 ? (a.vel.x * Math.cos(a.heading) + a.vel.z * Math.sin(a.heading)) / sp : 1;
  const sideways = sp > 0.05 ? (a.vel.z * Math.cos(a.heading) - a.vel.x * Math.sin(a.heading)) / sp : 0;
  const u = Number.isFinite(duration) ? clamp(pt / Math.max(duration, 0.001), 0, 1) : 0;
  const hit = curve(u, [[0, 0], [0.12, -0.18], [0.32, 1], [0.58, 0.65], [1, 0]]);
  const jump = Math.sin(Math.PI * u);
  const wiggle = (frequency: number, offset = 0) => Math.sin(time * frequency + a.id + offset);
  const player = !['ref', 'coach', 'fan', 'steward'].includes(a.role);
  const p: MotionPose = {
    legSwing: swing * amp * forward, strideSide: swing * amp * sideways * 0.55,
    legSpread: 0.025, legL: 0, legR: 0,
    armL: -swing * amp * forward * 0.65, armR: swing * amp * forward * 0.65,
    raiseL: 0.05, raiseR: 0.05,
    kneeL: -Math.max(0, -swing * (Math.abs(forward) > 0.3 ? forward : 1)) * speed * 0.9,
    kneeR: -Math.max(0, swing * (Math.abs(forward) > 0.3 ? forward : 1)) * speed * 0.9,
    elbowL: 0.15 + speed * 0.85, elbowR: 0.15 + speed * 0.85,
    wristL: 0, wristR: 0, wristFlexL: 0, wristFlexR: 0, turn: wiggle(1.8) * 0.025 * speed,
    tiltSide: swing * speed * 0.025 + sideways * sp * 0.012, lean: -sp * forward * 0.018,
    lift: Math.abs(Math.cos(a.runPhase)) * 0.025 * speed,
    headUp: Math.sin(time * 1.7 + a.id) * 0.003,
    bodyWeight: 0,
  };
  const plant = () => { p.legSwing *= 0.12; p.strideSide *= 0.12; p.kneeL = p.kneeR = -0.22; };
  const guard = () => {
    p.armL = 0.95; p.armR = 0.88; p.elbowL = 1.65; p.elbowR = 1.68;
    p.raiseL = p.raiseR = 0.08; p.legSpread = 0.13; p.legL = 0.12; p.legR = -0.12;
    p.kneeL = -0.25 - Math.max(0, -swing) * speed * 0.18;
    p.kneeR = -0.25 - Math.max(0, swing) * speed * 0.18; p.lean = -0.08;
    p.legSwing *= 0.38; p.strideSide *= 0.75;
    // Saltella sulle punte e muove il busto, anche da fermo.
    p.turn = -0.12 + wiggle(1.3) * 0.07; p.tiltSide = wiggle(1.9) * 0.05;
    p.lift = Math.abs(Math.sin(time * 4.6 + a.id)) * 0.035;
  };
  /** Golf: piedi larghi, ginocchia flesse, busto in avanti, braccia giù e mani unite sul bastone. */
  const address = (putter: boolean) => {
    plant();
    p.legSpread = putter ? 0.09 : 0.13; p.legL = p.legR = 0.16; p.kneeL = p.kneeR = -0.32;
    p.lean = putter ? -0.58 : -0.5;
    p.armL = p.armR = putter ? 0.72 : 0.75; p.raiseL = p.raiseR = -0.38; p.elbowL = p.elbowR = 0.08;
    p.turn = p.tiltSide = p.lift = p.headUp = 0;
  };
  // In bici: le gambe seguono i pedali (cinematica a due ossa), busto piegato sul manubrio.
  if (SPORT === 'ciclismo' && player && pose !== 'fall') return ride(p, a, pose, time);
  switch (pose) {
    case 'normal':
      if (player && (SPORT === 'tennis' || SPORT === 'pallavolo')) {
        p.armL += 0.35; p.armR += SPORT === 'tennis' ? 0.65 : 0.35;
        p.elbowL += 0.22; p.elbowR += 0.22;
        // Da fermi in posizione d'attesa, in corsa le braccia seguono la corsa: sfumato con la velocità (una soglia secca
        // faceva scattare le braccia quando il giocatore partiva).
        const ready = 1 - THREE.MathUtils.smoothstep(sp, 0.45, 1.3), mix = (key: keyof MotionPose, value: number) => { p[key] = THREE.MathUtils.lerp(p[key], value, ready); };
        if (SPORT !== 'tennis') { mix('legSpread', 0.1); mix('kneeL', -0.2); mix('kneeR', -0.2); mix('lean', -0.06); }
        if (SPORT === 'tennis') {
          // In attesa: racchetta davanti al corpo, sulle punte. Palla in arrivo (poseDir: +1 dritto, −1 rovescio): si apre il colpo.
          mix('legSpread', 0.15); mix('kneeL', -0.34); mix('kneeR', -0.34); mix('legL', 0.17); mix('legR', 0.17); mix('lean', -0.12);
          p.lift += Math.abs(Math.sin(time * 5 + a.id)) * 0.02 * ready;
          // Racchetta tenuta davanti al petto con i gomiti piegati (da fermi).
          mix('armR', 0.5); mix('elbowR', 1.15); mix('armL', 0.55); mix('elbowL', 1.05); mix('raiseR', 0.08); mix('raiseL', 0.02);
          const prep = clamp(Math.abs(a.poseDir), 0, 1);
          if (prep > 0.001) {
            const open = { ...p }; tennisStroke(open, a.poseDir < 0, 0);
            for (const key of UPPER) p[key] = THREE.MathUtils.lerp(p[key], open[key], prep);
            if (sp < 0.8) for (const key of ['legSpread', 'kneeL', 'kneeR', 'legL', 'legR'] as const) p[key] = THREE.MathUtils.lerp(p[key], open[key], prep);
          }
        }
      } else if (SPORT === 'basket' && carrying) {
        // The hand follows the existing dribble instead of swinging through the ball.
        const bounce = Math.abs(Math.sin(time * 6 + a.seed));
        p.armL += 0.3; p.armR = 0.4 + bounce * 0.35; p.elbowR = 0.2 + bounce * 0.4;
      }
      break;
    case 'guard': guard(); break;
    case 'jab': case 'hook': case 'uppercut':
      guard(); p.armR += hit * (pose === 'uppercut' ? 0.95 : 0.86);
      p.elbowR -= hit * (pose === 'jab' ? 1.45 : pose === 'hook' ? 0.65 : 0.5);
      p.raiseR = pose === 'hook' ? 0.08 + hit * 0.7 : 0.08;
      p.turn += hit * (pose === 'jab' ? 0.13 : 0.42); p.lean -= hit * 0.14;
      p.wristR = pose === 'uppercut' ? -0.55 * hit : 0;
      break;
    case 'recoil':
      guard(); p.lean += jump * 0.28; p.turn += jump * 0.18;
      p.tiltSide = jump * 0.06; break;
    case 'racket': case 'backhand': tennisStroke(p, pose === 'backhand', u); break;
    case 'serve':
      if (SPORT === 'tennis') {
        // Lancio di palla col braccio libero, racchetta dietro la testa a gambe piegate, spinta in alto e impatto a braccio teso, poi la chiusura.
        const knee = curve(u, [[0, -0.15], [0.42, -0.7], [0.52, -0.75], [0.6, -0.1], [0.75, -0.42], [1, -0.34]]);
        p.legSwing *= 0.12; p.strideSide *= 0.12; p.legSpread = 0.12; p.kneeL = p.kneeR = knee; p.legL = p.legR = -knee * 0.5;
        p.armL = curve(u, [[0, 0.9], [0.2, 0.85], [0.42, 2.95], [0.54, 2.7], [0.68, 0.7], [0.88, 0.55], [1, 0.55]]);
        p.elbowL = curve(u, [[0, 0.5], [0.3, 0.1], [0.6, 0.15], [0.88, 1.05], [1, 1.05]]); p.raiseL = 0.06;
        p.armR = curve(u, [[0, 0.9], [0.2, 0.7], [0.42, 2.2], [0.52, 2.45], [0.6, 3], [0.75, 1.1], [0.9, 0.5], [1, 0.5]]);
        p.elbowR = curve(u, [[0, 0.6], [0.2, 0.5], [0.42, 1.9], [0.52, 2.1], [0.6, 0.1], [0.75, 0.5], [0.9, 1.15], [1, 1.15]]);
        p.raiseR = curve(u, [[0, 0.1], [0.42, 0.45], [0.6, 0.12], [0.75, -0.45], [1, 0.05]]);
        p.wristFlexR = curve(u, [[0, 0], [0.5, 0.6], [0.6, -0.15], [0.75, -0.9], [1, 0]]);
        p.lean = curve(u, [[0, -0.05], [0.42, 0.14], [0.52, 0.1], [0.6, -0.12], [0.75, -0.4], [1, -0.06]]);
        p.turn = curve(u, [[0, 0.5], [0.45, 0.75], [0.6, 0.05], [0.75, -0.5], [1, 0]]);
        p.lift = curve(u, [[0, 0], [0.52, 0], [0.6, 0.2], [0.72, 0], [1, 0]]);
        break;
      }
      plant(); p.armL = curve(u, [[0, 0.7], [0.2, 2.75], [0.5, 2.3], [1, 0.45]]);
      p.armR = curve(u, [[0, 1.2], [0.16, 2.4], [0.32, 2.95], [0.65, 1.2], [1, 0.7]]);
      p.elbowL = 0.15; p.elbowR = curve(u, [[0, 1.2], [0.18, 1.55], [0.32, 0.12], [1, 0.5]]);
      p.lean = curve(u, [[0, 0.08], [0.18, 0.15], [0.36, -0.15], [1, -0.03]]);
      p.turn = hit * 0.22; p.lift = jump * (SPORT === 'pallavolo' ? 0.32 : 0.12); break;
    case 'receive':
      if (SPORT === 'basket') {
        // Le mani vanno incontro alla palla (presa a 0,3 del gesto), poi la portano al petto: prima restavano tese in avanti.
        plant(); p.armL = p.armR = curve(u, [[0, 1.25], [0.3, 1.15], [0.7, 0.42], [1, 0.38]]);
        p.elbowL = p.elbowR = curve(u, [[0, 0.35], [0.3, 0.55], [0.7, 2.05], [1, 2.1]]);
        p.raiseL = p.raiseR = -0.18; p.legSpread = 0.11; p.lean = curve(u, [[0, -0.08], [0.3, -0.1], [1, -0.03]]);
        break;
      }
      plant(); p.armL = p.armR = 1.1 + jump * 0.22; p.elbowL = p.elbowR = 0.06;
      p.raiseL = p.raiseR = -0.13; p.legSpread = 0.18;
      p.legL = p.legR = 0.28; p.kneeL = p.kneeR = -0.65; p.lean = -0.28; break;
    case 'set':
      plant(); p.armL = p.armR = curve(u, [[0, 1.8], [0.32, 2.65], [0.62, 2.25], [1, 0.6]]);
      p.elbowL = p.elbowR = 0.7 - Math.max(0, hit) * 0.5;
      p.raiseL = p.raiseR = 0.2; p.legSpread = 0.14; p.lift = jump * 0.09; break;
    case 'spike': case 'block': {
      // Pallavolo: la schiacciata colpisce a metà gesto (SPIKE), in cima al salto; il braccio arriva lì, non prima.
      const s = SPORT === 'pallavolo' && pose === 'spike' ? (u < SPIKE.contact ? u / SPIKE.contact * 0.32 : 0.32 + (u - SPIKE.contact) / (1 - SPIKE.contact) * 0.68) : u;
      const up = SPORT === 'pallavolo' && pose === 'spike' ? Math.max(0, Math.sin(Math.PI * clamp((u - 0.3) / 0.5, 0, 1))) : jump;
      plant(); p.lift = up * (SPORT === 'pallavolo' ? 0.98 : 0.4); p.kneeL = p.kneeR = -0.25 - up * 0.32;
      p.armR = pose === 'block' ? 2.85 : curve(s, [[0, 1.6], [0.16, 2.45], [0.32, 2.9], [0.6, 1.3], [1, 0.65]]);
      p.armL = pose === 'block' ? 2.85 : 1.25 + jump * 0.5;
      p.elbowL = pose === 'block' ? 0.1 : 0.25;
      p.elbowR = pose === 'block' ? 0.1 : curve(s, [[0, 1], [0.16, 1.4], [0.32, 0.1], [1, 0.4]]);
      p.lean = -Math.max(0, hit) * 0.18; p.turn = pose === 'block' ? 0 : hit * 0.25; break;
    }
    case 'windUp':
      if (SPORT === 'basket') {
        plant(); p.armL = p.armR = 0.85; p.elbowL = p.elbowR = 1.25;
        p.legL = p.legR = 0.16; p.kneeL = p.kneeR = -0.5; p.lean = -0.1;
      } else {
        // Carica la gamba che poi calcia: le clip del tiro calciano col destro del modello (la gamba "L" del rig procedurale),
        // prima si caricava la sinistra e il tiro partiva con l'altra. Si apre il braccio opposto, per l'equilibrio.
        const back = ease((pt - (duration - 0.4)) / 0.3);
        p.legSwing *= 0.4; p.legL = -1.35 * back;
        p.raiseR = 0.5 + 0.7 * back; p.raiseL = 0.4 + 0.5 * back; p.lean = -0.05 + 0.18 * back;
      }
      break;
    case 'dunk':
      plant(); p.lift = curve(u, [[0, 0], [0.2, 0.12], [0.52, 1.02], [0.62, 0.94], [1, 0]]);
      p.armL = p.armR = curve(u, [[0, 1], [0.3, 2.45], [0.55, 2.95], [0.72, 2.55], [1, 0.7]]);
      p.elbowL = p.elbowR = curve(u, [[0, 1.05], [0.4, 0.25], [0.55, 0.08], [1, 0.7]]);
      p.kneeL = -0.3 - jump * 0.45; p.kneeR = -0.3 - jump * 0.65;
      p.lean = -0.1 * jump; p.wristFlexL = p.wristFlexR = -Math.max(0, u - 0.55) * 1.8; break;
    case 'shoot':
      // Tiro in sospensione: la palla sale dal petto alla fronte coi gomiti piegati (punto di tiro), le braccia si distendono
      // in alto e in avanti al rilascio (0,32), il polso accompagna, poi si torna giù. Prima la palla restava sopra la testa a
      // braccia tese per tutto il gesto, come una rimessa.
      plant(); p.lift = jump * 0.42;
      p.armL = p.armR = curve(u, [[0, 0.95], [0.16, 1.95], [0.32, 2.35], [0.5, 2.42], [0.75, 2.3], [1, 0.8]]);
      p.elbowL = p.elbowR = curve(u, [[0, 1.5], [0.16, 1.9], [0.32, 0.4], [0.5, 0.15], [0.75, 0.2], [1, 0.6]]);
      p.wristFlexL = p.wristFlexR = curve(u, [[0, 0], [0.2, -0.5], [0.32, 0.2], [0.5, 0.9], [1, 0.2]]);
      p.wristR = Math.max(0, hit) * 0.25; p.lean = 0.025; break;
    case 'throw':
      if (SPORT === 'basket') {
        // Passaggio dal petto: palla al petto coi gomiti piegati, spinta in avanti fino a braccia tese al rilascio, poi chiusura.
        p.armL = p.armR = curve(u, [[0, 0.55], [0.18, 0.6], [0.32, 1.4], [0.55, 1.45], [1, 0.4]]);
        p.elbowL = p.elbowR = curve(u, [[0, 1.85], [0.18, 1.95], [0.32, 0.25], [0.55, 0.15], [1, 0.7]]);
        p.lean = curve(u, [[0, 0], [0.32, -0.12], [0.6, -0.15], [1, -0.03]]); break;
      }
      p.armL = p.armR = 0.8 + Math.max(0, hit) * 0.65;
      p.elbowL = p.elbowR = 1 - Math.max(0, hit) * 0.9; p.lean = -Math.max(0, hit) * 0.1; break;
    case 'kick': p.legSwing = 0; p.legR = 1.3 * jump; p.raiseL = p.raiseR = 0.6 * jump; p.lean = 0.12 * jump; break;
    case 'dive': {
      p.bodyWeight = 1;
      const k = clamp(pt * 5, 0, 1);
      p.tiltSide = a.poseDir * Math.sign(Math.cos(a.heading) || 1) * k * 1.35;
      p.lift = Math.sin(clamp(pt * 2.5, 0, 1) * Math.PI) * 0.5;
      p.raiseL = p.raiseR = 2.8 * k; p.legSwing = p.armL = p.armR = p.lean = 0;
      p.elbowL = p.elbowR = 0.08; break;
    }
    case 'fall': {
      p.bodyWeight = 1;
      const k = Math.min(ease(pt * 4), ease((duration - pt) / 0.6));
      p.lean = -1.5 * k; p.lift = -0.69 * k;
      p.legSwing = Math.sin(time * 14) * (pt < 1.2 ? 0.4 : 0.08) * k;
      p.armL = p.armR = 2.6 * k; break;
    }
    case 'tackle': p.bodyWeight = 1; p.lean = ease(pt * 6); p.lift = -0.55 * ease(pt * 6); p.legSwing = 0; p.legL = 1.3 * ease(pt * 6); p.armL = p.armR = -0.6 * ease(pt * 6); break;
    case 'crouch':
      plant(); p.legSpread = 0.2; p.legL = p.legR = 0.25; p.kneeL = p.kneeR = -0.65;
      p.lean = -0.22; p.raiseL = p.raiseR = 0.65; break;
    case 'stumble': p.tiltSide = wiggle(10) * 0.24; p.lean = -0.3 + wiggle(7) * 0.12; p.raiseL = 1.4 + wiggle(12) * 0.4; p.raiseR = 1.4 + wiggle(12, 1.5) * 0.4; break;
    case 'float': p.tiltSide = wiggle(5) * 0.25; p.lean = wiggle(3) * 0.2; p.raiseL = 2.2 + wiggle(11) * 0.5; p.raiseR = 2.2 + wiggle(11, 1.5) * 0.5; p.legSwing = wiggle(9) * 0.6; break;
    case 'protest': p.armL = p.armR = 1.45 + wiggle(5) * 0.12; p.elbowL = p.elbowR = 0.25; p.raiseL = p.raiseR = 0.25; p.lean = 0.06; break;
    case 'argue': p.armR = 1.2 + wiggle(9) * 0.25; p.elbowR = 0.3; p.raiseL = 0.4; p.armL = -0.2; p.lean = -0.1 + wiggle(6) * 0.06; break;
    case 'shove': p.armL = p.armR = 0.9 + 0.7 * jump; p.elbowL = p.elbowR = 0.8 - jump * 0.7; p.lean = -0.25 * jump; break;
    case 'card': p.raiseR = 2.95; p.armR = 0; p.elbowR = 0.05; break;
    case 'wave': p.raiseL = 2.6 + wiggle(8) * 0.2; p.raiseR = 2.6 + wiggle(8, 2) * 0.2; p.lift += Math.abs(wiggle(6)) * 0.1; p.armL = p.armR = 0; break;
    case 'celebrate':
      if (sp < 2) { p.lift = (0.5 + 0.5 * wiggle(6)) * 0.22; p.raiseL = p.raiseR = 2.5 + wiggle(8) * 0.15; }
      else p.raiseL = p.raiseR = 1.5;
      p.armL = p.armR = 0; p.elbowL = p.elbowR = 0.12; break;
    case 'dejected': p.lean = -0.22; p.armL *= 0.3; p.armR *= 0.3; break;
    // ---- golf. Golfista destro: il bersaglio è alla sua sinistra (−z locale, il lato del braccio R che tiene il bastone).
    case 'address': address(false); break;
    case 'swing': case 'practice': {
      address(false);
      // +1 = in cima al backswing, 0 = impatto (a metà del gesto), −1 = finale.
      const c = pose === 'swing'
        ? curve(u, [[0, 0], [0.4, 1], [0.5, 0], [0.62, -0.8], [0.8, -1], [1, -1]])
        : curve(u, [[0, 0], [0.45, 0.32], [0.75, -0.18], [1, 0]]);
      const back = Math.max(0, c), thru = Math.max(0, -c);
      // Le mani restano unite sul bastone: le due braccia girano insieme come un pendolo (lontano dal bersaglio
      // nel backswing, verso il bersaglio nel finale), il busto ruota con loro, il gomito "di dietro" si piega.
      const swing = back * 2.5 - thru * 2.65;
      p.raiseL += swing; p.raiseR -= swing;
      p.armL += (back + thru) * 0.1; p.armR += (back + thru) * 0.1;
      p.turn = -back * 1.05 + thru * 1.2;
      p.elbowL += back * 1.3; p.elbowR += thru * 1.3;
      p.wristFlexR = -(back + thru) * 0.2;
      p.lean += thru * 0.35;
      p.kneeL -= thru * 0.45; p.legL += thru * 0.2; p.kneeR -= back * 0.2;
      break;
    }
    case 'grind':
      // Vela: chino sulle manovelle, braccia che girano.
      plant(); p.lean = -0.55; p.kneeL = p.kneeR = -0.5; p.legL = p.legR = 0.3; p.legSpread = 0.12;
      p.armL = 1.3 + Math.sin(time * 9) * 0.45; p.armR = 1.3 + Math.sin(time * 9 + Math.PI) * 0.45;
      p.elbowL = p.elbowR = 0.7; p.raiseL = p.raiseR = -0.25; break;
    case 'putt': {
      address(true);
      // Pendolo delle spalle: le mani vanno indietro lungo la linea e poi attraversano la palla.
      const k = curve(u, [[0, 0], [0.3, 1], [0.42, 0], [0.7, -0.85], [1, -0.7]]) * 0.2;
      p.raiseL += k; p.raiseR -= k; p.turn = -k * 0.5;
      break;
    }
    // ---- spettatori dei momenti segreti
    case 'hug':
      // Da dietro e un po' di lato, braccia attorno alla vita di lei, dondolando piano.
      // raise ~π/2 gira il piano del gomito in orizzontale: gli avambracci si chiudono verso l'interno.
      p.armL = p.armR = 0.85; p.raiseL = p.raiseR = 1.35; p.elbowL = p.elbowR = 1.45;
      p.lean = -0.14; p.tiltSide = 0.08 + wiggle(1.1) * 0.04; p.turn = wiggle(0.8) * 0.05; break;
    case 'hide': {
      // Si abbassa di colpo, mani sul viso.
      const k = ease(pt * 5);
      p.armL = p.armR = 1.4 * k; p.elbowL = p.elbowR = 2.35 * k; p.raiseL = p.raiseR = -0.3 * k;
      p.lean = -0.55 * k; p.legL = p.legR = 0.4 * k; p.kneeL = p.kneeR = -0.85 * k; p.lift -= 0.18 * k;
      p.turn += wiggle(9) * 0.03; break;
    }
    case 'kiss': {
      // Uno con le braccia sulle spalle dell'altro, l'altro attorno alla vita (poseDir: +1 / -1);
      // si sporgono quanto basta perché le teste si tocchino, inclinate da lati opposti.
      const k = ease(pt * 3), up = a.poseDir >= 0;
      // raise ~π/2 gira il piano del gomito in orizzontale: gli avambracci si chiudono dietro collo o schiena.
      p.armL = p.armR = up ? 1.45 : 0.8; p.raiseL = p.raiseR = up ? 1.5 : 1.35; p.elbowL = p.elbowR = up ? 1.3 : 1.45;
      p.lean = -0.16 * k; p.tiltSide = (up ? 0.12 : -0.12) * k; p.lift = 0.02; break;
    }
    case 'dance':
      p.armL = 2.3 + Math.sin(time * 7 + a.id) * 0.5; p.armR = 2.3 + Math.sin(time * 7 + a.id + Math.PI) * 0.5;
      p.elbowL = p.elbowR = 0.5; p.raiseL = p.raiseR = 0.3;
      p.tiltSide = Math.sin(time * 3.5 + a.id) * 0.16; p.turn = Math.sin(time * 3.5 + a.id) * 0.35;
      p.lift = Math.abs(Math.sin(time * 7 + a.id)) * 0.09; p.legSwing = Math.sin(time * 7 + a.id) * 0.25; break;
    case 'sleep':
      // In piedi ma crollato: testa all'indietro di lato, braccia molli, respiro lento.
      p.lean = 0.16; p.tiltSide = 0.13; p.armL = p.armR = 0.05; p.elbowL = p.elbowR = 0.1;
      p.lift = Math.sin(time * 1.3 + a.id) * 0.012; break;
    case 'kneel':
      // In ginocchio, il braccio teso con l'anello.
      p.bodyWeight = 0; p.legL = 1.45; p.kneeL = -1.5; p.legR = -0.15; p.kneeR = -1.65; p.lift = -0.42;
      p.armR = 1.25; p.elbowR = 0.35; p.armL = 0.3; p.lean = -0.05; break;
  }
  return p;
}

/** All controls are functions of recorded fields, including across replay seeks. */
// Individual reach and head carriage in radians, indexed by race order.
const reach=[-.062,.052,.012,-.03,.095,.03,-.084,.07,-.018,.006,.082,-.045,.04,-.07];
const carriage=[.08,.24,.14,.29,.04,.18,.01,.28,.16,.32,.11,.21,.03,.19];

export function riding(a: Actor,time: number) {
  const phase=a.runPhase, pitch=a.terrainPitch??0, wave=Math.cos(phase);
  const smooth=THREE.MathUtils.smoothstep, mix=THREE.MathUtils.lerp;
  // poseBlendTime stops at 180 ms. A change of grip needs longer.
  const blend=smooth(a.poseTime,0,.42);
  const share=(pose: Pose)=>mix(Number(a.previousPose===pose),Number(a.pose===pose),blend);
  const uphill=smooth(pitch,.015,.083), downhill=smooth(-pitch,.015,.08)*smooth(Math.hypot(a.vel.x,a.vel.z),6,13);
  // A steep ramp can trigger another effort a frame after the last one.
  // Resume from the share still out of the saddle when normal was cut short.
  const repeat=a.pose==='sprint'&&a.previousPose==='normal'&&(a.poseFrom?.lift??0)>0;
  const stand=repeat?1-(1-blend)*smooth(a.previousPoseTime,0,.42):share('sprint');
  const attack=stand*(1-uphill);
  const win=share('celebrate');
  const stop=a.pose==='dejected'&&a.poseDur>4?smooth(a.poseTime,1.3,2.4)*(1-smooth(a.poseTime,a.poseDur-.8,a.poseDur)):0;
  const fall=a.pose==='fall'?smooth(a.poseTime,.04,.69)*(1-smooth(a.poseTime,2.15,3.54)):0;
  // Simulation supplies the slide. Unfold the recovery in three stages
  // inside the existing 3.6 s event, independently of the bike angle.
  const incident=a.pose==='fall'?a.poseTime:0;
  const check=smooth(incident,.76,1.58)*(1-smooth(incident,2.14,2.84));
  const push=smooth(incident,1.26,2.37)*(1-smooth(incident,2.54,3.35));
  const plant=smooth(incident,2.22,2.92)*(1-smooth(incident,3.14,3.54));
  const side=Math.sign(a.poseDir);
  const corner=a.pose==='fall'?0:(1-stop)*a.poseDir*(1-smooth(Math.abs(a.poseDir),.5,.85));
  const steady=(1-stand)*(1-win)*(1-stop)*(1-fall);
  const clock=(time+a.id*7.31)%31;
  const glance=steady*smooth(clock,11,11.72)*(1-smooth(clock,12.25,12.89));
  const flick=glance*smooth(clock,11.67,11.95)*(1-smooth(clock,12.05,12.38));
  const stretch=steady*smooth(clock,21,21.8)*(1-smooth(clock,22.26,23.08))*(1-downhill);
  const drops=1-(1-attack)*(1-downhill)*(a.id%5===3?1-steady:1);
  const tops=(1-drops)*(1-stand)*(a.id%5===2?1:uphill*.86);
  const rock=wave*(.006+.074*stand+.158*attack)*(1-win)*(1-stop)*(1-fall);
  const lean=corner+side*1.55*fall;
  const sway=-wave*(.014+.004*(a.id%4)+.09*stand+.077*attack)*(1-fall);
  const personal=reach[a.id%14]*(1-.72*stand)*(1-.55*drops);
  const crouch=1.107+personal+.155*drops-.048*tops-.042*uphill+.054*stand+(.235+.066*Math.sin(2*phase))*attack;
  const trunk=mix(mix(mix(crouch,.15,win),.72,stop),1.31-.60*push,fall)-.46*plant;
  const gaze=carriage[a.id%14]+(.50+.13*Math.sin(2*phase-.45))*attack+.85*stop+.38*fall-.48*check+.50*plant-.16*win
    +.048*Math.sin(time*(1.63+.06*(a.id%4))+a.id*2.25);
  const lift=stand*(.034+.017*Math.cos(2*phase))+attack*(.015+.023*Math.cos(2*phase)-.014*Math.sin(2*phase))-.187*stop-.092*fall-.136*plant;
  return {phase,win,stop,fall,check,push,plant,side,lean,corner,rock,sway,lift,trunk,gaze,glance,flick,stretch,drops,tops,stand,attack,downhill};
}

function ride(p: MotionPose, a: Actor, pose: Pose, time: number): MotionPose {
  const sprint = pose === 'sprint', joy = pose === 'celebrate';
  const bike=riding(a,time);
  p.lift=bike.lift;p.lean=-bike.trunk;
  p.legSwing=p.strideSide=0;p.legSpread=.05;p.bodyWeight=0;
  p.tiltSide=bike.sway;p.turn=0;
  // Legacy controls measure the ball of the foot 54 mm in front of the ankle.
  const hipY=.92+p.lift;
  for (const side of [0, 1]) {
    // Bici verso +x: in alto il pedale va avanti, come le ruote (angolo che decresce = senso orario visto da destra).
    const angle = -a.runPhase + side * Math.PI;
    const dx = 0.16 + Math.cos(angle) * 0.17, dy = 0.3 + Math.sin(angle) * 0.17 - hipY;
    const dist = clamp(Math.hypot(dx, dy), 0.25, 0.86), L1 = 0.43, L2 = Math.hypot(.41,.054);
    const thigh = Math.atan2(dx, -dy) + Math.acos(clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1));
    const knee = Math.acos(clamp((L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2), -1, 1)) - Math.PI - Math.atan2(.054,.41);
    if (side) { p.legR = thigh; p.kneeR = knee; } else { p.legL = thigh; p.kneeL = knee; }
  }
  // Mani sul manubrio; nell'esultanza le braccia al cielo.
  p.armL = p.armR = sprint ? 1.25 : 1.45; p.elbowL = p.elbowR = 0.25; p.raiseL = p.raiseR = -0.04;
  if (joy) { p.armL = p.armR = 0; p.raiseL = p.raiseR = 2.6 + Math.sin(time * 8) * 0.1; p.elbowL = p.elbowR = 0.15; }
  p.headUp = 0.02;
  return p;
}

export function actorMotion(a: Actor, time: number, carrying = false): MotionPose {
  const pose = samplePose(a, time, a.pose, a.poseTime, a.poseDur, carrying);
  const blend = ease(a.poseBlendTime / CONFIG.visuals.poseBlendSec);
  if (blend >= 1) return pose;
  const previous = a.poseFrom ?? samplePose(a, time, a.previousPose, a.previousPoseTime, a.previousPoseDur, carrying);
  for (const key of Object.keys(pose) as (keyof MotionPose)[]) pose[key] = THREE.MathUtils.lerp(previous[key], pose[key], blend);
  return pose;
}

/** The lowest stance foot anchors both rendering and strike kinematics to the court. */
export function stanceOffset(p: MotionPose) {
  const footY = (angle: number, knee: number, side: number) =>
    0.92 - (0.43 * Math.cos(angle) + 0.44 * Math.cos(angle + knee)) * Math.cos(side) - 0.03;
  return -(1 - p.bodyWeight) * Math.min(
    footY(p.legSwing + p.legL, p.kneeL, -p.legSpread + p.strideSide),
    footY(-p.legSwing + p.legR, p.kneeR, p.legSpread - p.strideSide));
}

/** Sample the same articulated hand/racket chain used by the athlete rig. free = il palmo della mano libera (la palla prima del servizio). */
export function netContactPoint(a: Actor, time: number, poseTime = a.poseTime, pose: Pose = a.pose, duration = a.poseDur, free = false) {
  const p = samplePose(a, time, pose, poseTime, duration);
  const hand = (side: number) => {
    const right = side < 0;
    // Racchetta, testa del bastone da golf, o il palmo.
    const point = new THREE.Vector3(0, free ? -0.06 : SPORT === 'tennis' ? -RACKET_REACH : SPORT === 'golf' ? -0.98 : -0.04, 0);
    point.applyEuler(new THREE.Euler(0, right ? p.wristR : p.wristL, right ? p.wristFlexR : p.wristFlexL));
    point.y -= 0.27;
    point.applyAxisAngle(new THREE.Vector3(0, 0, 1), right ? p.elbowR : p.elbowL);
    point.y -= 0.3;
    point.applyEuler(new THREE.Euler(right ? p.raiseR : -p.raiseL, 0, right ? p.armR : p.armL));
    point.add(new THREE.Vector3(0, 0.5, side * 0.238));
    point.applyEuler(new THREE.Euler(p.tiltSide * (1 - p.bodyWeight), p.turn, p.lean * (1 - p.bodyWeight)));
    point.y += 0.1;
    point.applyEuler(new THREE.Euler(p.tiltSide * p.bodyWeight, 0, p.lean * p.bodyWeight));
    point.y += 0.94 + p.lift + stanceOffset(p);
    return point.multiplyScalar(CONFIG.visuals.playerScale).applyAxisAngle(new THREE.Vector3(0, 1, 0), -a.heading).add(a.pos);
  };
  if (free) return hand(1);
  const contact = hand(-1);
  if ((SPORT === 'pallavolo' && (pose === 'set' || pose === 'receive')) || SPORT === 'basket') contact.add(hand(1)).multiplyScalar(0.5);
  return contact;
}
