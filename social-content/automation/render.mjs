// Renders a timeline: several Chrome pages draw the frames, ffmpeg encodes them in order. Nothing is written to disk but the video.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { CONFIG, ROOT, browser, encoder, ffmpeg, json, log, rec } from './common.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.ttf': 'font/ttf', '.jpg': 'image/jpeg' };

/** All the frames of a recording as JPEG pictures in memory. */
function decode(id) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpeg(), ['-loglevel', 'error', '-i', `${rec(id)}.mp4`, '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '2', '-vf', 'scale=in_color_matrix=bt709:in_range=tv:out_color_matrix=bt601:out_range=pc', '-'], { windowsHide: true });
    const chunks = [];
    let err = '';
    p.stdout.on('data', (d) => chunks.push(d));
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => {
      if (code) return reject(new Error(err));
      const all = Buffer.concat(chunks), frames = [], mark = Buffer.from([0xff, 0xd8, 0xff]);
      let a = all.indexOf(mark);
      while (a >= 0) { const b = all.indexOf(mark, a + 3); frames.push(all.subarray(a, b < 0 ? all.length : b)); a = b; }
      resolve(frames);
    });
  });
}

/** Local server with the timeline, the brand files and the frames. */
async function serve(timeline) {
  const clips = new Map(await Promise.all(timeline.clips.map(async (id) => [id, await decode(id)])));
  const roots = { mg: 'motion-graphics', '3d': 'motion-graphics/3d', fonts: 'branding/fonts' };
  const server = createServer((req, res) => {
    const [, top, ...rest] = decodeURIComponent(new URL(req.url, 'http://x').pathname).split('/');
    let body, type = TYPES[extname(req.url)] ?? 'application/octet-stream';
    if (top === 'timeline.json') body = JSON.stringify(timeline);
    else if (top === 'clip') { const f = clips.get(rest[0]); body = f?.[Math.min(f.length - 1, parseInt(rest[1], 10))]; }
    else if (roots[top]) { const file = join(ROOT, roots[top], ...rest); if (existsSync(file)) body = readFileSync(file); }
    res.writeHead(body ? 200 : 404, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/mg/compose.html`, close: () => server.close() };
}

export async function openComposer(timeline) {
  const manifest = join(ROOT, 'motion-graphics/3d/manifest.json');
  if (existsSync(manifest)) { const m = json(manifest); timeline.elements = m.elements ?? m; }
  const server = await serve(timeline), chrome = await browser();
  const page = async () => {
    const p = await chrome.newPage({ viewport: { width: CONFIG.width, height: CONFIG.height } });
    p.on('pageerror', (e) => log('composer error:', e.message));
    p.on('console', (m) => { if (m.type() === 'error') log('composer:', m.text()); });
    for (let tries = 3; ; tries--) try { await p.goto(server.url); break; } catch (e) { if (tries <= 1) throw e; } // a very busy computer may drop the first call
    await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
    return p;
  };
  return { page, close: async () => { await chrome.close(); server.close(); } };
}

/** Renders frames [from, to) to a silent video; also returns the boxes of the texts every 10 frames. */
export async function renderVideo(timeline, file, { from = 0, to = timeline.frames, workers = CONFIG.renderWorkers } = {}) {
  const started = Date.now(), comp = await openComposer(timeline), texts = [];
  const enc = encoder(['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(timeline.fps), '-i', '-', '-vf', 'scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-maxrate', '24M', '-bufsize', '48M', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-g', '60', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', file]);
  try {
    const done = new Map();
    let next = from, write = from, writing = Promise.resolve();
    const flush = () => { writing = writing.then(async () => { while (done.has(write)) { const b = done.get(write); done.delete(write++); await enc.write(b); } }); return writing; };
    await Promise.all(Array.from({ length: workers }, async () => {
      const page = await comp.page();
      while (next < to) {
        const n = next++;
        while (n - write > workers * 12) await new Promise((r) => setTimeout(r, 10));
        await page.evaluate((k) => window.frame(k), n);
        done.set(n, await page.screenshot({ type: 'jpeg', quality: 97 }));
        if (n % 10 === 0) texts.push({ n, boxes: await page.evaluate(() => window.texts()) });
        flush();
      }
    }));
    await flush();
    await enc.end();
  } catch (e) { enc.kill(); throw e; } finally { await comp.close(); }
  log(`rendered ${to - from} frames in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  return texts.sort((a, b) => a.n - b.n);
}

export async function renderStills(timeline, frames) {
  const comp = await openComposer(timeline);
  try {
    const page = await comp.page(), out = [];
    for (const n of frames) { await page.evaluate((k) => window.frame(k), n); out.push(await page.screenshot({ type: 'jpeg', quality: 88 })); }
    return out;
  } finally { await comp.close(); }
}

export async function renderCover(timeline, file) {
  const comp = await openComposer(timeline);
  try { const page = await comp.page(); await page.evaluate(() => window.cover()); writeFileSync(file, await page.screenshot({ type: 'png' })); } finally { await comp.close(); }
}
