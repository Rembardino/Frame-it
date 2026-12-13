// Storyboard (a day of the calendar) + voice timings + recordings  ->  timeline.json: every cut on the beat, every sound in its place.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { SHOTS } from '../config/shots.mjs';
import { CONFIG, ROOT, json, rec } from './common.mjs';

const FPS = CONFIG.fps;
const round = (x) => Math.round(x * 1000) / 1000;
/** Sound of each transition. */
const SWISH = { whip: 'whoosh_fast', zoom: 'whoosh_low', flash: 'shutter', iris: 'iris', glitch: 'glitch', bars: 'whoosh_soft', cut: null };

/** "EVERY *SHOT* GETS [RATED]" -> lines of words: * = yellow, [] = navy on a yellow block. */
/** Markup of the titles: *yellow words*, [words on a yellow plate]. Both can hold several words. */
export function words(line) {
  const out = [];
  let hi = false, block = null;
  for (const raw of line.split(' ')) {
    const w = raw.replace(/[*[\]]/g, ''), stars = raw.split('*').length - 1;
    if (block) block.w += `\u00a0${w}`;
    else if (raw.startsWith('[')) out.push((block = { w, k: 'block' }));
    else out.push(hi || stars ? { w, k: 'hi' } : { w });
    if (raw.includes(']')) block = null;
    if (stars % 2) hi = !hi;
  }
  return out;
}

export function buildTimeline(day, voice) {
  const beat = 60 / day.music.bpm, scenes = [], sfx = [], vo = [], captions = [], hits = [], sections = [], game = [];
  const clipInfo = {};
  const clip = (id) => {
    if (!existsSync(`${rec(id)}.json`)) throw new Error(`recording missing: ${id}`);
    return (clipInfo[id] ??= json(`${rec(id)}.json`));
  };
  // Length of the scenes, in beats: a line must be over before the next line starts (voSpan = it may run over the next n-1 scenes).
  const delayOf = (s, i) => s.voDelay ?? (i === 0 ? 0.05 : 0.14);
  const length = day.scenes.map((s) => s.beats);
  day.scenes.forEach((s, i) => {
    const line = voice[`s${i}`];
    if (!line) return;
    const until = i + (s.voSpan ?? 1), room = length.slice(i, until).reduce((x, y) => x + y, 0);
    const extra = Math.ceil((delayOf(s, i) + line.duration + 0.16) / beat - 0.02) - room;
    if (extra > 0) length[until - 1] += extra;
  });
  let t = 0;
  day.scenes.forEach((s, i) => {
    const line = voice[`s${i}`], delay = delayOf(s, i), beats = length[i];
    const t0 = round(t), t1 = round(t + beats * beat);
    const at = (b) => round(t0 + b * beat); // beats of the scene -> seconds of the video
    const clips = (Array.isArray(s.clip) ? s.clip : s.clip ? [s.clip] : []).map((c, k) => {
      const [id, opt = {}] = Array.isArray(c) ? c : [c];
      const info = clip(id), rate = opt.rate ?? s.rate ?? 1, hit = opt.hit ?? s.hit;
      let start = opt.in ?? s.in ?? 0; // seconds
      if (hit !== undefined && info.hit >= 0) start = Math.max(0, info.hit / FPS - hit * beat * rate);
      const last = (info.frames - 2) / FPS;
      if (start + (t1 - t0) * rate > last) start = Math.max(0, last - (t1 - t0) * rate);
      if (opt.sound !== false && s.sound !== 0) game.push({ clip: id, start: round(start), rate, t0, t1, gain: (s.sound ?? 1) / (k ? 2 : 1) });
      return { id, start: round(start), rate, frames: info.frames, width: info.width, height: info.height };
    });
    // impact: shake, music and title land on the decisive instant that the recording really has (the planned beat is only a guess).
    if (s.impact && clips[0] && clip(clips[0].id).hit >= 0) {
      const real = (clip(clips[0].id).hit / FPS - clips[0].start) / (beat * clips[0].rate);
      if (real > 0.2 && real < beats - 0.5) s = { ...s, shake: [real], hitMusic: real, headBeat: s.head && real <= 4 ? real : s.headBeat };
      else s = { ...s, shake: [], hitMusic: 0, headBeat: 0 };
    }
    // Ratings on screen are the ones the game gave to that very shot: "real", or the id of another recording.
    const given = (x) => {
      const id = x === 'real' ? clips[0].id : x, main = clip(id).results.filter((r) => r.category === 'main').sort((a, b) => b.score - a.score)[0];
      if (!main) throw new Error(`no rating in the recording ${id}`);
      return main;
    };
    if (s.count) s = { ...s, count: { ...s.count, to: typeof s.count.to === 'string' ? given(s.count.to).score : s.count.to, from: typeof s.count.from === 'string' ? given(s.count.from).score : s.count.from } };
    if (typeof s.stars?.n === 'string') s = { ...s, stars: { ...s.stars, n: given(s.stars.n).stars } };
    if (s.stars && ![4, 5].includes(s.stars.n)) throw new Error(`${clips[0].id}: the game gave ${s.stars.n} stars, the 3D stars exist for 4 and 5 only. Choose another recording.`);
    const scene = { ...s, i, t0, t1, beat, clips, head: (s.head ?? []).map(words), headAt: at(s.headBeat ?? 0), ...(s.end ? { end: { ...s.end, ask: s.end.ask.map(words) } } : {}) };
    delete scene.vo;
    // Track of the subject, for focus boxes, callouts and zooms that follow it.
    if (s.focus || s.zoomTo || s.callout) scene.track = clip(clips[0].id).track.map((f) => f[s.trackBy ?? 'focus']);
    scenes.push(scene);

    if (line) {
      const start = round(t0 + delay);
      vo.push({ id: `s${i}`, t: start, dur: line.duration, en: s.vo[0], it: s.vo[1] });
      if (s.captions !== false) captions.push(...chunk(line.words, start, s.vo[0], s.capY));
    }
    if (!sections.some((x) => x.name === s.name)) sections.push({ t: t0, name: s.name });
    if (s.hitMusic !== undefined) hits.push(at(s.hitMusic));
    if (i > 0) { const name = SWISH[s.enter ?? 'cut']; if (name) sfx.push({ t: round(t0 - (name === 'iris' ? 0.3 : 0.1)), name, gain: name === 'iris' ? 0.8 : 0.6 }); }
    if (scene.head.length) sfx.push({ t: scene.headAt, name: s.headSound ?? 'impact_tight', gain: 0.45 });
    if (s.focus) sfx.push({ t: at(s.focus.at ?? 1), name: 'focus_lock', gain: 0.5 });
    if (s.lower) sfx.push({ t: at(s.lower.at ?? 0), name: 'whoosh_soft', gain: 0.4 });
    if (s.callout) sfx.push({ t: at(s.callout.at ?? 1), name: 'pop', gain: 0.5 });
    for (const l of s.list ?? []) sfx.push({ t: at(l.at), name: 'pop', gain: 0.45 });
    if (s.stars) for (let k = 0; k < (s.stars.n ?? 5); k++) sfx.push({ t: round(at(s.stars.at ?? 0) + (8 + 9 * k) / FPS), name: `star_${k + 1}`, gain: 0.5 });
    if (s.count) sfx.push({ t: at(s.count.at ?? 0), name: 'riser_1s', gain: 0.3 });
    for (const [b, name, gain = 0.6] of s.sfx ?? []) sfx.push({ t: at(b), name, gain });
    t = t1;
  });
  const duration = round(Math.round(t * FPS) / FPS);
  const shown = SHOTS[day.cover.clip]; // the game's own scoreboard and messages are cropped out of the cover; a fan's face comes down from behind the badge
  return {
    day: day.day, fps: FPS, width: CONFIG.width, height: CONFIG.height, duration, frames: Math.round(duration * FPS), bpm: day.music.bpm,
    title: day.title, scenes, captions, cover: { ...(shown.hud !== false && shown.view !== 'wide' ? { scale: 1.36, center: [0.5, 0.62] } : {}), ...(shown.rig?.facing && !/ufo|cane/.test(day.cover.clip) ? { scale: 1.5, center: [0.5, 0.334] } : {}), ...day.cover, lines: day.cover.lines.map(words), frame: Math.round((day.cover.at ?? 1) * FPS) }, next: day.next,
    audio: { vo, sfx: sfx.filter((x) => x.t >= 0 && x.t < duration), game, duration, music: { ...day.music, duration, sections, hits: hits.length ? hits : sections.filter((x) => ['reveal', 'wow'].includes(x.name)).map((x) => x.t) } },
    clips: [...new Set([...scenes.flatMap((s) => s.clips.map((c) => c.id)), day.cover.clip])],
  };
}

