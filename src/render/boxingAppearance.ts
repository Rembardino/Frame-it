import * as THREE from 'three';
import type { Actor } from '../sim/match';
import type { TeamKit } from '../teams';

type Piece = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const names=['VOLT','RIVO','KORD','ASTA','TORQ','ZENO'];
const cuts=['Curls','Fade','Shaved','Cornrows','Buzz','Crop'];
const tones=[0x724436,0xa36747,0xb87a60,0x854d38,0xb77651,0x9c5e42];
const source=[0x714939,0x986955,0xaa7565,0x855140,0xab7867,0x99624b];
const css=(n:number)=>'#'+n.toString(16).padStart(6,'0');

/** Fascia dei pantaloncini da boxe: chiara sui colori scuri, scura su quelli chiari. */
const bandColour=(shorts: number,gloves?: number)=>{
  const far=gloves!==undefined&&Math.abs((gloves>>16)-(shorts>>16))+Math.abs(((gloves>>8)&255)-((shorts>>8)&255))+Math.abs((gloves&255)-(shorts&255))>90;
  // Del colore dei guantoni quando si stacca dai pantaloncini; altrimenti chiara sugli scuri e scura sui chiari.
  return far?gloves!:((shorts>>16)*.3+((shorts>>8)&255)*.59+(shorts&255)*.11)>150?0x1b1e26:0xf3f0e6;
};

function printKit(ctx: CanvasRenderingContext2D, kit: TeamKit, face: number, tone: number) {
  const panel=css(kit.shorts), glove=css(kit.shirt), band=css(bandColour(kit.shorts,kit.shirt));
  const white='#eee8dc', ink='#161321', boot=face%2?'#192039':'#64162c';
  const rect=(color:string,x:number,y:number,w:number,h:number)=>{
    ctx.fillStyle=color;ctx.fillRect(x,y,w,h);
  };
  const line=(color:string,width:number,x:number,y:number,u:number,v:number)=>{
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  };
  rect(css(tone),0,0,1024,1024);
  // Upper arm ink is contained inside the arm island, mirrored on the two sides.
  if(face===2||face===3||face===5){
    ctx.save();ctx.translate(211,582);
    ctx.fillStyle='#101629dc';
    for(const y of [-18,0]){
      ctx.beginPath();ctx.moveTo(-54,y);ctx.lineTo(0,y+11);ctx.lineTo(54,y);
      ctx.lineTo(0,y+23);ctx.closePath();ctx.fill();
    }
    ctx.restore();
  }
  rect(panel,516,0,508,448);
  for(const x of [536,1004]){
    rect(band,x-25,0,50,448);
    for(const d of [-32,30])rect(band,x+d,0,3,448);
  }
  rect(band,516,414,508,34);rect('#16102178',516,423,508,5);
  rect(band,516,448,508,108);
  for(let y=463;y<548;y+=13)rect('#140b2535',516,y,508,2);
  rect(ink,705,473,130,57);
  ctx.fillStyle=white;ctx.textAlign='center';ctx.font='900 43px Arial';ctx.fillText(names[face],770,517,116);
  const lace=(x:number,y:number,pitch:number,n:number,w:number)=>{
    for(let j=0;j<n;j++,y+=pitch){
      for(const s of [-1,1]){
        rect(ink,x+s*w-4,y-4,8,8);
        line('#080913ba',6,x+s*w,y+2,x-s*w,y+pitch+2);
        line(white,3,x+s*w,y,x-s*w,y+pitch);
      }
    }
  };
  rect(boot,516,556,258,468);
  rect(css(kit.socks),516,556,258,81);
  for(let y=573;y<638;y+=9)rect('#28132a35',516,y,258,2);
  rect(band,516,636,258,10);
  rect(ink,619,646,54,277);
  for(const s of [-1,1]){
    line(band,7,646+s*82,650,646+s*40,940);
    line('#ffffff89',2,646+s*74,650,646+s*32,940);
    line(ink,7,646+s*31,646,646+s*35,936);
  }
  lace(646,665,22,11,21);
  rect(ink,516,979,258,45);rect(white,516,985,258,9);rect(band,516,994,258,3);
  rect(glove,778,556,246,468);
  for(const x of [850,950]){
    rect('#220f2585',x,556,3,303);rect('#fffff354',x+3,556,1,303);
    for(let y=570;y<850;y+=7)rect('#ffffff72',x-2,y,1,4);
  }
  for(const y of [749,856,863,960])rect('#16091578',778,y,246,4);
  rect(white,778,894,246,34);
  rect(white,778,970,246,54);
  for(let y=972;y<1024;y+=7)rect('#34232147',778,y,246,2);
  rect(ink,881,865,38,98);lace(900,871,14,6,14);
}

