// What is in the game, and what is new: reads the game's own tables (events, secret moments, shop, sports) at any version.
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG, REPO, ROOT, RUNTIME, dep, gameDir, json, log, ownThree, save } from './common.mjs';
import { clipIds, days } from './calendar.mjs';
import { FEATURES } from '../config/features.mjs';
import { SHOTS } from '../config/shots.mjs';

const QUEUE = join(ROOT, 'editorial-calendar/queue.json');
const TABLES = [['calcio', '/src/events/library.ts'], ['basket', '/src/events/basket.ts'], ['golf', '/src/events/golf.ts'], ['ciclismo', '/src/events/cycling.ts'], [null, '/src/events/racketAndRing.ts'], [null, '/src/events/sailing.ts']];
const RING = { t: 'tennis', x: 'boxe', v: 'pallavolo', r: 'vela' }; // first letter of the event ids

/** id -> { kind, sport, label (English) } for a version of the game ("worktree" = the files on disk). */
export async function contents(ref) {
  const { createServer } = await dep('vite');
  const server = await createServer({
    root: gameDir(ref), configFile: false, logLevel: 'error', cacheDir: join(RUNTIME, 'vite-ssr'), appType: 'custom', optimizeDeps: { noDiscovery: true },
    ...ownThree(gameDir(ref)), server: { middlewareMode: true, hmr: false, watch: null },
  });
  const load = async (f) => { try { return await server.ssrLoadModule(f); } catch (e) { log(`cannot read ${f} at ${ref}: ${e.message.split('\n')[0]}`); return {}; } };
  try {
    const out = new Map(), { t = (x) => x, LANGUAGES = [] } = await load('/src/i18n/index.ts'), { HIDDEN_SPORTS = [], SPORT_LIST = [] } = await load('/src/config.ts');
    const add = (id, kind, label, sport) => { if (!HIDDEN_SPORTS.includes(sport)) out.set(id, { kind, sport, label: t(label ?? id) }); };
    for (const s of SPORT_LIST) add(`sport-${s.id}`, 'sport', s.name, s.id);
    for (const l of LANGUAGES) add(`language-${l.id}`, 'language', l.name ?? l.label ?? l.id);
    for (const [sport, file] of TABLES) for (const table of Object.values(await load(file))) for (const e of [table].flat()) if (e?.id && e.label) add(e.id, e.category === 'rare' ? 'rare event' : 'event', e.label, sport ?? RING[e.id[0]]);
    for (const e of (await load('/src/events/secrets.ts')).PLANS ?? []) add(e.id, 'secret moment', e.label);
    for (const e of (await load('/src/career/career.ts')).SHOP ?? []) add(e.id, 'shop', e.name, e.sport);
    return out;
  } finally { await server.close(); }
}

const total = (x) => x.rate.reduce((a, b) => a + b, 0);

