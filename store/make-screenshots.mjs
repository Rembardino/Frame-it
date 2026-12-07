// Screenshot per la scheda Google Play, presi dal gioco vero: node store/make-screenshots.mjs [en,it] [id,...]
// Escono in store/screenshots/<lingua>/ a 1920×1080 (16:9, quello che Play chiede per i giochi) con la scritta in stile sottopancia TV.
// Tempo virtuale e caso a seme fisso: lo stesso seme ridà lo stesso istante, quindi ogni lingua ha la stessa foto
// (il basket a volte prende un'altra strada, soprattutto a partita inoltrata: guardare il risultato e nel caso rilanciare).
// Dopo un cambio di grafica o di gioco gli istanti cambiano: per sceglierne di nuovi
//   node store/make-screenshots.mjs en 1-calcio --seeds=1,2,3 --rel=-0.4,0,0.4
// salva tutti i ciak senza scritta in artifacts/store-takes/; poi si copiano seme e istante migliori in SHOTS.
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1].split(',').map(Number);
const langs = (args[0] ?? 'en,it').split(',');
const only = args[1]?.split(',');
const seeds = option('seeds'), rels = option('rel');
/**
 * rel = secondi dall'istante decisivo dell'azione (events = solo quelle, per prefisso; secret = momento segreto forzato).
 * result = aspetta il voto da 5 stelle. wide = quanto allargare l'inquadratura ideale. fly = il drone si piazza da sé.
 * toFinish = salta la corsa finché mancano tot metri. career = scheda della carriera (jobs, shop). y = parola in giallo.
 */
const SHOTS = [
  { id: '1-calcio', sport: 'calcio', seed: 3, rel: 1, en: 'YOU’RE THE <y>CAMERAMAN</y>', it: 'IL <y>CAMERAMAN</y> SEI TU' },
  { id: '2-voto', sport: 'calcio', seed: 5, rel: 0, result: true, en: 'EVERY SHOT GETS <y>RATED</y>', it: 'OGNI RIPRESA HA UN <y>VOTO</y>' },
  { id: '3-golf', sport: 'golf', seed: 1, rel: -1.2, events: ['g-drive', 'g-tee3', 'g-wood'], fly: true, en: 'FLY THE <y>DRONE</y>', it: 'PILOTA IL <y>DRONE</y>' },
  { id: '4-basket', sport: 'basket', seed: 8, rel: 0.2, events: ['b-tripla'], en: 'FOLLOW THE <y>DIRECTOR</y>', it: 'ASCOLTA LA <y>REGIA</y>' },
  { id: '5-boxe', sport: 'boxe', seed: 3, rel: 0.5, en: 'KEEP <y>BOTH</y> IN FRAME', it: 'INQUADRA <y>TUTTI E DUE</y>' },
  { id: '6-segreto', sport: 'calcio', seed: 1, rel: 0.7, secret: 's-ufo', wide: 2.6, en: 'CATCH <y>SECRET</y> MOMENTS', it: 'SCOVA I MOMENTI <y>SEGRETI</y>' },
  { id: '9-riserva-ciclismo', sport: 'ciclismo', seed: 3, rel: -3, events: ['c-volata'], toFinish: 430, fly: true, en: 'CHASE THE <y>SPRINT</y>', it: 'INSEGUI LA <y>VOLATA</y>' },
  { id: '7-pallavolo', sport: 'pallavolo', seed: 1, rel: 0.1, events: ['v-spike', 'v-quick', 'v-block'], en: '<y>7 SPORTS</y> TO FILM', it: '<y>7 SPORT</y> DA RIPRENDERE' },
  { id: '8-carriera', sport: 'calcio', seed: 1, career: 'jobs', en: 'BUILD YOUR <y>CAREER</y>', it: 'FAI <y>CARRIERA</y>' },
].filter((s) => !only || only.includes(s.id));

