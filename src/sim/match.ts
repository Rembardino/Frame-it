/**
 * Stato della partita e "gioco di sottofondo" automatico.
 * Nessuna grafica qui: solo posizioni, velocità, possesso palla. Il renderer legge questo stato.
 *
 * Non è una vera simulazione del calcio: il gioco automatico (passaggi, pressing) riempie il tempo,
 * mentre i momenti importanti (tiri, falli, cadute...) li mette in scena l'Event Director usando
 * le primitive "da copione" qui sotto: scriptPass, shoot, setPose, stopPlay, restartPlay.
 * Un attore con scripted = true è guidato dall'evento e ignorato dall'IA di sottofondo.
 *
 * Coordinate: x lungo il campo, z lungo la larghezza, y in alto. La camera sta a z positivo.
 * La squadra 0 attacca verso +x, la squadra 1 verso -x.
 */
import * as THREE from 'three';
import { CONFIG, DRONE_ONLY, FLOOR_Y, SPORT } from '../config';
import { TennisSimulation } from './sports/tennis';
import { VolleyballSimulation } from './sports/volleyball';
import { BoxingSimulation } from './sports/boxing';
import { GolfSimulation } from './sports/golf';
import { CyclingSimulation } from './sports/cycling';
import { SailingSimulation } from './sports/sailing';
import { BasketballRules } from './sports/basketball';
import type { SportSimulation } from './sports/types';
import { Fauna } from './fauna';
import { actorMotion, netContactPoint, type MotionPose, TACKLE_HIT } from '../animation/motion';
import { ANIMATION_CATALOG } from '../animation/assetMotion';
import { steerActor, separateActors } from './locomotion';
import type { Speech } from '../audio/speech';
import type { Shout } from '../audio/lines';

export type TeamId = 0 | 1;
/** ref = arbitro, coach = allenatore a bordo campo; fan e steward compaiono solo durante l'invasione;
 *  spectator = spettatore protagonista di un momento segreto (in tribuna o a bordo campo). */
export type Role = 'gk' | 'def' | 'mid' | 'fwd' | 'ref' | 'coach' | 'fan' | 'steward' | 'spectator';
/** windUp = rallenta e carica la gamba prima di passare o tirare; kick = il calcio vero e proprio. */
export type Pose =
  | 'normal' | 'dive' | 'celebrate' | 'dejected' | 'fall' | 'tackle' | 'stumble'
  | 'protest' | 'argue' | 'shove' | 'card' | 'windUp' | 'kick' | 'crouch' | 'wave'
  /** Basket: tiro in sospensione e passaggio a due mani. */
  | 'shoot' | 'dunk' | 'throw' | 'racket' | 'backhand' | 'serve' | 'receive' | 'set' | 'spike' | 'block'
  | 'guard' | 'jab' | 'hook' | 'uppercut' | 'recoil' | 'combo' | 'count' | 'getUp'
  /** Spettatori dei momenti segreti. */
  | 'hug' | 'hide' | 'kiss' | 'dance' | 'sleep' | 'kneel'
  /** Spettatore risucchiato dalla navicella: si dimena a mezz'aria. */
  | 'float'
  /** Golf: in posizione sulla palla, swing pieno, prova dello swing, putt. */
  | 'address' | 'swing' | 'practice' | 'putt'
  /** Ciclismo: in piedi sui pedali. Vela: alle manovelle. */
  | 'sprint' | 'grind';
export type MatchPhase = 'play' | 'goal' | 'reset' | 'dead' | 'setPiece' | 'inbound' | 'freeThrow';
export type ShotOutcome = 'goal' | 'save' | 'wide';
/** Calci piazzati del calcio: rigore, punizione diretta, calcio d'angolo. */
export type SetPieceKind = 'penalty' | 'freeKick' | 'corner';

/** Effetti speciali (eventi rari). Per aggiungerne uno: nome qui, stato in Match.sky, disegno in render/skyEffects.ts. */
export type EffectName = 'shootingStar';

/** Suoni della partita (generati dall'audio, nessun file). */
export type SoundName =
  | 'kick' | 'shot' | 'net' | 'save' | 'ooh' | 'goal' | 'whistle' | 'whistleEnd' | 'bounce' | 'swish' | 'rim'
  | 'racket' | 'volley' | 'punch' | 'knockdown' | 'bell' | 'point'
  | 'drive' | 'iron' | 'putt' | 'cup' | 'land' | 'splash' | 'sand' | 'tree'
  /** Momenti segreti: la navicella (ronzio, raggio traente, risucchio) e il cane che abbaia. */
  | 'ufo' | 'beam' | 'pop' | 'bark';
/** Segnali per l'audio: un suono in un punto del campo, o una frase urlata da un personaggio. Chi li legge li svuota. */
export type Cue = { type: 'sound'; sound: SoundName; at: THREE.Vector3; power: number } | { type: 'say'; actor: Actor; line: Shout };

/** Fatti della partita letti dall'Event Director. setPiece = sta per battersi un calcio piazzato (taker lo batte). */
export type MatchEvent =
  | { type: 'goal'; scorer: Actor; at: number }
  | { type: 'setPiece'; kind: SetPieceKind; taker: Actor; at: number };

export interface Actor {
  outOfBounds?: 'endline' | 'sideline';
  terrainPitch?: number;
  id: number;
  team: TeamId;
  role: Role;
  /** Gli extra (tifoso, steward) esistono sempre ma sono visibili solo quando attivi. */
  active: boolean;
  /** Guidato da un evento: l'IA di sottofondo non lo tocca. */
  scripted: boolean;
  /** Posizione di formazione, nel sistema "attacco verso +x". */
  base: { x: number; z: number };
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  /** Velocità smorzata (~0,25 s) che sceglie l'andatura animata: i cambi passo/corsa/lato durano una dissolvenza. */
  gaitVel?: THREE.Vector3;
  target: THREE.Vector3;
  /** Direzione in cui guarda (radianti, 0 = +x). */
  heading: number;
  speedLimit: number;
  /** Fase del passo di corsa, per l'animazione. */
  runPhase: number;
  pose: Pose;
  poseTime: number;
  /** Durata della posa (s), poi torna 'normal'. */
  poseDur: number;
  /** Imported gesture and variation are simulation state, so saved replays keep the same animation. */
  gesture?: string;
  gestureVariant?: number;
  previousGesture?: string;
  previousGestureVariant?: number;
  appearance?: number;
  /** Version of the animation pools used when this actor was recorded. */
  animationCatalog?: number;
  previousPose: Pose;
  previousPoseTime: number;
  previousPoseDur: number;
  poseBlendTime: number;
  poseFrom: MotionPose | null;
  /** Lato del tuffo del portiere (segno lungo z del mondo). */
  poseDir: number;
  /** Da fermo guarda questo attore invece della palla. */
  faceTarget: Actor | null;
  seed: number;
  /** Frase che sta dicendo (muove la bocca); la imposta l'audio quando sceglie le parole. */
  say: Speech | null;
  /** Spettatori: aspetto (vestiti normali, costume, mascotte). */
  look?: SpectatorLook;
}

/** Aspetti degli spettatori dei momenti segreti (i colori e i cappelli stanno in render/athlete.ts). */
export type SpectatorLook = 'plain' | 'banana' | 'dino' | 'clown' | 'astronaut' | 'mascot';
export const COSTUMES: SpectatorLook[] = ['banana', 'dino', 'clown', 'astronaut'];

export interface Flight {
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  /** Altezza massima della parabola. */
  arc: number;
  /** rest = la palla arriva e resta ferma (in rete, fuori, al centro). */
  kind: 'pass' | 'shot' | 'rest';
  kicker: Actor | null;
  receiver: Actor | null;
  shot: ShotOutcome | null;
  control?: 'footballHeader' | 'footballKnee';
  /** Basketball gathers the ball into the hands before the pass/shot leaves them. */
  release?: { from: THREE.Vector3; elapsed: number; duration: number };
  arrival?: THREE.Vector3;
  prepared?: boolean;
  freeThrow?: boolean;
}

export interface Ball {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  state: 'held' | 'flight' | 'loose' | 'dead';
  holder: Actor | null;
  /** Il portiere la tiene in mano. */
  inHands: boolean;
  flight: Flight | null;
  /** Rotazione accumulata, solo per la grafica. */
  spin: number;
}

/** Calcio piazzato in corso: posizioni assegnate, fischio, rincorsa, battuta. */
interface SetPiece {
  kind: SetPieceKind;
  team: TeamId;
  taker: Actor;
  spot: THREE.Vector3;
  /** Secondi dall'inizio. */
  t: number;
  /** Stacco TV già fatto per chi era in ritardo. */
  cut: boolean;
  /** Fischio dato: parte la rincorsa. */
  whistled: boolean;
  /** Angolo: chi stacca sul cross. */
  receiver: Actor | null;
  /** Posizioni assegnate a chi partecipa (gli altri tengono la formazione). */
  targets: Map<Actor, THREE.Vector3>;
}

const L = CONFIG.pitch.length;
const W = CONFIG.pitch.width;
const GW = CONFIG.pitch.goalWidth / 2;
const M = CONFIG.match;
const P = CONFIG.pitch;
const BASKET = SPORT === 'basket';
const GOLF = SPORT === 'golf';
/** Golf: durante questi gesti il golfista resta girato verso la palla, anche se la palla vola via. */
const STROKE: Pose[] = ['address', 'swing', 'practice', 'putt'];
export const BALL_RADIUS = CONFIG.visuals.ballRadius * CONFIG.visuals.ballScale;
/** Basket: x del ferro attaccato da chi attacca verso d. */
const hoopX = (d: number) => d * (L / 2 - P.hoopFromBaseline);
/** Dove aspettano gli extra quando non servono (fuori dallo stadio). */
const PARKING = new THREE.Vector3(0, 0, -80);
/** Copione della navicella (s dal suo arrivo) e quota (m) sopra il posto dello spettatore. */
export const UFO = { height: 10, arrive: 3.5, beamOn: 4, liftFrom: 4.6, liftTo: 7.6, beamOff: 7.9, leave: 8.6, gone: 11 };
/** Pose durante le quali l'attore non corre (scivola o sta a terra). */
const LOCKED: Pose[] = ['dive', 'fall', 'tackle'];
/** Scivolata: metri dal bacino al piede teso, attrito sull'erba. */
const TACKLE_REACH = 0.8, TACKLE_DRAG = 2;
/** Durata del braccio alzato al triplice fischio (senza cartellino). */
export const FINAL_WHISTLE_SEC = 2;
/** Quota dei piedi del giudice di sedia nel tennis: i piedi pendono davanti alla seduta. */
const TENNIS_UMPIRE_Y = 1.42;

