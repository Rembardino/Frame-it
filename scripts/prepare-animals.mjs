// npm run animals:model [dog cow rabbit birds gull]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import sharp from 'sharp';

const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
const limits = { dog: 6000, cow: 6000, rabbit: 3500, birds: 400, gull: 3000 };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
mkdirSync('artifacts/astra', { recursive: true });
const ids = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(limits);
let total = 0;
for (const id of ids) {
  const raw = resolve('artifacts/astra/' + id + '.raw.glb');
  const log = execFileSync(blender, ['--background', '--factory-startup', '--python-exit-code', '1',
    '--python', 'scripts/blender/animals.py', '--', id, raw], { encoding: 'utf8' });
  if (!log.includes('glTF 2.0')) throw Error(log.slice(-1200));
  const doc = await io.read(raw), root = doc.getRoot(), [mesh] = root.listMeshes(), [p] = mesh.listPrimitives();
  // I giunti procedurali hanno assi paralleli a quelli della mesh anche a riposo.
  const skin = root.listSkins()[0];
  for (const j of skin.listJoints()) {
    const [x,y,z] = j.getTranslation();
    j.setRotation([0,0,0,1]).setTranslation([x,z,-y]);
  }
  skin.listJoints().forEach((j,i)=>{
    const [a,b,c] = j.getWorldTranslation();
    skin.getInverseBindMatrices().setElement(i,[1,0,0,0,0,1,0,0,0,0,1,0,-a,-b,-c,1]);
  });
  const triangles = p.getIndices().getCount()/3, bones = root.listSkins()[0].listJoints().length;
  // Tre righe di campioni di pelo/piumaggio, più collare, becco e mantello grigio.
  const w = ({birds:80, rabbit:172, cow:416, dog:384, gull:448})[id], parts = [];
  for (let k = 0; k < 12; k++) {
    const input = k < 9
      ? await sharp('scripts/blender/animals.webp').extract({ left: k%3*300, top: Math.floor(k/3)*300, width: 300, height: 300 }).resize(w).png().toBuffer()
      : await sharp({ create: { width: w, height: w, channels: 3, background: ['#078f9e','#f4ac21','#8996ad'][k-9] } }).png().toBuffer();
    parts.push({input, left: k%3*w, top: Math.floor(k/3)*w});
  }
  const pixels = i => sharp(parts[i].input).removeAlpha().raw().toBuffer();
  const tile = (data,width=w) => sharp(data,{raw:{width,height:w,channels:3}}).png().toBuffer();
  const fade = a => Math.max(0,Math.min(1,.5+a));
  // Ciocche direzionali, con passo e lunghezza variabili. Coordinate in mm.
  const tufts = (x,y) => {
    const t = x*.13+y*.09+1.6*Math.sin(x*.042-y*.037);
    return .52*Math.sin(t)+.3*Math.sin(2.31*t+.8*Math.cos(y*.11))+.18*Math.cos(3.75*t+x*.084);
  };
  const blend = a => fade(a)**2*(3-2*fade(a));
  if (id === 'gull') {
    if (p.listTargets().length!==1) throw Error('Missing folded wings');
    parts[11].input = await sharp(parts[6].input).linear([.61,.67,.76],[0,0,0]).png().toBuffer();
    const white = await pixels(6), grey = await pixels(11);
    for(let i=0;i<w*w;i++){
      const x=(i%w/w-.5)*530,y=(.9-Math.floor(i/w)/w)*420;
      const edge=Math.min(60-x-.45*(y-182),y-163+.12*x);
      const f=blend((edge+6*tufts(1.7*x,-2*y))/25);
      for(let j=3*i;j<3*i+3;j++)white[j]+=f*(grey[j]-white[j]);
    }
    parts[0].input=await tile(white);
    // Fascia bianca e punte delle primarie, senza stacchi tra triangoli.
    const dark=await pixels(4);
    for(let i=0;i<w*w;i++){
      const x=(i%w/w-.56)*411,z=Math.floor(i/w)/w*720;
      const d=z-481+.31*x+7*tufts(x,z);
      const black=blend(d/19), bar=blend((d+26)/22);
      const spot=blend((12-Math.hypot(x+95,(z-591)*.65))/8);
      for(let j=3*i;j<3*i+3;j++){
        const tip=dark[j]+spot*(white[j]-dark[j]);
        const mantle=blend((z-109+6*tufts(x,z))/82);
        const base=white[j]+mantle*(1-bar)*(grey[j]-white[j]);
        grey[j]=base+black*(tip-base);
      }
    }
    parts[11].input=await tile(grey);
  }
  if (id === 'cow') {
    // Bordo morbido dove il mantello sfuma nelle calze.
    const [hide,white,black,pink] = await Promise.all([3,1,4,5].map(pixels));
    for(let i=0;i<w*w;i++){
      const u=i%w/w,v=Math.floor(i/w)/w;
      const a=fade(Math.max((Math.abs(v-.5)-.31+.012*Math.sin(u*115))*14,(Math.abs(u-.5)-.32)*24));
      const hem=.57*blend((Math.abs(u-.5)-.303)/.074);
      for(let j=3*i;j<3*i+3;j++){
        const fur=white[j]+hem*([239,228,209][j%3]-white[j]);
        hide[j]+=Math.max(a,hem)*(fur-hide[j]);
      }
    }
    parts[3].input=await tile(hide);
    // Proiezione posteriore, con due macchie distinte ai lati della coda.
    const rump=Buffer.alloc(3*w*w);
    for(let i=0;i<w*w;i++){
      const z=(i%w/w-.5)*865,y=1020+(.51-Math.floor(i/w)/w)*982;
      const d=Math.hypot((Math.abs(z)-135+.16*(y-1150))/75,(y-1156-32*Math.sign(z))/160);
      const f=blend((1-d+.15*Math.sin(.046*y+.027*z)+.18*tufts(z,y))/.31);
      const fur=.3+.36*blend((y-893)/136)*blend((267-Math.abs(z))/96);
      const tuft=Math.exp(-((z/42)**2+((y-971)/157)**2))*(.84+.16*tufts(z,.25*y));
      for(let c=0;c<3;c++){
        const j=3*i+c,base=white[j]*fur+[239,228,209][c]*(1-fur);
        rump[j]=base+f*(black[j]-base)-tuft*[24,45,56][c];
      }
    }
    parts[6].input=await tile(rump);
    // Proiezione comune dal collo al labbro, inclusa la lista bianca.
    const head=Buffer.alloc(6*w*w);
    for(let i=0;i<2*w*w;i++){
      const u=i%(2*w),v=Math.floor(i/(2*w)),x=500+565*u/w,y=1490-900*v/w;
      const hair=12*Math.sin(x*.048+y*.064)+17*tufts(x,-y);
      const edge=Math.min(x-872+27*Math.sin(y*.023)+.06*(y-1120),y-872-.34*(x-840),1303-x-.46*(y-1150)+13*Math.sin(y*.031));
      const mask=blend((edge+hair)/52);
      const nose=blend((x-1405-.18*(y-1010)+11*Math.cos(y*.042)+hair*.44)/50);
      const lip=932+.0019*Math.max(0,1460-x)**2+5*Math.exp(-(((1598-x)/16)**2));
      const crease=fade((x-1355)/55)*Math.exp(-(((y-lip)/6)**2));
      const split=blend((y-936)/9)*blend((991-y)/42)*Math.exp(-(((x-1600)/5)**2));
      // La narice si assottiglia verso il centro e curva in basso.
      const t=(x-1506)/32;
      const r=Math.hypot(t,(y-1014+17*t*t+7*t)/Math.max(5,13-5*t));
      const hollow=blend((1-r)/.46), rim=Math.exp(-(((r-1.22)/.42)**2));
      for(let c=0;c<3;c++){
        const j=3*(v*w+u%w)+c,fur=white[j]+mask*(black[j]-white[j]);
        const skin=fur+nose*(pink[j]-fur)+rim*13;
        const shade=skin+hollow*([92,29,34][c]+44*r-skin);
        head[3*i+c]=Math.min(255,shade+Math.max(crease,.72*split)*([76,37,35][c]-shade));
      }
    }
    parts.push({input:await tile(head,w*2),left:0,top:3*w});
  }
  if (id === 'rabbit') {
    // Pelo più fine sul dorso, bavaglio crema, alone chiaro intorno all'occhio.
    const size=w*2, raw={width:size,height:size,channels:3};
    const fur = await sharp(parts[2].input).removeAlpha().raw().toBuffer();
    const white = await sharp(parts[1].input).removeAlpha().raw().toBuffer();
    const coat = Buffer.alloc(size*size*3);
    for(let i=0;i<size*size;i++){
      const u=i%size,v=Math.floor(i/size),x=u*530/size-258,y=348-v*380/size;
      const edge=Math.max(-195-x,Math.min(123-y,63-Math.abs(x-12)),Math.min(x-98,207-y,203-x),
        Math.min(x-177,216-y),19-Math.hypot(x-203,y-257));
      const f=Math.max(0,Math.min(1,.4+(edge+3*Math.sin(.63*x+.54*y))/18));
      const j=3*((v%w)*w+u%w);
      for(let c=0;c<3;c++){
        const brown=.58*fur[j+c]+.42*[146,93,49][c];
        coat[i*3+c]=brown+f*(white[j+c]-brown);
      }
    }
    parts[7].input=parts[4].input;
    parts.push({input:await sharp(coat,{raw}).png().toBuffer(),left:0,top:0});
  }
  if (id === 'dog') {
    // Proiezione laterale continua. Mescola le due pellicce anche sul bordo del bavaglio.
    const size = w*2, raw = {width:size,height:size,channels:3};
    const coat = async i => {
      const locks = await sharp(parts[i].input).resize(241,277).removeAlpha().png().toBuffer();
      return sharp(locks).extend({left:255,right:size-496,top:217,bottom:size-494,extendWith:'mirror'}).raw().toBuffer();
    };
    const [brown,white] = await Promise.all([coat(0),coat(1)]);
    const brownLocks = Buffer.from(brown);
    for (let i=0;i<size*size;i++) {
      const x = (i%size)*1120/size-620, y = 720-Math.floor(i/size)*760/size;
      const edge = Math.max(-480-x, (x>0?172:117)-y, 245-y-Math.abs(x)*.68,
        Math.min(x-107-(y-340)*.32, 500-y+(260-x)*.47), x-376-(y-542)*.19, Math.min(x-312,526-y));
      const f = blend((edge+8*Math.sin(x*.14-y*.065)+12*tufts(1.24*x,-1.3*y))/31);
      const eyebrow = .72*Math.max(0,Math.min(1,2-Math.hypot((x-341)/14,(y-603)/7)));
      for(let c=3*i;c<3*i+3;c++) {
        const u = Math.floor((i%size)*2.8+3*Math.sin(y*.086)+size)%size;
        const v = Math.floor(Math.floor(i/size)*1.9+3*Math.sin(x*.076)+size)%size;
        const base = .19*brown[c]+.34*brownLocks[3*(u+size*v)+c%3]+.47*[120,57,29][c%3];
        brown[c] = base+(white[c]-base)*f+eyebrow*([215,143,80][c%3]-base);
      }
    }
    parts[10].input=parts[0].input;
    parts[7].input=parts[4].input;
    parts.push({input:await sharp(brown,{raw}).png().toBuffer(),left:0,top:0});
  }
  const used={dog:[5,6,7,8,9,10],cow:[1,3,4,5,6,8],rabbit:[2,5,7,8],birds:[0,4,6,7,8],gull:[0,4,5,6,8,10,11]};
  const tiles=parts.filter((part,k)=>k>=12||used[id].includes(k));
  const bytes = await sharp({create:{width:w*3,height:w*4,channels:3,background:'white'}}).composite(tiles).webp({quality:78}).toBuffer();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const texture = doc.createTexture().setImage(bytes).setMimeType('image/webp');
  p.setMaterial(doc.createMaterial(id).setMetallicFactor(0).setRoughnessFactor(.82).setBaseColorTexture(texture));
  const data = await io.writeBinary(doc);
  console.log(id, triangles, 'triangles,', bones, 'bones,', data.length, 'bytes');
  if (triangles > limits[id] || bones > 35 || data.length > 350000 || root.listMeshes().length !== 1 || mesh.listPrimitives().length !== 1) throw Error(id+' budget');
  total += data.length;
  if (total > 1300000) throw Error('Total animal budget');
  writeFileSync('src/assets/animals/'+id+'.glb', data);
}