/** Checks the inventory against the game and writes editorial-calendar/features.md. */
export async function analyze() {
  const game = await contents(CONFIG.gameRef), count = {};
  for (const x of game.values()) count[x.kind] = (count[x.kind] ?? 0) + 1;
  const wrong = FEATURES.flatMap((x) => [...x.ids.filter((id) => !game.has(id)).map((id) => `${x.name}: ${id} is not in the game`), ...x.shots.filter((id) => !SHOTS[id]).map((id) => `${x.name}: no shot ${id}`)]);
  const used = new Set(FEATURES.flatMap((x) => x.ids)), spare = [...game].filter(([id, x]) => !used.has(id) && !['sport', 'language'].includes(x.kind));
  const rows = [...FEATURES].sort((a, b) => total(b) - total(a)).map((x) => `| ${x.name} | ${x.what} | ${x.rate.join(' | ')} | **${total(x)}** | ${x.shots.join(', ')} |`);
  writeFileSync(join(ROOT, 'editorial-calendar/features.md'), `# What the game contains

Version ${CONFIG.gameVersion} (commit ${CONFIG.gameRef}), read from the code: ${Object.entries(count).map(([k, n]) => `${n} ${k}${n > 1 ? 's' : ''}`).join(', ')}.
Scores from 1 to 5 are an editorial judgement, not a measurement.

| Feature | What it does | Originality | Visual | Interest | Engagement | Easy to show | Player value | Promo | Total | Recordings |
|---|---|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}

## Other things in the game's tables, still without a feature of their own

${spare.map(([id, x]) => `- ${x.label} (${x.kind}${x.sport ? `, ${x.sport}` : ''}, \`${id}\`)`).join('\n')}
`);
  log(`game ${CONFIG.gameVersion}: ${JSON.stringify(count)}; inventory: ${FEATURES.length} features, ${wrong.length} mistakes`);
  wrong.forEach((x) => log(`  ${x}`));
  if (wrong.length) process.exitCode = 1;
  return { game, wrong };
}

/** Features with the highest scores that the calendar shows the least. */
export async function ideas() {
  const all = await days();
  for (const x of FEATURES.map((f) => ({ f, days: all.filter((d) => clipIds(d).some((c) => f.shots.includes(c))).map((d) => d.day) })).sort((a, b) => total(b.f) / (1 + b.days.length) - total(a.f) / (1 + a.days.length)).slice(0, 12)) console.log(`${String(total(x.f)).padStart(3)}/35  ${x.f.name.padEnd(28)} in ${x.days.length} videos  ${x.f.what}`);
}

const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/** New things in the newest code: each one gets a shot, a storyboard and a place in the queue. Not filmed until it is in the released version. */
export async function detect(since = CONFIG.gameRef, until = 'worktree') {
  const [before, now] = [await contents(since), await contents(until)];
  const queue = existsSync(QUEUE) ? json(QUEUE) : { checked: null, items: [] };
  const found = [...now].filter(([id]) => !before.has(id)), released = await contents(CONFIG.gameRef);
  for (const [id, x] of found) if (!queue.items.some((i) => i.id === id)) queue.items.push({ id, ...x, foundIn: until, storyboard: concept(id, x) });
  for (const i of queue.items) i.released = released.has(i.id);
  queue.checked = { since, until, at: new Date().toISOString(), newest: git('rev-parse', '--short', 'HEAD'), commits: git('log', '--format=%h %s', `${since}..HEAD`).split('\n').filter(Boolean), changedFiles: git('diff', '--name-only', since, '--', 'src').split('\n').filter(Boolean).length };
  save(QUEUE, queue);
  log(`new features since ${since}: ${found.map(([id, x]) => `${x.label} (${id})`).join(', ') || 'none'}; ${queue.checked.commits.length} commits and ${queue.checked.changedFiles} changed files in src`);
  return found;
}

export function queued(text) {
  if (!existsSync(QUEUE)) return null;
  const item = json(QUEUE).items.find((i) => `${i.id} ${i.label}`.toLowerCase().includes(text.toLowerCase()));
  if (item && !item.released) throw new Error(`"${item.label}" is in the code but not in the released version ${CONFIG.gameVersion}. After the release set gameRef and gameVersion in config/factory.json.`);
  if (item && !SHOTS[`new-${item.id}`]) throw new Error(`"${item.label}": first add the shot 'new-${item.id}' to config/shots.mjs (proposal in editorial-calendar/queue.json), then film it with: npm run record -- --shot new-${item.id} --still`);
  return item?.storyboard ?? null;
}

/** First draft for a new feature: good enough to film, meant to be rewritten by a person or by an agent (agents/copywriter.md). */
function concept(id, x) {
  const shot = `new-${id}`, name = x.label.toUpperCase().slice(0, 19);
  const end = { name: 'cta', enter: 'iris', layout: 'end', clip: shot, in: 3, beats: 8, sound: 0, captions: false, end: { ask: ['HAVE YOU', '*SEEN IT?*'] }, vo: ['Update the game, and tell us when you catch it.', 'Aggiorna il gioco, e dicci quando lo riprendi.'] };
  return {
    day: null, feature: x.label, format: 'Feature Spotlight', title: `New in Frame It: ${x.label}`, goal: 'Announce a new feature', music: { style: 'house', bpm: 124, key: 'Am', seed: id.length * 7 },
    shot: { [shot]: { sport: x.sport ?? 'calcio', seed: 1, ...(x.kind === 'secret moment' ? { secret: id } : { events: [id] }), before: 3, seconds: 8 } },
    scenes: [
      { name: 'hook', clip: shot, hit: 4, beats: 6, head: ['THIS IS', '*NEW*'], headY: 900, captions: false, vo: ['Something new is in the game.', 'Nel gioco c’è una novità.'] },
      { name: 'reveal', enter: 'flash', clip: shot, in: 0, beats: 8, lower: { small: 'NEW IN FRAME IT', text: name, at: 1, y: 1040 }, vo: [`${x.label}. Now you can film it.`, `${x.label}. Ora puoi riprenderlo.`] },
      { name: 'demo', enter: 'whip', clip: shot, in: 1.5, beats: 10, focus: { at: 2, text: name, size: 300 }, vo: ['Keep it in frame, get close, and hold until the decisive moment.', 'Tienilo nell’inquadratura, stringi, e resisti fino all’istante decisivo.'] }, end,
    ],
    cover: { clip: shot, at: 3, lines: ['NEW', `*${name}*`], y: 1040 }, cta: 'Update the game',
    caption: { tiktok: [`New in Frame It: ${x.label} 🎥`, `Novità in Frame It: ${x.label} 🎥`], instagram: [`New in Frame It: ${x.label}. 🎥`, `Novità in Frame It: ${x.label}. 🎥`], youtube: [`New: ${x.label} 🎥 | Frame It`, `Novità: ${x.label} 🎥 | Frame It`] },
    hashtags: ['#frameit', '#indiegame', '#mobilegame', '#gameupdate', '#gamedev'],
  };
}
