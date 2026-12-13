// Quick checks of the logic that could break without anybody noticing:  npm test
import assert from 'node:assert/strict';
import { compare, parse } from './analytics.mjs';
import { clipIds, days, problems } from './calendar.mjs';
import { srt, words } from './timeline.mjs';
import { SHOTS } from '../config/shots.mjs';

// Calendar: every day valid, no day twice, consecutive days never with the same music and opening shot.
const all = await days();
for (const d of all) assert.deepEqual(problems(d), [], `day ${d.day}`);
assert.equal(new Set(all.map((d) => d.day)).size, all.length);
all.slice(1).forEach((d, i) => assert.ok(clipIds(d)[0] !== clipIds(all[i])[0] || d.music.style !== all[i].music.style, `days ${all[i].day} and ${d.day} start the same way`));
assert.ok(problems({ ...all[0], scenes: [...all[0].scenes.slice(0, -1)] }).length, 'a video without a call to action must be refused');
assert.ok(problems({ ...all[0], title: 'New: sailing' }).length, 'a hidden sport must be refused');

// Shots: hidden sport never filmed.
for (const [id, s] of Object.entries(SHOTS)) assert.ok(s.sport !== 'vela' && s.seconds > 0, id);

// Numbers: both kinds of spreadsheet, missing stays missing, no winner without enough views.
const rows = parse('day;platform;views;completion_pct\n1;TikTok;1.234;45,5\n2;youtube;;');
assert.deepEqual([rows[0].views, rows[0].completion_pct, rows[0].platform, rows[1].views, rows[1].variant], [1234, 45.5, 'tiktok', null, 'a']);
assert.throws(() => parse('day,platform,views\n1,tiktok,many'));
assert.equal(compare({ views: 5000, retention_3s_pct: 50 }, { views: 5000, retention_3s_pct: 60 }).verdict, 'B is better');
assert.equal(compare({ views: 40, retention_3s_pct: 50 }, { views: 40, retention_3s_pct: 90 }).verdict, 'not enough difference yet');
assert.equal(compare({ views: 5000, retention_3s_pct: null }, { views: 5000, retention_3s_pct: 60 }).verdict, 'no data');

// Titles: a highlight covers all its words, not only the first and the last.
const marks = (l) => words(l).map((x) => `${x.k ?? '-'}:${x.w}`).join('|');
assert.equal(marks('[GO VIRAL]'), 'block:GO\u00a0VIRAL');
assert.equal(marks('*OR ROW 90?* NO'), 'hi:OR|hi:ROW|hi:90?|-:NO');
assert.equal(marks('[FILM] *IT*. NOW'), 'block:FILM|hi:IT.|-:NOW');

// Subtitles: every word of the script, in order.
const text = srt({ vo: [{ t: 1, dur: 2, en: 'One. Two three!' }] }, 'en');
assert.equal(text.split('\n').filter((l) => l && !/^\d+$|-->/.test(l)).join(' '), 'One. Two three!');
const quick = srt({ vo: [{ t: 0, dur: 2, en: 'So. Keep filming, or call security?' }] }, 'en');
assert.equal(quick.match(/-->/g).length, 1, 'a one-word sentence must not flash by');
console.log(`ok: ${all.length} days, ${Object.keys(SHOTS).length} shots`);
