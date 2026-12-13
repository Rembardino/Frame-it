/**
 * The video templates. A day of the calendar gives words and recordings; the template decides rhythm, layouts, transitions and graphics.
 * A day that already has `scenes` is written by hand and passes through untouched.
 *
 * Compact day: { day, template, feature, format, title, goal, cta, music: { style, bpm, key }, clips: {...}, text: {...}, say: {...}, next, cover, caption, hashtags }
 *   clips.<part>  'shot-id' or ['shot-id', { in: seconds | hit: beat, rate, focus: 'WORD' }]     text.<part>  lines for the screen (*yellow*, [block])
 *   say.<part>    [English, Italian]                                                             parts: see the list of every template below
 */
import { SHOTS } from '../config/shots.mjs';

export function expand(d) {
  if (d.scenes) return { ...d, music: { seed: d.day * 11, ...d.music } };
  const build = TEMPLATES[d.template];
  if (!build) throw new Error(`day ${d.day}: unknown template "${d.template}"`);
  const bpm = d.music.bpm, B = (seconds) => Math.max(2, Math.round(seconds * bpm / 60));

  /** One scene. part = key of clips/text/say; seconds = wanted length (the voice can make it longer). */
  const scene = (name, part, seconds, extra = {}) => {
    const given = extra.clip ?? d.clips[part] ?? d.clips.hook, [id, o = {}] = Array.isArray(given) ? given : [given];
    const shot = SHOTS[id];
    if (!shot) throw new Error(`day ${d.day}, ${part}: unknown shot ${id}`);
    const wide = shot.view === 'wide', hud = !wide && shot.hud !== false, beats = B(seconds), { clip, hitAt = 0.6, big, ...more } = extra;
    const s = { name, clip: id, beats, ...(o.rate ? { rate: o.rate } : {}) };
    if (o.in !== undefined) s.in = o.in; else s.hit = o.hit ?? Math.round(beats * hitAt);
    if (wide) s.layout = 'phone';
    if (d.say[part]) s.vo = d.say[part];
    const lines = d.text[part];
    if (lines && big !== false) {
      const spoken = more.captions !== false;
      s.head = lines;
      // Never over the face of a fan filmed from close up, never where the spoken words are.
      [s.headY, s.headSize] = shot.ui ? [1110, 150] : wide ? [300, 150] : hud ? (spoken ? [490, 132] : [880, 180]) : shot.rig?.facing && shot.secret !== 's-ufo' ? [1080, 150] : [218, 140];
      if (s.headY > 1000) s.capY = 1420;
      if (shot.ui) s.shade = 'panel';
    }
    if (o.focus) s.focus = { at: Math.min(2, beats - 2), until: Math.min(2, beats - 2) + B(2.4), text: o.focus, size: 260, ...(o.trackBy ? { tall: 1 } : {}) };
    if (o.trackBy) s.trackBy = o.trackBy;
    if (o.center) s.center = o.center;
    // With the game's interface in the picture its result card sits low on the left: captions and plates move above it.
    const out = { ...s, ...more };
    if (!hud) return out;
    return { ...out, capY: 1110, ...(out.lower ? { lower: { ...out.lower, y: 890 } } : {}), ...(out.tags ? { tags: out.tags.map((g) => ({ ...g, y: 890 })) } : {}) };
  };
  const hook = (seconds = 2.4, extra) => scene('hook', 'hook', seconds, { captions: false, zoom: [1.02, 1.14], ...extra });
  const plate = (y = 1040) => ({ lower: { small: `DAY ${d.day} · ${(d.format ?? '').toUpperCase()}`, text: d.text.name, at: 1, y } });
  const end = () => {
    const given = d.clips.end ?? d.clips.wow ?? d.clips.hook, [id, o = {}] = Array.isArray(given) ? given : [given];
    return { name: 'cta', enter: 'iris', layout: 'end', clip: id, in: o.in ?? 0.5, beats: B(3.6), sound: 0, captions: false, vo: d.say.end, end: { ask: d.text.ask, next: d.next } };
  };
  /** The big moment: heavy zoom, shake and music hit on the decisive instant. */
  const wow = (seconds = 3.6, extra = {}) => { const s = scene('wow', 'wow', seconds, { enter: 'zoom', hitAt: 0.4, ...extra }), hit = s.hit ?? 2; return { impact: true, shake: [hit], hitMusic: hit, headBeat: s.head ? Math.min(hit, 3) : 0, headSound: 'impact_big', ...s }; };
  const optional = (part, make) => (d.clips[part] ? [make()] : []);

  const { caption, ...rest } = d;
  return { ...rest, caption, music: { seed: d.day * 11, ...d.music }, scenes: build({ d, B, scene, hook, plate, end, wow, optional }).flat() };
}

