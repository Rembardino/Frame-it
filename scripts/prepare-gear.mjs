// Sportswear cut in Blender out of the athlete model (scripts/blender/gear.py): vest, bare shoulders, knee pads, socks,
// wristbands, arm sleeve, soles, long sleeves, trousers and jacket, skinned to the same skeleton.
// Writes src/assets/characters/gear-tee.glb and gear-polo.glb (long sleeves and jacket for the polo model).
//   node scripts/prepare-gear.mjs [--preview]        BLENDER=<path to blender.exe> overrides the default path
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { prune } from '@gltf-transform/functions';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
mkdirSync('artifacts/gear', { recursive: true });
for (const model of ['tee', 'polo']) {
  const raw = resolve(`artifacts/gear/gear-${model}.raw.glb`), out = `src/assets/characters/gear-${model}.glb`;
  const preview = process.argv.includes('--preview') ? [resolve(`artifacts/gear/preview-${model}`)] : [];
  const log = execFileSync(blender, ['--background', '--factory-startup', '--python', 'scripts/blender/gear.py', '--',
    resolve(`src/assets/characters/athlete-${model}.glb`), raw, ...preview], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (!/exported /.test(log)) throw new Error(`Blender did not export the gear:\n${log.slice(-3000)}`);
  console.log(log.split('\n').filter((line) => /^(piece|sleeve|trousers)/.test(line)).join('\n'));
  const io = new NodeIO(), document = await io.read(raw);
  await document.transform(prune());
  await io.write(out, document);
  console.log(`${out}: ${document.getRoot().listMeshes().map((m) => m.getName()).join(', ')}, ${(statSync(out).size / 1024).toFixed(0)} kB`);
}