/** Captions: at most three words (or 16 letters) at a time, never across a sentence. */
function chunk(list, start, text, y) {
  const out = [];
  let cur = null;
  for (const w of list) {
    const item = { w: w.w.replace(/[*[\]]/g, ''), t0: round(start + w.t0), t1: round(start + w.t1) };
    if (!cur || cur.words.length >= 3 || cur.words.map((x) => x.w).join(' ').length + item.w.length > 16) { cur = { words: [], y }; out.push(cur); }
    cur.words.push(item);
    if (/[.!?,:…]$/.test(w.w)) cur = null;
  }
  out.forEach((c, i) => { c.t0 = c.words[0].t0; c.t1 = round(Math.min(out[i + 1]?.words[0].t0 ?? Infinity, c.words.at(-1).t1 + 0.25)); });
  return out;
}

/** Subtitle files: whole sentences split in readable lines. */
export function srt(audio, lang) {
  const stamp = (s) => { const ms = Math.round(s * 1000); return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
  const rows = [];
  for (const v of audio.vo) {
    const parts = v[lang].match(/[^.!?…]+[.!?…]*/g).map((x) => x.trim()).filter(Boolean), total = parts.join('').length;
    let at = v.t;
    let short = ''; // "So." alone would flash by: it goes on screen with the next sentence
    parts.forEach((p, i) => {
      const line = short ? `${short} ${p}` : p, d = v.dur * (short.length + p.length) / total;
      if (d < 0.7 && i < parts.length - 1) { short = line; return; }
      rows.push([at, at + d, line]); at += d; short = '';
    });
  }
  return rows.map(([a, b, text], i) => `${i + 1}\n${stamp(a)} --> ${stamp(Math.max(b - 0.02, a + 0.3))}\n${text}\n`).join('\n');
}

export const threeD = () => json(join(ROOT, 'motion-graphics/3d/manifest.json'));