/** Calcio a 7: 1-3-2-1. Metri su un campo 60x40, scalati sulla dimensione reale. */
const FORMATION: { role: Role; x: number; z: number }[] = SPORT === 'tennis' || SPORT === 'boxe' || GOLF
  ? [{ role: 'fwd', x: 0, z: 0 }]
  // Ciclismo: capitano (velocista), due uomini di fiducia, gregari. Vela: due barche, timoniere e tailer.
  : SPORT === 'ciclismo' ? Array.from({ length: CONFIG.cycling.riders }, (_, i): { role: Role; x: number; z: number } => ({ role: i % 4 === 0 ? 'fwd' : i % 2 ? 'mid' : 'def', x: 0, z: 0 }))
  : SPORT === 'vela' ? [{ role: 'fwd', x: 0, z: 0 }, { role: 'mid', x: 0, z: 0 }, { role: 'fwd', x: 0, z: 0 }, { role: 'mid', x: 0, z: 0 }]
  : SPORT === 'pallavolo'
  ? [{ role: 'fwd', x: 0, z: 0 }, { role: 'mid', x: 0, z: 0 }, { role: 'fwd', x: 0, z: 0 },
    { role: 'def', x: 0, z: 0 }, { role: 'def', x: 0, z: 0 }, { role: 'def', x: 0, z: 0 }]
  : BASKET
  ? [
    // Basket: posizioni d'attacco, in metri dalla linea di fondo attaccata (x) e laterali (z).
    // mid = playmaker, fwd = ali, def = lunghi (sotto canestro).
    { role: 'mid', x: 8.5, z: 0 },
    { role: 'fwd', x: 5.5, z: -5.2 },
    { role: 'fwd', x: 5.5, z: 5.2 },
    { role: 'def', x: 2.2, z: -2.6 },
    { role: 'def', x: 2.8, z: 2.6 },
  ]
  : [
    { role: 'gk', x: -27, z: 0 },
    { role: 'def', x: -18, z: -10 },
    { role: 'def', x: -19, z: 0 },
    { role: 'def', x: -18, z: 10 },
    { role: 'mid', x: -9, z: -7 },
    { role: 'mid', x: -9, z: 7 },
    { role: 'fwd', x: -2, z: 0 },
  ];
const TEAM_SIZE = FORMATION.length;

const clamp = THREE.MathUtils.clamp;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Verso di attacco della squadra lungo x: +1 o -1. */
export const dirOf = (t: TeamId) => (t === 0 ? 1 : -1);
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const xzDist = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
const tmp = new THREE.Vector3();

export function clampToPitch(v: THREE.Vector3, margin: number) {
  v.x = clamp(v.x, -L / 2 + margin, L / 2 - margin);
  v.z = clamp(v.z, -W / 2 + margin, W / 2 - margin);
  return v;
}

function makeActor(id: number, team: TeamId, role: Role, base = { x: 0, z: 0 }): Actor {
  return {
    id, team, role, base, appearance: Math.floor(Math.random() * 14), animationCatalog:ANIMATION_CATALOG,
    active: true,
    scripted: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    target: new THREE.Vector3(),
    heading: team === 0 ? 0 : Math.PI,
    speedLimit: M.runSpeed,
    runPhase: Math.random() * 10,
    pose: 'normal',
    poseTime: 0,
    poseDur: Infinity,
    previousPose: 'normal', previousPoseTime: 0, previousPoseDur: Infinity,
    poseBlendTime: CONFIG.visuals.poseBlendSec,
    poseFrom: null,
    poseDir: 0,
    faceTarget: null,
    seed: Math.random() * 100,
    say: null,
  };
}

export class Match {
  private gestureCounts = new Map<string, number>();
  readonly sportSimulation: SportSimulation | null;
  readonly basketball: BasketballRules | null;
  /** I 14 giocatori. */
  readonly actors: Actor[] = [];
  /** Arbitro, allenatori, tifoso, steward. */
  readonly extras: Actor[] = [];
  readonly referee: Actor;
  readonly coaches: Actor[] = [];
  readonly ball: Ball = {
    pos: new THREE.Vector3(0, BALL_RADIUS, 0),
    vel: new THREE.Vector3(),
    state: 'dead',
    holder: null,
    inHands: false,
    flight: null,
    spin: 0,
  };
  score: [number, number] = [0, 0];
  /** Orologio della partita (s): scorre sempre, anche durante falli ed esultanze, come nel calcio vero. */
  clock = 0;
  phase: MatchPhase = 'play';
  /** 0..1: quanto è eccitato il pubblico. */
  excitement = 0;
  /** Triplice fischio dato: niente più cartellini né proteste dell'arbitro. */
  over = false;
  /** Quanti stacchi televisivi ci sono stati (la grafica fa una breve dissolvenza a ogni nuovo stacco). */
  cuts = 0;
  /** Tempo totale trascorso (s), base dei tempi dei momenti. */
  time = 0;
  /** Coda di eventi: chi la legge la svuota. */
  readonly events: MatchEvent[] = [];
  /** Suoni e frasi per l'audio (main.ts la svuota a ogni fotogramma; senza audio resta corta). */
  readonly cues: Cue[] = [];
  /** La palla la gestisce un evento: niente decisioni automatiche, contrasti, intercetti. */
  ballScripted = false;
  /** Animali degli eventi (cervi, stormi, delfini...): li disegna render/fauna.ts. */
  readonly fauna = new Fauna();
  /** Cielo: stella cadente. from/to sono decisi quando l'evento parte, così il pubblico sa già dove guardare.
   *  ufo = la navicella del momento segreto: t0 = quando arriva, seat = il posto dello spettatore rapito (resta vuoto). */
  readonly sky = {
    star: { planned: false, active: false, t: 0, dur: 1.3, from: new THREE.Vector3(), to: new THREE.Vector3() },
    ufo: { t0: -Infinity, seat: null as THREE.Vector3 | null, side: 1 },
  };

  private phaseTime = 0;
  private possession: TeamId = 0;
  private holdTimer = 0;
  private kickoffTeam: TeamId = 0;
  private scorer: Actor | null = null;
  private celebrateSpot = new THREE.Vector3();
  private deadDelay = 0;
  private onDeadEnd: (() => void) | null = null;
  /** Dopo un fischio: chi va a battere la punizione. */
  private restartTaker: Actor | null = null;
  /** Palla appena ricevuta: scarto dal piede che si annulla in fretta, così non "salta" tra i piedi. */
  private catchOffset = new THREE.Vector3();
  private catchFrom: THREE.Vector3 | null = null;
  private heldPose: Pose | null = null;
  /** Basket: quanto vale il tiro in volo (2 o 3). */
  private shotPoints = 2;
  /** Calcio: calcio piazzato in corso (rigore, punizione, angolo). */
  private setPiece: SetPiece | null = null;
  /** Ultima squadra che ha toccato il pallone: decide a chi va la rimessa quando esce. */
  private lastTouch: TeamId = 0;
  /** Il prossimo a raggiungere il pallone fermo lo rimette con le mani (rimessa laterale). */
  private throwIn = false;
  /** Chi riceve il cross dall'angolo tira al volo appena gli arriva. */
  private firstTimeShooter: Actor | null = null;
  /** Esito dei tiri decisi dalla partita (angoli, battute senza copione): lo imposta il Director per tenere il punteggio coerente. */
  resolveOutcome: ((requested: ShotOutcome | undefined, attack: TeamId, goalChance?: number) => ShotOutcome) | null = null;

  constructor() {
    let id = 0;
    const sx = BASKET ? 1 : L / 60;
    const sz = BASKET ? 1 : W / 40;
    for (const team of (SPORT === 'ciclismo' ? [0] : [0, 1]) as TeamId[]) {
      for (const f of FORMATION) this.actors.push(makeActor(id++, team, f.role, { x: f.x * sx, z: f.z * sz }));
    }
    for (const a of this.actors) a.pos.copy(this.kickoffSpot(a, 0));

    this.referee = makeActor(id++, 0, 'ref');
    this.referee.pos.set(-4, 0, -8);
    this.extras.push(this.referee);
    // Allenatori nell'area tecnica, sul lato lontano dalla camera.
    for (const team of [0, 1] as TeamId[]) {
      // Tennis: verso il fondo del proprio lato, non sotto il seggiolone dove stanno le sedie dei giocatori.
      const c = makeActor(id++, team, 'coach', SPORT === 'tennis' ? { x: (team === 0 ? -1 : 1) * (L / 2 - 2.5), z: -(W / 2 + 2.3) }
        : { x: (team === 0 ? -7 : 7) * (L / 60), z: -(W / 2 + 1.8) });
      c.pos.set(c.base.x, 0, c.base.z);
      this.coaches.push(c);
      this.extras.push(c);
    }
    for (const role of ['fan', 'steward', 'steward'] as Role[]) {
      const a = makeActor(id++, 0, role);
      a.active = false;
      a.pos.copy(PARKING);
      this.extras.push(a);
    }
    // Spettatori dei momenti segreti: tre normali, uno in costume, e la mascotte dove ce n'è una.
    const looks: SpectatorLook[] = ['plain', 'plain', 'plain', COSTUMES[Math.floor(Math.random() * COSTUMES.length)]];
    if (SPORT === 'calcio' || BASKET) looks.push('mascot');
    for (const look of looks) {
      const a = makeActor(id++, 0, 'spectator');
      a.look = look;
      a.active = false;
      a.pos.copy(PARKING);
      this.extras.push(a);
    }
    this.sportSimulation = SPORT === 'tennis' ? new TennisSimulation(this)
      : SPORT === 'pallavolo' ? new VolleyballSimulation(this)
      : SPORT === 'boxe' ? new BoxingSimulation(this)
      : GOLF ? new GolfSimulation(this)
      : SPORT === 'ciclismo' ? new CyclingSimulation(this)
      : SPORT === 'vela' ? new SailingSimulation(this) : null;
    this.basketball = BASKET ? new BasketballRules(this, {
      phase: phase => this.setPhase(phase), hold: (a, hold, hands) => this.giveBall(a, hold, hands),
      shot: (a, outcome) => this.shootHoop(a, outcome), goal: (a, points) => this.onGoal(a, points),
      rest: to => this.launch(to, 0.45, 0, 'rest', null),
    }) : null;
    if (!this.sportSimulation) this.kickoff(0);
    else if (!DRONE_ONLY) {
      // Pallavolo: il primo arbitro sta in piedi sulla pedana del seggiolone (sportCourts.ts refereeChair), guardando la rete.
      if (SPORT === 'pallavolo') { this.referee.pos.set(0, 1.7, -(W / 2 + 1.1)); this.referee.heading = Math.PI / 2; }
      // Tennis: il giudice di sedia sta seduto sul seggiolone (seduta a 1,85 m, la ripresa seduta abbassa il bacino di ~0,45 m).
      else if (SPORT === 'tennis') { this.referee.pos.set(0, TENNIS_UMPIRE_Y, -(W / 2 + 1.1)); this.referee.heading = Math.PI / 2; }
      else this.referee.pos.set(0, 0, -(W / 2 + 1));
      this.referee.target.copy(this.referee.pos);
    }
  }

