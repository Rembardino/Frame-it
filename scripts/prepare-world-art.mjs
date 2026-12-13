// Prepara le immagini generate con Codex per cieli, terreni, foglie e tessere del menu: le riduce e le salva in WebP in src/assets.
// Uso: node scripts/prepare-world-art.mjs <cartella con i PNG generati> [altre cartelle...]
// Cieli (sky-*.png, panorami 3:1), terreni (turf, meadow, asphalt, clay: quadrati ripetibili), foglie trasparenti (leaf-*, grass-tuft),
// tessere degli sport (football, basket...: 3:2, vanno in src/assets/menu col nome dello sport).
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const folders = process.argv.slice(2);
if (!folders.length) throw new Error('Serve almeno una cartella di PNG.');
const out = 'src/assets/world', keep = 'artifacts/world-art';
await mkdir(out, { recursive: true }); await mkdir(keep, { recursive: true });

/** Le righe in alto sfumano nel loro colore medio: sopra il panorama il cielo continua in tinta unita. */
async function sky(file, target) {
  const w = 2048, h = 680, fade = 150;
  const { data } = await sharp(file).removeAlpha().resize(w, h, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const mean = [0, 0, 0];
  for (let i = 0; i < w * 40 * 3; i++) mean[i % 3] += data[i] / (w * 40);
  for (let y = 0; y < fade; y++) {
    const k = (1 - y / fade) ** 1.5;
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { const i = (y * w + x) * 3 + c; data[i] = Math.round(data[i] * (1 - k) + mean[c] * k); }
  }
  await sharp(data, { raw: { width: w, height: h, channels: 3 } }).webp({ quality: 84 }).toFile(target);
}

/** Toglie le macchie larghe di luce e ombra (che farebbero vedere la ripetizione) e tiene il dettaglio fine. */
async function ground(file, target) {
  const size = 512, { data } = await sharp(file).removeAlpha().resize(size, size).raw().toBuffer({ resolveWithObject: true });
  // Sfocatura su un mosaico 3×3, così i bordi combaciano ancora.
  const one = await sharp(data, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
  const mosaic = await sharp({ create: { width: size * 3, height: size * 3, channels: 3, background: '#000' } })
    .composite(Array.from({ length: 9 }, (_, i) => ({ input: one, left: (i % 3) * size, top: Math.floor(i / 3) * size }))).png().toBuffer();
  const blurred = await sharp(await sharp(mosaic).blur(40).toBuffer()).extract({ left: size, top: size, width: size, height: size }).removeAlpha().raw().toBuffer();
  const mean = [0, 0, 0];
  for (let i = 0; i < data.length; i++) mean[i % 3] += data[i] / (size * size);
  for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, Math.round(data[i] + (mean[i % 3] - blurred[i]) * 0.8)));
  await sharp(data, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 82 }).toFile(target);
}

/** Il colore delle foglie si allarga sotto i pixel trasparenti: da lontano i bordi non diventano neri o bianchi. */
async function leaf(file, target) {
  const size = 256, { data } = await sharp(file).ensureAlpha().trim({ background: '#00000000', threshold: 8 })
    .resize(size, size, { fit: 'contain', position: 'bottom', background: '#00000000' }).raw().toBuffer({ resolveWithObject: true });
  const mean = [0, 0, 0]; let total = 0;
  for (let i = 0; i < data.length; i += 4) { const a = data[i + 3]; total += a; for (let c = 0; c < 3; c++) mean[c] += data[i + c] * a; }
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] < 24) for (let c = 0; c < 3; c++) data[i + c] = Math.round(mean[c] / total);
  await sharp(data, { raw: { width: size, height: size, channels: 4 } }).webp({ quality: 88, alphaQuality: 100, exact: true }).toFile(target);
}

const TILES = { football: 'calcio', basket: 'basket', boxing: 'boxe', tennis: 'tennis', volley: 'pallavolo', golf: 'golf', cycling: 'ciclismo' };
await mkdir('src/assets/menu', { recursive: true });
const tile = (file, target) => sharp(file).removeAlpha().resize(360, 240, { fit: 'cover' }).webp({ quality: 80 }).toFile(target);

const done = [];
for (const folder of folders) for (const file of await readdir(folder)) {
  if (!file.endsWith('.png')) continue;
  const name = file.slice(0, -4), make = /^sky-/.test(name) ? sky : /^(leaf-|grass-tuft)/.test(name) ? leaf : /^(turf|meadow|asphalt|clay)$/.test(name) ? ground : TILES[name] ? tile : null;
  if (!make) continue;
  await make(join(folder, file), TILES[name] ? `src/assets/menu/${TILES[name]}.webp` : join(out, `${name}.webp`));
  if (folder !== keep) await copyFile(join(folder, file), join(keep, file));
  done.push(name);
}
console.log('ok', done.join(', '));
