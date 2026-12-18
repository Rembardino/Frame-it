// Bake against the original bind matrices. Do not round-trip the rig through Blender.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { Matrix4 } from 'three';
import sharp from 'sharp';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const raw = resolve('artifacts/astra/stands.json');
mkdirSync('artifacts/astra', { recursive: true });
const log = execFileSync(blender, ['--background', '--factory-startup', '--python-exit-code', '1',
  '--python', 'scripts/blender/stands.py', '--', raw], { encoding: 'utf8' });
console.log(log.split('\n').find(line => line.includes('exported')));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read('src/assets/characters/crowd.glb'), root = doc.getRoot();
const skin = root.listNodes().find(n => n.getName() === 'Ch38_Body').getSkin();
const inverse = Array.from(skin.getInverseBindMatrices().getArray());
for (const n of root.listNodes()) {
  if (!n.getMesh() && n.getParentNode() && !skin.listJoints().includes(n)) {
    skin.addJoint(n);
    inverse.push(...new Matrix4().fromArray(n.getWorldMatrix()).invert().elements);
  }
}
skin.getInverseBindMatrices().setArray(new Float32Array(inverse));
const joints = skin.listJoints().map(j => j.getName()), parent = root.listNodes().find(n => n.getName() === 'RootNode');
for (const n of root.listNodes()) if (n.getMesh()) n.dispose();
for (const list of [root.listMeshes(), root.listSkins(), root.listMaterials(), root.listTextures(), root.listAccessors()])
  for (const item of list) if (item !== skin && item !== skin.getInverseBindMatrices()) item.dispose();
doc.createExtension(EXTTextureWebP).setRequired(true);
const atlas = await sharp('scripts/blender/basket-faces.webp').resize(512).webp({quality: 84}).toBuffer();
const faces = doc.createTexture().setMimeType('image/webp').setImage(atlas);
const attr = (type, array) => doc.createAccessor().setBuffer(root.listBuffers()[0]).setType(type).setArray(array);
for (const [name, part] of Object.entries(JSON.parse(readFileSync(raw, 'utf8')))) {
  const ids = [], weights = [];
  for (const [a,b,t] of part.weights) {
    if (!joints.includes(a) || !joints.includes(b)) throw Error(a+' '+b);
    ids.push(joints.indexOf(a),joints.indexOf(b),0,0);
    weights.push(1-t,t,0,0);
  }
  const mat = doc.createMaterial();
  if (name === 'Portrait') mat.setBaseColorTexture(faces);
  const prim = doc.createPrimitive().setMaterial(mat)
    .setIndices(attr('SCALAR', new Uint16Array(part.indices.flat())))
    .setAttribute('POSITION', attr('VEC3', new Float32Array(part.points.flat())))
    .setAttribute('TEXCOORD_0', attr('VEC2', new Float32Array(part.uv.flat())))
    .setAttribute('JOINTS_0', attr('VEC4', new Uint16Array(ids)))
    .setAttribute('WEIGHTS_0', attr('VEC4', new Float32Array(weights)));
  parent.addChild(doc.createNode(name).setSkin(skin).setMesh(doc.createMesh(name).addPrimitive(prim)));
}
await io.write('src/assets/characters/supporters.glb', doc);