  /** Giocatori + extra attivi. */
  get everyone() {
    return [...this.actors, ...this.extras.filter((e) => e.active)];
  }

  update(dt: number) {
    this.time += dt;
    this.phaseTime += dt;
    this.excitement = Math.max(0, this.excitement - dt * 0.2);
    if (!BASKET || this.phase === 'play') this.clock += dt;

    if (this.sportSimulation) {
      this.sportSimulation.update(dt);
      if (!DRONE_ONLY) this.updateCoaches(); // golf: gli allenatori fanno i caddie; ciclismo e vela: in disparte
      const star = this.sky.star;
      if (star.active && (star.t += dt) >= star.dur) star.active = false;
      this.moveActors(dt);
      return;
    }

    switch (this.phase) {
      case 'play':
        this.updatePlay(dt);
        break;
      case 'goal':
        if (BASKET) {
          // Niente festa lunga: tutti tornano in difesa/attacco, poi rimessa dal fondo.
          this.updateFormation();
          if (this.phaseTime > 0.7) this.basketball!.startInbound(this.kickoffTeam, this.ball.pos, true);
          break;
        }
        this.updateCelebration();
        if (this.phaseTime > M.celebrateSec) this.startReset();
        break;
      case 'inbound': case 'freeThrow':
        this.basketball!.update(dt);
        break;
      case 'reset': {
        // Si riparte solo con tutti nella propria metà campo, ai loro posti.
        let ready = true;
        for (const a of this.actors) {
          a.target.copy(this.kickoffSpot(a, this.kickoffTeam));
          a.speedLimit = M.runSpeed * 0.8;
          if (xzDist(a.pos, a.target) > 0.7) ready = false;
        }
        if (this.ball.state !== 'dead') break;
        if (ready && this.phaseTime >= M.resetSec) this.kickoff(this.kickoffTeam);
        else if (!ready && this.phaseTime > M.resetCutSec) this.cutToKickoff();
        break;
      }
      case 'dead':
        this.updateFormation();
        if (this.restartTaker) {
          const t = this.restartTaker;
          t.target.copy(this.ball.pos).setY(0);
          t.speedLimit = M.runSpeed;
          if (xzDist(t.pos, this.ball.pos) < 1) {
            this.restartTaker = null;
            this.setPhase('play');
            if (this.throwIn) {
              // Rimessa laterale: pallone sopra la testa, lancio con due mani a un compagno vicino.
              this.throwIn = false;
              this.setPose(t, 'throw', 0.9);
              this.giveBall(t, 0.55, true);
            } else this.giveBall(t, 0.8);
          }
        } else if (this.phaseTime > this.deadDelay) {
          const next = this.onDeadEnd;
          this.onDeadEnd = null;
          this.setPhase('play');
          next?.();
        }
        break;
      case 'setPiece':
        this.updateSetPiece(dt);
        break;
    }
    this.updateReferee();
    if(SPORT==='calcio')for(const gk of this.actors.filter(a=>a.role==='gk')){
      const elapsed=this.time+gk.id*.7;
      if(gk.pose==='normal'&&!gk.scripted&&this.ball.holder!==gk&&Math.floor(elapsed/11)!==Math.floor((elapsed-dt)/11))
        this.setPose(gk,'wave',1.5,null,'keeperDirect');
    }
    this.updateCoaches();
    const star = this.sky.star;
    if (star.active && (star.t += dt) >= star.dur) star.active = false;
    this.updateBall(dt);
    this.moveActors(dt);
  }

  // ---------------------------------------------------------------- primitive per gli eventi

  /** Passaggio da copione: arriva sempre al ricevitore, che va incontro al pallone. */
  scriptPass(from: Actor, to: Actor): boolean {
    const b = this.ball;
    if (b.holder !== from) return false;
    const speed = M.passSpeed * 1.2;
    const target = to.pos.clone().addScaledVector(to.vel, xzDist(from.pos, to.pos) / speed);
    clampToPitch(target, 1).setY(BASKET ? 1.2 : BALL_RADIUS);
    const aerial=this.gestureCounts.get('aerial-pass')??0;this.gestureCounts.set('aerial-pass',aerial+1);
    if(SPORT==='calcio'&&aerial%4===2)target.y=1.25*CONFIG.visuals.playerScale;
    const dist = xzDist(target, b.pos);
    this.launch(target, dist / speed, dist > 22 ? dist * 0.12 : BASKET ? 0.3 + dist * 0.06 : 0.15, 'pass', from, to);
    to.target.copy(target).setY(0);
    if (BASKET) to.target.sub(netContactPoint(to, this.time, 0.12, 'receive', 0.4).sub(to.pos)).setY(0);
    return true;
  }

  /** Imposta una posa per dur secondi. Cadere o entrare in scivolata fa perdere la palla. */
  setPose(a: Actor, pose: Pose, dur = Infinity, face: Actor | null = null, gesture?: string) {
    if (SPORT === 'boxe' && a.role === 'ref' && pose === 'card') pose = 'count';
    a.poseFrom = actorMotion(a, this.time, this.ball.holder === a);
    a.previousPose = a.pose;
    a.previousPoseTime = a.poseTime;
    a.previousPoseDur = a.poseDur;
    a.previousGesture = a.gesture;
    a.previousGestureVariant = a.gestureVariant;
    a.gesture = gesture;
    const key = `${a.id}:${gesture ?? pose}`;
    a.gestureVariant = this.gestureCounts.get(key) ?? 0;
    this.gestureCounts.set(key, a.gestureVariant + 1);
    a.poseBlendTime = 0;
    a.pose = pose;
    a.poseTime = 0;
    a.poseDur = dur;
    a.faceTarget = face;
    const line = this.shoutFor(a, pose);
    if (line) this.say(a, line);
    if (pose === 'tackle') a.vel.set(Math.cos(a.heading) * 7, 0, Math.sin(a.heading) * 7);
    if ((pose === 'fall' || pose === 'tackle') && this.ball.holder === a) this.looseBall(3, a.heading);
  }

  /**
   * Entra in scivolata su victim, mirando a dove sarà al momento del contatto. false = ancora troppo lontano: chi corre continua
   * ad avvicinarsi (prima si tuffava da qualunque distanza e l'altro cadeva da solo).
   */
  slideTackle(a: Actor, victim: Actor, dur: number): boolean {
    tmp.copy(victim.pos).addScaledVector(victim.vel, TACKLE_HIT).sub(a.pos).setY(0);
    const run = tmp.length() - TACKLE_REACH;
    if (run > 2) return false;
    this.setPose(a, 'tackle', dur);
    a.vel.copy(tmp).normalize().multiplyScalar(Math.max(0.3, run) * TACKLE_DRAG / (1 - Math.exp(-TACKLE_DRAG * TACKLE_HIT)));
    return true;
  }

  /** Un suono nel punto at (power 0..1 = intensità). */
  sound(sound: SoundName, at: THREE.Vector3, power = 1) {
    this.pushCue({ type: 'sound', sound, at: at.clone(), power });
  }

  /** Un personaggio urla una frase della categoria line (le parole le sceglie l'audio, nella lingua del gioco). */
  say(actor: Actor, line: Shout) {
    this.pushCue({ type: 'say', actor, line });
  }

  private pushCue(c: Cue) {
    this.cues.push(c);
    if (this.cues.length > 64) this.cues.shift(); // nessuno ascolta (test, simulazioni): non cresce all'infinito
  }

  /** Chi parla quando assume una posa, e cosa dice. */
  private shoutFor(a: Actor, pose: Pose): Shout | null {
    if (a.role === 'ref') return pose === 'card' ? (SPORT === 'boxe' ? 'count' : GOLF ? 'quiet' : this.over ? null : 'card') : pose === 'protest' ? 'steward' : null;
    if (a.role === 'steward') return pose === 'tackle' ? 'steward' : null;
    if (a.role === 'fan') return pose === 'wave' ? 'fan' : pose === 'fall' ? 'ouch' : null;
    if (a.role === 'spectator') {
      const lines: Partial<Record<Pose, Shout>> = { hide: 'hide', wave: 'fan', dance: 'fan', stumble: 'ouch', fall: 'ouch', celebrate: 'yes', dejected: 'dejected', float: 'help' };
      return lines[pose] ?? null;
    }
    if (a.role === 'coach') return pose === 'argue' ? 'coach' : pose === 'celebrate' ? 'celebrate' : pose === 'dejected' ? 'dejected' : null;
    const lines: Partial<Record<Pose, Shout>> = {
      protest: 'protest', argue: 'argue', shove: 'shove', stumble: 'ouch', fall: 'ouch', celebrate: 'celebrate', dejected: 'dejected',
    };
    return lines[pose] ?? null;
  }

  /** Fischio: gioco fermo finché un evento non chiama restartPlay(). */
  stopPlay() {
    if (this.phase !== 'play') return;
    if (this.over) this.sound(DRONE_ONLY ? 'point' : 'whistleEnd', this.referee.pos);
    else {
      this.sound('whistle', this.referee.pos);
      // "Fallo!", tranne quando si ferma il gioco per un invasore.
      if (!this.extras.some((e) => e.role === 'fan' && e.active)) this.say(this.referee, 'foul');
    }
    const b = this.ball;
    if (!DRONE_ONLY && !BASKET) b.pos.y = BALL_RADIUS;
    b.state = 'dead';
    b.holder = null;
    b.flight = null;
    b.inHands = false;
    b.vel.set(0, 0, 0);
    this.deadBall(Infinity, () => {});
  }

  /** Riprende il gioco: nel calcio, vicino alla porta, con un rigore o una punizione; altrimenti il più vicino va sul pallone. */
  restartPlay(team: TeamId) {
    if (this.phase !== 'dead' || this.deadDelay !== Infinity) return;
    if (BASKET) return this.basketball!.startInbound(team);
    const kind = this.setPieceFor(team);
    if (kind) return this.startSetPiece(kind, team);
    this.restartTaker =
      this.nearest(this.ball.pos, (a) => a.team === team && a.role !== 'gk' && !a.scripted) ??
      this.nearest(this.ball.pos, (a) => a.team === team && a.role !== 'gk');
  }

  // ---------------------------------------------------------------- calci piazzati (calcio)

  /** Fallo in area = rigore; entro freeKickRange metri dalla porta attaccata = punizione diretta. */
  private setPieceFor(team: TeamId): SetPieceKind | null {
    if (BASKET || this.sportSimulation || this.over) return null;
    const d = dirOf(team), b = this.ball.pos;
    const dist = Math.abs(d * L / 2 - b.x);
    if (dist < 0.2 * L && Math.abs(b.z) < 0.3 * W && b.x * d > 0) return 'penalty';
    if (dist < M.freeKickRange) return 'freeKick';
    return null;
  }

