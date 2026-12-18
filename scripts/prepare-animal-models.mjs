import {writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {dedup,prune,weld,simplify,resample,textureCompress} from '@gltf-transform/functions';
import {MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp';

const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);await MeshoptSimplifier.ready;
await mkdir('src/assets/animals',{recursive:true});
const audit=[];
const sources=[
  {id:'eagle',path:'artifacts/animals/source/eagle/source/eagle sketchfab.glb',archive:'eagle.zip',ratio:.7},
  {id:'eagle-alternative',path:'artifacts/animals/converted/eagle-animated.glb',archive:'animated-eagle.zip',ratio:1,preview:true},
];
for(const spec of sources){
  const doc=await io.read(spec.path),root=doc.getRoot();
  for(const mat of root.listMaterials())mat.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(.82);
  for(const mesh of root.listMeshes())for(const prim of mesh.listPrimitives())prim.setAttribute('COLOR_0',null);
  await doc.transform(prune(),weld(),simplify({simplifier:MeshoptSimplifier,ratio:spec.ratio,error:.006}),resample(),dedup(),prune(),
    textureCompress({encoder:sharp,resize:[512,512],targetFormat:'webp',quality:84}),prune());
  const bytes=await io.writeBinary(doc),triangles=root.listMeshes().flatMap(m=>m.listPrimitives()).reduce((n,p)=>n+(p.getIndices()?.getCount()??p.getAttribute('POSITION').getCount())/3,0);
  const output=spec.preview?'artifacts/animals/eagle-alternative.glb':`src/assets/animals/${spec.id}.glb`;
  await writeFile(output,bytes);
  audit.push({id:spec.id,sourceArchive:spec.archive,source:spec.path,output,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),triangles,
    animations:root.listAnimations().map(a=>({name:a.getName(),channels:a.listChannels().length})),textures:root.listTextures().length,
    changes:'Removed heavy detail maps; optimized geometry, animation and base-colour texture.'});
  console.log(`${spec.id}: ${triangles} triangles, ${(bytes.length/1024).toFixed(0)} KiB, ${root.listAnimations().length} animations`);
}
await writeFile('docs/animal-asset-audit.json',JSON.stringify({sourceFolder:'Downloads/new_animals',assets:audit,
  otherAssets:[{archive:'animated-rhinoceros-walking-animal-loop.zip',decision:'Not used: no rhinoceros event in the current game.'},{archive:'ultimate-animal-pack-100-animals-50-off.zip',decision:'The other animals are part of a merged static display; only the canine has usable skeletal animation.'}],
  license:'No license or attribution file was included in the supplied archives; original downloads remain unchanged.'},null,2)+'\n');
