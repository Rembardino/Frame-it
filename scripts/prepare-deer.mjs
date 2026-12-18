// Riduce il cervo fornito senza semplificare né scartare triangoli.
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { weld } from '@gltf-transform/functions';
import { Matrix4, Vector3 } from 'three';
import sharp from 'sharp';

export async function prepareDeer(src, dest) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const old = (await io.read(src)).getRoot(), skin = old.listSkins()[0];
  const joints = skin.listJoints();
  if (joints.length <= 35) return;
  const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene();
  const attr = (type,array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const names = [], rest = [], rig = doc.createSkin();
  const scale = 1.8/220.67;
  const point = v => new Vector3(v.z-23,v.y+1.072,-v.x).multiplyScalar(scale);
  const bone = (name,original,parent) => {
    const p = original ? point(new Vector3(...joints.find(j=>j.getName()===original).getWorldTranslation())) : new Vector3();
    const k = names.indexOf(parent);
    const node = doc.createNode(name).setTranslation(p.clone().sub(rest[k]??new Vector3()).toArray());
    (rig.listJoints()[k]??scene).addChild(node);
    names.push(name);rest.push(p);rig.addJoint(node);
  };
  bone('Root');
  bone('Chest','Chest','Root');
  bone('Neck','Neck1','Chest');
  bone('Head','Head','Neck');
  bone('Tail','Tail1','Root');
  const legs = ['FL','FR','BL','BR'];
  legs.forEach((side,i)=>['Hip','Knee','Heel','Foot'].forEach((label,k)=>
    bone(label+i,'Leg'+side+(k===3?'Ankle':k+1),'Root')));
  const ibm = rest.flatMap(p=>new Matrix4().makeTranslation(-p.x,-p.y,-p.z).toArray());
  rig.setInverseBindMatrices(attr('MAT4',new Float32Array(ibm)));
  const map = joints.map(j=>{
    const n=j.getName(), leg=/Leg(..)(1|2|3|Ankle|Digit)/.exec(n);
    if(leg)return 5+4*legs.indexOf(leg[1])+({'1':0,'2':1,'3':2,Ankle:3,Digit:3}[leg[2]]);
    if(/Tail/.test(n))return 4;
    if(/Neck/.test(n))return 2;
    if(/Chest|Collarbone|Spine2/.test(n))return 1;
    return /Root|Pelvis|Spine1/.test(n)?0:3;
  });
  const matrix = n=>new Matrix4().fromArray(n.getWorldMatrix());
  const transforms = joints.map((j,i)=>matrix(j).multiply(new Matrix4().fromArray(skin.getInverseBindMatrices().getElement(i,[]))));
  const pos=[],norm=[],uv=[],weights=[],indices=[],images=[];
  for(const node of old.listNodes().filter(n=>n.getMesh()).sort((a,b)=>+!!b.getSkin()-+!!a.getSkin())){
    const p=node.getMesh().listPrimitives()[0], body=!!node.getSkin();
    const texture=p.getMaterial().getBaseColorTexture();
    if(images.length<2)images.push({input:await sharp(texture.getImage()).resize(512,512).png().toBuffer(),top:0,left:body?0:512});
    const world=matrix(node), get=(key,i)=>p.getAttribute(key).getElement(i,[]);
    for(let i=0;i<p.getAttribute('POSITION').getCount();i++){
      const m=body?new Matrix4().multiplyScalar(0):world;
      const w=new Map();
      if(body){
        const ids=get('JOINTS_0',i);
        get('WEIGHTS_0',i).forEach((f,k)=>{
          if(!f)return;
          const j=ids[k],b=map[j];
          w.set(b,(w.get(b)??0)+f);
          const a=transforms[j].elements;
          for(let l=0;l<16;l++)m.elements[l]+=f*a[l];
        });
      }else w.set(3,1);
      const v=point(new Vector3(...get('POSITION',i)).applyMatrix4(m));
      const n=new Vector3(...get('NORMAL',i)).transformDirection(m);
      const [u,t]=get('TEXCOORD_0',i);
      pos.push(...v.toArray().map(x=>Math.round(x*1e5)/1e5));
      norm.push(...[n.z,n.y,-n.x]);
      uv.push((body?u:u+1)/2,t);
      const slots=[...w].sort((a,b)=>b[1]-a[1]);
      let sum=255;
      for(let k=3;k>=0;k--){
        const [j,f]=slots[k]??[0,0],value=k?Math.round(f*255):sum;
        weights.push(value);indices.push(j);sum-=value;
      }
    }
  }
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const pixels=await sharp({create:{width:1024,height:512,channels:3,background:'white'}}).composite(images).webp({quality:92}).toBuffer();
  const material=doc.createMaterial('deer').setMetallicFactor(0).setRoughnessFactor(.85)
    .setBaseColorTexture(doc.createTexture().setImage(pixels).setMimeType('image/webp'));
  const prim=doc.createPrimitive().setMaterial(material)
    .setAttribute('POSITION',attr('VEC3',new Float32Array(pos)))
    .setAttribute('NORMAL',attr('VEC3',new Float32Array(norm)))
    .setAttribute('TEXCOORD_0',attr('VEC2',new Float32Array(uv)))
    .setAttribute('WEIGHTS_0',attr('VEC4',new Uint8Array(weights)).setNormalized(true))
    .setAttribute('JOINTS_0',attr('VEC4',new Uint8Array(indices)));
  const bodyCount=old.listMeshes()[0].listPrimitives()[0].getAttribute('POSITION').getCount();
  scene.addChild(doc.createNode('deer').setExtras({bodyCount}).setMesh(doc.createMesh('deer').addPrimitive(prim)).setSkin(rig));
  await doc.transform(weld());
  const bytes=await io.writeBinary(doc);
  console.log('deer',prim.getIndices().getCount()/3,prim.getAttribute('POSITION').getCount(),bytes.length);
  if(bytes.length>900000 || prim.getIndices().getCount()!==pos.length/3)throw Error('Deer budget or topology');
  await io.write(dest,doc);
}
