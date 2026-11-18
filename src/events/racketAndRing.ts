import { CONFIG } from '../config';
import type { EventDef, RolePick, ShotPhase, Step } from './types';
import type { SportAction } from '../sim/sports/types';

const rivals: Record<string, RolePick> = {
  a: { label: 'Attaccante', pick: 'player', side: 'attack' },
  b: { label: 'Avversario', pick: 'player', side: 'defense' },
};

function tennis(id: string, label: string, hint: string, actions: [number, string, SportAction][], decisive: number): EventDef {
  // Il regista vuole chi colpisce e la palla, non tutto il campo: dopo ogni colpo si segue la palla
  // verso chi risponde e si stringe su di lui quando colpisce.
  const shots: ShotPhase[] = actions.map(([t, who], i) => ({
    from: i ? actions[i - 1][0] + 0.15 : Math.max(0, t - 0.55), size: 'medium', subjects: [who, 'ball'],
  }));
  return {
    id, label, hint, category: 'main', weight: 1, importance: 1, ownsBall: true,
    roles: { a: { ...rivals.a, label: 'Tennista' }, b: { ...rivals.b, label: 'Avversario' } },
    steps: actions.map(([t, who, action]) => ({ t, do: 'sport', action, who, target: who === 'a' ? 'b' : 'a' })),
    cues: [{ t: 0, signal: 'crowdRise', who: 'a' }], decisive, duration: decisive + 2,
    shots: [{ from: 0, size: 'wide', subjects: ['a', 'b', 'ball'] }, ...shots],
  };
}

export const TENNIS: EventDef[] = [
  tennis('t-ace', 'Ace!', 'Sta per servire: tieni racchetta e palla!', [[0.9, 'a', 'ace']], 1.8),
  tennis('t-incrociato', 'Dritto incrociato vincente', 'Scambio da fondo: segui entrambi!',
    [[0.8, 'a', 'forehand'], [2.3, 'b', 'backhand'], [3.8, 'a', 'winner']], 3.8),
  tennis('t-rovescio', 'Rovescio lungolinea', 'Si prepara al rovescio!',
    [[0.8, 'b', 'forehand'], [2.3, 'a', 'backhand'], [3.8, 'b', 'forehand'], [5.3, 'a', 'backhandWinner']], 5.3),
  tennis('t-volée', 'Volée a rete', 'Scende a rete, anticipa lo spostamento!',
    [[0.8, 'a', 'forehand'], [2.3, 'b', 'backhand'], [3.8, 'a', 'volleyWinner']], 3.8),
  tennis('t-smash', 'Smash!', 'Palla alta! Non tagliare la racchetta!',
    [[0.05, 'a', 'serve'], [2.3, 'b', 'lob'], [3.8, 'a', 'smash']], 3.8),
];
TENNIS[3].steps.splice(2, 0, { t: 2.5, do: 'move', who: 'a', to: { pitch: [-2.2, 1.3] }, speed: 'sprint' });

function boxing(id: string, label: string, hint: string, actions: [number, string, SportAction][]): EventDef {
  const decisive = actions[actions.length - 1][0];
  const { boxingCloseUpBefore, boxingCloseUpAfter } = CONFIG.director;
  return {
    id, label, hint, category: 'main', weight: 1, importance: 1, ownsBall: true,
    roles: { a: { ...rivals.a, label: 'Pugile' }, b: { ...rivals.b, label: 'Avversario' } },
    steps: actions.map(([t, who, action]) => ({ t, do: 'sport', action, who, target: who === 'a' ? 'b' : 'a' })),
    cues: [{ t: 0.2, signal: 'crowdRise', who: 'a' }], decisive, duration: decisive + 3,
    // Come in TV: larghi sul ring, stretti sullo scambio di colpi, poi di nuovo larghi.
    shots: [
      { from: 0, size: 'medium', subjects: ['a', 'b'] },
      { from: Math.max(0, actions[0][0] - boxingCloseUpBefore), size: 'close', subjects: ['a', 'b'] },
      { from: decisive + boxingCloseUpAfter, size: 'medium', subjects: ['a', 'b'] },
    ],
  };
}

