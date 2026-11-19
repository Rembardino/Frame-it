// Prepara le immagini generate con Codex per i palazzetti: ritaglia i fogli e salva WebP in src/assets/stadium.
// Uso: node scripts/prepare-hall-art.mjs <cartella con i PNG generati>
// Fogli attesi: wall_sponsors.png (2x8 pannelli 6:1), banners.png (3x2 teli, trasparente),
// floor_logo.png (logo trasparente), gym_emblems.png (3x2 stemmi, trasparente).
import { copyFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const src = process.argv[2];
if (!src) throw new Error('Serve la cartella dei PNG.');
const out = 'src/assets/stadium', keep = 'artifacts/hall-art';
await mkdir(out, { recursive: true }); await mkdir(keep, { recursive: true });
const have = (f) => access(join(src, f)).then(() => true, () => false);

/** Ritaglia il contenuto opaco di una cella e lo adatta al riquadro w×h senza deformarlo. */
async function fit(buf, w, h) {
  const trimmed = await sharp(buf).trim({ background: '#00000000', threshold: 12 }).toBuffer();
  return sharp(trimmed).resize(w, h, { fit: 'contain', background: '#00000000' }).png().toBuffer();
}
/** Taglia una griglia cols×rows da un foglio e ne fa una striscia di celle w×h. */
async function strip(file, cols, rows, w, h) {
  const meta = await sharp(join(src, file)).metadata();
  const cw = Math.floor(meta.width / cols), ch = Math.floor(meta.height / rows), parts = [];
  for (let i = 0; i < cols * rows; i++) {
    const cell = await sharp(join(src, file)).extract({ left: (i % cols) * cw, top: Math.floor(i / cols) * ch, width: cw, height: ch }).toBuffer();
    parts.push({ input: await fit(cell, w, h), left: i * w, top: 0 });
  }
  return sharp({ create: { width: w * cols * rows, height: h, channels: 4, background: '#00000000' } }).composite(parts);
}

const done = [];
for (const f of ['wall_sponsors.png', 'banners.png', 'floor_logo.png', 'gym_emblems.png']) if (await have(f)) await copyFile(join(src, f), join(keep, f));
if (await have('wall_sponsors.png')) {
  await sharp(join(src, 'wall_sponsors.png')).resize(1536, 1024, { fit: 'fill' }).webp({ quality: 86 }).toFile(join(out, 'wall-sponsors.webp')); done.push('wall-sponsors');
}
if (await have('banners.png')) { await (await strip('banners.png', 3, 2, 256, 512)).webp({ quality: 88, alphaQuality: 100 }).toFile(join(out, 'banners.webp')); done.push('banners'); }
if (await have('floor_logo.png')) {
  await sharp(await fit(await sharp(join(src, 'floor_logo.png')).toBuffer(), 512, 512)).webp({ quality: 90, alphaQuality: 100 }).toFile(join(out, 'floor-logo.webp')); done.push('floor-logo');
}
if (await have('gym_emblems.png')) { await (await strip('gym_emblems.png', 3, 2, 256, 256)).webp({ quality: 88, alphaQuality: 100 }).toFile(join(out, 'gym-emblems.webp')); done.push('gym-emblems'); }
console.log(`Preparati: ${done.join(', ') || 'niente'}.`);
