// Promo video "Major Update" (vertical 1080x1920 + horizontal 1920x1080) -> artifacts/promo/*.webm
// Steps the real game frame by frame, overlays titles, pipes JPEG frames into Playwright's ffmpeg (VP9 WebM).
import { mkdir, rm } from 'node:fs/promises';
import { existsSync, readdirSync, createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const FPS = 30;
const SPORTS = [
  ['calcio', 'FOOTBALL'], ['basket', 'BASKETBALL'], ['tennis', 'TENNIS'], ['pallavolo', 'VOLLEYBALL'], ['boxe', 'BOXING'],
];
const pw = `${homedir()}/AppData/Local/ms-playwright`;
const ffDir = readdirSync(pw).filter(d => d.startsWith('ffmpeg-')).sort().pop();
const ffmpeg = `${pw}/${ffDir}/ffmpeg-win64.exe`;
const out = fileURLToPath(new URL('../artifacts/promo/', import.meta.url));
await mkdir(out, { recursive: true });

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}/`;
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ headless: true, ...(existsSync(chromium.executablePath()) ? {} : { executablePath: edge }) });

const OVERLAY_CSS = `#rotate{display:none!important}
#promo{position:fixed;inset:0;z-index:99999;pointer-events:none;font-family:Impact,'Arial Black',sans-serif;color:#fff;text-align:center}
#promo .shade{position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(0,0,0,.25),rgba(0,0,0,.8))}
#promo .center{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%)}
#promo .logo{font-size:15vmin;letter-spacing:.5vmin;text-shadow:0 1vmin 3vmin #000}
#promo .badge{display:inline-block;margin-top:2vmin;padding:1.5vmin 4vmin;font-size:8vmin;background:linear-gradient(90deg,#ff2d55,#ffb400);border-radius:2vmin;transform:rotate(-3deg);box-shadow:0 1vmin 4vmin rgba(0,0,0,.6)}
#promo .sub{margin-top:3vmin;font:700 4.2vmin Arial,sans-serif;text-shadow:0 .5vmin 1.5vmin #000}
#promo .tag{position:absolute;left:0;right:0;bottom:16%;font-size:10vmin;text-shadow:0 1vmin 3vmin #000}
#promo .tag small{display:block;font:700 3.6vmin Arial,sans-serif;color:#ffd34d;letter-spacing:.4vmin}
#promo .corner{position:absolute;top:13%;left:0;right:0;font-size:5vmin;color:#ffd34d;text-shadow:0 .5vmin 1.5vmin #000}`;