// Deform the same rest profile on both sides of each material boundary.
function build(g: THREE.BufferGeometry, face: number) {
  const shape=face%3;
  for(const name of ['kord','zeno']){
    for(const key of ['position','normal']){
      const attr='_'+name+'_'+key;
      if(name===names[face].toLowerCase())g.setAttribute(key,g.getAttribute(attr));
      g.deleteAttribute(attr);
    }
  }
  if(shape===2){
    g.computeBoundingSphere();
    return;
  }
  const p=g.getAttribute('position'), smooth=THREE.MathUtils.smoothstep;
  const bulk=shape===0?-.14:.13;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i), y=p.getY(i), z=p.getZ(i), u=Math.abs(x);
    const chest=smooth(y,.72,1.24)*(1-smooth(y,1.42,1.50));
    const arm=smooth(y,1.13,1.31)*smooth(u,.14,.27)*(1-smooth(u,.48,.65));
    const waist=Math.exp(-(((y-1.07)/.19)**2))*(1-smooth(y,1.31,1.44));
    const mass=shape===0?-.08:.015;
    const dx=.18*bulk*chest*smooth(u,0,.19)*(1-smooth(u,.19,.38))+mass*waist*u;
    const dz=bulk*(chest*(1-arm)+arm)+mass*waist*(z>0?1.64:.78);
    const depth=(z+.023)*(1+dz)-.023;
    p.setXYZ(i,x+Math.sign(x)*dx,y+(y-1.42)*arm*bulk,depth);
  }
  p.needsUpdate=true;
}

export class BoxingAppearance {
  private body: Piece;
  private face: Piece;
  private heads: THREE.BufferGeometry[]=[];
  private original: THREE.BufferGeometry;
  private relief: THREE.Texture;
  private heavyRelief: THREE.Texture;
  private ctx=document.createElement('canvas').getContext('2d')!;
  private wear=new THREE.Vector4();
  private style=new THREE.Vector4();
  private sample=new THREE.Color();
  private current=NaN;

  constructor(private model: THREE.Group, actor: Actor, private kit: TeamKit, norm: number, private mouth: THREE.Vector3) {
    this.body=model.getObjectByName('Body_Shorts_Socks_Shoes') as Piece;
    this.original=this.body.geometry;
    this.heavyRelief=this.body.material.normalMap!;
    this.relief=(model.getObjectByName('Gear_Left') as Piece).material.normalMap!;
    this.face=model.getObjectByName('Body_Head0') as Piece;
    for(let i=0;i<6;i++){
      const m=model.getObjectByName('Body_Head'+i) as Piece;
      this.heads.push(m.geometry);
      if(i)m.removeFromParent();
    }
    this.ctx.canvas.width=this.ctx.canvas.height=1024;
    const map=new THREE.CanvasTexture(this.ctx.canvas);
    map.colorSpace=THREE.SRGBColorSpace;map.flipY=false;
    for(const side of ['Left','Right']){
      const m=model.getObjectByName('Gear_'+side) as Piece;
      m.name='team-glove';m.castShadow=true;m.scale.setScalar(1/norm);
      m.material=m.material.clone();m.material.map=map;m.material.normalScale.setScalar(.4);m.material.roughness=.44;
    }
    for(const m of [this.body,this.face]){
      m.castShadow=true;m.frustumCulled=false;
      m.material=m.material.clone();
      if(m===this.body)m.material.map=map;
      this.skin(m.material,m===this.face);
    }
    this.setKit(actor,kit);
  }

  setKit(a: Actor, kit: TeamKit) {
    this.kit=kit;
    this.current=NaN;
    this.apply(a);
  }

