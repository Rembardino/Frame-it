// npm run football:model. Keep all variants in one file and count only one head and haircut per player.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { Matrix4, Vector3 } from 'three';
import sharp from 'sharp';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const raw = resolve('artifacts/astra/football.raw.glb'), src = resolve('src/assets/characters/athlete-tee.glb');
mkdirSync('artifacts/astra', { recursive: true });
const log = execFileSync(blender, ['--background', '--factory-startup', '--python', 'scripts/blender/football.py', '--', src, raw], { encoding: 'utf8' });
if (!log.includes('exported ')) throw Error(log.slice(-2000));

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(raw), original = await io.read(src);
const root = doc.getRoot(), skin = root.listSkins()[0];
const byName = new Map(original.getRoot().listNodes().map(n => [n.getName(), n]));
const joints = skin.listJoints();
if (joints.length !== byName.size - original.getRoot().listMeshes().length - 1) throw Error('Rig size changed');
// Restore even the roll of the terminal finger bones.
for (const joint of joints) {
  const ref = byName.get(joint.getName());
  if (!ref || ref.getParentNode()?.getName() !== joint.getParentNode()?.getName()) throw Error(joint.getName());
  joint.setTranslation(ref.getTranslation()).setRotation(ref.getRotation()).setScale(ref.getScale());
}
joints.forEach((j, i) => skin.getInverseBindMatrices().setElement(i, new Matrix4().fromArray(j.getWorldMatrix()).invert().toArray()));

doc.createExtension(EXTTextureWebP).setRequired(true);
const texture = bytes => doc.createTexture().setImage(bytes).setMimeType('image/webp');
const atlas = readFileSync('scripts/blender/football-faces.webp');
const face = texture(atlas);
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
    material.setBaseColorTexture(face);
    heads = Math.max(heads, count);
  } else if (name.startsWith('Hair')) {
    material.setBaseColorTexture(hair);
    styles = Math.max(styles, count);
  } else {
    base += count;
    calls++;
  }
}
// Match normals across the UV cuts in the sleeves, shoulders and legs,
// as well as both sides of each interchangeable neck and crown.
const shared = new Map();
for (const mesh of root.listMeshes().filter(m => /^(Body|Hair)/.test(m.getName()))) {
  const [p] = mesh.listPrimitives(), position = p.getAttribute('POSITION'), normal = p.getAttribute('NORMAL');
  for (let i=0; i<position.getCount(); i++) {
    const xyz = position.getElement(i, []);
    // The tight rows at the lips also cross the much smoother back of
    // the skull. Use an ellipsoid there to avoid bands of alternating light.
    const [x,y,z] = xyz;
    if (mesh.getName().startsWith('Body_Head') && p.getAttribute('TEXCOORD_0').getElement(i, [])[1]>1.5) continue;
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
      const weight = Math.min(1,(.061-Math.abs(z))/.032,(y-1.543)/.022,(1.646-y)/.022);
      normal.setElement(i,n.lerp(new Vector3(x*1.6,y-1.616,z+.004).normalize(),.82*weight).normalize().toArray());
    }
    const cloth = mesh.getName().includes('Shirt');
    if (cloth ? y<.08 || (y>1.16 && Math.abs(x)>.69) : y<1.509 || y>1.675) continue;
    const key = xyz.map(v=>Math.round(v*1e6)).join();
    if (!shared.has(key)) shared.set(key,[]);
    shared.get(key).push({ normal, i, mesh });
  }
}
for (const group of shared.values()) {
  if (group.length<2) continue;
  if (!group.some(v=>v.mesh.getName()==='Body_Shirt_Shorts_Socks_Shoes' || v.mesh.getName()==='Hair_Shaved')) continue;
  const n = new Vector3();
  for (const {normal,i,mesh} of group) {
    if (!/^Hair_(?!Shaved)/.test(mesh.getName())) n.add(new Vector3().fromArray(normal.getElement(i, [])));
  }
  for (const {normal,i} of group) normal.setElement(i,n.normalize().toArray());
}
const bytes = await io.writeBinary(doc);
console.log(`Football: <= ${base+heads+styles} triangles, ${calls} draws + ${calls} shadows, ${bytes.length} bytes`);
if (base+heads+styles > 9000 || calls * 2 > 6 || bytes.length+atlas.length > 1400000) throw Error('Football budget exceeded');
await io.write('src/assets/characters/football-player.glb', doc);
