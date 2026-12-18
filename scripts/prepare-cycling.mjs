// npm run cycling:model. One helmet and one frame variant are visible per rider.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { Matrix4, Vector3 } from 'three';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const raw = resolve('artifacts/astra/cycling.raw.glb'), src = resolve('src/assets/characters/athlete-tee.glb');
mkdirSync('artifacts/astra', { recursive: true });
const log = execFileSync(blender, ['--background', '--factory-startup', '--python', 'scripts/blender/cycling.py', '--', src, raw, resolve('artifacts/astra/bike.raw.glb')], { encoding: 'utf8' });
if ((log.match(/exported /g)??[]).length < 2) throw Error(log.slice(-2000));

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(raw), original = await io.read(src);
const root = doc.getRoot(), skin = root.listSkins()[0];
const byName = new Map(original.getRoot().listNodes().map(n => [n.getName(), n]));
const joints = skin.listJoints();
if (joints.length !== byName.size - original.getRoot().listMeshes().length - 1) throw Error('Rig size changed');
// Restore even the roll of the terminal finger bones. Extend the reach by 44 mm per side.
for (const joint of joints) {
  const ref = byName.get(joint.getName());
  if (!ref || ref.getParentNode()?.getName() !== joint.getParentNode()?.getName()) throw Error(joint.getName());
  const extra = /ForeArm$/.test(joint.getName()) ? .020 : /Hand$/.test(joint.getName()) ? .018 : /Arm$/.test(joint.getName()) ? .006 : 0;
  const p = new Vector3().fromArray(ref.getTranslation());
  joint.setTranslation(p.setLength(p.length() + extra).toArray()).setRotation(ref.getRotation()).setScale(ref.getScale());
}
joints.forEach((j, i) => skin.getInverseBindMatrices().setElement(i, new Matrix4().fromArray(j.getWorldMatrix()).invert().toArray()));

doc.createExtension(EXTTextureWebP).setRequired(true);
const texture = bytes => doc.createTexture().setImage(bytes).setMimeType('image/webp');
const face = texture(readFileSync('scripts/blender/cycling-faces.webp'));

let total = 0, calls = 0;
for (const mesh of root.listMeshes()) {
  const name = mesh.getName(), [p] = mesh.listPrimitives(), count = p.getIndices().getCount() / 3;
  const material = doc.createMaterial(name).setMetallicFactor(0);
  p.setMaterial(material);
  if (name === 'Body_Head') material.setBaseColorTexture(face);
  if (name !== 'Shell1') { total += count; calls++; }
  console.log(name, count);
  const pos = p.getAttribute('POSITION');
  if (name === 'Body' || name === 'Shirt') {
    for (let i = 0; i < pos.getCount(); i++) {
      const [x,y,z] = pos.getElement(i, []), mm = Math.abs(x) * 1000;
      const offset = (a,b) => Math.min(1, Math.max(0, (mm-a)/(b-a)));
      if (y > 1.2) pos.setElement(i, [x + Math.sign(x)*(.006*offset(185,210)+.020*offset(210,465)+.018*offset(465,695)), y, z]);
    }
  }
}
const bytes = await io.writeBinary(doc);
console.log('Cyclist', total, calls, bytes.length);
if (total>9000 || calls>7 || bytes.length>1300000) throw Error('Cyclist budget exceeded');

const bike = await io.read('artifacts/astra/bike.raw.glb');
let bikeTriangles=0;
for (const mesh of bike.getRoot().listMeshes()) {
  const count=mesh.listPrimitives()[0].getIndices().getCount()/3;
  console.log(mesh.getName(),count);
  if(mesh.getName()!=='Frame1')bikeTriangles+=count;
}
const size=bytes.length+(await io.writeBinary(bike)).length;
console.log('Bike',bikeTriangles,'triangles, combined',size,'bytes');
if(bikeTriangles>4000 || bike.getRoot().listMeshes().length-1>4 || size>1300000)throw Error('Bike budget exceeded');
await io.write('src/assets/characters/cyclist.glb',doc);
await io.write('src/assets/characters/race-bike.glb',bike);