const CSS = `.debug-canvas,.debug-panel,#gyro-controls,#hint,.hint,#fps,#rotate,#cut,#zoomctl{display:none!important}
  #shot-caption{position:fixed;z-index:99999;left:50%;bottom:22px;transform:translateX(-50%);display:flex;align-items:stretch;white-space:nowrap;
    font:700 50px/1 Bahnschrift,sans-serif;font-stretch:75%;letter-spacing:.015em;color:#fff;filter:drop-shadow(0 6px 14px rgba(0,0,0,.45))}
  #shot-caption i{width:16px;background:#ffd23f;transform:skewX(-12deg);margin-right:-1px}
  #shot-caption b{font-weight:700;padding:13px 30px 9px 24px;background:#0b1230;transform:skewX(-12deg)}
  #shot-caption span{display:block;transform:skewX(12deg)} #shot-caption y{color:#ffd23f}`;

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}/`;
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ headless: true, ...(existsSync(chromium.executablePath()) ? {} : { executablePath: edge }) });

async function take(lang, shot, seed, times, file) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('pageerror', (e) => console.warn(shot.id, e.message));
  await page.addInitScript((seed) => {
    // Esperto (niente riquadro "ideale"), guida già vista, audio spento.
    localStorage.setItem('frameit.mode', 'expert');
    localStorage.setItem('frameit.tutorial.v2', 'done');
    localStorage.setItem('frameit.sound', 'off');
    let state = seed, now = 0, queue = [];
    window.__reseed = () => { state = seed; };
    Math.random = () => { state = (state + 0x6d2b79f5) | 0; let x = Math.imul(state ^ (state >>> 15), 1 | state); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    window.__step = () => { now += 1000 / 30; const q = queue; queue = []; for (const cb of q) cb(now); };
    window.requestAnimationFrame = (cb) => { queue.push(cb); return queue.length; };
    window.cancelAnimationFrame = () => {};
    performance.now = () => now;
  }, seed);
  await page.goto(`${base}?sport=${shot.sport}&debug&fullres&lang=${lang}${shot.secret ? `&secret=${shot.secret}` : ''}`, { timeout: 120000 });
  // Durante il caricamento i fotogrammi girano (qualche modello li aspetta) ma il gioco è in pausa; la partita parte a modelli pronti, sempre dallo stesso punto.
  await page.evaluate(() => dispatchEvent(new Event('frameit:pause')));
  await page.waitForFunction(() => { window.__step(); return window.frameit?.match; }, null, { timeout: 180000, polling: 100 });
  await page.evaluate(async (career) => {
    dispatchEvent(new Event('frameit:resume'));
    if (career) {
      // Una carriera avviata (accrediti e attrezzatura comprati); le offerte le genera il gioco.
      const c = await import('/src/career/career.ts');
      const s = { ...c.fresh(), money: 6450, subs: 2140, views: 48300, matches: 17,
        levels: { 'pass-basket': 1, 'pass-tennis': 1, 'pass-boxe': 1, mic: 1, track: 1, lens: 1, steady: 1 } };
      window.__reseed();
      s.offers = c.makeOffers(s);
      c.saveCareer(s);
    }
    if (career) document.getElementById('career-btn').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    else { const start = document.getElementById('start-btn'); start.disabled = false; start.click(); }
  }, !!shot.career);
  await page.addStyleTag({ content: CSS + (shot.result ? '#result{bottom:110px!important}' : '#result{display:none!important}') + (shot.career ? '#career .cr-box{zoom:.86}' : '') });
  const snap = async (path, caption) => {
    if (caption) await page.evaluate((html) => { const d = document.createElement('div'); d.id = 'shot-caption'; d.innerHTML = `<i></i><b><span>${html}</span></b>`; document.body.append(d); }, caption);
    await page.screenshot({ path, animations: 'disabled' });
  };
  if (shot.career) {
    if (shot.career !== 'jobs') await page.evaluate((tab) => { const b = document.querySelector(`#career [data-tab=${tab}]`); b.click(); b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); }, shot.career);
    await snap(file(0), !seeds && shot[lang]);
    await page.close();
    return true;
  }
  await page.evaluate(async ({ sport, secret, events, fly, toFinish, wide = 1 }) => {
    const { CONFIG } = await import('/src/config.ts');
    const { roadAt, roadDir, terrainHeight } = await import('/src/sim/sports/cyclingRoute.ts');
    CONFIG.replay.enabled = false;
    const { hud } = window.frameit, showResult = hud.showResult;
    hud.showResult = function (r) { window.__result = r; return showResult.call(this, r); };
    window.__reseed();
    const { director, secrets, cam, stage, drone, match: m } = window.frameit, sim = m.sportSimulation, pos = stage.camera.position, V = pos.constructor;
    if (fly) { drone.box.min.set(-5000, 1, -5000); drone.box.max.set(5000, 3000, 5000); }
    // Si disegna solo quando serve lo scatto: il resto è simulazione veloce (le ossa vanno comunque aggiornate).
    const { renderer } = stage, render = renderer.render;
    window.__draw = (on) => { renderer.render = on ? render : (scene, camera) => { scene.updateMatrixWorld(); camera.updateMatrixWorld(); }; };
    window.__draw(false);
    if (toFinish) for (let i = 0; i < 400 * 60 && sim.toFinish > toFinish; i++) m.update(1 / 60);
    const wrap = (a) => ((a % 360) + 540) % 360 - 180;
    window.__event = () => (secret ? secrets.active.find((s) => s.plan.id === secret)
      : director.active.find((e) => e.def.category === 'main' && (!events || events.some((p) => e.def.id.startsWith(p)))));
    // Il cameraman robot: segue l'inquadratura ideale della regia; nelle gare il drone si piazza da sé.
    const step = () => {
      const b = m.ball.pos;
      let ideal = window.__event()?.tracker.last?.ideal ?? director.focusTracker()?.last?.ideal, k = 0.15;
      if (ideal) ideal = { ...ideal, fov: ideal.fov * wide };
      if (fly && sport === 'golf') {
        // Palla ferma: dietro al golfista sulla linea del colpo. In volo il drone la insegue da dietro, un po' più in alto, verso la bandiera.
        const d = new V(sim.pin.x - b.x, 0, sim.pin.z - b.z).normalize();
        if (sim.shot) pos.set(b.x - d.x * 9 + d.z * 3, b.y + 2.2, b.z - d.z * 9 - d.x * 3);
        else pos.set(b.x - d.x * 7 + d.z * 2.6, 2.6, b.z - d.z * 7 - d.x * 2.6);
        ideal = { ...cam.anglesTo(b.clone().addScaledVector(d, 30).setY(sim.shot ? b.y - 5 : 3.6)), fov: 50 }; k = 1;
      } else if (fly) {
        // Ciclismo: in mezzo alla strada davanti ai primi, basso; il gruppo viene incontro.
        const s = Math.max(...sim.riders.map((r) => r.s)), p = roadAt(s + 9), d = roadDir(s + 9), lead = roadAt(s - 2);
        pos.set(p.x - d.z * 2.4, 0, p.z + d.x * 2.4).setY(Math.max(p.y, terrainHeight(pos.x, pos.z)) + 1.7);
        ideal = { ...cam.anglesTo(lead.setY(lead.y + 0.9)), fov: 30 }; k = 1;
      }
      if (ideal) cam.setView({ yaw: cam.yaw + wrap(ideal.yaw - cam.yaw) * k, pitch: cam.pitch + (ideal.pitch - cam.pitch) * k, fov: cam.fov * (ideal.fov / cam.fov) ** k });
      requestAnimationFrame(step);
    };
    step();
  }, shot);
  let ok = true;
  for (const [i, rel] of times.entries()) {
    ok = await page.evaluate(({ rel, result, first }) => {
      const { match: m } = window.frameit;
      const ready = () => {
        if (result) {
          const r = window.__result;
          return r?.category === 'main' && r.result.stars >= 5;
        }
        const e = window.__event();
        return e && m.time >= e.tracker.moment.decisive + rel - 0.02 && m.time < e.tracker.moment.decisive + rel + 0.1;
      };
      let found = !first && result;
      for (let n = 0; n < 200 * 30 && !found; n++) { window.__step(); found = ready(); }
      // Voto: rel = secondi dopo che è comparso (ogni ciak successivo continua da lì).
      if (result) for (let n = 0; n < rel * 30; n++) window.__step();
      window.__draw(true); window.__step(); window.__draw(false);
      // Le leve del drone sotto i pollici di chi sta volando.
      document.querySelectorAll('.dzone span').forEach((k, j) => { k.style.transform = j ? 'translate(8px,-26px)' : 'translate(-6px,-20px)'; });
      return !!found;
    }, { rel, result: shot.result, first: i === 0 });
    await snap(file(i), !seeds && shot[lang]);
    if (!ok) break;
  }
  await page.close();
  return ok;
}

process.on('uncaughtException', (e) => { console.error(e); process.exit(1); }); // niente browser appesi

for (const lang of langs) {
  const out = seeds ? `${root}artifacts/store-takes/` : `${root}store/screenshots/${lang}/`;
  mkdirSync(out, { recursive: true });
  for (const shot of SHOTS) for (const seed of seeds ?? [shot.seed]) {
    const times = seeds && rels ? rels : [shot.rel];
    const ok = await take(lang, shot, seed, times, (i) => `${out}${shot.id}${seeds ? `_s${seed}_${times[i]}` : ''}.png`);
    console.log(lang, shot.id, seed, ok ? 'ok' : 'azione non trovata (scattato comunque)');
  }
}
await browser.close(); await server.close();
