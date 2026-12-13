import * as THREE from 'three';
import type { Actor, Match, Pose, TeamId } from '../match';
import { CONFIG, SPORT } from '../../config';
import { netContactPoint, SPIKE } from '../../animation/motion';

/** Gravità delle traiettorie (m/s²): nel tennis un po' di più, il top spin fa scendere la palla prima. */
const GRAVITY = SPORT === 'tennis' ? 11 : 9.8;
/** Rimbalzo: frazione della distanza (dove tocca terra) e frazione del tempo (quando); dopo il rimbalzo la palla rallenta. */
const BOUNCE_AT = 0.78, BOUNCE_TIME = SPORT === 'tennis' ? 0.72 : 0.78;
/** Palla morta: elasticità del rimbalzo e attrito quando rotola (1/s). */
const RESTITUTION = SPORT === 'tennis' ? 0.7 : 0.6, ROLLING = SPORT === 'tennis' ? 0.7 : 1.4;

const spikeContact = (pose: Pose) => SPORT === 'pallavolo' && pose === 'spike';

/** Traiettorie dei giochi di rete, indipendenti da passaggi e tiri del calcio. */
export class NetBall {
  private flight: { from: THREE.Vector3; to: THREE.Vector3; elapsed: number; duration: number;
    arc: number; bounce: boolean; next: Actor | null; scored: TeamId | null;
    actor: Actor; delay: number; contact: THREE.Vector3; prepared: boolean; bounced: boolean;
    nextPose: Pose | null; arrival: THREE.Vector3; contactTime: number; toss: boolean } | null = null;
  private heldHeight = 1;
  private catchFrom = new THREE.Vector3();
  private catchTime = 1;
  private catchDuration = 0.16;
  /** Altezza dell'arco quando la palla torna a chi batte da lontano (lanciata, non trascinata in linea retta). */
  private catchArc = 0;
  /** Palla morta a fine punto: rimbalza e rotola finché qualcuno non la riprende. */
  private loose = false;
  /** Tennis: la palla tenuta in mano sta nel palmo libero. */
  private palm = false;
  private target = new THREE.Vector3();
  constructor(private match: Match) {}

  get flying() { return this.flight !== null; }
  get receiver() { return this.flight?.next ?? null; }
  get receivingPose() { return this.flight?.nextPose ?? null; }
  get landing() { return this.flight?.to ?? null; }
  get hitter() { return this.flight?.actor ?? null; }
  get remaining() { return this.flight ? Math.max(0, this.flight.duration + this.flight.delay - this.flight.elapsed) : 0; }
  /** Sta battendo, o aspetta di farlo con la palla in mano: resta dietro la linea di fondo. */
  serving(a: Actor, between: number) { return a.pose === 'serve' || (between >= 0 && this.match.ball.holder === a); }
  /** La palla sta volando (lanciata da lontano) verso chi deve battere. */
  get tossing() { return !this.flight && !!this.match.ball.holder && this.catchArc > 0 && this.catchTime < this.catchDuration; }
  /** La palla è arrivata in mano a chi la tiene (non più in volo verso di lui). */
  get caught() { return !this.flight && !!this.match.ball.holder && this.catchTime >= this.catchDuration; }
  get targetTeam(): TeamId | null {
    return this.flight ? this.flight.next?.team ?? (1 - this.flight.actor.team) as TeamId : null;
  }

  /** snap = già in mano (inizio partita, servizio di chi non aveva la palla): niente lancio. */
  hold(actor: Actor, height = 1, snap = false) {
    this.flight = null;
    const b = this.match.ball;
    b.holder = actor;
    b.state = 'held';
    b.flight = null;
    this.heldHeight = height;
    this.palm = SPORT === 'tennis';
    this.catchFrom.copy(b.pos); this.catchTime = 0; this.loose = false; this.palmVel.set(0, 0, 0);
    // Da lontano (fine punto: la palla torna a chi batte) gliela si lancia: un arco con la gravità vera, non una planata dritta.
    const distance = b.pos.distanceTo(actor.pos);
    this.catchDuration = distance > 3 ? THREE.MathUtils.clamp(0.5 + distance / 14, 0.8, 1.9) : 0.16;
    this.catchArc = distance > 3 ? GRAVITY * this.catchDuration * this.catchDuration / 8 : 0;
    b.vel.set(0, 0, 0);
    if (snap) {
      this.catchArc = 0; this.catchTime = this.catchDuration = 0.16;
      const reach = SPORT === 'pallavolo' ? 0.3 : 0;
      b.pos.copy(this.palm ? netContactPoint(actor, this.match.time, actor.poseTime, actor.pose, actor.poseDur, true)
        : new THREE.Vector3(actor.pos.x + Math.cos(actor.heading) * reach, height, actor.pos.z + Math.sin(actor.heading) * reach));
    }
  }

