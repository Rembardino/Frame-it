import { BARRIERS, BRIDGE_S, CYCLING_ROUTE, FARMS, HOUSES, LINE, LINE_S, RIVER_BANK, VILLAGE, WOODS, roadAt, roadDir } from './cyclingRoute';
import { inside } from './shapes';

// Indice dei campioni della strada (passo 2 m). Serve anche alla semina, solo al caricamento.
const cells = new Map<number, number[]>();
const cell = (x: number, z: number) => Math.floor(x / 32) * 4096 + Math.floor(z / 32);
LINE.forEach((p, i) => {
  const k = cell(p.x, p.z);
  if (!cells.has(k)) cells.set(k, []);
  cells.get(k)!.push(i);
});
export function distanceToRoad(x: number, z: number, radius = 30) {
  let d = radius * radius, s = -1;
  for (let a = x - radius; a < x + radius + 32; a += 32) for (let b = z - radius; b < z + radius + 32; b += 32) {
    const ids = cells.get(cell(a, b));
    if (ids) for (const i of ids) {
      const r = (x - LINE[i].x) ** 2 + (z - LINE[i].z) ** 2;
      if (r < d) { d = r; s = LINE_S[i]; }
    }
  }
  return { d: Math.sqrt(d), s };
}

export const coast = CYCLING_ROUTE.style === 'coastal', alpine = CYCLING_ROUTE.style === 'alpine';
export const landmark = coast ? [-370, -397] : alpine ? [-591, 164] : [319, -152];
export const shore = (x: number) => -369 + Math.sin(x / 48) * 9 + Math.cos(x / 81) * 8;
export function special(x: number, z: number) {
  return Math.hypot(x - landmark[0], z - landmark[1]) < (alpine ? 19 : coast ? 86 : 125)
    || (alpine && Math.hypot((x + 505) / 57, (z - 211) / 39) < 1.15);
}

// Rettangoli nel sistema locale del tratto. Comprendono le traiettorie di standardRoute
// e lo sfalsamento laterale e longitudinale dei compagni (Fauna.at).
interface Clearing { kind: string; s: number; side: number; x: number; z: number; dx: number; dz: number; w: number; h: number }
export const meadows: Clearing[] = [];
for (let s = 105, i = 0; s < BARRIERS[0] - 25; s += 42, i++) {
  if (s > VILLAGE[0] - 48 && s < VILLAGE[1] + 48 || Math.abs(s - BRIDGE_S) < 65) continue;
  const p = roadAt(s), dir = roadDir(s), { x: dx, z: dz } = dir;
  for (const kind of ['graze', 'peek']) for (const side of i % 2 || !i ? [-1, 1] : [1, -1]) {
    const deer = kind === 'peek', off = deer ? 15 : 46, w = deer ? 14 : 15, h = deer ? 12 : 11;
    const x = p.x + 5 * dx - side * off * dz, z = p.z + 5 * dz + side * off * dx;
    if (deer && i % (coast ? 4 : 6) !== 1 && i > 0 && !WOODS.some(b => inside(b, x - side * dz * 24, z + side * dx * 24)
      || inside(b, x + 36 * dx, z + 36 * dz) || inside(b, x - 36 * dx, z - 36 * dz))) continue;
    if (deer && distanceToRoad(x, z, 17).d < 14) continue;
    if (FARMS.some(([a, b]) => Math.hypot(a - x, b - z) < 42) || HOUSES.some(([a, b]) => Math.hypot(a - x, b - z) < 29)) continue;
    let clear = true;
    for (let a = -w; clear && a <= w; a += 2) for (let b = -h; clear && b <= h; b += 2) {
      const u = x + a * dx - b * dz, v = z + a * dz + b * dx;
      if (inside(RIVER_BANK, u, v) || coast && v < shore(u) + 8 || special(u, v)
        || WOODS.some(t => inside(t, u, v)) || (!deer && distanceToRoad(u, v, 9).d < 8)) clear = false;
    }
    if (!clear) continue;
    meadows.push({ kind, s, side, x, z, dx, dz, w, h });
    break;
  }
}
export const onGrass = (x: number, z: number, r = 0) => meadows.some(m =>
  Math.abs(x - m.x) < 24 + r && Math.abs(z - m.z) < 24 + r &&
  Math.abs((x - m.x) * m.dx + (z - m.z) * m.dz) < m.w + r &&
  Math.abs((z - m.z) * m.dx - (x - m.x) * m.dz) < m.h + r);
export function meadowAt(kind: string, pack: number) {
  let best: Clearing | undefined;
  for (const m of meadows) if (m.kind === kind && m.s > pack + 32 && m.s < pack + 168 &&
    (!best || Math.abs(m.s - pack - 90) < Math.abs(best.s - pack - 90))) best = m;
  return best;
}
