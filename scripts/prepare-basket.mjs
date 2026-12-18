// npm run basket:model. Keep all variants in one file and count only one head and haircut per player.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { Matrix4, Vector3 } from 'three';
import sharp from 'sharp';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const raw = resolve('artifacts/astra/basket.raw.glb'), src = resolve('src/assets/characters/athlete-tee.glb');
mkdirSync('artifacts/astra', { recursive: true });
const log = execFileSync(blender, ['--background', '--factory-startup', '--python', 'scripts/blender/basket.py', '--', src, raw], { encoding: 'utf8' });
if (!log.includes('exported ')) throw Error(log.slice(-2000));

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
const face = texture(readFileSync('scripts/blender/basket-faces.webp'));
const extraFaces = texture(readFileSync('scripts/blender/basket-faces2.webp'));
let seed = 41;
const grain = Buffer.from(Array.from({ length: 256 ** 2 }, () => {
  seed = (1664525 * seed + 1013904223) >>> 0;
  return 128 + (seed >>> 25);
}));
const hair = texture(await sharp(grain, { raw: { width: 256, height: 256, channels: 1 } }).webp({quality: 90}).toBuffer());

let base = 0, heads = 0, styles = 0, calls = 2;
for (const mesh of root.listMeshes()) {
  const name = mesh.getName(), [p] = mesh.listPrimitives(), count = p.getIndices().getCount() / 3;
  const material = doc.createMaterial(name).setMetallicFactor(0);
  p.setMaterial(material);
  if (name.startsWith('Body_Head')) {
    material.setBaseColorTexture(/Head[45]$/.test(name) ? extraFaces : face);
    heads = Math.max(heads, count);
  } else if (name.startsWith('Hair')) {
    material.setBaseColorTexture(hair);
    styles = Math.max(styles, count);
  } else {
    base += count;
    calls++;
  }
  if (name === 'Body') {
    const pos = p.getAttribute('POSITION');
    for (let i = 0; i < pos.getCount(); i++) {
      const [x,y,z] = pos.getElement(i, []), mm = Math.abs(x) * 1000;
      const offset = (a,b) => Math.min(1, Math.max(0, (mm-a)/(b-a)));
      if (y > 1.2) pos.setElement(i, [x + Math.sign(x)*(.006*offset(185,210)+.020*offset(210,465)+.018*offset(465,695)), y, z]);
    }
  }
}
// Match the normal on both sides of each interchangeable neck and crown.
const shared = new Map();
for (const mesh of root.listMeshes().filter(m => /^(Body|Hair)/.test(m.getName()))) {
  const [p] = mesh.listPrimitives(), position = p.getAttribute('POSITION'), normal = p.getAttribute('NORMAL');
  for (let i=0; i<position.getCount(); i++) {
    const xyz = position.getElement(i, []);
    // The tight rows at the lips also cross the much smoother back of
    // the skull. Use an ellipsoid there to avoid bands of alternating light.
    const [x,y,z] = xyz;
    if (mesh.getName().startsWith('Body_Head') && y>1.55 && z<-.024) {
      const dome = new Vector3(x*1.52,y-1.638,z+.007).normalize();
      const f = Math.min(1,(-z-.024)/.04,(y-1.55)/.025);
      const n = new Vector3().fromArray(normal.getElement(i, [])).lerp(dome,f).normalize();
      normal.setElement(i,n.toArray());
    }
    // The tight lip rows also fan out across the cheek. Soften their
    // normal changes behind the beard, preserving the actual ear folds.
    if (mesh.getName().startsWith('Body_Head') && y>1.543 && y<1.646 && Math.abs(z)<.061 && Math.abs(x)>.045) {
      const n = new Vector3().fromArray(normal.getElement(i, []));
      const ear = Math.max(0,Math.min(1,(.035-Math.abs(z+.007))/.015,(.044-Math.abs(y-1.617))/.016));
      const weight = Math.min(1,(.061-Math.abs(z))/.032,(y-1.543)/.022,(1.646-y)/.022);
      normal.setElement(i,n.lerp(new Vector3(x*1.6,y-1.616,z+.004).normalize(),.82*weight*(1-ear)).normalize().toArray());
    }
    if (xyz[1]<1.509 || xyz[1]>1.675) continue;
    const key = xyz.map(v=>Math.round(v*1e6)).join();
    if (!shared.has(key)) shared.set(key,[]);
    shared.get(key).push({ normal, i, mesh });
  }
}
for (const group of shared.values()) {
  if (!group.some(v=>v.mesh.getName()==='Body' || v.mesh.getName()==='Hair_Shaved')) continue;
  const n = new Vector3();
  for (const {normal,i,mesh} of group) {
    if (!/^Hair_(?!Shaved)/.test(mesh.getName())) n.add(new Vector3().fromArray(normal.getElement(i, [])));
  }
  for (const {normal,i} of group) normal.setElement(i,n.normalize().toArray());
}
const bytes = await io.writeBinary(doc);
console.log(`Basketball: <= ${base+heads+styles} triangles, <= ${calls} draws, ${bytes.length} bytes`);
if (base+heads+styles > 12000 || calls > 8 || bytes.length > 1500000) throw Error('Basketball budget exceeded');
await io.write('src/assets/characters/basket-player.glb', doc);