  /** Mette tutti al loro posto: battitore in rincorsa, barriera, portiere, attaccanti in area; poi fischio e battuta. */
  private startSetPiece(kind: SetPieceKind, team: TeamId) {
    const d = dirOf(team), b = this.ball;
    const spot = kind === 'penalty' ? new THREE.Vector3(d * (L / 2 - 0.15 * L), 0, 0)
      : kind === 'corner' ? new THREE.Vector3(d * (L / 2 - 0.3), 0, Math.sign(b.pos.z || 1) * (W / 2 - 0.3))
      : clampToPitch(b.pos.clone(), 1).setY(0);
    b.pos.copy(spot).setY(BALL_RADIUS); b.state = 'dead'; b.holder = null; b.flight = null; b.inHands = false; b.vel.set(0, 0, 0);
    this.ballScripted = false;
    this.restartTaker = null;
    const goal = new THREE.Vector3(d * L / 2, 0, 0);
    const toGoal = goal.clone().sub(spot).setY(0).normalize();
    const sideways = new THREE.Vector3(-toGoal.z, 0, toGoal.x);
    const attackers = this.actors.filter((a) => a.team === team && a.role !== 'gk');
    const defenders = this.actors.filter((a) => a.team !== team && a.role !== 'gk');
    const gk = this.actors.find((a) => a.team !== team && a.role === 'gk')!;
    const taker = kind === 'penalty'
      ? attackers.find((a) => a.role === 'fwd' && a.pose !== 'fall') ?? attackers[0]
      : this.nearest(spot, (a) => a.team === team && a.role !== 'gk' && a.pose !== 'fall') ?? attackers[0];
    const targets = new Map<Actor, THREE.Vector3>();
    // Rincorsa: qualche metro dietro il pallone, un po' di lato per l'angolo di tiro.
    targets.set(taker, clampToPitch(spot.clone().addScaledVector(toGoal, kind === 'penalty' ? -3.8 : -3).addScaledVector(sideways, (taker.id % 2 ? 1 : -1) * 1.2), 0.5));
    let receiver: Actor | null = null;
    const box = 0.2 * L;
    if (kind === 'penalty') {
      targets.set(gk, new THREE.Vector3(d * (L / 2 - 0.35), 0, 0));
      // Tutti gli altri fuori dall'area, lungo il limite e la lunetta, attaccanti e difensori mischiati.
      const others = [...attackers.filter((a) => a !== taker), ...defenders].sort((p, q) => p.pos.z - q.pos.z);
      others.forEach((a, i) => {
        const z = -8 + (16 * i) / Math.max(1, others.length - 1);
        const arc = Math.max(0, 1 - (z / 6) ** 2) * 1.6;
        targets.set(a, new THREE.Vector3(d * (L / 2 - box - 1 - arc - (a.team === team ? 0.5 : 0)), 0, z));
      });
    } else {
      const nearPost = Math.sign(spot.z || 1);
      if (kind === 'freeKick') {
        // Barriera a distanza regolamentare, spostata di mezzo uomo a coprire il palo vicino.
        const n = xzDist(spot, goal) < 16 ? 4 : 3;
        const center = spot.clone().addScaledVector(toGoal, M.wallDistance).addScaledVector(sideways, 0.4 * nearPost * Math.sign(sideways.z || 1));
        const wall = [...defenders].sort((p, q) => xzDist(p.pos, center) - xzDist(q.pos, center)).slice(0, n);
        wall.forEach((a, i) => targets.set(a, clampToPitch(center.clone().addScaledVector(sideways, (i - (n - 1) / 2) * 0.52), 0.5)));
        targets.set(gk, new THREE.Vector3(d * (L / 2 - 0.4), 0, -nearPost * 1.1));
      } else targets.set(gk, new THREE.Vector3(d * (L / 2 - 0.5), 0, -nearPost * 0.6));
      // Attaccanti in area (sul corner anche chi stacca), ognuno marcato da un difensore libero.
      const runners = attackers.filter((a) => a !== taker).sort((p, q) => q.pos.x * d - p.pos.x * d).slice(0, kind === 'corner' ? 4 : 3);
      const markers = defenders.filter((a) => !targets.has(a));
      runners.forEach((a, i) => {
        const z = (i % 2 ? 1 : -1) * (1.5 + Math.floor(i / 2) * 2.2) * (kind === 'corner' ? -nearPost : 1);
        const depth = kind === 'corner' ? 5 + i * 1.3 : box - 2.5 + i * 0.7;
        targets.set(a, new THREE.Vector3(d * (L / 2 - depth), 0, z));
        const m = markers.shift();
        if (m) targets.set(m, new THREE.Vector3(d * (L / 2 - depth + 1), 0, z * 0.9));
      });
      if (kind === 'corner') receiver = runners[0] ?? null;
    }
    for (const a of this.actors) {
      if (!LOCKED.includes(a.pose)) this.setPose(a, 'normal');
      a.faceTarget = null;
    }
    this.setPiece = { kind, team, taker, spot, t: 0, cut: false, whistled: false, receiver, targets };
    // L'arbitro si ferma e indica il punto di battuta (guarda il pallone, appena messo sul punto).
    if (!this.referee.scripted) this.setPose(this.referee, 'count', 1.8, null, 'officialPoint');
    this.setPhase('setPiece');
    this.events.push({ type: 'setPiece', kind, taker, at: this.time });
  }

  private updateSetPiece(dt: number) {
    const sp = this.setPiece!;
    sp.t += dt;
    this.updateFormation();
    for (const [a, p] of sp.targets) {
      if (LOCKED.includes(a.pose)) continue;
      a.target.copy(p);
      a.speedLimit = a === sp.taker ? M.walkSpeed * 1.4 : M.jogSpeed;
    }
    const ready = M.setPieceReadySec;
    if (!sp.cut && sp.t > ready - 0.6) {
      // Stacco TV: chi è ancora in ritardo salta al suo posto.
      sp.cut = true;
      if ([...sp.targets].some(([a, p]) => xzDist(a.pos, p) > 1.2)) {
        for (const [a, p] of sp.targets) { a.pos.copy(p).setY(0); a.vel.set(0, 0, 0); a.heading = Math.atan2(sp.spot.z - p.z, sp.spot.x - p.x); }
        this.cuts++;
      }
    }
    if (!sp.whistled && sp.t >= ready) {
      sp.whistled = true;
      this.sound('whistle', this.referee.pos, 0.7);
      this.setPose(sp.taker, 'windUp', 1.4);
      this.excitement = Math.max(this.excitement, sp.kind === 'penalty' ? 0.7 : 0.5);
    }
    if (!sp.whistled) return;
    const taker = sp.taker;
    if (this.ball.holder !== taker) {
      taker.target.copy(sp.spot);
      taker.speedLimit = sp.kind === 'penalty' ? M.runSpeed : M.jogSpeed;
      if (xzDist(taker.pos, sp.spot) < 0.8 || sp.t > ready + 2.5) {
        // Da qui il Director può chiamare shoot(); se nessuno lo fa entro mezzo secondo batte la partita.
        this.giveBall(taker, 0.5);
        // A dead ball is struck, not received: load the kicking leg until the strike (the hold above).
        this.setPose(taker, 'windUp', 0.6);
        this.lastTouch = sp.team;
      }
    } else if ((this.holdTimer -= dt) <= 0) this.kickSetPiece();
  }

  /** Battuta decisa dalla partita: tiro (rigore, punizione) o cross in area (angolo). */
  private kickSetPiece() {
    const sp = this.setPiece!;
    if (sp.kind === 'corner' && sp.receiver) {
      const to = sp.receiver.pos.clone().addScaledVector(sp.receiver.vel, 0.4);
      clampToPitch(to, 1).setY(1.55 * CONFIG.visuals.playerScale);
      const dist = xzDist(to, this.ball.pos);
      this.firstTimeShooter = sp.receiver;
      this.launch(to, dist / (M.passSpeed * 1.1), 2.2 + dist * 0.06, 'pass', sp.taker, sp.receiver);
      sp.receiver.target.copy(to).setY(0);
      this.endSetPiece();
      return;
    }
    const chance = sp.kind === 'penalty' ? M.penaltyGoalChance : undefined;
    const outcome = this.resolveOutcome?.(undefined, sp.team, chance) ?? (chance !== undefined && Math.random() < chance ? 'goal' : undefined);
    this.shoot(sp.taker, outcome);
  }

  /** Il pallone è stato battuto: si torna al gioco normale. */
  private endSetPiece() {
    if (!this.setPiece) return;
    this.setPiece = null;
    this.setPhase('play');
  }

  /** Prepara un effetto (all'inizio dell'evento): sceglie dove apparirà. */
  prepareEffect(e: EffectName) {
    if (e !== 'shootingStar') return;
    // In un punto del cielo visibile dalla camera, non per forza dove stai guardando.
    const c = CONFIG.camera.position;
    const az = rand(-55, 55) * (Math.PI / 180);
    const el = rand(22, 36) * (Math.PI / 180);
    const sweep = (Math.random() < 0.5 ? -1 : 1) * 0.38;
    const at = (a: number, e2: number) => new THREE.Vector3(c.x + Math.sin(a) * Math.cos(e2) * 300, c.y + Math.sin(e2) * 300, c.z - Math.cos(a) * Math.cos(e2) * 300);
    const s = this.sky.star;
    s.from.copy(at(az, el));
    s.to.copy(at(az + sweep, el - 0.14));
    s.planned = true;
  }

  startEffect(e: EffectName) {
    if (e === 'shootingStar') Object.assign(this.sky.star, { active: true, t: 0 });
  }

  /** Testa e coda della stella (anche prima che appaia: punta a dove apparirà). */
  starPoints() {
    const s = this.sky.star;
    const u = clamp(s.t / s.dur, 0, 1);
    return { head: s.from.clone().lerp(s.to, u), tail: s.from.clone().lerp(s.to, Math.max(0, u - 0.3)) };
  }

  /**
   * Dove sta la navicella all'istante time (dipende solo dal tempo: nei replay rifà lo stesso volo).
   * beam = raggio traente 0..1, lift = quanto è salito lo spettatore 0..1, look = il pubblico guarda in su.
   */
  ufoPose(time = this.time) {
    const u = this.sky.ufo, T = UFO, t = time - u.t0;
    const visible = !!u.seat && t >= 0 && t <= T.gone;
    const hover = (u.seat ?? PARKING).clone().add(new THREE.Vector3(0, T.height, 0));
    const pos = hover.clone();
    if (t < T.arrive) {
      // Scende da lontano, dietro le tribune, frenando.
      const k = 1 - (1 - clamp(t / T.arrive, 0, 1)) ** 3;
      pos.add(new THREE.Vector3(-u.side * 140, 70, -90).multiplyScalar(1 - k));
    } else if (t > T.leave) {
      // Riparte accelerando, in alto e di lato.
      const k = ((t - T.leave) / (T.gone - T.leave)) ** 2;
      pos.add(new THREE.Vector3(u.side * 220, 150, -60).multiplyScalar(k));
    }
    pos.y += Math.sin(t * 2.3) * 0.25;
    const ramp = (a: number, b: number) => clamp((t - a) / (b - a), 0, 1);
    return {
      visible, pos, t,
      beam: ramp(T.beamOn, T.beamOn + 0.4) * (1 - ramp(T.beamOff, T.beamOff + 0.4)),
      lift: (1 - Math.cos(Math.PI * ramp(T.liftFrom, T.liftTo))) / 2,
      look: visible ? ramp(0.8, 2) * (1 - ramp(T.leave + 0.5, T.gone)) : 0,
    };
  }