export const BOXING: EventDef[] = [
  boxing('x-jab', 'Jab e diretto', 'Parte la combinazione! Tieni entrambi nel ring!', [[1.5, 'a', 'jab'], [2.4, 'a', 'jab']]),
  boxing('x-hook', 'Gancio al volto', 'Occhio al gancio!', [[1.5, 'a', 'hook']]),
  boxing('x-counter', 'Schivata e contrattacco', 'Guarda la risposta dopo il colpo!', [[1.3, 'b', 'jab'], [2.3, 'a', 'counter']]),
  boxing('x-uppercut', 'Montante!', 'Si avvicina: arriva il montante!', [[1.5, 'a', 'uppercut']]),
  boxing('x-knockdown', 'Knockdown! Si rialza', 'Non perdere chi cade e il conteggio!', [[1.2, 'a', 'jab'], [2.3, 'a', 'knockdown']]),
];
BOXING[2].steps.splice(1, 0, { t: 1.9, do: 'pose', who: 'a', pose: 'crouch', dur: 0.4, face: 'b' });
BOXING[4].roles.ref = { label: 'Arbitro', pick: 'referee' };
BOXING[4].steps.push({ t: 2.4, do: 'pose', who: 'ref', pose: 'card', dur: 2.5 });
// Dopo il knockdown si allarga sull'arbitro che conta.
BOXING[4].shots[2] = { ...BOXING[4].shots[2], size: 'wide', subjects: ['b', 'a', 'ref'] };

/** Un tifoso sale sul ring a fare lo spaccone: i pugili smettono di combattere e lo stendono insieme. */
export const BOXING_INVASION: EventDef = {
  id: 'x-invasione', label: 'Invasione sul ring!', hint: 'Qualcuno sale sul ring!',
  category: 'distraction', weight: 1, importance: 0.8, exclusive: true, once: true, fixedSide: true, ownsBall: true,
  roles: {
    fan: { label: 'Tifoso', pick: 'extra', kind: 'fan', at: { pitch: [1, -5.5] } },
    a: { ...rivals.a, label: 'Pugile' },
    b: { ...rivals.b, label: 'Pugile' },
    referee: { label: 'Arbitro', pick: 'referee' },
  },
  steps: [
    { t: 0, do: 'move', who: 'fan', to: { pitch: [0.3, -1.6] }, speed: 'sprint' },
    { t: 0.5, do: 'pose', who: 'referee', pose: 'protest', dur: 1.5, face: 'fan' },
    { t: 1.4, do: 'pose', who: 'fan', pose: 'wave', dur: 1.4 },
    { t: 1.6, do: 'follow', who: 'a', target: 'fan', off: [-0.85, 0.3], speed: 'run' },
    { t: 1.6, do: 'follow', who: 'b', target: 'fan', off: [0.85, 0.3], speed: 'run' },
    { t: 1.6, do: 'pose', who: 'a', pose: 'guard', dur: 4.7, face: 'fan' },
    { t: 1.6, do: 'pose', who: 'b', pose: 'guard', dur: 4.7, face: 'fan' },
    { t: 2.6, do: 'sport', action: 'jab', who: 'a', target: 'fan' },
    { t: 3.0, do: 'sport', action: 'hook', who: 'b', target: 'fan' },
    { t: 3.5, do: 'sport', action: 'knockdown', who: 'a', target: 'fan' },
    { t: 6.3, do: 'release', who: ['a', 'b'] },
    { t: 6.3, do: 'move', who: 'fan', to: { pitch: [1, -5.5] }, speed: 'jog' },
  ],
  cues: [{ t: 0, signal: 'crowdRise', who: 'fan' }],
  decisive: 3.7, duration: 8.5,
  shots: [
    { from: 0, size: 'wide', subjects: ['fan'] },
    { from: 1.6, size: 'medium', subjects: ['fan', 'a', 'b'] },
    // Come negli scambi: stretti sui colpi.
    { from: 2.6 - CONFIG.director.boxingCloseUpBefore, size: 'close', subjects: ['fan', 'a', 'b'] },
    { from: 3.7 + CONFIG.director.boxingCloseUpAfter, size: 'medium', subjects: ['fan', 'a', 'b'] },
    { from: 6.3, size: 'medium', subjects: ['fan'] },
  ],
};