  apply(a: Actor) {
    const look=a.appearance??0;
    if(this.current===look)return;
    this.current=look;
    // Disjoint pools by corner guarantee different faces even in a mirror fixture.
    const seed=Array.from(this.kit.id).reduce((n,c)=>n+c.charCodeAt(0),0);
    const face=2*((seed+look+a.id+2)%3)+a.team;
    const shape=face%3;
    this.face.geometry=this.heads[face];this.face.name='Body_Head'+face;
    if(this.body.geometry!==this.original)this.body.geometry.dispose();
    this.body.geometry=this.original.clone();
    build(this.body.geometry,face);
    const tone=this.face.material.color.setHex(tones[face]).multiplyScalar(.73);
    this.sample.setHex(source[face]);
    this.body.material.normalMap=shape===2?this.heavyRelief:this.relief;
    this.body.material.normalScale.setScalar(.88);
    this.style.set([1,1,0,.92,.89,1][face],[11,22,16,18,24,17][face],[.3,.12,.97,.45,.12,.96][face],face);
    this.model.userData.hairstyle=cuts[face];
    this.model.userData.appearance={face,skin:tone.getHex(),build:shape};
    printKit(this.ctx,this.kit,face,tone.getHex());
    this.body.material.map!.needsUpdate=true;
  }

  update(a: Actor, time: number, score: readonly number[]) {
    const hits=score[1-a.team];
    const gasp=(a.animationCatalog??3)>=9 && a.pose==='recoil' && /Body|Kidney/.test(a.gesture??'')
      ? THREE.MathUtils.smoothstep(a.poseTime,0,.08)*(1-THREE.MathUtils.smoothstep(a.poseTime,.16,.46)) : 0;
    this.wear.set(Math.min(1,time/95),Math.min(1,hits/12),
      hits>score[a.team]?THREE.MathUtils.smoothstep(hits,2,9):0,Math.max(gasp,(this.mouth.y-1)/3.4));
  }