  /** strike = secondi dall'inizio del gesto all'impatto (servizio del tennis: la palla viene prima lanciata in aria dalla mano libera). */
  launch(actor: Actor, to: THREE.Vector3, duration: number, arc: number,
    bounce = false, next: Actor | null = null, scored: TeamId | null = null, nextPose: Pose | null = null, strike?: number) {
    const b = this.match.ball;
    // Schiacciata della pallavolo: si colpisce in cima al salto, a metà gesto.
    const strikeTime = strike ?? (!Number.isFinite(actor.poseDur) ? 0.16 : spikeContact(actor.pose) ? actor.poseDur * SPIKE.contact : Math.min(0.24, actor.poseDur * 0.32));
    const delay = Math.max(0, strikeTime - actor.poseTime);
    const contactTime = actor.poseTime + delay;
    const contact = netContactPoint(actor, this.match.time + delay, contactTime);
    // The wind-up/toss reaches the contact point before the flight begins.
    this.flight = { from: b.pos.clone(), to: to.clone(), elapsed: 0, duration, arc, bounce, next, scored,
      actor, delay, contact, prepared: false, bounced: false, nextPose, arrival: to.clone(), contactTime, toss: strike !== undefined };
    b.state = 'held'; b.holder = actor; b.flight = null; this.loose = false;
  }

  /**
   * La palla raggiunge il palmo libero e lo segue con una molla smorzata: quando il gesto cambia (inizio del servizio) accelera
   * e frena con morbidezza. Prima la inseguiva fino a 22 m/s partendo da ferma, uno scatto a ogni battuta.
   */
  private toPalm(actor: Actor, dt: number) {
    const b = this.match.ball;
    this.target.copy(netContactPoint(actor, this.match.time, actor.poseTime, actor.pose, actor.poseDur, true)).sub(b.pos);
    // Salto lungo nel tempo (replay, seek): direttamente in mano.
    if (dt > 0.08) { b.pos.add(this.target); this.palmVel.set(0, 0, 0); return; }
    const w = 17;
    this.palmVel.addScaledVector(this.target, w * w * dt).multiplyScalar(Math.max(0, 1 - 2 * w * dt)).clampLength(0, 14);
    b.pos.addScaledVector(this.palmVel, dt);
  }
  private palmVel = new THREE.Vector3();