function volleyball(id: string, label: string, hint: string, last: SportAction, fast = false): EventDef {
  const roles: Record<string, RolePick> = {
    receiver: { label: 'Ricevitore', pick: 'player', side: 'attack', roles: ['def'] },
    setter: { label: 'Palleggiatore', pick: 'player', side: 'attack', roles: ['mid'] },
    hitter: { label: 'Schiacciatore', pick: 'player', side: 'attack', roles: ['fwd'] },
    defender: { label: 'Avversario', pick: 'player', side: 'defense', roles: ['fwd'] },
    // Batte chi è al servizio (un difensore della squadra che ha fatto il punto), non un giocatore di rete a caso.
    ...(fast ? {} : { server: { label: 'Battitore', pick: 'player', side: 'defense', roles: ['def'] } as RolePick }),
  };
  const steps: Step[] = fast
    ? [{ t: 0, do: 'move', who: 'receiver', to: { pitch: [-8.2, 2.5] }, speed: 'run' },
      { t: 2, do: 'sport', action: 'ace', who: 'receiver', target: 'defender' }]
    : [{ t: 0.6, do: 'sport', action: 'serve', who: 'server', target: 'receiver' },
      { t: 1.9, do: 'sport', action: 'receive', who: 'receiver', target: 'setter' },
      { t: 3.2, do: 'sport', action: 'set', who: 'setter', target: 'hitter' },
      ...(last === 'block' ? [{ t: 4.55, do: 'sport', action: 'rallySpike', who: 'hitter', target: 'defender' } as Step] : []),
      { t: 4.6, do: 'sport', action: last, who: last === 'block' ? 'defender' : 'hitter', target: last === 'block' ? 'hitter' : 'defender' }];
  return {
    id, label, hint, category: 'main', weight: 1, importance: 1, ownsBall: true, roles, steps,
    cues: [{ t: 0.1, signal: 'crowdRise', who: fast ? 'receiver' : 'hitter' }],
    decisive: fast ? 2 : 4.6, duration: fast ? 4 : 6.6,
    // Il colpo decisivo (servizio, schiacciata, muro) si stringe a rete come in TV.
    shots: fast ? [{ from: 0, size: 'medium', subjects: ['receiver', 'ball'] }, { from: 1.3, size: 'close', subjects: ['receiver', 'ball'] }]
      : [{ from: 0, size: 'wide', subjects: ['server', 'receiver', 'ball'] },
        { from: 1.5, size: 'medium', subjects: ['receiver', 'setter', 'ball'] },
        { from: 2.8, size: 'medium', subjects: ['setter', 'hitter', 'ball'] },
        { from: 4, size: 'close', subjects: ['hitter', 'defender', 'ball'] }],
  };
}

export const VOLLEYBALL: EventDef[] = [
  volleyball('v-ace', 'Ace al servizio!', 'Va al servizio: segui la palla!', 'ace', true),
  volleyball('v-spike', 'Ricezione, alzata e schiacciata!', 'Tre tocchi! Passa dal ricevitore allo schiacciatore!', 'spike'),
  volleyball('v-block', 'Muro vincente!', 'Si alzano a rete: tienili entrambi!', 'block'),
  volleyball('v-quick', 'Primo tempo!', 'Alzata corta al centro, stringi a rete!', 'spike'),
];
VOLLEYBALL[3].steps.splice(1, 0, { t: 1.1, do: 'move', who: 'hitter', to: { pitch: [-1.2, 0] }, speed: 'sprint' });

export function sideEvents(prefix: string): EventDef[] {
  return [
    { id: `${prefix}-coach`, label: 'Allenatore in protesta', hint: 'Il coach si agita a bordo campo!',
      category: 'distraction', weight: 1, importance: 0.4,
      roles: { ref: { label: 'Allenatore', pick: 'coach', side: 'attack' } },
      steps: [{ t: 1.5, do: 'pose', who: 'ref', pose: 'argue', dur: 2 }],
      cues: [], decisive: 1.5, duration: 4,
      shots: [{ from: 0, size: 'close', subjects: ['ref'] }] },
    { id: `${prefix}-stella`, label: 'Stella cadente!', hint: 'Il pubblico guarda in alto...', category: 'rare', weight: 1, importance: 1, once: true,
      roles: {}, steps: [{ t: 2, do: 'effect', effect: 'shootingStar' }], cues: [{ t: 0, signal: 'crowdLookUp', dur: 3.6 }],
      decisive: 2.65, duration: 4.4, shots: [{ from: 0, size: 'close', subjects: ['star'] }] },
  ];
}
