import * as THREE from 'three';
import type { Actor, Match } from '../match';
import type { SportAction, SportSimulation } from './types';
import { CONFIG } from '../../config';

const AMBIENT_PUNCHES: SportAction[] = ['jab', 'jab', 'hook', 'uppercut'];
/** Distanza fra i centri entro cui un pugno arriva davvero al viso; oltre, è una schivata. */
export const REACH = 1.4;
const PUNCHES = ['jab', 'hook', 'uppercut', 'combo'];
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Asciugamano: probabilità già al primo knockdown, attesa prima del lancio, volo e fine dell'incontro (s). */
export const TOWEL = { firstChance: 0.3, delay: 1.2, flight: 1.1, end: 5.5 };

/** Tre riprese arcade: colpi puliti, difesa, combinazioni e knockdown recuperabili. */
export class BoxingSimulation implements SportSimulation {
  private next = 2;
  private hits: { actor: Actor; opponent: Actor; kind: SportAction; delay: number; body?: boolean }[] = [];
  /** Every third jab goes to the body: counted, not drawn from Math.random, so the rest of the bout is unchanged. */
  private jabs = 0;
  /** Combinazione automatica in corso: chi attacca e i colpi che restano. */
  private attacker: Actor | null = null;
  private combo: SportAction[] = [];
  /** 0 = a distanza, 1 = corpo a corpo: i pugili entrano per colpire ed escono subito dopo. */
  private engage = 0;
  /** L'ultimo colpo della combinazione verrà schivato. */
  private slip = false;
  /** Dopo un knockdown chi l'ha messo a terra esulta, con un attimo di ritardo. */
  private cheer: { actor: Actor; in: number } | null = null;
  /** Chi ha parato o schivato: risponde con uno o due colpi appena finisce la combinazione dell'altro. */
  private reply: Actor | null = null;
  /** Ripresa in corso; tra una ripresa e l'altra ognuno torna al suo angolo (-1 = si combatte). */
  private round = 1;
  private pause = -1;
  /** Knockdown subiti da ciascun pugile. */
  private downs = [0, 0];
  /**
   * Asciugamano lanciato dall'angolo di chi è a terra: t = istante del lancio (-1 = nessuno), da dove a dove vola.
   * Dopo il lancio l'arbitro ferma l'incontro e la partita finisce (TOWEL.end s dopo).
   */
  readonly towel = { t: -1, from: new THREE.Vector3(), to: new THREE.Vector3() };
  constructor(private match: Match) {
    match.referee.pos.set(0,0,-2.1);match.referee.target.copy(match.referee.pos);
    match.actors.forEach((a) => {
      a.pos.set(a.team === 0 ? -0.6 : 0.6, 0, 0); a.target.copy(a.pos);
      match.setPose(a, 'guard',1.1,null,a.team===0?'boxingEntry':'entry'); a.faceTarget = match.actors[1 - a.team];
    });
    match.ball.holder = match.actors[0];
  }

