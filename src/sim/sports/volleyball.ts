import * as THREE from 'three';
import type { Actor, Match, TeamId } from '../match';
import type { SportAction, SportSimulation } from './types';
import { NetBall } from './netBall';
import { CONFIG } from '../../config';
import { netContactPoint, SPIKE } from '../../animation/motion';

/** Dove si batte: i piedi restano dietro la linea di fondo anche nello slancio. */
const SERVE_X = CONFIG.pitch.length / 2 + 1.1;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class VolleyballSimulation implements SportSimulation {
  private ball: NetBall;
  private touch = 0;
  private rally = 0;
  private server: TeamId = 0;
  private blockedFlight: THREE.Vector3 | null = null;
  /** Valore di `between` quando tutti sono arrivati ai posti della battuta (-1 = non ancora). */
  private readyAt = -1;
  /** Secondi dalla fine dell'ultimo punto (-1 = si gioca): festa in cerchio, tutti ai posti, battuta. */
  private between = 1.8;
  /** Il copione aspetta la fine del volo, e che la palla morta sia tornata in mano a chi batte. */
  get busy() { return this.ball.flying || this.ball.tossing || !this.match.ball.holder; }
  nextToPlay() { return this.ball.receiver ?? this.match.ball.holder ?? this.servingPlayer; }
  /** Tutti ai posti e la palla in mano a chi batte: un copione col servizio può partire adesso. */
  atServe() { return this.between >= 0 && this.readyAt >= 0 && this.ball.caught; }
  constructor(private match: Match) {
    this.ball = new NetBall(match);
    match.actors.forEach((a, i) => {
      const j = i % 6;
      a.base = { x: j < 3 ? 2 : 6, z: (j % 3 - 1) * 2.8 };
      a.pos.set((a.team === 0 ? -1 : 1) * a.base.x, 0, a.base.z); a.target.copy(a.pos);
    });
    this.ball.hold(match.actors[3], 1, true);
    match.phase = 'reset';
  }

  update(dt: number) {
    if (this.match.isStopped) return;
    const winner = this.ball.update(dt);
    if (winner !== null) {
      this.match.score[winner]++; this.server = winner; this.touch = 0; this.rally = 0;
      this.match.sound('point', this.match.ball.pos);
      this.match.actors.forEach((a) => this.match.setPose(a, a.team === winner ? 'celebrate' : 'dejected', CONFIG.match.celebrateSec * 0.6));
      this.between = 0;
      this.match.phase = 'reset';
    }
    // Un copione che parte a punto finito: la palla morta torna subito a chi batte (il copione aspetta che arrivi).
    if (this.match.ballScripted && !this.match.ball.holder && !this.ball.flying && (this.between < 0 || this.between >= CONFIG.match.celebrateSec * 0.6)) {
      this.ball.hold(this.servingPlayer);
    }
    if (this.between >= 0) this.between += this.match.ballScripted ? dt : 0;
    // Mentre un copione ha la palla, comanda lui; la pausa tra i punti riprende dopo.
    if (this.between >= 0 && !this.match.ballScripted) return this.betweenPoints(dt);
    for (const a of this.match.actors) {
      if (!a.scripted) {
        const incoming = this.ball.receiver === a ? this.ball.landing : null;
        const defending = this.ball.targetTeam === a.team && this.ball.hitter?.team !== a.team;
        const side = a.team === 0 ? -1 : 1;
        const focusZ = this.ball.landing?.z ?? this.match.ball.pos.z;
        const supportX = side * (a.role === 'fwd' ? defending ? 1.05 : 1.65 : a.role === 'mid' ? 2.8 : 6);
        const supportZ = a.base.z * (defending ? 0.68 : 0.82) + focusZ * (defending ? 0.32 : 0.18);
        // Leave room for the hands in front of the body instead of running under the ball.
        const pose = this.touch === 0 ? 'receive' : this.touch === 1 ? 'set' : 'spike';
        const offset = incoming ? netContactPoint(a, this.match.time, 0.24, pose, 0.75).sub(a.pos) : null;
        a.target.set(incoming ? incoming.x - offset!.x : supportX, 0, incoming ? incoming.z - offset!.z : supportZ);
        if (this.match.ball.holder === a) a.target.copy(a.pos);
        a.speedLimit = incoming ? CONFIG.match.runSpeed : CONFIG.match.jogSpeed;
      }
      if (this.ball.serving(a, this.between)) continue;
      a.target.x = a.team === 0 ? THREE.MathUtils.clamp(a.target.x, -8.5, -0.7) : THREE.MathUtils.clamp(a.target.x, 0.7, 8.5);
      a.target.z = THREE.MathUtils.clamp(a.target.z, -4, 4);
    }
    const hitter = this.ball.hitter, landing = this.ball.landing;
    if (hitter && landing && this.blockedFlight !== landing && hitter.pose === 'spike' &&
      this.ball.targetTeam !== hitter.team && this.ball.remaining < 0.8 && this.ball.remaining > 0.3) {
      this.blockedFlight = landing;
      const blocker = this.match.nearest(hitter.pos, a => a.team !== hitter.team && a.role === 'fwd' && !a.scripted && a.pose === 'normal');
      if (blocker && Math.abs(blocker.pos.x) < 1.8) this.match.setPose(blocker, 'block', 0.65, hitter);
    }
    if (this.match.ballScripted || this.ball.flying) return;
    const a = this.match.ball.holder ?? this.match.actors[this.server * 6 + 3];
    const kind = ['receive', 'set', 'spike'][this.touch] as SportAction;
    const team = kind === 'spike' ? 1 - a.team : a.team;
    const role = kind === 'receive' ? 'mid' : kind === 'set' ? 'fwd' : 'def';
    const candidates = this.match.actors.filter((p) => p.team === team && p.role === role && p !== a);
    // Use the attacker/defender already covering this lane, rather than always the first in the roster.
    const next = candidates.sort((p, q) => Math.abs(p.pos.z - a.pos.z) - Math.abs(q.pos.z - a.pos.z))[0];
    // Errori di gioco: attacco fuori o a rete, ricezione sbagliata. Chiudono lo scambio senza copione.
    if (kind === 'spike' && Math.random() < 0.14) return this.attackError(a);
    if (kind === 'receive' && this.rally > 0 && Math.random() < 0.07) return this.digError(a);
    // Lo scambio di sottofondo resta in gioco; il punto decisivo viene dal copione.
    this.action(kind === 'spike' ? 'rallySpike' : kind, a, next);
  }

  /** Schiacciata lunga o sulla rete: punto alla difesa. */
  private attackError(actor: Actor) {
    const side = actor.team === 0 ? -1 : 1, radius = CONFIG.visuals.ballRadius * CONFIG.visuals.ballScale;
    const long = Math.random() < 0.6;
    const to = long ? new THREE.Vector3(-side * rand(9.6, 10.6), radius, rand(-4.2, 4.2)) : new THREE.Vector3(side * 0.35, 1.7, THREE.MathUtils.clamp(actor.pos.z + rand(-1, 1), -3.5, 3.5));
    this.strikePose(actor, 'spike', this.match.actors.find((p) => p.team !== actor.team));
    this.ball.launch(actor, to, long ? 0.75 : 0.45, long ? 0.4 : 0.2, false, null, (1 - actor.team) as TeamId);
    this.match.excitement = 0.6;
  }

  /** Ricezione sbagliata: la palla schizza a terra o fuori dalla propria metà. */
  private digError(actor: Actor) {
    const side = actor.team === 0 ? -1 : 1, radius = CONFIG.visuals.ballRadius * CONFIG.visuals.ballScale;
    const to = new THREE.Vector3(side * rand(2, 7.5), radius, THREE.MathUtils.clamp(actor.pos.z + rand(-4, 4), -4.6, 4.6));
    this.strikePose(actor, 'receive');
    this.ball.launch(actor, to, 0.7, 1.1, false, null, (1 - actor.team) as TeamId);
    this.match.excitement = 0.55;
  }

  private get servingPlayer() {
    return this.match.actors.find((a) => a.team === this.server && a.role === 'def')!;
  }

  private betweenPoints(dt: number) {
    const B = CONFIG.match;
    this.between += dt;
    const huddle = this.between < B.celebrateSec * 0.6;
    this.match.actors.forEach((a, i) => {
      const side = a.team === 0 ? -1 : 1;
      if (huddle && a.team === this.server) {
        // Chi ha fatto punto si stringe in cerchio a metà campo.
        const ang = (i % 6) * (Math.PI / 3);
        a.target.set(side * 3.2 + Math.cos(ang) * 0.9, 0, Math.sin(ang) * 0.9);
        a.speedLimit = B.runSpeed;
      } else {
        a.target.set(side * (a === this.servingPlayer ? SERVE_X : a.base.x), 0, a.base.z);
        a.speedLimit = B.jogSpeed;
      }
    });
    if (huddle) return;
    // Dopo il cerchio la palla (che intanto è rimbalzata ed è rotolata) viene passata a chi batte, con un lancio.
    const server = this.servingPlayer;
    if (this.match.ball.holder !== server) this.ball.hold(server);
    const ready = this.match.actors.every((a) => a.pos.distanceTo(a.target) < 0.4);
    this.readyAt = ready ? this.readyAt >= 0 ? this.readyAt : this.between : -1;
    if (!ready && this.between > B.resetSec + B.resetCutSec) { this.match.cutToTargets(); this.between = B.resetSec - 0.6; }
    // Almeno un attimo fermi ai posti prima della battuta: è il momento in cui il regista può far partire un'azione.
    if (!ready || this.between < B.resetSec || this.between - this.readyAt < 0.4 || !this.ball.caught) return;
    this.between = -1; this.readyAt = -1;
    this.match.phase = 'play';
    this.match.sound('whistle', this.match.referee.pos, 0.6); // fischio per la battuta
    this.action('serve', server, this.match.actors.find((a) => a.team !== server.team && a.role === 'def'));
  }

  action(kind: SportAction, actor: Actor, target?: Actor) {
    const finish = kind === 'spike' || kind === 'block' || kind === 'ace';
    const next = target ?? this.match.actors.find((a) => a.team !== actor.team && a.role === 'def')!;
    const side = actor.team === 0 ? 1 : -1;
    const nextPose = kind === 'set' ? 'spike' : kind === 'receive' ? 'set'
      : kind === 'rallySpike' && this.match.ballScripted && next.role === 'fwd' ? 'block' : 'receive';
    const radius = CONFIG.visuals.ballRadius * CONFIG.visuals.ballScale;
    const to = finish ? new THREE.Vector3(side * (kind === 'block' ? 2 : 5.5), radius, actor.pos.z * 0.5)
      : next.pos.clone().setY(nextPose === 'spike' || nextPose === 'block' ? 3.15 : nextPose === 'set' ? 2.4 : 1.05);
    if (!finish && !this.match.ballScripted) {
      to.x = (next.team === 0 ? -1 : 1) * (next.role === 'fwd' ? 1.4 : next.role === 'mid' ? 3.8 : 6.2);
      // Le schiacciate dello scambio cambiano direzione: diagonale, parallela, al centro.
      to.z = THREE.MathUtils.clamp(next.base.z * 0.65 + Math.sin(this.match.time * 0.7) * 1.2 + (kind === 'rallySpike' ? rand(-2, 2) : 0), -3.6, 3.6);
    }
    if ((kind === 'serve' || kind === 'ace') && this.match.ball.holder !== actor) this.ball.hold(actor, 1, true);
    this.strikePose(actor, kind === 'receive' ? 'receive' : kind === 'set' ? 'set' : kind === 'block' ? 'block'
      : kind === 'serve' || kind === 'ace' ? 'serve' : 'spike', next);
    let duration = this.match.ballScripted
      ? kind === 'serve' ? 1.05 : kind === 'receive' ? 1.25 : kind === 'set' ? 1.4 : kind === 'rallySpike' ? 0.32 : 0.7
      : kind === 'serve' ? 1.05 : kind === 'receive' ? 0.85 : kind === 'set' ? 0.8 : 0.72;
    if (!finish) {
      const distance = Math.hypot(to.x - next.pos.x, to.z - next.pos.z);
      // Give the receiver time to get there and plant before the contact animation starts.
      duration = Math.max(duration, distance / CONFIG.match.runSpeed + 0.21 + CONFIG.match.runSpeed / (2 * CONFIG.match.accel));
    }
    this.ball.launch(actor, to, duration,
      kind === 'set' ? 0.9 : kind === 'receive' ? 1.3 : kind === 'serve' || kind === 'ace' ? 1.8 : 0.45,
      false, finish ? null : next, finish ? actor.team : null, finish ? null : nextPose);
    this.touch = kind === 'receive' ? 1 : kind === 'set' ? 2 : 0;
    if (kind === 'rallySpike') this.rally++;
    this.between = -1; this.readyAt = -1;
    this.match.phase = 'play';
    this.match.excitement = finish ? 1 : 0.5;
  }

  private strikePose(actor: Actor, pose: 'receive' | 'set' | 'spike' | 'block' | 'serve', target?: Actor) {
    // NetBall has already started this gesture during the incoming flight.
    if (actor.pose !== pose || actor.poseTime > (pose === 'spike' ? SPIKE.duration * SPIKE.contact + 0.2 : 0.45)) this.match.setPose(actor, pose, pose === 'spike' ? SPIKE.duration : 0.75, target);
    else actor.faceTarget = target ?? null;
    actor.target.copy(actor.pos);
  }

  scoreText() { return `${this.match.score[0]} - ${this.match.score[1]}`; }
}