  /** Triplice fischio: gioco fermo per sempre. */
  endMatch() {
    this.basketball?.stop();
    this.over = true;
    this.stopPlay();
    this.restartTaker = null;
    if (this.sportSimulation) this.everyone.forEach((a) => { a.target.copy(a.pos); a.vel.set(0, 0, 0); });
    this.setPose(this.referee, 'card', FINAL_WHISTLE_SEC);
  }

  get isStopped() {
    return this.phase === 'dead' && this.deadDelay === Infinity;
  }

  /** Tiro verso la porta avversaria. Senza esito indicato lo sceglie a caso coi pesi di CONFIG. */
  shoot(h: Actor, outcome?: ShotOutcome) {
    this.ballScripted = false; // da qui in poi decide la fisica: gol, parata o fuori
    this.endSetPiece(); // la battuta di un rigore o di una punizione riporta al gioco
    this.lastTouch = h.team;
    if (BASKET) return this.shootHoop(h, outcome ?? (Math.random() < 0.5 ? 'goal' : 'save'));
    const d = dirOf(h.team);
    const gk = this.actors.find((a) => a.team !== h.team && a.role === 'gk')!;
    const gh = CONFIG.pitch.goalHeight;
    if (!outcome) {
      const o = M.shotOutcome;
      const r = Math.random() * (o.goal + o.save + o.wide);
      outcome = r < o.goal ? 'goal' : r < o.goal + o.save ? 'save' : 'wide';
    }
    const side = Math.random() < 0.5 ? -1 : 1;

    let tz: number, ty: number, reach: number;
    if (outcome === 'goal') {
      tz = side * rand(GW * 0.4, GW - 0.35);
      ty = rand(0.3, gh - 0.3);
      // Tuffo corto, a volte dalla parte sbagliata.
      reach = gk.pos.z + Math.sign(tz - gk.pos.z) * (Math.random() < 0.35 ? -0.8 : 0.6);
    } else if (outcome === 'save') {
      tz = clamp(gk.pos.z + rand(-2, 2), -GW + 0.4, GW - 0.4);
      ty = rand(0.3, 1.6);
      reach = tz;
    } else {
      tz = side * rand(GW + 0.5, GW + 3);
      ty = rand(0.2, 3.2);
      reach = gk.pos.z + side * 0.8;
    }

    const to = new THREE.Vector3(d * L / 2, ty, tz);
    this.launch(to, xzDist(to, this.ball.pos) / M.shotSpeed, 0.3, 'shot', h, null);
    this.ball.flight!.shot = outcome;

    gk.scripted = false;
    this.setPose(gk, 'dive', 1.4, null, outcome === 'save' ? (ty > 1.1 ? 'keeperCatch' : 'keeperDive') : outcome === 'wide' ? 'keeperMiss' : 'keeperBlock');
    gk.poseTime = -0.15; // tempo di reazione
    gk.poseDir = Math.sign(reach - gk.pos.z) || 1;
    gk.target.set(gk.pos.x, 0, reach);
    this.excitement = Math.max(this.excitement, 0.6);
  }

  /** Basket: goal = canestro, save = sul ferro, wide = sul tabellone. Il rimbalzo lo prende chi è vicino. */
  prepareDunk(actor: Actor) {
    const hoop = new THREE.Vector3(hoopX(dirOf(actor.team)), 0, 0);
    if (xzDist(actor.pos, hoop) <= 1.1) return true;
    actor.scripted = true; actor.target.copy(hoop); actor.target.x -= dirOf(actor.team) * 0.45;
    actor.speedLimit = M.sprintSpeed;
    if (actor.pose === 'windUp' || actor.pose === 'receive') this.setPose(actor, 'normal');
    return false;
  }

  private shootHoop(h: Actor, outcome: ShotOutcome) {
    const d = dirOf(h.team);
    const b = this.ball;
    const hoop = new THREE.Vector3(hoopX(d), P.rimHeight, 0);
    const dist = xzDist(h.pos, hoop);
    this.shotPoints = this.basketball?.freeThrows ? 1 : dist > P.threePoint - 0.15 ? 3 : 2;
    const side = Math.random() < 0.5 ? -1 : 1;
    const to = hoop.clone().setY(P.rimHeight + 0.1);
    if (outcome === 'save') to.set(hoop.x - d * 0.22, P.rimHeight + 0.05, side * 0.12);
    else if (outcome === 'wide') to.set(d * (L / 2 - 1.25), P.rimHeight + 0.5, side * 0.45);
    // launch gathers the dribble into the hands before releasing the shot.
    const dunk = !this.basketball?.freeThrows && dist <= 1.2;
    const arc = dunk ? 0.05 : dist < 2 ? 0.35 : 1.2 + dist * 0.16;
    this.launch(to, dunk ? 0.24 : Math.max(0.45, dist / M.shotSpeed), arc, 'shot', h, null);
    b.flight!.shot = outcome;
    b.flight!.freeThrow = !!this.basketball?.freeThrows;
    this.excitement = Math.max(this.excitement, 0.6);
  }

  // ---------------------------------------------------------------- fasi

  private setPhase(p: MatchPhase) {
    this.phase = p;
    this.phaseTime = 0;
  }

  private kickoffSpot(a: Actor, kickoffTeam: TeamId) {
    if (BASKET) {
      // Palla a due: tutti nella propria metà campo, il playmaker a centrocampo.
      const x = a.role === 'mid' && a.team === kickoffTeam ? -0.6 : -(L / 2 - a.base.x) * 0.4;
      return new THREE.Vector3(x * dirOf(a.team), 0, a.base.z);
    }
    let x = Math.min(a.base.x, -1.5);
    let z = a.base.z;
    if (a.role === 'fwd') {
      if (a.team === kickoffTeam) { x = -0.6; z = 0; }
      else x = Math.min(x, -9.5); // fuori dal cerchio di centrocampo
    }
    return new THREE.Vector3(x * dirOf(a.team), 0, z);
  }

  /** Stacco televisivo: chi è ancora in ritardo "salta" al suo posto, e dopo un secondo si batte il calcio d'inizio. */
  private cutToKickoff() {
    for (const a of this.actors) a.target.copy(this.kickoffSpot(a, this.kickoffTeam));
    this.cutToTargets();
    this.ball.pos.set(0, BALL_RADIUS, 0);
    this.phaseTime = M.resetSec - 1;
  }

  /** Stacco televisivo: tutti i giocatori saltano al loro target, fermi e rivolti verso il campo avversario. */
  cutToTargets() {
    for (const a of this.actors) {
      a.pos.copy(a.target).setY(0);
      a.vel.set(0, 0, 0);
      a.heading = a.team === 0 ? 0 : Math.PI;
      this.setPose(a, SPORT === 'boxe' ? 'guard' : 'normal');
      a.poseBlendTime = CONFIG.visuals.poseBlendSec;
    }
    this.cuts++;
  }

  private kickoff(team: TeamId) {
    this.setPhase('play');
    this.sound('whistle', this.referee.pos, 0.7);
    for (const a of this.actors) this.setPose(a, 'normal', SPORT==='calcio'?.75:Infinity,null,SPORT==='calcio'?'footballEntry':undefined);
    const taker = this.actors.find((a) => a.team === team && a.role === (BASKET ? 'mid' : 'fwd'))!;
    this.giveBall(taker, 0.6);
  }

  private onGoal(scorer: Actor, points = 1) {
    this.score[scorer.team] += points;
    this.sound('goal', scorer.pos);
    // L'urlo del marcatore arriva prima di quello generico dell'esultanza.
    this.say(scorer, BASKET ? 'basket' : 'goal');
    this.setPhase('goal');
    this.scorer = scorer;
    this.kickoffTeam = (1 - scorer.team) as TeamId;
    this.excitement = 1;
    this.ballScripted = false;
    for (const a of this.actors) a.scripted = false; // l'esultanza la guida la partita
    this.events.push({ type: 'goal', scorer, at: this.time });
    for (const c of this.coaches) this.setPose(c, c.team === scorer.team ? 'celebrate' : 'dejected', 3);
    if (BASKET) {
      // Pugno al cielo mentre torna in difesa: la palla passa all'altra squadra.
      this.possession = this.kickoffTeam;
      this.setPose(scorer, 'celebrate', M.celebrateSec);
      // I compagni vicini (tutti, su una tripla) alzano le braccia; chi difendeva lì vicino abbassa la testa.
      for (const a of this.actors) {
        const near = xzDist(a.pos, scorer.pos) < 5;
        if (a === scorer) continue;
        if (a.team === scorer.team && (near || points === 3)) this.setPose(a, 'celebrate', 1.3);
        else if (a.team !== scorer.team && near) this.setPose(a, 'dejected', 1.2);
      }
      return;
    }
    this.setPose(scorer, 'celebrate');
    // Spesso va a esultare verso la bandierina dal lato della camera.
    this.celebrateSpot.set(dirOf(scorer.team) * (L / 2 - 1.5), 0, (Math.random() < 0.7 ? 1 : -1) * (W / 2 - 1.5));
    // Al massimo 8 m di corsa verso la bandierina: deve restare il tempo di ballare prima della ripresa.
    const run = this.celebrateSpot.clone().sub(scorer.pos).setY(0);
    if (run.length() > 8) this.celebrateSpot.copy(scorer.pos).setY(0).add(run.setLength(8));
  }

  private updateCelebration() {
    const s = this.scorer!;
    for (const a of this.actors) {
      if (a.pose === 'dive') continue;
      if (a === s) {
        a.target.copy(this.celebrateSpot);
        a.speedLimit = M.runSpeed;
        // Corre fino alla bandierina, poi balla.
        if (a.pose === 'celebrate' && xzDist(a.pos, this.celebrateSpot) < 1.2) this.setPose(a, 'dance');
      } else if (a.team === s.team && a.role !== 'gk') {
        // I compagni raggiungono il marcatore; fermi accanto a lui, ballano anche loro.
        const ang = a.id * 2.4;
        a.target.set(s.pos.x + Math.cos(ang) * 1.3, 0, s.pos.z + Math.sin(ang) * 1.3);
        a.speedLimit = M.runSpeed;
        if (a.pose !== 'celebrate' && a.pose !== 'dance' && xzDist(a.pos, s.pos) < 3) this.setPose(a, 'celebrate');
        if (a.pose === 'celebrate' && s.pose === 'dance' && a.poseTime > 1 && xzDist(a.pos, a.target) < .6) this.setPose(a, 'dance');
      } else {
        a.target.copy(this.kickoffSpot(a, this.kickoffTeam));
        a.speedLimit = M.walkSpeed;
        if (a.team !== s.team && a.role !== 'gk' && a.pose !== 'dejected') this.setPose(a, 'dejected');
      }
    }
  }

