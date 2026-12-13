// The editorial calendar: loads the days, checks them, writes the readable versions (calendar.md, calendar.csv, storyboard.md).
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONFIG, ROOT, log } from './common.mjs';
import { expand } from '../templates/formats.mjs';
import { SHOTS } from '../config/shots.mjs';

const DIR = join(ROOT, 'editorial-calendar');
const NAMES = ['hook', 'reveal', 'demo', 'wow', 'cta'];
const FORBIDDEN = /\b(sailing|vela|regatta)\b/i; // in the code but hidden in the released game

export async function days() {
  const all = [];
  for (const f of readdirSync(DIR).filter((x) => /^days-.*\.mjs$/.test(x)).sort()) all.push(...(await import(pathToFileURL(join(DIR, f)))).default);
  return all.map(expand).sort((a, b) => a.day - b.day);
}

export async function day(n) {
  const d = (await days()).find((x) => x.day === Number(n));
  if (!d) throw new Error(`day ${n} is not in the calendar`);
  return d;
}

export const clipIds = (d) => [...new Set([...d.scenes.flatMap((s) => (Array.isArray(s.clip) ? s.clip.map((c) => (Array.isArray(c) ? c[0] : c)) : s.clip ? [s.clip] : [])), ...(d.cover?.clip ? [d.cover.clip] : [])])];

/** Mistakes that would make a bad video or a wrong promise. */
export function problems(d) {
  const out = [], need = (ok, text) => { if (!ok) out.push(text); };
  for (const k of ['day', 'feature', 'format', 'title', 'goal', 'music', 'scenes', 'cover', 'caption', 'hashtags', 'cta']) need(d[k], `missing ${k}`);
  if (!d.scenes) return out;
  need(d.scenes[0].name === 'hook', 'first scene is not the hook');
  need(d.scenes.at(-1).end?.ask, 'last scene has no question or call to action');
  for (const s of d.scenes) {
    need(NAMES.includes(s.name), `unknown scene name ${s.name}`);
    need(s.beats > 0 && Number.isInteger(s.beats), `${s.name}: beats must be a whole number`);
    if (s.vo) need(s.vo.length === 2 && s.vo.every((x) => x?.trim()), `${s.name}: voice needs English and Italian`);
    for (const l of s.head ?? []) need(l.replace(/[*[\]]/g, '').length <= 19, `${s.name}: text too long "${l}"`);
  }
  for (const id of clipIds(d)) need(SHOTS[id], `unknown shot ${id}`);
  for (const s of d.scenes) for (const c of [s.clip].flat(2).filter((x) => typeof x === 'string' && SHOTS[x])) if (s.layout !== 'end') need((SHOTS[c].view === 'wide') === (s.layout === 'phone'), `${s.name}: ${c} is ${SHOTS[c].view ?? 'tall'}, the 3D phone needs wide recordings and nothing else does`);
  need(d.scenes.reduce((n, s) => n + ({ phone: 2, split: 2, trio: 3 }[s.layout] ?? 1), 0) <= 14, 'too many pictures for one video (14)');
  need((d.cover?.at ?? 0) < (SHOTS[d.cover?.clip]?.seconds ?? 0), 'cover picture after the end of its recording');
  const seconds = d.scenes.reduce((t, s) => t + s.beats, 0) * 60 / d.music.bpm;
  need(seconds >= 12 && seconds <= 32, `planned length ${seconds.toFixed(1)} s`);
  for (const k of ['tiktok', 'instagram', 'youtube']) need(d.caption?.[k]?.length === 2, `caption ${k} needs English and Italian`);
  need((d.caption?.youtube?.[0] ?? '').length <= 100, 'YouTube title over 100 characters');
  need(d.hashtags?.length >= 4 && d.hashtags.length <= 10, 'hashtags: 4 to 10');
  need(!FORBIDDEN.test(JSON.stringify(d)), 'mentions a sport that the released game does not show');
  if (d.upcoming) need(/coming|soon|future|in the works/i.test(JSON.stringify(d.scenes)), 'upcoming feature not declared as such');
  return out;
}

const plain = (l) => l.replace(/[*[\]]/g, '');
/** What is written on the screen during a scene. */
export const onScreen = (s) => [
  ...(s.head ?? []).map(plain), ...(s.lower ? [s.lower.small, s.lower.text] : []), ...(s.tags ?? []).map((t) => [t.text, t.small].filter(Boolean).join(' – ')),
  ...(s.list ?? []).map((l) => l.text), ...(s.focus?.text ? [s.focus.text] : []), ...(s.callout ? [s.callout.text] : []), ...(s.stars ? ['the stars the game gave'] : []), ...(s.count ? ['the score the game gave'] : []), ...(s.end ? [...s.end.ask.map(plain), s.end.next].filter(Boolean) : []),
].join(' / ');

