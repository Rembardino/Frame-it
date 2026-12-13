// Gameplay recorder: plays the real game on a virtual clock and films a shot of config/shots.mjs, frame by frame, with the game's own sound.
//   node automation/record.mjs <shot> [--seed n] [--still]      one shot (--still: six frames only, as a contact strip)
//   node automation/record.mjs scout <shot> [seeds]             list what happens in the matches of some seeds
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONFIG, ROOT, browser, encoder, ffmpeg, json, log, rec, run, save, serveGame, TMP } from './common.mjs';

const FPS = CONFIG.fps;
const stageJs = readFileSync(new URL('./stage.js', import.meta.url), 'utf8');
const SIZES = { tall: [540, 960, 2], wide: [936, 432, 2.5], band: [540, 675, 2], menu: [432, 768, 2.5] }; // CSS pixels and pixel ratio: 1080x1920, 2340x1080, 1080x1350

const HIDE = '.debug-canvas,.debug-panel,#gyro-controls,#hint,.hint,#fps,#rotate,#zoomctl{display:none!important}';
// The interface of the game, moved inside the area that TikTok, Reels and Shorts leave free. Same elements, same numbers.
const TALL_HUD = `#hud{--gx:26px;--gy:104px}.vf.bl,.vf.br{bottom:190px}.cross{top:46%}
  .bug{top:118px!important;left:50%!important;transform:translateX(-50%) scale(1.12)!important}.rec{top:160px}.pts{top:160px!important;right:auto!important;left:40px!important}
  .voice{top:196px!important;max-width:470px!important}.result{bottom:215px!important;max-width:470px!important}.zoom{bottom:200px}body.droning .result{bottom:345px!important}body.droning .zoom{display:none}
  #dronepad .dzone{bottom:150px!important}#drone-speed{bottom:296px!important}`;

export async function shots() { return (await import(pathToFileURL(join(ROOT, 'config/shots.mjs')))).SHOTS; }

export async function studio() {
  const [game, chrome] = await Promise.all([serveGame(), browser()]);
  return { game, chrome, close: async () => { await chrome.close(); await game.close(); } };
}

