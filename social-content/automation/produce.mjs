// From a day of the calendar to a folder ready to publish: output/day-001/...
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG, PYTHON, ROOT, TMP, dayDir, ffmpeg, json, log, python, run, save } from './common.mjs';
import { clipIds, problems, storyboard } from './calendar.mjs';
import { isFresh, record, shots, studio } from './record.mjs';
import { renderCover, renderStills, renderVideo } from './render.mjs';
import { buildTimeline, srt } from './timeline.mjs';

/** Films the missing clips (all of them with force). */
export async function film(ids, { force = false } = {}) {
  const all = await shots(), todo = ids.map((id) => ({ id, ...all[id] })).filter((s) => force || !isFresh(s));
  if (!todo.length) return;
  const st = await studio();
  try { for (const s of todo) await record(st, s); } finally { await st.close(); }
}

/** Voice-over of a day: generated again only when the words, the voice or the speed change. */
async function speak(d, dir) {
  const lines = d.scenes.flatMap((s, i) => (s.vo ? [{ id: `s${i}`, text: s.vo[0], voice: s.voice ?? d.voice ?? CONFIG.voice.default, speed: s.voiceSpeed ?? CONFIG.voice.speed }] : []));
  const file = join(dir, 'lines.json'), text = JSON.stringify(lines, null, 2) + '\n';
  if (!existsSync(join(dir, 'voice.json')) || !existsSync(file) || JSON.stringify(json(file)) !== JSON.stringify(lines)) {
    save(file, text);
    await python('voice.py', file, dir);
  }
  return json(join(dir, 'voice.json'));
}

/** The B version of a video changes only its first seconds, so that a difference in the numbers has one cause. */
function variantOf(d, id) {
  if (!id) return d;
  const v = d.variants?.[id];
  if (!v) throw new Error(`day ${d.day} has no variant ${id}`);
  return { ...d, scenes: d.scenes.map((s, i) => (i ? s : { ...s, ...v })) };
}

async function plan(d, dir, { record: force } = {}) {
  const wrong = problems(d);
  if (wrong.length) throw new Error(`day ${d.day}: ${wrong.join('; ')}`);
  await film(clipIds(d), { force });
  const voice = await speak(d, join(dir, 'voice'));
  return buildTimeline(d, voice);
}

export async function produce(story, { record: force = false, variant, only } = {}) {
  const d = variantOf(story, variant), dir = dayDir(d.day), src = join(dir, variant ? `source-${variant}` : 'source');
  mkdirSync(src, { recursive: true });
  const started = Date.now(), timeline = await plan(d, src, { record: force });
  save(join(src, 'timeline.json'), timeline);
  save(join(src, 'storyboard.json'), d);
  if (only !== 'texts') {
    mkdirSync(TMP, { recursive: true });
    const wav = join(TMP, `mix-${d.day}.wav`), silent = join(TMP, `silent-${d.day}.mp4`);
    const [texts, mixed] = await Promise.all([renderVideo(timeline, silent), run(PYTHON, [join(ROOT, 'automation/mix.py'), join(src, 'timeline.json'), join(src, 'voice'), wav])]);
    log(`sound ${mixed.trim()}`);
    save(join(src, 'texts.json'), JSON.stringify(texts));
    const out = join(dir, variant ? `video-${variant}.mp4` : 'video.mp4');
    await run(ffmpeg(), ['-y', '-loglevel', 'error', '-i', silent, '-i', wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', '-metadata', `title=${d.title}`, out]);
    rmSync(wav); rmSync(silent);
    if (variant) { log(`day ${d.day}, variant ${variant}: ${out}`); return { passed: true }; }
  }
  await renderCover({ ...timeline, clips: [timeline.cover.clip] }, join(dir, 'thumbnail.png'));
  texts(d, timeline, dir);
  log(`day ${d.day} assembled in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  return check(d.day);
}

/** Captions, hashtags, storyboard, subtitles, metadata. */
function texts(d, timeline, dir) {
  const tags = d.hashtags.join(' ');
  const both = ([en, it]) => `${en}\n\n${tags}\n\n--- ITALIANO ---\n\n${it}\n\n${tags}\n`;
  writeFileSync(join(dir, 'caption-tiktok.txt'), both(d.caption.tiktok));
  writeFileSync(join(dir, 'caption-instagram.txt'), both(d.caption.instagram));
  writeFileSync(join(dir, 'caption-youtube.txt'), `TITLE\n${d.caption.youtube[0]}\n\nDESCRIPTION\n${d.caption.instagram[0]}\n\n#Shorts ${tags}\n\n--- ITALIANO ---\n\nTITOLO\n${d.caption.youtube[1]}\n\nDESCRIZIONE\n${d.caption.instagram[1]}\n\n#Shorts ${tags}\n`);
  writeFileSync(join(dir, 'hashtags.txt'), `${tags}\n`);
  writeFileSync(join(dir, 'storyboard.md'), storyboard(d, timeline));
  writeFileSync(join(dir, 'subtitles.srt'), srt(timeline.audio, 'en'));
  writeFileSync(join(dir, 'subtitles.it.srt'), srt(timeline.audio, 'it'));
  save(join(dir, 'metadata.json'), {
    day: d.day, title: d.title, feature: d.feature, format: d.format, goal: d.goal, hook: d.scenes[0].vo?.[0], callToAction: d.cta, hashtags: d.hashtags,
    duration: timeline.duration, width: CONFIG.width, height: CONFIG.height, fps: CONFIG.fps, language: 'en', subtitles: ['en', 'it'],
    game: { version: CONFIG.gameVersion, commit: CONFIG.gameRef, footage: timeline.clips }, upcomingFeature: Boolean(d.upcoming),
    rights: { gameplay: 'recorded from the game by the factory', music: 'synthesised by the factory', soundEffects: 'synthesised by the factory and recorded from the game', voice: 'Kokoro-82M, Apache 2.0, synthetic voice', font: 'Barlow Condensed, SIL Open Font License' },
    syntheticVoice: true, variants: Object.keys(d.variants ?? {}), publication: { status: 'draft, waiting for approval', platforms: ['tiktok', 'instagram', 'youtube'] }, producedAt: new Date().toISOString(),
  });
}

/** Quality control; the report is in the folder of the day. */
export async function check(n) {
  try { const out = await python('qa.py', dayDir(n)); log(out.trim()); return { passed: true }; } catch (e) { log(e.message.split('\n').slice(1).join('\n').trim()); return { passed: false }; }
}

/** A sheet of still pictures: seconds instead of minutes, to judge a storyboard before the real render. */
export async function preview(story, { count = 18, at } = {}) {
  const dir = join(dayDir(story.day), 'source'), timeline = await plan(story, dir);
  const frames = at ?? Array.from({ length: count }, (_, i) => Math.round((i + 0.5) / count * timeline.frames));
  const pictures = await renderStills(timeline, frames), files = pictures.map((b, i) => { const f = join(TMP, `pv-${i}.jpg`); writeFileSync(f, b); return f; });
  const out = join(dir, 'preview.jpg');
  await run(PYTHON, ['-c', `import sys,cv2,numpy as np
f=[cv2.resize(cv2.imread(x),(360,640),interpolation=cv2.INTER_AREA) for x in sys.argv[2:]]
f+=[np.zeros_like(f[0])]*(-len(f)%6)
cv2.imwrite(sys.argv[1],np.vstack([np.hstack(f[i:i+6]) for i in range(0,len(f),6)]),[1,86])`, out, ...files]);
  files.forEach((f) => rmSync(f));
  log(`preview: ${out} (frames ${frames.join(', ')})`);
  return out;
}