const clipsOf = (s) => (Array.isArray(s.clip) ? s.clip.map((c) => (Array.isArray(c) ? c[0] : c)) : [s.clip]).filter(Boolean).join(' + ') || 'graphics';
const animation = (s) => [{ phone: '3D phone', split: 'split screen', trio: 'three pictures', end: 'end card' }[s.layout], s.seq && `3D ${s.seq.name}`, s.enter && s.enter !== 'cut' && `${s.enter} transition`, s.stars && 'star rating', s.count && 'counter', s.focus && 'focus box', s.list && 'animated list', s.zoom && 'push-in', s.zoomTo && 'zoom on the subject', s.shake && 'impact shake', s.bw && 'black and white'].filter(Boolean).join(', ') || 'clean cut';

/** The readable storyboard. With a timeline the times are the real ones, otherwise the planned ones. */
export function storyboard(d, timeline) {
  const beat = 60 / d.music.bpm;
  let t = 0;
  const rows = d.scenes.map((s, i) => {
    const a = timeline?.scenes[i].t0 ?? t, b = timeline?.scenes[i].t1 ?? t + s.beats * beat;
    t = b;
    const cell = (x) => String(x ?? '').replaceAll('|', '/').replaceAll('\n', ' ');
    return `| ${i + 1} | ${a.toFixed(1)}–${b.toFixed(1)} s | ${s.name} | ${cell(clipsOf(s))} | ${cell(animation(s))} | ${cell(onScreen(s))} | ${cell(s.vo?.[0])} | ${cell(s.vo?.[1])} |`;
  });
  return `# Day ${d.day} – ${d.title}

- **Feature:** ${d.feature}
- **Format:** ${d.format}
- **Goal:** ${d.goal}
- **Hook:** ${d.scenes[0].vo?.[0] ?? onScreen(d.scenes[0])}
- **Call to action:** ${d.cta}
- **Music:** ${d.music.style}, ${d.music.bpm} bpm, ${d.music.key} (synthesised by the factory, no third-party rights)
- **Gameplay needed:** ${clipIds(d).join(', ')}
- **Cover:** ${d.cover.lines.map(plain).join(' ')} (picture from ${d.cover.clip})
${timeline ? `- **Length:** ${timeline.duration.toFixed(1)} s\n` : ''}
| # | Time | Scene | Gameplay | Animation | On screen | Voice (EN) | Voce (IT) |
|---|---|---|---|---|---|---|---|
${rows.join('\n')}
`;
}

/** calendar.md (one complete card per day), calendar.csv (one line per day, for a spreadsheet or a scheduler). */
export async function writeCalendar() {
  const all = await days();
  let bad = 0;
  for (const d of all) { const p = problems(d); if (p.length) { bad++; log(`day ${d.day}: ${p.join('; ')}`); } }
  const missing = Array.from({ length: CONFIG.campaign.days }, (_, i) => i + 1).filter((n) => !all.some((d) => d.day === n));
  const twice = all.filter((d, i) => all.findIndex((x) => x.day === d.day) !== i).map((d) => d.day);
  if (missing.length) log(`days not written yet: ${missing.join(', ')}`);
  if (twice.length) log(`days written twice: ${twice.join(', ')}`);
  const card = (d) => `${storyboard(d).replace(/^# /, '## ')}
**TikTok** – ${d.caption.tiktok[0]}<br>*IT* – ${d.caption.tiktok[1]}

**Instagram** – ${d.caption.instagram[0].replaceAll('\n\n', '<br>')}<br>*IT* – ${d.caption.instagram[1].replaceAll('\n\n', '<br>')}

**YouTube Shorts** – ${d.caption.youtube[0]}<br>*IT* – ${d.caption.youtube[1]}

**Hashtags** – ${d.hashtags.join(' ')}
`;
  const index = all.map((d) => `| ${d.day} | ${d.title} | ${d.feature} | ${d.format} | ${d.goal} |`).join('\n');
  writeFileSync(join(DIR, 'calendar.md'), `# ONE DAY. ONE GAME FEATURE.\n\n${all.length}-day editorial calendar. Generated by \`npm run calendar\`: edit the \`days-*.mjs\` files, not this page.\n\n| Day | Title | Feature | Format | Goal |\n|---|---|---|---|---|\n${index}\n\n${all.map(card).join('\n---\n\n')}`);
  const q = (x) => `"${String(x ?? '').replaceAll('"', '""').replaceAll('\n', ' ')}"`;
  const head = ['day', 'feature', 'format', 'title', 'goal', 'hook', 'voice_over', 'on_screen', 'gameplay', 'music', 'cta', 'tiktok', 'instagram', 'youtube', 'hashtags', 'cover'];
  writeFileSync(join(DIR, 'calendar.csv'), `﻿${head.join(',')}\n${all.map((d) => [d.day, d.feature, d.format, d.title, d.goal, d.scenes[0].vo?.[0], d.scenes.map((s) => s.vo?.[0]).filter(Boolean).join(' '), d.scenes.map(onScreen).filter(Boolean).join(' // '), clipIds(d).join(' '), `${d.music.style} ${d.music.bpm}`, d.cta, d.caption.tiktok[0], d.caption.instagram[0], d.caption.youtube[0], d.hashtags.join(' '), d.cover.lines.map(plain).join(' ')].map(q).join(',')).join('\n')}\n`);
  log(`calendar: ${all.length} days, ${bad} with problems, ${missing.length} missing`);
  return { all, bad, missing, twice };
}