async function open(st, shot) {
  const [width, height, ratio] = SIZES[shot.view ?? 'tall'];
  const page = await st.chrome.newPage({ viewport: { width, height }, deviceScaleFactor: ratio, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => log(`[${shot.id}] page error: ${e.message}`));
  page.setDefaultTimeout(180000);
  await page.addInitScript({ content: `${stageJs}\nwindow.__stage(${JSON.stringify({ seed: shot.seed ?? 1, seconds: shot.seconds, lang: shot.lang ?? CONFIG.language })});` });
  const q = new URLSearchParams({ debug: '', fullres: '', lang: shot.lang ?? CONFIG.language, sport: shot.sport, ...(shot.secret ? { secret: shot.secret } : {}), ...(shot.params ?? {}) });
  await page.goto(`${st.game.url}?${q}`);
  await page.evaluate(() => dispatchEvent(new Event('frameit:pause')));
  await page.waitForFunction(() => { window.__F.tick(); return window.frameit?.match; }, null, { polling: 50 });
  await page.addStyleTag({ content: HIDE + ((shot.view ?? 'tall') === 'tall' ? TALL_HUD : '') + (shot.hud === false ? '#hud,#dronepad,.assist-canvas,canvas:not(#app canvas){display:none!important}#app::after{display:none}' : '') + (shot.css ?? '') });
  await page.evaluate(async (s) => {
    dispatchEvent(new Event('frameit:resume'));
    await window.__F.boot(s);
    window.__F.reseed();
    if (s.career) {
      const c = await import('/src/career/career.ts');
      const state = { ...c.fresh(), ...s.career };
      state.offers = c.makeOffers(state);
      c.saveCareer(state);
    }
    if (s.ui) return;
    const b = document.getElementById('start-btn');
    b.disabled = false;
    if (s.assist) document.getElementById('mode-assist').click();
    b.click();
  }, shot);
  return page;
}

/** What happens in a match: every event with its time and outcome. */
export async function scout(st, shot, seed, seconds = 170) {
  const page = await open(st, { ...shot, seed });
  const out = await page.evaluate((n) => { for (let i = 0; i < n * 60; i++) window.__F.step(); return { log: window.__F.log, results: window.__F.results }; }, seconds);
  await page.close();
  return out;
}

export async function record(st, shot, { still = false } = {}) {
  const started = Date.now();
  const page = await open(st, shot);
  let enc;
  try {
    const found = await page.evaluate((s) => window.__F.seek(s), shot);
    if (!found) throw new Error(`${shot.id}: event not found with seed ${shot.seed ?? 1}`);
    const total = Math.round(shot.seconds * FPS);
    await page.evaluate(() => { const F = window.__F; F.results.length = 0; F.useRig(true); F.draw(true); F.startAudio(); });
    const frames = [];
    if (still) {
      const at = new Set([0, 1, 2, 3, 4, 5].map((i) => Math.round((i + 0.5) / 6 * total)));
      const files = [];
      for (let k = 0; k < total; k++) {
        await page.evaluate(([d]) => window.__F.draw(d), [at.has(k)]);
        frames.push(await page.evaluate(([k, f]) => window.__F.frame(k, f), [k, FPS]));
        if (at.has(k)) { const f = join(TMP, `${shot.id}-${files.length}.jpg`); writeFileSync(f, await page.screenshot({ type: 'jpeg', quality: 80 })); files.push(f); }
      }
      const out = join(TMP, `strip-${shot.id}.jpg`);
      await run(ffmpeg(), ['-y', '-loglevel', 'error', ...files.flatMap((f) => ['-i', f]), '-filter_complex', `${files.map((_, i) => `[${i}]scale=360:-1[a${i}]`).join(';')};${files.map((_, i) => `[a${i}]`).join('')}hstack=${files.length}`, '-q:v', '4', out]);
      files.forEach((f) => rmSync(f));
      return { file: out, found, results: await page.evaluate(() => window.__F.results) };
    }
    mkdirSync(join(ROOT, 'gameplay-recordings'), { recursive: true });
    const video = `${rec(shot.id)}.mp4`, wav = `${rec(shot.id)}.wav`;
    enc = encoder(['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-g', '30', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', video]);
    for (let k = 0; k < total; k++) {
      frames.push(await page.evaluate(([k, f]) => window.__F.frame(k, f), [k, FPS]));
      await enc.write(await page.screenshot({ type: 'jpeg', quality: 96 }));
    }
    await enc.end();
    const pcm = Buffer.from(await page.evaluate((s) => window.__F.audio(s), total / FPS), 'base64');
    writeFileSync(wav, Buffer.concat([wavHeader(pcm.length), pcm]));
    const results = await page.evaluate(() => window.__F.results);
    const size = page.viewportSize();
    const ratio = SIZES[shot.view ?? 'tall'][2];
    const hit = shot.at === undefined ? frames.findIndex((f) => f.rel >= 0) : -1;
    const info = { id: shot.id, gameRef: CONFIG.gameRef, shot, found, fps: FPS, frames: total, width: size.width * ratio, height: size.height * ratio, hit, results, track: frames };
    save(`${rec(shot.id)}.json`, JSON.stringify(info));
    log(`recorded ${shot.id}: ${total} frames in ${((Date.now() - started) / 1000).toFixed(0)} s, event ${found.id ?? '-'} hit at frame ${hit}, results ${results.map((r) => `${r.label} ${r.stars}*`).join(', ') || 'none'}`);
    return info;
  } catch (e) { enc?.kill(); throw e; } finally { await page.close(); }
}

function wavHeader(bytes) {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0); b.writeUInt32LE(36 + bytes, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(192000, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(bytes, 40);
  return b;
}

/** A recording is reused while neither the shot nor the game version changes. */
export function isFresh(shot) {
  const f = `${rec(shot.id)}.json`;
  if (!existsSync(f) || !existsSync(`${rec(shot.id)}.mp4`)) return false;
  const old = json(f);
  return old.gameRef === CONFIG.gameRef && JSON.stringify(old.shot) === JSON.stringify(shot);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...rest] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const all = await shots(), st = await studio();
  const opt = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
  try {
    if (cmd === 'scout') {
      const shot = { id: rest[0], ...all[rest[0]] };
      for (const seed of (rest[1] ?? '1,2,3').split(',').map(Number)) {
        const t = Date.now(), { log: events, results } = await scout(st, shot, seed, Number(opt('seconds') ?? 170));
        console.log(`--- ${shot.sport} seed ${seed} (${((Date.now() - t) / 1000).toFixed(0)} s)`);
        for (const e of events) {
          const r = results.find((x) => x.id === e.id && x.t >= e.decisive - 0.1 && x.t < e.end + 3);
          console.log(`${e.decisive.toFixed(1).padStart(6)} ${e.id.padEnd(16)} ${e.label} ${e.score0.join('-')}>${e.score1.join('-')} ${r ? `${r.stars}* ${r.score}` : ''}`);
        }
      }
    } else {
      for (const id of cmd.split(',')) {
        const shot = { id, ...all[id], ...(opt('seed') ? { seed: Number(opt('seed')) } : {}) };
        const r = await record(st, shot, { still: process.argv.includes('--still') });
        if (r.file) console.log(r.file, JSON.stringify(r.found), JSON.stringify(r.results));
      }
    }
  } finally { await st.close(); }
}