  update(dt: number): TeamId | null {
    const b = this.match.ball;
    const f = this.flight;
    if (!f) {
      if (b.holder) {
        this.catchTime += dt;
        const u = Math.min(1, this.catchTime / this.catchDuration), smooth = u * u * (3 - 2 * u);
        // Pallavolo: tenuta davanti al corpo (in attesa della battuta), non dentro la pancia.
        const reach = SPORT === 'pallavolo' ? 0.3 : 0;
        this.target.set(b.holder.pos.x + Math.cos(b.holder.heading) * reach, this.heldHeight, b.holder.pos.z + Math.sin(b.holder.heading) * reach);
        if (this.catchArc > 0 && u < 1) {
          // In volo verso le mani: velocità orizzontale costante e parabola, come una palla lanciata.
          const hand = this.palm ? netContactPoint(b.holder, this.match.time, b.holder.poseTime, b.holder.pose, b.holder.poseDur, true) : this.target;
          b.pos.lerpVectors(this.catchFrom, hand, u); b.pos.y += 4 * this.catchArc * u * (1 - u);
        }
        // Tennis: la palla aspetta nella mano libera di chi serve, non in mezzo al corpo.
        else if (this.palm) this.toPalm(b.holder, dt);
        else b.pos.lerpVectors(this.catchFrom, this.target, smooth);
      } else if (this.loose) this.roll(dt);
      return null;
    }
    f.elapsed += dt;
    const old = b.pos.clone();
    if (f.elapsed <= f.delay) {
      const remaining = Math.max(0, f.delay - f.elapsed);
      f.contact.copy(netContactPoint(f.actor, this.match.time + remaining, f.contactTime));
      const u = f.elapsed / f.delay;
      if (f.toss) {
        // Fino al rilascio la palla sta nel palmo che sale; poi vola (con la gravità vera) sopra il punto d'impatto e ci ricade
        // mentre arriva la racchetta. Prima l'arco aveva una gravità tripla e la palla "schizzava" via dalla mano.
        const release = 0.55, toss = f.delay * (1 - release);
        if (u < release) { this.toPalm(f.actor, dt); f.from.copy(b.pos); }
        else {
          const v = (u - release) / (1 - release);
          b.pos.lerpVectors(f.from, f.contact, v); b.pos.y += 4 * (9.8 * toss * toss / 8) * v * (1 - v);
        }
      } else b.pos.lerpVectors(f.from, f.contact, u * u * (3 - 2 * u));
      b.vel.copy(b.pos).sub(old).divideScalar(Math.max(dt, 0.001));
      return null;
    }
    if (b.state !== 'flight') {
      if (f.delay === 0) f.contact.copy(b.pos);
      else f.contact.copy(netContactPoint(f.actor, this.match.time, f.contactTime));
      f.from.copy(f.contact); b.state = 'flight'; b.holder = null;
      // L'arco viene dalla gravità e dal tempo di volo: una palla più lenta sale di più, invece di galleggiare a mezz'aria.
      const flying = f.bounce ? f.duration * BOUNCE_TIME : f.duration;
      f.arc = Math.max(SPORT === 'tennis' ? f.arc * 0.7 : 0, GRAVITY * flying * flying / 8);
      if (f.from.x * f.to.x < 0) {
        const crossing = f.from.x / (f.from.x - f.to.x);
        const u = f.bounce ? crossing / BOUNCE_AT : crossing;
        const radius = CONFIG.visuals.ballRadius * CONFIG.visuals.ballScale;
        const height = THREE.MathUtils.lerp(f.from.y, f.bounce ? radius : f.to.y, u);
        const clearance = (SPORT === 'tennis' ? 0.98 : 2.43) + radius + 0.15;
        if (u > 0 && u < 1) f.arc = Math.max(f.arc, (clearance - height) / (4 * u * (1 - u)));
      }
      this.match.sound(SPORT === 'tennis' ? 'racket' : 'volley', f.contact);
    }
    const u = Math.min(1, (f.elapsed - f.delay) / f.duration);
    const remaining = f.duration * (1 - u);
    if (f.next && f.nextPose) {
      const spike = SPORT === 'pallavolo' && f.nextPose === 'spike';
      const duration = SPORT === 'tennis' ? 0.55 : spike ? SPIKE.duration : 0.75;
      const strikeTime = duration * (spike ? SPIKE.contact : 0.32);
      if (!f.prepared && remaining <= strikeTime) {
        f.prepared = true;
        const face = SPORT === 'tennis' ? f.actor : f.nextPose === 'set' || f.nextPose === 'receive'
          ? this.match.actors.find(a => a.team === f.next!.team && a !== f.next && a.role === (f.nextPose === 'set' ? 'fwd' : 'mid'))
          : this.match.actors.find(a => a.team !== f.next!.team);
        this.match.setPose(f.next, f.nextPose, duration, face ?? f.actor);
        // Start the gesture on the incoming ball's clock, even at a lower frame rate.
        f.next.poseTime = Math.max(0, strikeTime - remaining);
      }
      // Finish at the actual hands, rather than catching then dragging the ball to the body.
      // Match advances the actor's pose after this update; include that frame in the contact sample.
      const contactTime = f.prepared ? f.next.poseTime + remaining + dt : strikeTime;
      const contact = netContactPoint(f.next, this.match.time + remaining, contactTime, f.nextPose, duration);
      const blend = THREE.MathUtils.smoothstep(u, 0.45, 1);
      f.arrival.lerpVectors(f.to, contact, blend);
    }
    if (f.bounce) {
      // Un rimbalzo nella metà avversaria (sempre allo stesso punto della traiettoria), poi la palla, più lenta, sale verso la
      // racchetta lungo una parabola: prima saliva in linea retta.
      const land = BOUNCE_TIME, radius = CONFIG.visuals.ballRadius * CONFIG.visuals.ballScale;
      const after = (u - land) / (1 - land), up = GRAVITY * (f.duration * (1 - land)) ** 2 / 8;
      b.pos.lerpVectors(f.from, f.arrival, u < land ? u / land * BOUNCE_AT : BOUNCE_AT + after * (1 - BOUNCE_AT));
      b.pos.y = u < land
        ? radius + (f.from.y - radius) * (1 - u / land) + 4 * f.arc * (u / land) * (1 - u / land)
        : radius + (f.arrival.y - radius) * after + 4 * up * after * (1 - after);
      if (!f.bounced && u >= land) { f.bounced = true; this.match.sound('bounce', b.pos, 0.35); }
    } else {
      b.pos.lerpVectors(f.from, f.arrival, u);
      b.pos.y += 4 * f.arc * u * (1 - u);
    }
    b.pos.y = Math.max(CONFIG.visuals.ballRadius * CONFIG.visuals.ballScale, b.pos.y);
    b.vel.copy(b.pos).sub(old).divideScalar(Math.max(dt, 0.001));
    b.spin += b.vel.length() * dt * 4;
    if (!f.nextPose && !f.prepared && f.next && remaining < 0.22) {
      f.prepared = true; f.next.faceTarget = f.actor;
      if (SPORT === 'pallavolo' && f.next.pose === 'normal') this.match.setPose(f.next, 'receive', 0.45, f.actor);
    }
    if (u < 1) return null;
    this.flight = null;
    if (f.next && f.nextPose) {
      b.state = 'held'; b.holder = f.next; b.vel.set(0, 0, 0);
      this.heldHeight = b.pos.y; this.catchFrom.copy(b.pos); this.catchTime = 0;
      this.catchDuration = 0.16; this.catchArc = 0; this.palm = false;
    } else if (f.next) this.hold(f.next, f.to.y);
    // Fine punto: la palla non si ferma a mezz'aria, prosegue (rimbalzi, poi rotola) con la velocità che aveva.
    else { b.state = 'dead'; this.loose = true; }
    return f.scored;
  }