  update(dt: number) {
    if (this.match.isStopped) return;
    for (const hit of this.hits) {
      hit.delay -= dt;
      if (hit.delay > 0) continue;
      // Già a terra o schivato abbassandosi: colpo a vuoto.
      if (['fall','getUp','crouch'].includes(hit.opponent.pose)) continue;
      // Fuori portata (i guantoni arrivano al viso solo da ~1,3 m): l'altro schiva visibilmente, mai un pugno "fantasma" che passa nel viso.
      if (hit.actor.pos.distanceTo(hit.opponent.pos) > REACH) { this.match.setPose(hit.opponent, 'crouch', 0.45, hit.actor); continue; }
      // Nello scambio di sottofondo una parte dei colpi finisce sui guantoni: niente punto, reazione breve.
      if (!this.match.ballScripted && hit.kind !== 'knockdown' && hit.opponent.pose === 'guard' && Math.random() < 0.32) {
        this.match.setPose(hit.opponent, 'recoil', 0.28, hit.actor, 'boxingBlock');
        this.knockBack(hit.actor, hit.opponent, 0.45);
        // Chi para spesso risponde appena l'altro ha finito.
        if (Math.random() < 0.55) this.reply = hit.opponent;
        this.match.sound('punch', hit.opponent.pos, 0.3);
        this.match.excitement = Math.max(this.match.excitement, 0.45);
        continue;
      }
      // La reazione segue il colpo: diretto leggero, gancio di lato, montante dal basso, al corpo o al fianco.
      const reaction = hit.body ? (hit.kind === 'hook' ? 'boxingHitKidney' : 'boxingHitBody')
        : hit.kind === 'hook' || hit.kind === 'counter' ? 'boxingHitSide' : hit.kind === 'uppercut' ? 'boxingHitUpper' : 'boxingHitLight';
      this.match.setPose(hit.opponent, hit.kind === 'knockdown' ? 'fall' : 'recoil', hit.kind === 'knockdown' ? 2.5 : 0.55, hit.actor,
        hit.kind === 'knockdown' ? undefined : reaction);
      this.knockBack(hit.actor, hit.opponent, hit.kind === 'knockdown' ? 2.4 : hit.kind === 'hook' || hit.kind === 'counter' ? 1.3 : hit.kind === 'uppercut' ? 1.1 : 0.85);
      // Contano solo i colpi all'avversario, non quelli a chi invade il ring.
      if (this.match.actors.includes(hit.opponent)) this.match.score[hit.actor.team] += hit.kind === 'knockdown' ? 2 : 1;
      this.match.sound(hit.kind === 'knockdown' ? 'knockdown' : 'punch', hit.opponent.pos, hit.kind === 'jab' ? 0.6 : 1);
      this.match.excitement = hit.kind === 'knockdown' ? 1 : 0.7;
      if (hit.kind === 'knockdown') {
        this.cheer = { actor: hit.actor, in: 0.5 };
        const ref=this.match.referee;
        ref.target.copy(hit.opponent.pos).add(new THREE.Vector3(0,0,1.25));
        ref.target.x=THREE.MathUtils.clamp(ref.target.x,-2.3,2.3);ref.target.z=THREE.MathUtils.clamp(ref.target.z,-2.3,2.3);
        this.match.setPose(ref,'count',3.6,hit.opponent);
        // Al secondo knockdown (a volte già al primo) l'angolo getta la spugna: l'asciugamano vola sul ring.
        const down = hit.opponent.team, corner = this.match.coaches.find((c) => c.team === down);
        if (corner && this.towel.t < 0 && this.match.actors.includes(hit.opponent) && (++this.downs[down] >= 2 || Math.random() < TOWEL.firstChance)) {
          this.towel.t = this.match.time + TOWEL.delay;
          this.towel.from.copy(corner.pos).setY(corner.pos.y + 1.9);
          this.towel.to.copy(hit.opponent.pos).add(new THREE.Vector3(0.5, 0.03, 0.4));
          this.match.setPose(corner, 'throw', 0.9);
          this.match.say(corner, 'protest');
        }
      }
    }
    this.hits = this.hits.filter(hit => hit.delay > 0);
    if (this.cheer && (this.cheer.in -= dt) <= 0) {
      this.match.setPose(this.cheer.actor, 'celebrate', 1.8);
      this.cheer = null;
    }
    if (this.towel.t >= 0) {
      const since = this.match.time - this.towel.t;
      // L'arbitro si mette fra i due e incrocia le braccia sopra la testa: incontro finito.
      if (since > TOWEL.flight && since - dt <= TOWEL.flight) {
        const ref = this.match.referee, winner = this.match.actors.find((a) => a.team !== this.downs.indexOf(Math.max(...this.downs)))!;
        this.match.setPose(ref, 'wave', 2.4); this.match.sound('bell', new THREE.Vector3());
        this.match.setPose(winner, 'celebrate', 3.5); this.match.excitement = 1;
      }
      if (since > TOWEL.end) this.match.clock = Math.max(this.match.clock, CONFIG.match.durationSec);
      if (since > TOWEL.flight) return;
    }
    if (this.betweenRounds(dt)) return;

    const t = this.match.time;
    // Durante un'azione del regista restano a distanza di pugno, altrimenti vanno e vengono.
    const close = this.match.ballScripted || this.attacker ? 1 : 0;
    this.engage += (close - this.engage) * (1 - Math.exp(-dt * 3));
    // Il centro del combattimento gira per tutto il ring, non solo al centro.
    const cx = Math.sin(t * 0.31) * 1.3 + Math.sin(t * 0.13 + 2) * 0.4;
    const cz = Math.sin(t * 0.27 + 1) * 1.1;
    // Engaged, centres ~1.04 m apart: the imported punches reach the face only from there.
    const radius = 1 - this.engage * 0.48 + Math.sin(t * 1.3) * 0.07;
    const angle = Math.sin(t * 0.42) * 0.9 + Math.sin(t * 0.87) * 0.2;
    for (const a of this.match.actors) {
      const opponent = this.match.actors[1 - a.team];
      if (!a.scripted && !['fall','getUp'].includes(a.pose)) {
        const ang = angle + a.team * Math.PI;
        // Piccoli passi laterali, ognuno col suo ritmo.
        const sway = Math.sin(t * 2.1 + a.team * 1.7) * 0.15;
        a.target.set(cx - Math.cos(ang) * radius - Math.sin(ang) * sway, 0, cz - Math.sin(ang) * radius + Math.cos(ang) * sway);
        if (a.pose === 'recoil') {
          const retreat = a.pos.clone().sub(opponent.pos).normalize();
          a.target.copy(a.pos).addScaledVector(retreat, 0.35);
        }
        a.speedLimit = CONFIG.match.runSpeed * 0.8;
        // Chi sta colpendo si porta a distanza di pugno e ci resta (anche durante la combinazione): così i colpi arrivano o sono schivati, non passano a vuoto.
        if (PUNCHES.includes(a.pose) && opponent.pose !== 'fall' && opponent.pose !== 'getUp') {
          const gap = a.pos.clone().sub(opponent.pos).setY(0);
          if (gap.lengthSq() > 1e-6) a.target.copy(opponent.pos).addScaledVector(gap.setLength(1.05), 1);
          a.speedLimit = CONFIG.match.runSpeed * 1.1;
        }
        a.faceTarget = opponent;
        if (a.pose === 'normal') this.match.setPose(a, 'guard', Infinity, opponent);
        // Chi esulta si allontana di qualche passo, a braccia alzate.
        if (a.pose === 'celebrate') a.target.copy(a.pos).addScaledVector(a.pos.clone().sub(opponent.pos).normalize(), 0.6);
      }
      a.target.x = THREE.MathUtils.clamp(a.target.x, -2.4, 2.4);
      a.target.z = THREE.MathUtils.clamp(a.target.z, -2.4, 2.4);
    }

    if (this.match.ballScripted) { this.attacker = null; this.combo = []; this.reply = null; return; }
    if ((this.next -= dt) > 0) return;
    if (!this.attacker) {
      // Nuova combinazione: 1-3 colpi. A volte chi la subisce si abbassa e la schiva.
      const a = this.match.actors[Math.random() < 0.5 ? 0 : 1], opponent = this.match.actors[1 - a.team];
      if (['fall','getUp'].includes(a.pose) || ['fall','getUp'].includes(opponent.pose)) { this.next = 0.5; return; }
      this.attacker = a;
      this.combo = Array.from({ length: 1 + Math.floor(Math.random() * 3) }, () => AMBIENT_PUNCHES[Math.floor(Math.random() * AMBIENT_PUNCHES.length)]);
      this.next = 0.35; // il tempo di entrare
      this.slip = Math.random() < 0.3;
      return;
    }
    const a = this.attacker, opponent = this.match.actors[1 - a.team];
    if (this.combo.length && a.pose !== 'fall' && opponent.pose !== 'fall' && Math.random()<.22) {
      this.match.setPose(a,'combo',2.2,opponent,'boxingCombo');
      for(const delay of [.45,.95,1.55])this.hits.push({actor:a,opponent,kind:'jab',delay});
      this.attacker=null;this.combo=[];this.next=2.4;return;
    }
    if (this.combo.length && a.pose !== 'fall' && opponent.pose !== 'fall') {
      if (this.slip && this.combo.length === 1) { this.match.setPose(opponent, 'crouch', 0.45, a); if (Math.random() < 0.7) this.reply = opponent; }
      this.action(this.combo.shift()!, a);
      this.next = 0.42;
    } else {
      const reply = this.reply;
      this.attacker = this.reply = null;
      this.next = rand(0.45, 1.3);
      // Botta e risposta: lo scambio continua finché qualcuno non incassa pulito.
      if (reply && reply !== a && !['fall', 'getUp', 'recoil'].includes(reply.pose) && !['fall', 'getUp'].includes(a.pose)) {
        this.attacker = reply;
        this.combo = Array.from({ length: 1 + Math.floor(Math.random() * 2) }, () => AMBIENT_PUNCHES[Math.floor(Math.random() * AMBIENT_PUNCHES.length)]);
        this.slip = false; this.next = 0.3;
      }
    }
  }