  private startReset() {
    this.setPhase('reset');
    for (const a of this.actors) this.setPose(a, 'normal');
    // Il pallone viene rilanciato a centrocampo.
    this.launch(new THREE.Vector3(0, BALL_RADIUS, 0), 2.2, 9, 'rest', null);
  }

  private deadBall(delay: number, then: () => void) {
    this.setPhase('dead');
    this.deadDelay = delay;
    this.onDeadEnd = then;
  }

  // ---------------------------------------------------------------- gioco

  private updatePlay(dt: number) {
    const b = this.ball;
    this.updateFormation();

    if (b.state === 'held' && b.holder) {
      const h = b.holder;
      const presser = this.nearest(b.pos, (a) => a.team !== h.team && a.role !== 'gk' && !a.scripted);
      // Se il copione ha già mandato un avversario su di lui, gli altri non gli si ammassano attorno.
      const marked = this.ballScripted && this.actors.some((a) => a.scripted && a.team !== h.team && a.role !== 'gk' && xzDist(a.pos, h.pos) < 5);
      if (presser && !marked) {
        // Close the passing lane while leaving room for the ball carrier's feet.
        tmp.subVectors(h.pos, presser.pos).setY(0).normalize();
        presser.target.copy(h.pos).addScaledVector(h.vel, 0.22).addScaledVector(tmp, -0.95).setY(0);
        presser.speedLimit = this.ballScripted ? M.jogSpeed : M.runSpeed;
        if (BASKET) presser.faceTarget = h;
      }
      if (this.ballScripted) return;
      this.updateHolder(h, dt);
      if (
        presser && !b.inHands && b.holder === h &&
        xzDist(presser.pos, h.pos) < 1.2 && Math.random() < M.tackleRate * dt
      ) {
        this.looseBall(rand(3, 6), Math.random() * Math.PI * 2);
      }
    } else if (b.state === 'loose') {
      // Il più vicino di ogni squadra va sul pallone.
      for (const team of [0, 1] as TeamId[]) {
        this.nearest(b.pos, (a) => a.team === team && a.role !== 'gk' && !a.scripted)?.target.copy(b.pos).setY(0);
      }
    } else if (b.state === 'flight' && b.flight?.receiver && !b.flight.receiver.scripted) {
      b.flight.receiver.target.copy(b.flight.to).setY(0);
      if (BASKET) {
        const receiver = b.flight.receiver;
        receiver.target.sub(netContactPoint(receiver, this.time, 0.12, 'receive', 0.4).sub(receiver.pos)).setY(0);
      }
    }
  }

  /** Posizioni di formazione: la squadra si muove in blocco seguendo il pallone. */
  private updateFormation() {
    if (BASKET) return this.updateBasketFormation();
    const b = this.ball.pos;
    const sx = L / 60;
    for (const a of this.actors) {
      if (a.scripted || LOCKED.includes(a.pose)) continue;
      a.speedLimit = M.jogSpeed;
      const d = dirOf(a.team);
      if (a.role === 'gk') {
        a.target.set(-d * (L / 2 - 1), 0, clamp(b.z * 0.2, -GW + 0.6, GW - 0.6));
        continue;
      }
      const inPoss = this.possession === a.team;
      const shift = clamp(b.x * d * 0.55 + (inPoss ? 5 : -3), -8 * sx, 18 * sx);
      const run = inPoss && a.role === 'fwd' ? Math.max(0, Math.sin(this.time * 0.6 + a.seed)) * 4 : 0;
      let x = clamp(a.base.x + shift + run, -L / 2 + 3, L / 2 - 2);
      if (inPoss && a.role === 'mid') x = clamp(b.x * d - 4, a.base.x + shift - 3, a.base.x + shift + 5);
      const z = clamp(
        a.base.z * (inPoss ? 1.2 : 0.85) + b.z * 0.3 + Math.cos(this.time * 0.33 + a.seed) * 1.5,
        -W / 2 + 1.5, W / 2 - 1.5,
      );
      a.target.set(x * d, 0, z);
      if (xzDist(a.pos, a.target) > 5) a.speedLimit = M.runSpeed;
    }
  }

  /** Basket: chi attacca va ai suoi posti nella metà campo avversaria, chi difende marca a uomo. */
  private updateBasketFormation() {
    for (const a of this.actors) {
      if (a.scripted || LOCKED.includes(a.pose)) continue;
      a.speedLimit = M.jogSpeed;
      const d = dirOf(a.team);
      if (this.possession === a.team) {
        a.faceTarget = null;
        // One wing cuts at a time; the other keeps the floor wide for a pass.
        const cutter = Math.floor(this.time / 4) % 2 === (a.base.z > 0 ? 1 : 0);
        const cut = a.role === 'fwd' && cutter ? Math.pow(Math.max(0, Math.sin(this.time * Math.PI / 4)), 2) : 0;
        const x = d * (L / 2 - a.base.x + cut * 2.5);
        const z = a.base.z * (1 - cut * 0.72) + clamp(this.ball.pos.z * 0.12, -0.6, 0.6);
        a.target.set(x, 0, z);
        clampToPitch(a.target, 0.6);
      } else {
        // Il suo uomo: stesso posto in formazione nell'altra squadra. Si mette tra lui e il proprio canestro.
        const opp = this.actors[(a.id + TEAM_SIZE) % (2 * TEAM_SIZE)];
        tmp.set(hoopX(-d) - opp.pos.x, 0, -opp.pos.z).normalize();
        a.target.copy(opp.pos).addScaledVector(opp.vel, 0.18).addScaledVector(tmp, 1.15).setY(0);
        a.faceTarget = opp;
      }
      if (xzDist(a.pos, a.target) > 3) a.speedLimit = M.runSpeed;
    }
  }

  /** L'arbitro segue l'azione a distanza, dal lato lontano dalla camera. */
  private updateReferee() {
    const r = this.referee;
    if (r.scripted || LOCKED.includes(r.pose)) return;
    const b = this.ball.pos;
    r.target.set(clamp(b.x * 0.85, -L / 2 + 4, L / 2 - 4), 0, clamp(b.z - 8, -W / 2 + 1, W / 2 - 3));
    r.speedLimit = M.jogSpeed;
  }

  /** Gli allenatori camminano avanti e indietro, ogni tanto gesticolano, e reagiscono ai gol. */
  private updateCoaches() {
    for (const c of this.coaches) {
      if (c.scripted) continue;
      c.target.set(c.base.x + Math.sin(this.time * 0.25 + c.seed) * 2.5, 0, c.base.z);
      c.speedLimit = M.walkSpeed;
      // Camminando guardano dove vanno (prima scivolavano di lato coi passi da atleta), da fermi guardano il campo.
      c.faceTarget = Math.hypot(c.vel.x, c.vel.z) > 0.25 ? null : this.referee;
      if (c.pose === 'normal' && Math.random() < 0.002) this.setPose(c, 'argue', 2, this.referee,c.team===1?'phone':undefined);
    }
  }

  private updateHolder(h: Actor, dt: number) {
    const d = dirOf(h.team);
    if (this.ball.inHands) {
      h.target.copy(h.pos);
    } else if (!h.scripted && !['footballTrick','footballTurn','footballKnee','footballHeader'].includes(h.gesture??'')) {
      h.speedLimit = M.dribbleSpeed;
      h.target.set(h.pos.x + d * 4, 0, h.pos.z * 0.85 + Math.sin(this.time + h.seed) * 2);
      // Basket: palleggia fino al suo posto d'attacco, non dentro l'area (i tiri li decide l'Event Director).
      if (BASKET) h.target.x = d * Math.min(d * h.target.x, L / 2 - Math.max(h.base.x, 6));
      clampToPitch(h.target, BASKET ? 0.8 : 2);
    }
    this.holdTimer -= dt;
    if (this.holdTimer <= 0) this.pass(h); // i tiri li decide l'Event Director
  }

  private pass(h: Actor) {
    const d = dirOf(h.team);
    // Rimessa laterale (o rilancio a mano del portiere): corta e a parabola, da sopra la testa.
    const throwing = this.ball.inHands && !BASKET;
    let best: Actor | null = null;
    let bestScore = -Infinity;
    for (const a of this.actors) {
      if (a.team !== h.team || a === h || a.role === 'gk' || a.scripted) continue;
      const dist = xzDist(a.pos, h.pos);
      if (dist < (BASKET ? 2.5 : 4)) continue;
      const forward = (a.pos.x - h.pos.x) * d;
      const marker = this.nearest(a.pos, (o) => o.team !== h.team);
      const marked = marker && xzDist(marker.pos, a.pos) < (BASKET ? 1 : 2.5) ? 6 : 0;
      // Niente tiri automatici: vicino alla porta avversaria si preferisce scaricare indietro o di lato.
      const tooDeep = !BASKET && Math.abs(d * L / 2 - a.pos.x) < 14 ? 8 : 0;
      const score = forward * 0.5 - Math.abs(dist - (BASKET ? 6 : throwing ? 9 : 14)) * 0.35 - marked - tooDeep + Math.random() * 5;
      if (score > bestScore) { bestScore = score; best = a; }
    }
    if (!best) { this.holdTimer = 0.5; return; }

    if (Math.random() < 0.12) this.say(best, 'call');
    const to = best.pos.clone().addScaledVector(best.vel, 0.6);
    if (Math.random() < M.badPassChance && !throwing) to.add(new THREE.Vector3(rand(-6, 6), 0, rand(-6, 6)));
    clampToPitch(to, 1).setY(BASKET ? 1.2 : BALL_RADIUS);
    const dist = xzDist(to, this.ball.pos);
    if (throwing && h.role !== 'gk') this.ball.pos.y = 2 * CONFIG.visuals.playerScale;
    this.launch(to, dist / (throwing ? M.passSpeed * 0.8 : M.passSpeed), throwing ? 1 + dist * 0.05 : dist > 22 ? dist * 0.12 : BASKET ? 0.4 : 0.15, 'pass', h, best);
  }

