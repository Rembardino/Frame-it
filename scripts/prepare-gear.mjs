// Sportswear cut in Blender out of the athlete model (scripts/blender/gear.py): vest, bare shoulders, knee pads, socks,
// wristbands, arm sleeve and soles, skinned to the same skeleton. Writes src/assets/characters/gear-tee.glb.
//   node scripts/prepare-gear.mjs        BLENDER=<path to blender.exe> overrides the default path
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { prune } from '@gltf-transform/functions';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
mkdirSync('artifacts/gear', { recursive: true });
const raw = resolve('artifacts/gear/gear-tee.raw.glb'), out = 'src/assets/characters/gear-tee.glb';
const log = execFileSync(blender, ['--background', '--factory-startup', '--python', 'scripts/blender/gear.py', '--',
  resolve('src/assets/characters/athlete-tee.glb'), raw, ...(process.argv.includes('--preview') ? [resolve('artifacts/gear/preview')] : [])], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
if (!/exported /.test(log)) throw new Error(`Blender did not export the gear:\n${log.slice(-3000)}`);
console.log(log.split('\n').filter((line) => /^(piece|sleeve)/.test(line)).join('\n'));
const io = new NodeIO(), document = await io.read(raw);
await document.transform(prune());
await io.write(out, document);
console.log(`${out}: ${document.getRoot().listMeshes().map((m) => m.getName()).join(', ')}, ${(statSync(out).size / 1024).toFixed(0)} kB`);
