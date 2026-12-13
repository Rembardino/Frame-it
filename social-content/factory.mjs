#!/usr/bin/env node
// The content factory, one command at a time:  node factory.mjs help
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { BLENDER, ROOT, dayDir, json, log } from './automation/common.mjs';

const [command = 'help', ...rest] = process.argv.slice(2);
const opt = (name, fallback) => { const i = rest.indexOf(`--${name}`); return i < 0 ? fallback : rest[i + 1]?.startsWith('--') || rest[i + 1] === undefined ? true : rest[i + 1]; };
const number = (name, fallback) => { const v = Number(opt(name, fallback)); if (!Number.isInteger(v) || v < 1) throw new Error(`--${name} needs a whole number`); return v; };
const done = (n) => existsSync(join(dayDir(n), 'video.mp4')) && existsSync(join(dayDir(n), 'quality-report.json')) && json(join(dayDir(n), 'quality-report.json')).passed;
const calendar = () => import('./automation/calendar.mjs');
const producer = () => import('./automation/produce.mjs');
const features = () => import('./automation/features.mjs');

/** The day of the calendar that shows a feature (number, or words of its name, title or shots). */
async function storyFor() {
  const { day, days, clipIds } = await calendar();
  if (opt('day')) return day(number('day'));
  const text = opt('feature');
  if (typeof text !== 'string') throw new Error('say which one: --day 1 or --feature "name"');
  const words = text.toLowerCase().split(/\s+/);
  const found = (await days()).map((d) => [words.filter((w) => `${d.feature} ${d.title} ${clipIds(d).join(' ')}`.toLowerCase().includes(w)).length, d]).sort((a, b) => b[0] - a[0])[0];
  if (found?.[0] === words.length) return found[1];
  const queued = (await features()).queued(text);
  if (queued) return queued;
  throw new Error(`no day shows "${text}". Add it to editorial-calendar/ or run detect-new-features.`);
}

async function batch(list) {
  const { produce } = await producer(), failed = [];
  for (const d of list) {
    try { if (!(await produce(d, { record: opt('record', false) })).passed) failed.push(d.day); } catch (e) { log(`day ${d.day}: ${e.message}`); failed.push(d.day); }
  }
  log(`batch: ${list.length - failed.length} of ${list.length} passed the quality control${failed.length ? `, to look at: ${failed.join(', ')}` : ''}`);
  if (failed.length) process.exitCode = 1;
}

const COMMANDS = {
  'generate-video': ['--day 1 | --feature "golf drone" [--record] [--variant b]', 'One complete video with captions, cover, subtitles and quality control.',
    async () => { const r = await (await producer()).produce(await storyFor(), { record: opt('record', false), variant: opt('variant') }); if (!r.passed) process.exitCode = 1; }],
  'regenerate-video': ['--day 1 [--record]', 'Same, again. --record also films the gameplay again.', () => COMMANDS['generate-video'][2]()],
  'generate-batch': ['--days 7 [--from 1]', 'Several days in a row; days already finished are skipped (--force does them again).',
    async () => { const { days } = await calendar(), from = number('from', 1), n = number('days', 7); await batch((await days()).filter((d) => d.day >= from && d.day < from + n && (opt('force') || !done(d.day)))); }],
  'generate-daily-content': ['', 'The next day of the calendar without a finished video. Good for a scheduled task.',
    async () => { await (await features()).detect(); const { days } = await calendar(), next = (await days()).find((d) => !done(d.day)); if (next) await batch([next]); else log('every day of the calendar has its video'); }],
  'preview-video': ['--day 1', 'Still pictures of the whole video in a minute, to judge a storyboard before the real render.',
    async () => { await (await producer()).preview(await storyFor(), { at: typeof opt('frames') === 'string' ? opt('frames').split(',').map(Number) : undefined }); }],
  'detect-new-features': ['[--since <commit>]', 'Compares the filmed version of the game with the newest code and queues a storyboard for every new feature.', async () => (await features()).detect(opt('since'))],
  'analyze-game': ['', 'Counts what the released game contains and compares it with the inventory of features.', async () => (await features()).analyze()],
  ideas: ['', 'Features with the highest scores that the calendar uses the least.', async () => (await features()).ideas()],
  calendar: ['', 'Checks every day and writes calendar.md and calendar.csv.', async () => { if ((await (await calendar()).writeCalendar()).bad) process.exitCode = 1; }],
  storyboard: ['--day 1', 'Prints the storyboard of a day.', async () => console.log((await calendar()).storyboard(await storyFor()))],
  record: ['--shot calcio-gol | --day 1 [--still]', 'Films gameplay. --still makes a strip of six pictures instead.',
    async () => {
      if (opt('day')) { await (await producer()).film((await calendar()).clipIds(await storyFor()), { force: true }); return; }
      const { record, shots, studio } = await import('./automation/record.mjs'), all = await shots(), st = await studio();
      try { for (const id of opt('shot').split(',')) { const r = await record(st, { id, ...all[id] }, { still: opt('still', false) }); if (r.file) log(r.file); } } finally { await st.close(); }
    }],
  blender: ['--element logo', 'Renders a 3D element again (phone, phone_gloss, logo, stars, stars_4, iris, drone, tvcam, balls).',
    () => new Promise((ok, no) => spawn(BLENDER, ['--background', '--factory-startup', '--python', join(ROOT, 'blender/render.py'), '--', opt('element')], { stdio: 'inherit' }).on('close', (c) => (c ? no(new Error(`Blender: ${c}`)) : ok())))],
  texts: ['--day 1', 'Only cover, captions, hashtags, storyboard, subtitles and metadata, without touching the video.', async () => { await (await producer()).produce(await storyFor(), { only: 'texts' }); }],
  quality: ['--day 1', 'Quality control of a finished video.', async () => { if (!(await (await producer()).check(number('day'))).passed) process.exitCode = 1; }],
  analytics: ['--import numbers.csv | --report', 'Imports the numbers of the three apps and writes the report. Missing numbers stay empty.', async () => (await import('./automation/analytics.mjs')).main({ file: opt('import') })],
  status: ['', 'What is finished and what is missing.',
    async () => { const all = await (await calendar()).days(); const ok = all.filter((d) => done(d.day)).map((d) => d.day); log(`${all.length} days written, ${ok.length} videos finished: ${ok.join(', ') || 'none'}`); }],
  help: ['', 'This list.', () => { for (const [k, [args, text]] of Object.entries(COMMANDS)) console.log(`  ${`${k} ${args}`.padEnd(72)} ${text}`); }],
};

try {
  if (!COMMANDS[command]) throw new Error(`unknown command "${command}". Try: node factory.mjs help`);
  await COMMANDS[command][2]();
} catch (e) { log(`error: ${e.message}`); process.exitCode = 1; }