  private skin(mat: THREE.MeshStandardMaterial, face: boolean) {
    mat.customProgramCacheKey=()=>face?'boxing-head':'boxing-body';
    mat.onBeforeCompile=shader=>{
      shader.uniforms.wear={value:this.wear};
      shader.uniforms.cut={value:this.style};
      shader.uniforms.sourceTone={value:this.sample};
      shader.vertexShader='varying vec3 rest;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        rest=position;
      `);
      shader.fragmentShader='varying vec3 rest; uniform vec4 wear, cut; uniform vec3 sourceTone;\n'+
        shader.fragmentShader.replace('#include <map_fragment>',`
          #include <map_fragment>
          vec3 p=rest*1000.+vec3(0.,13.,0.);
          float x=abs(p.x);
          float damp=wear.x;
          float noiseSkin=fract(52.982*fract(dot(floor(p*1.6),vec3(.06711,.00584,.0813))))-.5;
          float gloss=0.;
          float matte=0.;
          ${face?`
          bool ear=vMapUv.y>1.5 && vMapUv.y<2.5;
          float front=smoothstep(39.,77.,p.z);
          float temple=smoothstep(1642.,1668.,p.y)*smoothstep(41.,66.,x);
          float portrait=front*(1.-temple)*(1.-smoothstep(1661.,1686.,p.y))*smoothstep(1525.,1546.,p.y);
          float jaw=1599.-.47*(p.z-37.)+noiseSkin*8.;
          float beard=cut.z*smoothstep(-1.,34.,p.z)*smoothstep(48.,68.,length(p.xz))
                     *(1.-smoothstep(jaw-9.,jaw+9.,p.y));
          vec3 hair=vec3(.011,.007,.006)*(1.+noiseSkin*.82);
          vec3 skinTint=mix(diffuse,hair,beard);
          diffuseColor.rgb=ear?diffuse*vMapUv.x:mix(skinTint,diffuse*pow(max(diffuseColor.rgb/(sourceTone*diffuse),vec3(.001)),vec3(.76)),portrait);
          float line=1598.+58.*smoothstep(-114.,-17.,p.z)+35.*smoothstep(14.,65.,p.z);
          line+=smoothstep(40.,61.,p.z)*(11.*smoothstep(33.,58.,x)-4.*smoothstep(0.,32.,x));
          line-=27.*exp(-pow(abs(p.z-16.)/10.,2.))*smoothstep(56.,70.,x);
          // Broken tips swept from the crown. Each short stroke has a
          // different length and value, anchored in unposed coordinates.
          float flow=p.x+.09*p.z+4.*sin(.033*p.z+.018*p.x);
          float strand=floor(flow*1.62);
          float along=(p.z+.87*p.y)*.23+fract(strand*.75487);
          float ink=fract(52.982*fract(dot(vec2(strand,floor(along)),vec2(.06711,.00584))));
          float rim=p.y-line+noiseSkin*9.+(ink-.5)*5.;
          float density=smoothstep(-9.,cut.y+14.*(1.-smoothstep(20.,68.,p.z)),rim);
          float fuzz=ear?0.:cut.x*density;
          if(vMapUv.y>3.5)fuzz=1.;
          float grain=(ink-.5)*.79+noiseSkin*.20;
          if(cut.w<.5)grain=.48*sin(p.x*.62+sin(p.z*.51))*cos(p.z*.61+p.y*.46)+noiseSkin*.74;
          if(vMapUv.y>3.5)grain+=.28-.7*abs(vMapUv.x-.5);
          diffuseColor.rgb=mix(diffuseColor.rgb,hair*(.97+grain),fuzz);
          matte=max(fuzz,beard*.8);
          float cheek=front*exp(-dot((vec2(x,p.y)-vec2(48.,1625.))/26.,(vec2(x,p.y)-vec2(48.,1625.))/26.));
          diffuseColor.rgb*=1.+vec3(.18,-.27,-.23)*cheek*wear.y;
          float bruise=length((p.xy-vec2(-36.,1655.))*vec2(.55,1.));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.086,.015,.013),front*wear.z*(1.-smoothstep(1.,13.,bruise))*.82);
          float scar=abs(p.y-1664.-.24*(p.x+38.));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.11,.009,.006),front*wear.z*(1.-smoothstep(.5,1.85,scar))*(1.-smoothstep(6.,10.,abs(p.x+38.))));
          float brow=smoothstep(1648.,1670.,p.y)*(1.-smoothstep(1692.,1716.,p.y));
          float nose=smoothstep(84.,103.,p.z)*(1.-smoothstep(9.,24.,x));
          gloss=front*max(brow,nose);
          float lips=length(vec2(x/24.,(p.y-1581.)/max(.01,wear.w*11.)));
          if(front>.8 && lips<1. && wear.w>.05)diffuseColor.rgb=mix(vec3(.015,.002,.001),vec3(.71,.74,.66),1.-smoothstep(.58,.8,lips));
          `:`
          bool skin=vMapUv.x<.5;
          float rib=exp(-pow(abs(p.y-1220.)/73.,2.)-pow(abs(x-117.)/49.,2.))*smoothstep(-56.,51.,p.z);
          if(skin){
            float chest=smoothstep(1260.,1360.,p.y)*(1.-smoothstep(1430.,1490.,p.y))*smoothstep(20.,100.,p.z);
            float shoulder=smoothstep(119.,187.,x)*(1.-smoothstep(255.,370.,x))*smoothstep(1320.,1450.,p.y);
            gloss=max(chest,shoulder);
            float areola=1.-smoothstep(5.,10.,length((vMapUv*1024.-vec2(128.,193.))*vec2(1.6,.92)-vec2(sign(p.x)*84.8,0.)));
            diffuseColor.rgb*=1.+vec3(.23,-.33,-.28)*rib*wear.y-vec3(.24,.41,.38)*areola;
          }
          `}
          ${face?'':'if(skin)'}diffuseColor.rgb*=1.+noiseSkin*.065;
        `).replace('#include <roughnessmap_fragment>',`
          #include <roughnessmap_fragment>
          // A sparse film on warm areas. Anchor beads to the surface
          // so that highlights do not swim during a replay.
          float bead=smoothstep(.19,.48,noiseSkin);
          float wet=damp*gloss;
          roughnessFactor=mix(.62+noiseSkin*.072-wet*(.12+.18*bead),.89,matte);
          ${face?'':'if(!skin)roughnessFactor=vMapUv.y<.54?.42:.58;'}
        `).replace('#include <lights_physical_fragment>',`
          #include <lights_physical_fragment>
          material.specularColorBlended*=1.+wet*(.75*bead-.19);
          ${face?`material.specularColorBlended*=1.-.81*fuzz;
          material.specularF90*=1.-.8*fuzz;`:''}
        `).replace('#include <emissivemap_fragment>',`
          #include <emissivemap_fragment>
          totalEmissiveRadiance+=diffuseColor.rgb*${face?'mix(.10,.31,smoothstep(1540.,1580.,p.y))':'.10'};
        `);
    };
  }
}