  /** Fine ripresa (ogni terzo di partita): pausa all'angolo, poi si riparte dal centro. true = pausa in corso. */
  private betweenRounds(dt: number) {
    const M = CONFIG.match;
    if (this.pause < 0) {
      const due = this.round < 3 && this.match.clock > (M.durationSec / 3) * this.round;
      if (!due || this.match.ballScripted || this.hits.length || this.match.actors.some((a) => a.pose === 'fall')) return false;
      this.pause = 0;
      this.attacker = null; this.combo = [];
      this.match.phase = 'reset';
      this.match.sound('bell', new THREE.Vector3());
      this.match.actors.forEach((a) => this.match.setPose(a, 'normal'));
    }
    this.pause += dt;
    for (const a of this.match.actors) {
      const side = a.team === 0 ? -1 : 1;
      // Angoli opposti in diagonale: rosso davanti a sinistra, blu dietro a destra.
      a.target.set(side * 2.2, 0, -side * 2.2);
      a.speedLimit = M.walkSpeed * 1.4;
      a.faceTarget = this.match.actors[1 - a.team];
    }
    if (this.pause < M.resetSec + 1.5) return true;
    this.pause = -1;
    this.round++;
    this.match.phase = 'play';
    this.match.sound('bell', new THREE.Vector3());
    this.match.actors.forEach((a) => this.match.setPose(a, 'guard', Infinity, this.match.actors[1 - a.team]));
    this.next = 1;
    return false;
  }

