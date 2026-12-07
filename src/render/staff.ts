/**
 * Allenatori e staff: ogni sport ha i suoi tipi (giacca e cravatta, tuta, polo col cappellino, maglione e occhiali, il secondo
 * della boxe con l'asciugamano in spalla). I capi sono quelli cuciti in Blender sul modello (scripts/blender/gear.py): giacca,
 * maniche lunghe, pantaloni, cravatta, cappellino, occhiali, asciugamano. Il tipo dipende dal club, così cambia da una partita
 * all'altra, e i due allenatori della stessa partita non si vestono mai uguali.
 */
import { CONFIG, SPORT } from '../config';
import type { Actor } from '../sim/match';
import type { TeamKit } from '../teams';

export interface StaffLook {
  model: 'athlete-tee' | 'athlete-polo';
  /** Maglia o camicia (la mesh Shirt), pantaloni o pantaloncini (Shorts/Pants), scarpe. */
  shirt: number; legs: number; shoes: number;
  /** Capi del file gear-*.glb con il loro colore. */
  pieces: [string, number][];
  /** null = calvo. */
  hair: number | null;
  beard: boolean;
  /** 0..1: pancia. */
  belly: number;
}

const WHITE = 0xf3f2ee, BLACK = 0x17181c, NAVY = 0x1b2741, CHARCOAL = 0x30333a, KHAKI = 0xb8a681, GREY = 0x6d717a;
const HAIR = [0x2a221d, 0x8e8a85, 0x4a3e36, 0x3b2c22, 0x1c1a19, 0x5d5853];
const hash = (n: number) => { n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); n = Math.imul(n ^ (n >>> 16), 0x45d9f3b); return (n ^ (n >>> 16)) >>> 0; };

type Dresser = (kit: TeamKit, seed: number) => Omit<StaffLook, 'hair' | 'beard' | 'belly'>;
const sun = (seed: number): [string, number][] => seed % 3 === 0 ? [['Glasses', BLACK], ['Glasses_Lens', 0x15191f]] : [];
const ARCHETYPES: Record<string, Dresser> = {
  // Giacca scura, camicia bianca, cravatta nel colore della squadra.
  suit: (kit, seed) => {
    const jacket = [NAVY, CHARCOAL, 0x2a2224][seed % 3];
    return { model: 'athlete-polo', shirt: WHITE, legs: jacket, shoes: BLACK, pieces: [['Jacket', jacket], ['Sleeves_Jacket', jacket], ['Tie', kit.shirt]] };
  },
  // Camicia a maniche lunghe e cravatta scura, occhiali da vista.
  shirtTie: (kit, seed) => {
    const shirt = [0xcfe0f2, WHITE, 0xe6e1d3][seed % 3];
    return { model: 'athlete-polo', shirt, legs: CHARCOAL, shoes: 0x3a2618, pieces: [['Sleeves_Long', shirt], ['Tie', kit.shorts === shirt ? NAVY : kit.shorts], ['Glasses', 0x2a2a2e]] };
  },
  // Tuta della squadra: felpa a maniche lunghe e pantaloni lunghi.
  tracksuit: (kit) => ({ model: 'athlete-tee', shirt: kit.shirt, legs: kit.shorts, shoes: WHITE, pieces: [['Sleeves_Long', kit.shirt], ['Pants_Long', kit.shorts]] }),
  // Polo del club, pantaloni chiari, cappellino ed eventualmente occhiali da sole.
  teamPolo: (kit, seed) => ({ model: 'athlete-polo', shirt: kit.shirt, legs: seed % 2 ? KHAKI : CHARCOAL, shoes: WHITE, pieces: [['Cap', kit.shorts], ...sun(seed + 1)] }),
  // Maglione sopra la camicia, occhiali.
  sweater: (_kit, seed) => {
    const wool = [0x6b2633, GREY, 0x2f4a3a, NAVY][seed % 4];
    return { model: 'athlete-polo', shirt: wool, legs: seed % 2 ? KHAKI : CHARCOAL, shoes: 0x3a2618, pieces: [['Sleeves_Long', wool], ['Glasses', 0x3a2a20]] };
  },
  // Secondo della boxe: maglietta nera o del colore dell'angolo, pantaloni lunghi, asciugamano in spalla.
  cornerman: (kit, seed) => {
    const shirt = seed % 2 ? BLACK : kit.shirt;
    return { model: 'athlete-tee', shirt, legs: BLACK, shoes: BLACK, pieces: [['Pants_Long', BLACK], ['Towel_Shoulder', WHITE], ...(seed % 3 === 1 ? [['Sleeves_Long', shirt] as [string, number]] : [])] };
  },
  // Caddie del golf: polo, cappellino, pantaloni chiari.
  caddie: (kit, seed) => ({ model: 'athlete-polo', shirt: seed % 2 ? WHITE : kit.shirt, legs: KHAKI, shoes: WHITE, pieces: [['Cap', seed % 2 ? kit.shirt : WHITE], ...sun(seed)] }),
};
const BY_SPORT: Record<string, string[]> = {
  calcio: ['tracksuit', 'suit', 'sweater', 'teamPolo'],
  basket: ['suit', 'shirtTie', 'sweater'],
  pallavolo: ['tracksuit', 'teamPolo', 'sweater', 'shirtTie'],
  tennis: ['teamPolo', 'sweater', 'tracksuit'],
  boxe: ['cornerman'],
  golf: ['caddie'],
};

/** Il tipo d'allenatore di questo attore, o null se non è un allenatore di uno sport con lo staff vestito. */
export function staffLook(actor: Actor): StaffLook | null {
  if (actor.role !== 'coach') return null;
  const pool = BY_SPORT[SPORT];
  if (!pool) return null;
  const kits = CONFIG.teams, club = (team: number) => [...kits[team].id].reduce((n, c) => n * 31 + c.charCodeAt(0), 7);
  // Dal club: la squadra 1 prende sempre il tipo dopo quello della squadra 0, così i due allenatori non sono uguali.
  const first = hash(club(0) + SPORT.length) % pool.length;
  const name = pool[(first + actor.team) % pool.length];
  const seed = hash(club(actor.team) * 7 + actor.team);
  const look = ARCHETYPES[name](kits[actor.team], seed);
  const bald = look.pieces.some(([piece]) => piece === 'Cap') ? false : (seed >>> 4) % 4 === 0;
  return { ...look, hair: bald ? null : HAIR[(seed >>> 7) % HAIR.length], beard: (seed >>> 10) % 3 === 0, belly: [0, .35, .7, 0, .5][(seed >>> 13) % 5] };
}