/** Stars and score that the game gave to this very recording; on the 3D phone they go above and below it. */
const rated = (s, beat = 2) => {
  const phone = s.layout === 'phone';
  return { ...s, head: undefined, stars: { at: beat, n: 'real', y: phone ? 400 : 560 }, count: { from: 0, to: 'real', at: beat, y: phone ? 1170 : 760 }, capY: phone ? 1410 : 1110 };
};

export const TEMPLATES = {
  /** parts: hook, reveal, demo, demo2 (optional), wow, end. text: hook, name, demo, wow, ask */
  spotlight: ({ scene, hook, plate, end, wow, optional }) => [
    hook(), scene('reveal', 'reveal', 3, { enter: 'flash', big: false, ...plate() }), scene('demo', 'demo', 5, { enter: 'whip' }),
    ...optional('demo2', () => scene('demo', 'demo2', 4, { enter: 'iris' })), wow(), end(),
  ],
  /** Same parts, but the question comes first and the answer arrives with a glitch. */
  didyouknow: ({ scene, hook, plate, end, wow, optional }) => [
    hook(2.6, { headSize: 190, pulse: true }), scene('reveal', 'reveal', 3.4, { enter: 'glitch', big: false, ...plate() }), scene('demo', 'demo', 4.6, { enter: 'iris' }),
    ...optional('demo2', () => scene('demo', 'demo2', 4, { enter: 'whip' })), wow(3.4), end(),
  ],
  /** parts: hook (the question), tension, wow (the answer, in slow motion), demo, end. text: hook, wow, name, ask */
  whatif: ({ scene, hook, plate, end, wow }) => [
    hook(3), scene('reveal', 'tension', 3, { enter: 'cut', zoom: [1.1, 1.22] }), wow(4.2, { voDelay: 1 }), scene('demo', 'demo', 4.8, { enter: 'whip', big: false, ...plate() }), end(),
  ],
  /** parts: hook, a, b, demo, wow, end. text: hook, a, b (short labels), list (optional, up to 5), ask. a = the bad one */
  versus: ({ d, B, scene, hook, end }) => {
    const pair = ['a', 'b'].map((k) => (Array.isArray(d.clips[k]) ? d.clips[k] : [d.clips[k], {}])), beats = B(4.2);
    return [
      hook(2.4, { bw: true }),
      { name: 'reveal', enter: 'bars', layout: 'split', clip: pair.map(([id, o]) => [id, { hit: Math.round(beats * 0.6), ...o }]), beats, bw: [0], vo: d.say.reveal, capY: 1330, tags: [{ text: d.text.a, bad: true, x: 70, y: 780, at: 2 }, { text: d.text.b, x: 70, y: 1010, at: 4 }] },
      scene('demo', 'demo', 5.4, { enter: 'iris', big: false, ...(d.text.list ? { shade: 'low', listY: 560, list: d.text.list.map((text, i) => ({ text, at: 2 + i * Math.max(1, Math.floor((B(5.4) - 2) / d.text.list.length)) })) } : {}) }),
      rated(scene('wow', 'wow', 4, { enter: 'zoom', hitAt: 0.15, hitMusic: 1 })), end(),
    ];
  },
  /** parts: hook, tip1, tip2, tip3, wow (a recording with a rating), end. text: hook, tips [3 short lines], ask */
  tips: ({ d, scene, hook, end }) => [
    hook(2.6), ...[1, 2, 3].map((n) => scene('demo', `tip${n}`, 3.4, { enter: n === 2 ? 'iris' : 'whip', tags: [{ text: `${n} · ${d.text.tips[n - 1]}`, x: 60, y: 1010, at: 1 }] })),
    rated(scene('wow', 'wow', 3.8, { enter: 'zoom', hitAt: 0.15, hitMusic: 1 })), end(),
  ],
  /** Few words, long shots. parts: hook, reveal, demo, wow, end. text: hook, name, wow, ask. seq = 'drone' | 'tvcam' | 'balls' over the hook */
  cinematic: ({ d, scene, hook, plate, end, wow }) => [
    hook(3.4, d.seq ? { seq: { name: d.seq, at: 1 } } : { finder: true }), scene('reveal', 'reveal', 4.4, { enter: 'whip', big: false, ...plate() }),
    scene('demo', 'demo', 4.6, { enter: 'cut' }), wow(4.4), end(),
  ],
  /** Cuts on the beat. parts: hook, cuts [4 to 7 recordings], wow, end. text: hook, cuts [labels, same number], wow, ask. say: hook, cuts (one line over all the cuts), wow, end */
  montage: ({ d, B, scene, hook, end, wow }) => [
    hook(2.2), ...d.clips.cuts.map((clip, i) => scene(i ? 'demo' : 'reveal', 'cuts', 1.5, { clip, enter: i % 3 === 2 ? 'flash' : 'whip', big: false, hitAt: 0.5, vo: i ? undefined : d.say.cuts, voSpan: i ? undefined : d.clips.cuts.length, tags: d.text.cuts?.[i] ? [{ text: d.text.cuts[i], x: 70, y: 1030, at: 0.3 }] : undefined, shake: [Math.round(B(1.5) * 0.5)] })), wow(3.2), end(),
  ],
  /** parts: hook, rules, demo, wow (a recording with a rating), end. text: hook, rules [3 short lines], demo, ask */
  challenge: ({ d, scene, hook, end }) => [
    hook(2.6), scene('reveal', 'rules', 4.6, { enter: 'bars', big: false, shade: 'low', listY: 640, list: d.text.rules.map((text, i) => ({ text, icon: String(i + 1), at: 1 + i * 2 })) }), scene('demo', 'demo', 4.4, { enter: 'iris' }),
    rated(scene('wow', 'wow', 3.8, { enter: 'zoom', hitAt: 0.15, hitMusic: 1 })), end(),
  ],
  /** parts: hook, a, b, end. text: hook, a, b (labels), ask. say: hook, a, b, both, end */
  question: ({ d, B, scene, hook, end }) => [
    hook(2.4), scene('reveal', 'a', 3.6, { enter: 'whip', big: false, tags: [{ text: `A · ${d.text.a}`, x: 70, y: 1010, at: 0.5 }] }), scene('demo', 'b', 3.6, { enter: 'whip', big: false, tags: [{ text: `B · ${d.text.b}`, x: 70, y: 1010, at: 0.5 }] }),
    { name: 'wow', enter: 'bars', layout: 'split', clip: ['a', 'b'].map((k) => { const [id, o] = Array.isArray(d.clips[k]) ? d.clips[k] : [d.clips[k], {}]; return [id, { hit: 4, ...o }]; }), beats: B(3), vo: d.say.both, capY: 1330, tags: [{ text: 'A', x: 70, y: 780, at: 0.5 }, { text: 'B', x: 70, y: 1010, at: 1 }], hitMusic: 0 }, end(),
  ],
  /** Career and menus on the 3D phone. parts: hook, reveal, demo, wow, end (reveal and demo: recordings "carriera", "menu-sport", "lingue"). text: hook, reveal, demo, wow, ask */
  career: ({ scene, hook, end, wow }) => [
    hook(), scene('reveal', 'reveal', 3.8, { enter: 'iris' }), scene('demo', 'demo', 4.6, { enter: 'whip' }), wow(3.4), end(),
  ],
};