async function record(name, width, height) {
  // Playwright's ffmpeg has no pipe protocol: collect the MJPEG stream in a file, encode at the end.
  const raw = `${out}${name}.mjpeg`;
  const stream = createWriteStream(raw);
  const write = buf => new Promise(res => (stream.write(buf) ? res() : stream.once('drain', res)));

  // [sport, label, seconds, overlay html]
  const shots = [
    ['calcio', null, 2.8, `<div class="shade"></div><div class="center"><div class="logo">FRAME IT</div><div class="badge">MAJOR UPDATE</div><div class="sub">Live sports. You hold the camera.</div></div>`],
    ...SPORTS.map(([id, label]) => [id, label, 2.4, `<div class="corner">MAJOR UPDATE</div><div class="tag"><small>NEW LOOK</small>${label}</div>`]),
    // Golf: drone chase from tee to landing (the swing comes ~20 s into the round).
    ['golf', 'GOLF', 7, `<div class="corner">MAJOR UPDATE</div><div class="tag"><small>DRONE CAM</small>GOLF</div>`],
    ['basket', null, 3.2, `<div class="shade"></div><div class="center"><div class="logo">FRAME IT</div><div class="badge">UPDATE OUT NOW</div><div class="sub">New indoor arenas · new gear · smoother animations<br><br>Free on Google Play</div></div>`],
  ];
  for (const [sport, , secs, html] of shots) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await page.addInitScript(() => {
      let seed = 731;
      Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    });
    page.on('pageerror', e => console.warn(`${sport}: ${e.message}`));
    await page.goto(`${base}?debug&lang=en&sport=${sport}`);
    await page.waitForFunction(() => window.frameit?.views);
    await page.evaluate(([css, html]) => {
      window.dispatchEvent(new Event('frameit:pause'));
      document.getElementById('start').style.display = 'none';
      document.querySelectorAll('.debug-canvas, .debug-panel').forEach(e => { e.style.display = 'none'; });
      const s = document.createElement('style'); s.textContent = css; document.head.append(s);
      const o = document.createElement('div'); o.id = 'promo'; o.innerHTML = html; document.body.append(o);
      const { match, director, voice, cam, stage, views, hud } = window.frameit;
      stage.renderer.setAnimationLoop(null);
      const view = cam.view();
      const golf = new URLSearchParams(location.search).get('sport') === 'golf';
      for (let i = 0; i < (golf ? 1080 : 600); i++) { match.update(1 / 60); director.update(1 / 60, view); voice.update(1 / 60, view); }
      let yaw, pitch, fov;
      window.promoStep = () => {
        for (let k = 0; k < 2; k++) { match.update(1 / 60); director.update(1 / 60, view); voice.update(1 / 60, view); }
        views.update(1 / 30);
        hud.update(1 / 30, cam, match, voice, false);
        const ideal = director.focusTracker()?.last?.ideal;
        const c = stage.camera;
        if (golf) {
          // Drone: behind the ball, slightly off to the side; once it flies, chase and climb after it.
          const ball = match.ball.pos, dir = ball.clone().set(-0.91, 0, -0.42);
          const side = dir.clone().set(dir.z, 0, -dir.x);
          const flying = ball.y > 0.5;
          const goal = ball.clone().addScaledVector(dir, flying ? -14 : -5).addScaledVector(side, flying ? 6 : 7).setY(ball.y + (flying ? 6 : 3.5));
          if (!window.promoLook) { c.position.copy(goal); window.promoLook = ball.clone(); }
          c.position.lerp(goal, flying ? 0.06 : 0.1);
          window.promoLook.lerp(ball, flying ? 0.25 : 0.2);
          c.lookAt(window.promoLook.clone().setY(window.promoLook.y + (flying ? 0 : 0.8)));
          c.fov = 50;
        } else if (ideal) {
          const t = yaw === undefined ? 1 : 0.12;
          yaw = yaw === undefined ? ideal.yaw : yaw + (ideal.yaw - yaw) * t;
          pitch = pitch === undefined ? ideal.pitch : pitch + (ideal.pitch - pitch) * t;
          fov = fov === undefined ? Math.min(Math.max(ideal.fov, 30), 60) : fov + (Math.min(Math.max(ideal.fov, 30), 60) - fov) * t;
          c.rotation.set(pitch * Math.PI / 180, -yaw * Math.PI / 180, 0, 'YXZ');
          c.fov = fov;
        } else {
          const center = match.actors.reduce((v, a) => v.add(a.pos), match.actors[0].pos.clone().set(0, 0, 0)).divideScalar(match.actors.length);
          center.y = 1;
          c.lookAt(center);
        }
        c.updateProjectionMatrix();
        stage.renderer.render(stage.scene, c);
      };
    }, [OVERLAY_CSS, html]);
    const frames = Math.round(secs * FPS);
    for (let f = 0; f < frames; f++) {
      await page.evaluate(() => window.promoStep());
      await write(await page.screenshot({ type: 'jpeg', quality: 90 }));
    }
    console.log(`${name}: ${sport} ${frames} frames`);
    await page.close();
  }
  await new Promise(res => stream.end(res));
  const ff = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', raw,
    '-c:v', 'libvpx-vp9', '-b:v', '8M', '-deadline', 'good', '-cpu-used', '4', '-pix_fmt', 'yuv420p', `${out}${name}.webm`], { stdio: 'inherit' });
  await new Promise((res, rej) => ff.on('exit', c => (c ? rej(new Error(`ffmpeg ${c}`)) : res())));
  await rm(raw);
}

try {
  await record('frameit-major-update-vertical', 540, 960);
  await record('frameit-major-update-horizontal', 960, 540);
  console.log(`saved in ${out}`);
} finally { await browser.close(); await server.close(); }