  private launch(to: THREE.Vector3, dur: number, arc: number, kind: Flight['kind'], kicker: Actor | null, receiver: Actor | null = null) {
    const b = this.ball;
    const fromHands = b.inHands;
    if (BASKET && kicker && kind !== 'rest') {
      const dunk = kind === 'shot' && !this.basketball?.freeThrows && xzDist(kicker.pos, to) <= 1.2;
      this.setPose(kicker, dunk ? 'dunk' : kind === 'shot' ? 'shoot' : 'throw', dunk ? 0.9 : kind === 'shot' ? 0.6 : 0.42, receiver);
      if (kind === 'shot') kicker.target.copy(kicker.pos);
    }
    b.state = 'flight';
    b.holder = null;
    b.inHands = false;
    b.flight = { from: b.pos.clone(), to: to.clone(), t: 0, dur: Math.max(dur, 0.25), arc, kind, kicker, receiver, shot: null };
    if (BASKET) {
      b.flight.arrival = to.clone();
      if (kicker && kind !== 'rest') b.flight.release = { from: b.pos.clone(), elapsed: 0, duration: kicker.poseDur * (kicker.pose === 'dunk' ? 0.55 : 0.32) };
    }
    if (kicker && !BASKET) this.sound(kind === 'shot' ? 'shot' : 'kick', b.pos, Math.min(1, 0.4 + xzDist(b.pos, to) / 30));
    if (kicker && (kicker.pose === 'normal' || kicker.pose === 'windUp')) {
      if (!BASKET) this.setPose(kicker, fromHands ? 'throw' : 'kick', fromHands ? .7 : .45, null,
        kicker.role === 'gk' ? (fromHands ? ((kicker.gestureVariant??0)%2?'keeperKick':'keeperThrow') : 'keeperPass') : kind === 'shot' ? 'footballShot' : 'footballPass');
      else if (kind === 'shot') this.setPose(kicker, 'shoot', 0.6);
      else this.setPose(kicker, 'throw', 0.3);
    }
  }

  private giveBall(a: Actor, hold = rand(M.holdTimeMin, M.holdTimeMax), inHands = false) {
    const b = this.ball;
    b.state = 'held';
    b.holder = a;
    b.inHands = inHands;
    b.flight = null;
    b.vel.set(0, 0, 0);
    this.catchFrom = b.pos.clone();
    this.heldPose = null;
    this.possession = a.team;
    this.lastTouch = a.team;
    this.holdTimer = hold;
    if (SPORT === 'calcio' && !a.scripted && a.pose !== 'throw') {
      if (a.role === 'gk' && inHands) this.setPose(a,'crouch',.65,null,'keeperCatch');
      else if (a.role !== 'gk' && a.pose === 'normal') {
        const n=this.gestureCounts.get(`control:${a.id}`)??0;this.gestureCounts.set(`control:${a.id}`,n+1);
        const gesture=n%4===2?'footballTrick':n%4===3?'footballTurn':'footballReceive';
        this.setPose(a,'windUp',gesture==='footballReceive'?.45:.85,null,gesture);a.target.copy(a.pos);
      }
    }
  }

  private looseBall(speed: number, angle: number) {
    const b = this.ball;
    b.state = 'loose';
    if (!BASKET) b.pos.y = BALL_RADIUS;
    b.holder = null;
    b.inHands = false;
    b.flight = null;
    b.vel.set(Math.cos(angle) * speed, BASKET ? 0.6 : 0, Math.sin(angle) * speed);
  }

  private onFlightEnd(f: Flight) {
    const b = this.ball;
    if (f.kind === 'rest') {
      b.state = 'dead';
      b.flight = null;
      b.pos.y = BALL_RADIUS;
      return;
    }
    if (f.kind === 'shot' && BASKET) {
      if (this.basketball!.finish(f)) return;
      const d = Math.sign(f.to.x);
      this.sound(f.shot === 'goal' ? 'swish' : 'rim', f.to, f.shot === 'wide' ? 0.6 : 1);
      if (f.shot === 'goal') {
        // Attraverso la retina, giù sotto il canestro.
        this.launch(new THREE.Vector3(f.to.x, BALL_RADIUS, f.to.z), 0.45, 0, 'rest', null);
        this.onGoal(f.kicker!, this.shotPoints);
        return;
      }
      // Rimbalzo: di solito lo prende la difesa.
      const land = new THREE.Vector3(f.to.x - d * rand(1.2, f.shot === 'wide' ? 4 : 2.8), 1.5, rand(-3, 3));
      const defending: TeamId = d > 0 ? 1 : 0;
      const team = Math.random() < 0.7 ? defending : ((1 - defending) as TeamId);
      const rebounder = this.nearest(land, (a) => a.team === team && !a.scripted);
      this.launch(land, 0.75, 1.1, 'pass', null, rebounder);
      this.excitement = Math.max(this.excitement, 0.5);
      return;
    }
    if (f.kind === 'shot') {
      const d = Math.sign(f.to.x);
      const defending: TeamId = f.to.x > 0 ? 1 : 0;
      const gk = this.actors.find((a) => a.team === defending && a.role === 'gk')!;
      this.sound(f.shot === 'goal' ? 'net' : f.shot === 'save' ? 'save' : 'ooh', f.to);
      if (f.shot === 'save') {
        this.giveBall(gk, 1.6, true);
        this.excitement = Math.max(this.excitement, 0.7);
      } else if (f.shot === 'goal') {
        this.launch(new THREE.Vector3(f.to.x + d * 1.3, BALL_RADIUS, f.to.z * 0.9), 0.25, 0, 'rest', null);
        this.onGoal(f.kicker!);
      } else {
        this.launch(new THREE.Vector3(f.to.x + d * 4, BALL_RADIUS, f.to.z * 1.3), 0.35, 0.2, 'rest', null);
        // Rimessa dal fondo: il portiere riparte con la palla al piede.
        this.deadBall(1.8, () => this.giveBall(gk, 1));
      }
      return;
    }
    // Passaggio: quelli da copione arrivano sempre.
    if (f.receiver && (this.ballScripted || xzDist(f.receiver.pos, f.to) < 1.8)) {
      this.giveBall(f.receiver);
      // Cross dall'angolo: chi lo riceve tira al volo.
      if (this.firstTimeShooter === f.receiver && this.phase === 'play' && !this.over) {
        this.firstTimeShooter = null;
        this.shoot(f.receiver, this.resolveOutcome?.(undefined, f.receiver.team) ?? undefined);
        this.setPose(f.receiver,'kick',1.1,null,(f.receiver.gestureVariant??0)%2?'footballHeader':'footballAcrobatic');
      } else if(SPORT==='calcio'&&f.to.y>1) {
        this.setPose(f.receiver,'windUp',.7,null,f.control??'footballKnee');
      }
    } else {
      this.firstTimeShooter = null;
      const dir = tmp.subVectors(f.to, f.from).setY(0).normalize();
      this.looseBall(5, Math.atan2(dir.z, dir.x));
      if (!BASKET) b.pos.y = BALL_RADIUS;
    }
  }

  private updateBall(dt: number) {
    const b = this.ball;
    const px = b.pos.x;
    const pz = b.pos.z;

    if (b.state === 'held' && b.holder) {
      const h = b.holder;
      if (BASKET && this.heldPose !== h.pose) {
        this.catchFrom = b.pos.clone();
        this.heldPose = h.pose;
      }
      const cos = Math.cos(h.heading);
      const sin = Math.sin(h.heading);
      if (BASKET && h.pose === 'receive') b.pos.copy(netContactPoint(h, this.time));
      else if (b.inHands || (BASKET && (h.pose === 'windUp' || h.pose === 'crouch'))) {
        // In mano (portiere, o nel basket chi si prepara al tiro/passaggio): al petto.
        b.pos.set(h.pos.x + cos * 0.3, (BASKET ? 1.3 : 1.05) * CONFIG.visuals.playerScale, h.pos.z + sin * 0.3);
      } else if (BASKET) {
        // Palleggio: di lato, su e giù dal parquet.
        const bounce = Math.abs(Math.sin(this.time * 6 + h.seed));
        // Il palleggio tocca terra quando il seno cambia segno.
        if (Math.sin(this.time * 6 + h.seed) * Math.sin((this.time - dt) * 6 + h.seed) < 0) this.sound('bounce', h.pos, 0.6);
        b.pos.set(h.pos.x + cos * 0.35 - sin * 0.3, BALL_RADIUS + bounce * 0.85, h.pos.z + sin * 0.35 + cos * 0.3);
      } else {
        const reach = 0.5 + 0.15 * Math.sin(h.runPhase);
        b.pos.set(h.pos.x + cos * reach, BALL_RADIUS, h.pos.z + sin * reach);
        const u=THREE.MathUtils.clamp(h.poseTime/Math.max(.001,h.poseDur),0,1);
        if(h.gesture==='footballTrick'||h.gesture==='footballKnee')b.pos.y+=Math.sin(Math.PI*u)*.75*CONFIG.visuals.playerScale;
        if(h.gesture==='footballHeader')b.pos.y+=Math.sin(Math.PI*u)*1.4*CONFIG.visuals.playerScale;
      }
      if (this.catchFrom) { this.catchOffset.subVectors(this.catchFrom, b.pos); this.catchFrom = null; }
      this.catchOffset.multiplyScalar(Math.exp(-dt * 12));
      b.pos.add(this.catchOffset);
    } else if (b.state === 'flight' && b.flight) {
      const f = b.flight;
      let flightDt = dt;
      if (f.release && f.kicker) {
        const release = f.release;
        release.elapsed += dt;
        const remaining = Math.max(0, release.duration - release.elapsed);
        const contact = netContactPoint(f.kicker, this.time + remaining, release.duration);
        const u = Math.min(1, release.elapsed / release.duration);
        b.pos.lerpVectors(release.from, contact, u * u * (3 - 2 * u));
        if (u < 1) return;
        f.from.copy(contact);
        flightDt = Math.max(0, release.elapsed - release.duration);
        f.release = undefined;
      }
      f.t += flightDt;
      const u = Math.min(1, f.t / f.dur);
      if (BASKET && f.kind === 'pass' && f.receiver && f.arrival) {
        const remaining = f.dur * (1 - u), receiver = f.receiver;
        if (!f.prepared && remaining < 0.16) {
          f.prepared = true;
          if (receiver.pose === 'normal') this.setPose(receiver, 'receive', 0.4, f.kicker);
        }
        const pose = receiver.pose === 'windUp' ? 'windUp' : 'receive';
        const contact = netContactPoint(receiver, this.time + remaining,
          pose === 'windUp' ? receiver.poseTime + remaining : 0.12, pose, 0.4);
        // Il punto d'arrivo segue le mani di chi riceve, ma a velocità limitata: quando girava col corpo la palla deviava anche
        // di due metri in un fotogramma. Il poco che resta lo assorbe la presa (catchOffset).
        const want = contact.lerp(f.to, 1 - THREE.MathUtils.smoothstep(u, 0.55, 1));
        f.arrival.add(want.sub(f.arrival).clampLength(0, 9 * Math.max(flightDt, 1e-3)));
      }
      b.pos.lerpVectors(f.from, f.arrival ?? f.to, u);
      b.pos.y = Math.max(BALL_RADIUS, b.pos.y + 4 * f.arc * u * (1 - u));
      if (u >= 1) {
        this.onFlightEnd(f);
      } else if (f.kind === 'pass' && !this.ballScripted && f.t > 0.3 && b.pos.y < 1.2 && this.phase === 'play') {
        // Intercetto: qualcuno sulla traiettoria di un passaggio basso.
        const cut = this.nearest(b.pos, (a) => a !== f.kicker && a !== f.receiver && a.role !== 'gk' && !a.scripted);
        if (cut && xzDist(cut.pos, b.pos) < 0.9) this.giveBall(cut);
      }
    } else if (b.state === 'loose') {
      if (BASKET) b.vel.y -= 9.8 * dt;
      b.pos.addScaledVector(b.vel, dt);
      if (BASKET && b.pos.y < BALL_RADIUS) {
        b.pos.y = BALL_RADIUS;
        if (b.vel.y < -0.9) { b.vel.y *= -0.55; this.sound('bounce', b.pos, 0.45); }
        else b.vel.y = 0;
      }
      b.vel.multiplyScalar(Math.exp(-1.2 * dt));
      const football = !BASKET && !this.sportSimulation && this.phase === 'play' && !this.ballScripted && !this.over;
      if (football && Math.abs(b.pos.z) > W / 2 + 0.2) return this.ballOut('side');
      if (football && Math.abs(b.pos.x) > L / 2 + 0.2) return this.ballOut('end');
      // Basket e copioni: rimbalza sui bordi invece di uscire.
      if (!football) {
        if (Math.abs(b.pos.x) > L / 2 - 0.5) { b.vel.x *= -0.6; clampToPitch(b.pos, 0.5); }
        if (Math.abs(b.pos.z) > W / 2 - 0.5) { b.vel.z *= -0.6; clampToPitch(b.pos, 0.5); }
      }
      if (this.phase === 'play' && !this.ballScripted) {
        const c = this.nearest(b.pos, (a) => !a.scripted && !LOCKED.includes(a.pose));
        if (c && xzDist(c.pos, b.pos) < 0.9) this.giveBall(c);
      }
    } else if (b.state === 'dead' && BASKET && this.isStopped && !b.holder && (b.pos.y > BALL_RADIUS + 1e-3 || b.vel.y !== 0)) {
      // Gioco fermo (invasione, fallo): la palla lasciata a mezz'aria cade e rimbalza sul parquet, non resta sospesa.
      b.vel.y -= 9.8 * dt; b.pos.y += b.vel.y * dt;
      if (b.pos.y < BALL_RADIUS) {
        b.pos.y = BALL_RADIUS;
        if (b.vel.y < -0.9) { b.vel.y *= -0.6; this.sound('bounce', b.pos, 0.4); } else b.vel.y = 0;
      }
    }
    b.spin += Math.hypot(b.pos.x - px, b.pos.z - pz) / BALL_RADIUS;
  }