  /** Palla morta: gravità, rimbalzi sempre più bassi, attrito; si ferma contro la rete e i cartelloni. */
  private roll(dt: number) {
    const b = this.match.ball, radius = CONFIG.visuals.ballRadius * CONFIG.visuals.ballScale, { length: L, width: W } = CONFIG.pitch;
    const x0 = b.pos.x;
    b.vel.y -= 9.8 * dt;
    b.pos.addScaledVector(b.vel, dt);
    if (b.pos.y < radius) {
      b.pos.y = radius;
      if (b.vel.y < -0.8) {
        this.match.sound('bounce', b.pos, Math.min(0.4, -b.vel.y * 0.06));
        b.vel.y *= -RESTITUTION; b.vel.x *= 0.85; b.vel.z *= 0.85;
      } else { b.vel.y = 0; b.vel.multiplyScalar(Math.exp(-ROLLING * dt)); }
    }
    // La rete ferma la palla (nella pallavolo sotto la banda c'è il vuoto); i cartelloni (in fondo e sul lato lontano) la rimandano indietro piano.
    const net = SPORT === 'tennis' ? 0.95 : 2.43;
    if (x0 * b.pos.x < 0 && b.pos.y < net && b.pos.y > (SPORT === 'tennis' ? 0 : net - 1) && Math.abs(b.pos.z) < W / 2 + 0.6) {
      b.pos.x = Math.sign(x0) * 0.06; b.vel.x *= -0.2; b.vel.z *= 0.5;
    }
    const endX = L / 2 + 2.8, farZ = -(W / 2 + 2.8), nearZ = W / 2 + 4;
    if (Math.abs(b.pos.x) > endX) { b.pos.x = Math.sign(b.pos.x) * endX; b.vel.x *= -0.3; }
    if (b.pos.z < farZ) { b.pos.z = farZ; b.vel.z *= -0.3; }
    if (b.pos.z > nearZ) { b.pos.z = nearZ; b.vel.z *= -0.3; }
    b.spin += Math.hypot(b.vel.x, b.vel.z) * dt * 4;
    if (b.pos.y <= radius + 1e-3 && b.vel.lengthSq() < 0.0025) { b.vel.set(0, 0, 0); this.loose = false; }
  }
}
