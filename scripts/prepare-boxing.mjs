// npm run boxing:model. Keep all variants in one file and count only one head per fighter.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { Matrix4, Vector3 } from 'three';
import sharp from 'sharp';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const raw = resolve('artifacts/astra/boxing.raw.glb'), src = resolve('src/assets/characters/athlete-tee.glb');
mkdirSync('artifacts/astra', { recursive: true });
const log = execFileSync(blender, ['--background', '--factory-startup', '--python', 'scripts/blender/boxing.py', '--', src, raw], { encoding: 'utf8' });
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
const face = texture(readFileSync('scripts/blender/boxing-faces.webp'));
// Tangent-space relief on the same islands as the dynamic kit. Fade to
// flat over the gutters, including at the underarm and both inseams.
const size=1024;
const bell=x=>Math.exp(-x*x);
async function normalMap(heavy){
  const height=new Float32Array(size*size), pixels=Buffer.alloc(size*size*3);
  let seed=71;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let h=0;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    if(x<512){
      const u=Math.abs(x%256-128), a=x/480*Math.PI*2;
      if(y>30&&y<460&&u<107){
        const fade=Math.min(1,(107-u)/20,(460-y)/20,(y-30)/20);
        if(x<256){
          // Costal slips, sternum, lower pectoral fold, tendinous intersections.
          h=(heavy?1.65:2.4)*bell((u-76)/19)*Math.cos(.16*y+.22*u)*bell((y-290)/65)
            -3.2*bell(u/4)*bell((y-260)/162)
            -1.65*bell((y-226+15*bell(u/17)+.46*Math.max(0,u-70))/7)*bell((u-49)/43)
            +1.25*bell((u-53)/4)*bell((y-193)/4);
          if(heavy)h+=1.8*bell((u-21)/18)*bell((y-286)/21)-1.4*bell(u/6)*bell((y-394)/60);
          else h+=2.6*bell((u-20)/17)*Math.cos((y+.14*u-303)*.104)*bell((y-347)/97)
            -2.35*bell((u-41+.045*(y-330))/5)*bell((y-348)/88);
        }else{
          h=-3.6*bell(u/5)+2.7*bell((u-16)/8)-2.4*bell((u-56+.22*(y-177))/7)*bell((y-188)/68)
            +2.6*bell((u-78+.26*(y-243))/15)*bell((y-230)/96)
            +2.3*bell((u-16-.5*(y-30))/12)*bell((y-74)/45);
        }
        h*=fade;
      }
      if(y>542&&y<762){
        const vein=137+Math.sin(y*.038)*17+4*Math.sin(y*.097);
        h=(1.12*bell((x-vein)/2.3)+.66*bell((x-vein+.50*(y-703))/2)*bell((y-666)/36)
          +2.1*Math.cos(4*a+y*.017)*bell((y-686)/46)
          -2.9*bell((y-589+11*Math.cos(a))/6)*bell((x-130)/82))*Math.min(1,(y-542)/18,(762-y)/18);
        if(heavy)h-=3.4*bell((y-590+9*Math.cos(a))/7)*bell((x-249)/90)
          +2.6*bell((x-313+.65*(y-611))/11)*bell((y-610)/28);
      }
      if(x>=278&&x<=494&&y>=821&&y<=957){
        const d=Math.abs(x-386), t=(957-y)/136;
        h=(3.1*bell((d-11-5*t)/6)-1.9*bell(d/4)+2.2*bell((d-91+43*t)/7)
          +2.8*bell(d/6)*bell((y-937)/12));
      }
      h+=(seed/4294967296-.5)*.24;
    }else if(x>=524&&y<448){
      h=(1.34*Math.sin(x*.17+Math.sin(y*.027+x*.08))+.7*Math.sin(x*.32+y*.024))*bell((y-60)/190);
    }else if(x>=524&&y<554)h=.6*Math.sin(x*1.14)+.46*Math.cos(y*.68);
    else if(x>780)h=(seed/4294967296-.5)*.44;
    height[y*size+x]=h;
  }
  for(let i=0;i<height.length;i++){
    // Fade the normal itself along the neck seam. Fading the height
    // before differentiation would leave a bright horizontal ridge.
    const x=i%size, y=Math.floor(i/size);
    const neck=x>=277&&x<=495&&y>=820&&y<=958;
    const gain=neck?Math.max(0,Math.min(1,(y-823)/27,(955-y)/27)):1;
    const n=new Vector3(((height[i-1]||0)-(height[i+1]||0))*gain,
      ((height[i+size]||0)-(height[i-size]||0))*gain*(neck?.46:1),2);
    if(x>=256&&x<512&&y<76)n.y*=Math.max(0,(y-33)/43);
    n.normalize();
    n.toArray().forEach((v,k)=>pixels[3*i+k]=Math.round(127.5*(1+v)));
  }
  return texture(await sharp(pixels,{raw:{width:size,height:size,channels:3}}).webp({quality:87}).toBuffer());
}
const relief=await normalMap(false), heavyweight=await normalMap(true);
let base=0, heads=0, calls=1;
for(const node of root.listNodes()){
  const mesh=node.getMesh();
  if(!mesh)continue;
  const name=mesh.getName(), [p]=mesh.listPrimitives(), count=p.getIndices().getCount()/3;
  const material=doc.createMaterial(name).setMetallicFactor(0);
  p.setMaterial(material);
  if(name.startsWith('Body_Head')){
    material.setBaseColorTexture(face);
    heads=Math.max(heads,count);
  }else{
    // Both maps share the kit islands. The gloves carry the standard map.
    material.setNormalTexture(name.startsWith('Gear_')?relief:heavyweight);
    base+=count;
    calls++;
    if(name.startsWith('Gear_')){
      node.setSkin(null);
      for(const key of ['JOINTS_0','WEIGHTS_0'])p.getAttribute(key).dispose();
      joints.find(j=>j.getName()===name.slice(5)+'Hand').addChild(node);
    }
  }
}
// Match normals across the UV cuts in the arms, shoulders and legs,
// as well as both sides of each interchangeable neck and crown.
const shared = new Map();
for (const mesh of root.listMeshes().filter(m => /^Body/.test(m.getName()))) {
  const [p] = mesh.listPrimitives(), position = p.getAttribute('POSITION'), normal = p.getAttribute('NORMAL');
  for (let i=0; i<position.getCount(); i++) {
    const xyz = position.getElement(i, []);
    // The tight rows at the lips also cross the much smoother back of
    // the skull. Use an ellipsoid there to avoid bands of alternating light.
    const [x,y,z] = xyz;
    const v=p.getAttribute('TEXCOORD_0').getElement(i, [])[1];
    if (v>1.5 && v!==3) continue;
    if (mesh.getName().startsWith('Body_Head') && y>1.557 && z<-.024) {
      const dome = new Vector3(x*1.64,y-1.638,z+.009).normalize();
      const f = Math.min(1,(-z-.024)/.04,(y-1.557)/.042);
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
    if (y<1.47 && mesh.getName().startsWith('Body_Head')) continue;
    // Soften the short transition from the mastoid to the occiput.
    if (y>1.515 && y<1.59 && z<.014) {
      const t=Math.max(0,1-Math.abs(y-1.552)/.037)*Math.min(1,(.014-z)/.023);
      const n=new Vector3().fromArray(normal.getElement(i, []));
      const arc=new Vector3(x, (1.544-y)*.8, z+.012).normalize();
      normal.setElement(i,n.lerp(arc,.73*t).normalize().toArray());
    }
    const key = xyz.map(v=>Math.round(v*1e6)).join();
    if (!shared.has(key)) shared.set(key,[]);
    shared.get(key).push({ normal, i });
  }
}
for (const group of shared.values()) {
  if (group.length<2) continue;
  const n = new Vector3();
  for (const {normal,i} of group) n.add(new Vector3().fromArray(normal.getElement(i, [])));
  for (const {normal,i} of group) normal.setElement(i,n.normalize().toArray());
}
// Store absolute rest attributes. Live morphs would expand the bounding
// box used for player height, and run in every colour and shadow pass.
const body=root.listMeshes().find(m=>m.getName()==='Body_Shorts_Socks_Shoes');
const [p]=body.listPrimitives();
if(p.listTargets().length!==2)throw Error('Missing heavyweight shapes');
for(const [index,target] of p.listTargets().entries()){
  const suffix=['KORD','ZENO'][index];
  const position=target.getAttribute('POSITION'),normal=target.getAttribute('NORMAL');
  for(const [key,a] of [['POSITION',position],['NORMAL',normal]]){
    const base=p.getAttribute(key).getArray(), values=a.getArray();
    for(let i=0;i<values.length;i++)values[i]+=base[i];
    // At the nape the base normals have already been eased into the head.
    if(key==='NORMAL'){
      const n=new Vector3();
      for(let i=0;i<values.length;i+=3)n.fromArray(values,i).normalize().toArray(values,i);
    }
    p.setAttribute('_'+suffix+'_'+key,a.setSparse(false));
  }
  for(const group of shared.values()){
    const vertices=group.filter(v=>v.normal===p.getAttribute('NORMAL'));
    if(!vertices.length||group.length<2)continue;
    const n=new Vector3();
    for(const {i} of vertices)n.add(new Vector3().fromArray(normal.getElement(i,[])));
    if(vertices.length!==group.length)n.fromArray(vertices[0].normal.getElement(vertices[0].i,[]));
    for(const {i} of vertices)normal.setElement(i,n.normalize().toArray());
  }
  p.removeTarget(target);
  target.dispose();
}
body.setWeights([]).setExtras({});
// The back of the deltoid fans over the scapula when the humerus comes
// forward. Blend its downward-facing normals into the side of the ribs.
for(const suffix of ['','_KORD_','_ZENO_']){
  const pos=p.getAttribute(suffix+'POSITION'), normals=p.getAttribute(suffix+'NORMAL');
  for(let i=0;i<pos.getCount();i++){
    const [x,y,z]=pos.getElement(i,[]);
    if(y<1.22||y>1.52||Math.abs(x)<.095||Math.abs(x)>.33||z>.045)continue;
    const w=bell((Math.abs(x)-.212)/.065)*bell((y-1.365)/.088)*bell((z+.077)/.083);
    const normal=new Vector3().fromArray(normals.getElement(i,[]));
    const side=new Vector3(Math.sign(x),.4,-.14).normalize();
    normals.setElement(i,normal.lerp(side,.80*w).normalize().toArray());
  }
}
const bytes = await io.writeBinary(doc);
console.log(`Boxing: <= ${base+heads} triangles, ${calls} draws + ${calls} shadows, ${bytes.length} bytes`);
if (base+heads > 22000 || calls * 2 > 8 || bytes.length > 2000000) throw Error('Boxing budget exceeded');
await io.write('src/assets/characters/boxing-player.glb', doc);