  /** Pallone fuori: rimessa laterale con le mani, oppure dal fondo (rimessa del portiere o calcio d'angolo). */
  private ballOut(edge: 'side' | 'end') {
    const b = this.ball;
    const team = (1 - this.lastTouch) as TeamId;
    this.sound('whistle', this.referee.pos, 0.4);
    if (edge === 'side') {
      b.pos.set(clamp(b.pos.x, -L / 2 + 1, L / 2 - 1), BALL_RADIUS, Math.sign(b.pos.z) * (W / 2 + 0.2));
      b.vel.set(0, 0, 0); b.state = 'dead';
      this.deadBall(Infinity, () => {});
      this.throwIn = true;
      this.restartTaker = this.nearest(b.pos, (a) => a.team === team && a.role !== 'gk' && !a.scripted)
        ?? this.nearest(b.pos, (a) => a.team === team && a.role !== 'gk');
      return;
    }
    const endSide = Math.sign(b.pos.x) || 1;
    // Dietro la porta che la squadra "team" attacca = calcio d'angolo; dietro la propria = rimessa dal fondo.
    if (dirOf(team) === endSide) {
      b.pos.set(endSide * (L / 2 - 0.3), BALL_RADIUS, Math.sign(b.pos.z || 1) * (W / 2 - 0.3));
      b.vel.set(0, 0, 0); b.state = 'dead';
      this.deadBall(Infinity, () => {});
      this.startSetPiece('corner', team);
      return;
    }
    const gk = this.actors.find((a) => a.team === team && a.role === 'gk')!;
    b.pos.set(endSide * (L / 2 - 0.08 * L + 0.5), BALL_RADIUS, Math.sign(b.pos.z || 1) * 0.15 * W);
    b.vel.set(0, 0, 0); b.state = 'dead';
    this.deadBall(1.8, () => {this.giveBall(gk,1);this.setPose(gk,'crouch',.9,null,'keeperPlace');});
  }

  // ---------------------------------------------------------------- movimento

  private moveActors(dt: number) {
    const all = this.everyone;
    // Ring rialzato: chi è a terra fuori dalla pedana (angoli, allenatori, chi passa a bordo ring) sta sul pavimento, più in basso.
    if (FLOOR_Y) for (const a of this.extras) if (a.pos.y === 0 || a.pos.y === FLOOR_Y) {
      a.pos.y = Math.max(Math.abs(a.pos.x) - CONFIG.pitch.length / 2, Math.abs(a.pos.z) - CONFIG.pitch.width / 2) > 0.55 ? FLOOR_Y : 0;
    }
    // Ciclisti ed equipaggi li muove la loro simulazione: qui passano solo le pose.
    const driven = (a: Actor) => !!this.sportSimulation?.drives?.(a);
    for (const a of all) {
      (a.gaitVel ??= a.vel.clone()).lerp(a.vel, 1 - Math.exp(-dt / 0.25));
      a.poseBlendTime = Math.min(CONFIG.visuals.poseBlendSec, a.poseBlendTime + dt);
      a.poseTime += dt;
      if (a.poseTime > a.poseDur) {
        if (a.pose === 'fall' && SPORT === 'boxe') { this.setPose(a,'getUp',1.2); continue; }
        this.setPose(a, SPORT === 'boxe' && a.role === 'fwd' ? 'guard' : 'normal', Infinity,
          SPORT === 'boxe' && a.role === 'fwd' ? this.actors.find(opponent => opponent.team !== a.team)! : null);
      }
      if (driven(a)) continue;
      if (a.pose === 'dive') {
        if (a.poseTime > 0) a.pos.z += clamp(a.target.z - a.pos.z, -7 * dt, 7 * dt);
        a.vel.set(0, 0, 0);
        continue;
      }
      if (a.pose === 'fall' || a.pose === 'tackle') {
        // Scivola sull'erba e si ferma. Dopo il contatto chi entra si blocca: l'altro gli vola oltre.
        a.vel.multiplyScalar(Math.exp((a.pose === 'fall' ? -3 : a.poseTime > TACKLE_HIT ? -3 * TACKLE_DRAG : -TACKLE_DRAG) * dt));
        a.pos.addScaledVector(a.vel, dt);
        // La gamba tesa punta dove si scivola.
        if (a.pose === 'tackle' && a.vel.lengthSq() > 1) a.heading += wrapAngle(Math.atan2(a.vel.z, a.vel.x) - a.heading) * (1 - Math.exp(-dt * 16));
        continue;
      }
      steerActor(a, all, dt);

      const sp = Math.hypot(a.vel.x, a.vel.z);
      const basketballRelease = BASKET && this.ball.flight?.kicker === a && (a.pose === 'shoot' || a.pose === 'dunk' || a.pose === 'throw');
      const freeThrowShooter = this.basketball?.freeThrows?.shooter === a;
      const look = basketballRelease ? this.ball.flight!.to : freeThrowShooter ? new THREE.Vector3(hoopX(dirOf(a.team)), P.rimHeight, 0) : a.faceTarget?.pos ?? this.ball.pos;
      const netPlayer = (SPORT === 'tennis' || SPORT === 'pallavolo') && this.actors.includes(a);
      const facingAction = freeThrowShooter || basketballRelease || (SPORT === 'boxe' && a.role === 'fwd') || (netPlayer && sp < 3.5) || !!a.faceTarget;
      const ownsBall = this.ball.holder === a;
      // Allenatori, steward e spettatori si girano verso dove camminano anche piano.
      const stroller = ['coach', 'steward', 'spectator', 'fan'].includes(a.role);
      const want = sp > (stroller ? 0.25 : 0.6) && !facingAction ? Math.atan2(a.vel.z, a.vel.x)
        : netPlayer && ownsBall && !a.faceTarget ? (a.team === 0 ? 0 : Math.PI)
        : Math.atan2(look.z - a.pos.z, look.x - a.pos.x);
      const turn = wrapAngle(want - a.heading) * (1 - Math.exp(-dt * 9));
      if (!(GOLF && STROKE.includes(a.pose))) a.heading += clamp(turn, -6 * dt, 6 * dt);
      // Shorter steps for shuffles and ring footwork, longer strides at a sprint.
      const cadence = SPORT === 'boxe' ? 5 : 2.6 - clamp(sp / M.sprintSpeed, 0, 1) * 0.55;
      a.runPhase += sp * dt * cadence;
      if (BASKET && a.outOfBounds && this.basketball?.inbound?.taker !== a && Math.abs(a.pos.x) < L / 2 - 0.1 && Math.abs(a.pos.z) < W / 2 - 0.1) a.outOfBounds = undefined;
    }
    separateActors(all.filter((a) => !driven(a)), dt);
  }

  /** Attiva un extra (tifoso, steward, spettatore) in una posizione; pick sceglie fra quelli liberi. */
  spawnExtra(role: 'fan' | 'steward' | 'spectator', at: THREE.Vector3, pick: (a: Actor) => boolean = () => true): Actor | null {
    const a = this.extras.find((e) => e.role === role && !e.active && pick(e));
    if (!a) return null;
    a.active = true;
    a.pos.copy(at);
    a.target.copy(at);
    a.vel.set(0, 0, 0);
    a.scripted = false;
    a.faceTarget = null;
    a.pose = 'normal'; a.poseTime = 0; a.poseDur = Infinity;
    a.gesture=undefined;a.previousGesture=undefined;a.gestureVariant=0;a.previousGestureVariant=0;
    a.previousPose = 'normal'; a.poseBlendTime = CONFIG.visuals.poseBlendSec; a.poseFrom = null;
    a.say = null;
    return a;
  }

  despawnExtra(a: Actor) {
    if (a.role !== 'fan' && a.role !== 'steward' && a.role !== 'spectator') return;
    a.active = false;
    a.scripted = false;
    a.pos.copy(PARKING);
    a.vel.set(0, 0, 0);
  }

  nearest(p: THREE.Vector3, filter: (a: Actor) => boolean): Actor | null {
    let best: Actor | null = null;
    let bestD = Infinity;
    for (const a of this.actors) {
      if (!filter(a)) continue;
      const d = xzDist(a.pos, p);
      if (d < bestD) { bestD = d; best = a; }
    }
    return best;
  }
}