  action(kind: SportAction, actor: Actor, target?: Actor) {
    const opponent = target ?? this.match.actors[1 - actor.team];
    actor.target.copy(actor.pos);
    const pose = kind === 'knockdown' ? 'uppercut' : kind === 'counter' ? 'hook' : kind;
    const body = pose === 'jab' && this.jabs++ % 3 === 2;
    // Il montante non ha una ripresa sua: usa quelle del gancio invece di una posa rigida.
    this.match.setPose(actor, pose === 'jab' || pose === 'hook' || pose === 'uppercut' ? pose : 'jab', 0.65, opponent, body ? 'boxingBodyJab' : pose === 'uppercut' ? 'boxingHook' : undefined);
    // Troppo lontano per arrivare: l'altro si abbassa subito, in tempo con il pugno (prima restava fermo e il guantone gli passava nel viso).
    if (actor.pos.distanceTo(opponent.pos) > REACH + 0.05 && !['fall', 'getUp', 'crouch'].includes(opponent.pose)) this.match.setPose(opponent, 'crouch', 0.5, actor);
    this.hits.push({ actor, opponent, kind, delay: 0.65 * 0.32, body });
  }

  /** Il colpo spinge indietro chi lo prende (m/s nella direzione del pugno): arretra e si riassesta, invece di restare piantato. */
  private knockBack(actor: Actor, opponent: Actor, speed: number) {
    const push = opponent.pos.clone().sub(actor.pos).setY(0);
    if (push.lengthSq() > 1e-6) opponent.vel.add(push.setLength(speed));
  }

  scoreText() { return `${this.match.score[0]} - ${this.match.score[1]}`; }

  capture() { const { t, from, to } = this.towel; return [t, from.x, from.y, from.z, to.x, to.y, to.z]; }
  restore(s: number[]) { this.towel.t = s[0] < -0.5 ? -1 : s[0]; this.towel.from.set(s[1], s[2], s[3]); this.towel.to.set(s[4], s[5], s[6]); }
}
