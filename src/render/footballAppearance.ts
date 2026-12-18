import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Actor } from '../sim/match';
import type { TeamKit } from '../teams';

const cuts = ['Shaved','Buzz','Fade','Part','Curls','Slick','Bun','Twists'];
// Sampled between the cheek and temple of each atlas portrait.
const skin = [0x674640,0xb07c63,0xb98271,0x634440,0xb57e65,0xac775e,0xab725e,0xaa715c];
const stubble = [.16,.55,.72,.19,.12,.19,.97,.28];
const hair = [0x241e1b,0x392722,0x8c4a2d,0x201c1b,0x231e1f,0x49332b,0x2d2322,0x645f5b];
const boots = [0x39d2ff,0xfb5941,0xeaff45,0xf6f7ed,0x42f5ad,0xff658c,0xffb526];
const css = (c: number) => '#' + c.toString(16).padStart(6,'0');
const ink = '#161a24', white = '#fffaf0';
const contrast = (c: number) => new THREE.Color(c).getHSL({h:0,s:0,l:0}).l>.44 || new THREE.Color(c).g>.42 ? ink : white;
type Piece = THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

function roster(a: Actor, team: TeamKit) {
  const seed = Array.from(team.id).reduce((n,c)=>n*31+c.charCodeAt(0),0)>>>0;
  const slot = a.id%7, ref = a.role==='ref', keeper = a.role==='gk';
  const face = ref ? 7 : (slot*(seed%6+1)+seed)%7;
  const style = ref ? 3 : (slot*3+(seed>>4 & 7))%8;
  return {slot,ref,keeper,face,style,seed,low:slot===5&&!ref,gloves:keeper||slot===4&&!ref,
    long:keeper||!ref&&(slot===2||slot===5), vNeck:!keeper&&(ref||!!(seed&1))};
}

export function footballBuild(a: Actor) {
  return a.role==='gk'?2:a.role==='ref'?0:[0,1,1,0,-1,0,-1][a.id%7];
}

// All regions, including the wrist and boot details, share one mipmapped canvas.
function printKit(ctx: CanvasRenderingContext2D, a: Actor, club: TeamKit, complexion: number, badge?: HTMLImageElement) {
  const {ref,keeper,slot,seed,gloves,long} = roster(a,club);
  const kit=ref?CONFIG.visuals.referee:club;
  const base=keeper?club.keeper:kit.shirt, jersey=css(base), trim=ref||keeper?ink:css(club.accent);
  const shorts=keeper?ink:css(kit.shorts), socks=keeper?ink:css(kit.socks), tone=css(complexion);
  const mark=contrast(base), edge=mark===ink?white:ink;
  const number=String(a.id%99+1);
  const rect=(color:string,x:number,y:number,w:number,h:number)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  const poly=(color:string,...points:number[])=>{
    ctx.fillStyle=color;ctx.beginPath();
    for(let i=0;i<points.length;i+=2)ctx.lineTo(points[i],points[i+1]);
    ctx.closePath();ctx.fill();
  };
  const digit=(x:number,y:number,h:number,col:string,border:string)=>{
    ctx.save();ctx.translate(x,y);ctx.scale(.78,1);ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='900 '+h+'px Arial';ctx.lineWidth=h*.074;ctx.lineJoin='round';ctx.strokeStyle=border;
    ctx.strokeText(number,0,0);ctx.fillStyle=col;ctx.fillText(number,0,0);ctx.restore();
  };
  rect(tone,0,0,512,512);
  for(const back of [false,true]){
    ctx.save();ctx.translate(back?384:128,0);ctx.beginPath();ctx.rect(-128,0,256,272);ctx.clip();
    rect(jersey,-128,0,256,272);
    if(keeper){
      for(let y=0;y<130;y+=12){
        ctx.globalAlpha=.35-y*.0025;
        poly(trim,-120,y-28,0,y+19,120,y-28,120,y-20,0,y+26,-120,y-20);
      }
      ctx.globalAlpha=1;
    }else if(!ref){
      switch(club.pattern){
        case 'stripes':
          for(let x=-90;x<=90;x+=60)rect(trim,x-13,0,26,272);
          break;
        case 'pinstripes':
          for(let x=-110;x<=110;x+=22)rect(trim,x-1,0,2.4,272);
          break;
        case 'sash':
          poly(trim,-135,214,124,-27,124,44,-135,283);
          poly(trim,-135,202,124,-39,124,-34,-135,207);
          if(back)rect(jersey,0,0,128,112);
          break;
        case 'chevron':
          poly(trim,-128,11,0,90,128,11,128,59,0,138,-128,59);
          poly(trim,-128,67,0,146,128,67,128,72,0,151,-128,72);
          break;
        case 'split':
          rect(trim,back?-128:0,0,128,272);rect(jersey,back?-6:4,0,3,272);break;
        case 'hoops':
          for(let y=17;y<265;y+=51)rect(trim,-128,y,256,23);
          break;
        case 'diamonds':
          for(let y=23;y<290;y+=56)for(let x=-110;x<130;x+=44)poly(trim,x-22,y,x,y-28,x+22,y,x,y+28);
          break;
      }
    }
    // End the print before the panels turn onto the top of the shoulder.
    rect(jersey,-128,0,256,17);
    for(const s of [-1,1]){
      poly(jersey,128*s,0,90*s,0,108*s,73,128*s,103);
      poly(shorts,128*s,84,95*s,120,109*s,223,99*s,272,128*s,272);
      if(ref&&!back){rect('#acbe29',s*44-20,65,40,29);rect(ink,s*44-20,64,40,4);}
    }
    rect('rgba(12,9,16,.21)',-128,258,256,4);
    if(!ref){
      if(back){
        if(!keeper && club.pattern!=='pinstripes')rect(jersey,-65,39,130,130);
        digit(0,108,137,mark,edge);
      }else{
        digit(-39,74,34,mark,edge);
        // Paired cut gems, an invented sponsor symbol.
        for(const s of [-1,1]){
          poly(edge,0,119,s*14,101,s*32,119,s*14,137);
          poly(mark,s*2,119,s*14,104,s*28,119,s*14,134);
        }
        poly(jersey,-6,119,0,112,6,119,0,126);
      }
    }
    if(!back){
      if(ref){
        poly(ink,28,63,59,63,56,86,44,94,31,86);
        rect(white,34,69,19,4);rect(white,39,76,10,7);
      }else if(badge)ctx.drawImage(badge,22,55,34,39);
    }
    ctx.restore();
  }

  for(const u of [0,100]){
    rect(long?(keeper?jersey:ink):tone,u,275,99,235);
    rect(jersey,u,275,99,70);
    rect(trim,u,334,99,11);rect(mark,u,336,99,2);
    if(keeper){
      rect(jersey,u,324,99,166);
      for(const y of [389,402,415,428,441]){
        rect('#0002',u+26,y,47,3);rect('#fff3',u+26,y+3,47,2);
      }
    }
    if(slot===2&&!ref&&u===0){rect('#ffec18',u,313,99,19);rect(ink,u,317,99,3);}
    if(gloves){
      rect(ink,u,479,99,32);rect(keeper?white:trim,u,485,99,6);
    }else if(slot===1||slot===6){
      rect(white,u,476,99,23);rect('#cecdd2',u,483,99,2);
    }
    if(ref){
      rect(ink,u,479,99,10);
      if(!u)for(let x=6;x<94;x+=44){rect(ink,x,474,17,20);rect('#7b929d',x+3,477,11,13);}
    }
  }
  rect(shorts,200,275,129,126);
  rect(jersey,242,277,8,121);rect(trim,251,277,2,121);
  rect('#ffffff45',200,384,129,2);
  if(!ref)digit(220,367,26,keeper?white:contrast(kit.shorts),shorts);
  rect(keeper?ink:tone,333,275,69,218);
  rect(socks,333,358,69,138);
  rect(keeper?ink:jersey,333,358,69,10);
  rect(ref||keeper?ink:contrast(kit.socks),333,361,69,3);
  rect(trim,201,434,40,31);
  if(gloves){rect(keeper?jersey:ink,246,469,30,39);rect(keeper?white:ink,276,469,43,39);}

  rect(ink,420,444,30,30);rect('#8794a2',450,444,29,30);
  const boot=ref?ink:css(boots[(slot+seed)%boots.length]);
  const detail=ref?white:contrast(boots[(slot+seed)%boots.length]);
  rect(boot,404,279,108,139);
  const fade=ctx.createLinearGradient(0,304,0,389);
  fade.addColorStop(0,'#0000');fade.addColorStop(1,'#111a32a0');
  ctx.fillStyle=fade;ctx.fillRect(404,281,108,110);
  rect(ink,404,386,108,32);rect('#9babc7',404,388,108,5);
  rect(detail,404,396,108,4);
  rect(ink,404,278,108,17);
  poly('#101627be',448,284,466,284,462,352,452,352);
  rect(detail,452,299,10,5);
  for(const s of [-1,1]){
    poly(detail,457+s*9,372,457+s*25,337,457+s*27,346,457+s*40,335,457+s*25,368,457+s*23,357);
    for(let y=312;y<=346;y+=7)poly(white,450,y,464,y+s*4,464,y+s*4+2,450,y+2);
  }
}

// Preserve rig and shoe positions. Widen the shoulders and thighs around
// their axes, and inflate the glove along each finger's own normal.
function fit(g: THREE.BufferGeometry, a: Actor, team: TeamKit) {
  const {keeper,gloves,low,vNeck}=roster(a,team);
  const build=footballBuild(a), mass=build===2?.55:build;
  const {position:p,normal:n,uv}=g.attributes;
  const smooth=THREE.MathUtils.smoothstep;
  for(let i=0;i<p.count;i++){
    let x=p.getX(i), y=p.getY(i), z=p.getZ(i);
    const r=Math.abs(x), s=Math.sign(x);
    if(uv.getY(i)*512===460&&uv.getX(i)*512>=440&&a.role!=='ref')y=1.42+(y-1.42)*.2;
    if(y>1.16 && r>.24){
      if(keeper && r>.30 && r<.60){
        // Coincident inner and outer cuff for a continuous keeper sleeve.
        if(Math.abs(r-.337)<.001){
          const angle=(uv.getX(i)*512-(s>0?6:106))*Math.PI/44;
          y=1.417-.061*Math.cos(angle);z=-.037+.063*Math.sin(angle);
          n.setXYZ(i,s*.12,-Math.cos(angle),Math.sin(angle));
        }
        const pad=.004*smooth(r,.40,.46)*(1-smooth(r,.53,.6))*smooth(y,1.39,1.45);
        y+=n.getY(i)*pad;z+=n.getZ(i)*pad;
      }
      const size=mass*.065+Number(keeper)*.025;
      const arm=size*smooth(r,.24,.31)*(1-smooth(r,.42,.67));
      y+=(y-1.42)*arm;z+=(z+.035)*arm;
      if(gloves&&r>.64){
        const pad=smooth(r,.64,.7)*(keeper?.009:.0025);
        x+=n.getX(i)*pad;y+=n.getY(i)*pad;z+=n.getZ(i)*pad;
      }
    }else if(y>.78){
      const bulk=mass*(1-smooth(y,1.39,1.49))*(1-smooth(r,.19,.24))*smooth(y,.78,.97);
      x*=1+bulk*.09;z*=1+bulk*.108;
      if(vNeck&&y>1.4&&z>.018)y-=.037*(1-smooth(r,0,.082))*smooth(y,1.4,1.435)*(1-smooth(y,1.45,1.5));
    }
    if(y>.19&&y<.91){
      const size=mass*.12*smooth(y,.19,.34)*(1-smooth(y,.68,.91));
      x+=(x-s*(.128-(y-.503)*.063))*size*smooth(r,0,.05);
      z+=(z+.006)*size;
      if(keeper&&y>.56)y-=.045*smooth(y,.56,.62)*(1-smooth(y,.67,.78));
      if(low&&y<.5&&y>.3){
        const drop=.051*smooth(y,.30,.425)*(1-smooth(y,.455,.505));
        y-=drop;
      }
    }
    // A solid backhand and pale palm, with no colour bleed through the cuff.
    if(r>.7&&y>1.25)uv.setXY(i,(n.getY(i)<-.15?290:260)/512,485/512);
    p.setXYZ(i,x,y,z);
  }
}

// A little diffuse bounce on the unlit side for the low stadium sun.
// Project the portraits only across the facial plane. The ears and nape
// share the scalp tint and hairline with the interchangeable crown.
function complexion(mat: THREE.MeshStandardMaterial, cut: THREE.Vector4, pigment: THREE.Color, source: THREE.Color,
                     grain: THREE.Texture, face: boolean) {
  mat.roughness=.86;
  mat.customProgramCacheKey=()=>face?'football-face':'football-crown';
  mat.onBeforeCompile=shader=>{
    shader.uniforms.cut={value:cut};
    shader.uniforms.pigment={value:pigment};
    shader.uniforms.source={value:source};
    shader.uniforms.grain={value:grain};
    shader.vertexShader='varying vec3 rest;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nrest=position;');
    shader.fragmentShader='varying vec3 rest; uniform vec4 cut; uniform vec3 pigment, source; uniform sampler2D grain;\n'+
      shader.fragmentShader.replace('#include <map_fragment>',`
        vec3 p=rest*1000.+vec3(0.,13.,0.);
        float x=abs(p.x);
        vec2 plane=vec2(p.x,p.y-1640.-p.z*.55);
        float sideWeight=smoothstep(38.,64.,x)*(1.-smoothstep(55.,90.,abs(p.z)));
        float pore=mix(texture2D(grain,plane*.003+.5).r,
                       texture2D(grain,vec2(p.z,p.y-1640.)*.003+.5).r,sideWeight)-.57;
        float fleck=texture2D(grain,vec2(p.z+p.x*.6,p.y-1640.)*.0012+.5).r-.57;
        vec3 skinTint=diffuse*(1.+(pore*.17+fleck*.09)*smoothstep(1532.,1570.,p.y));
        ${face?`#include <map_fragment>
        bool ear=vMapUv.y>1.5;
        float side=smoothstep(35.,69.,p.z);
        float temple=smoothstep(1642.,1668.,p.y)*smoothstep(41.,66.,x);
        float portrait=side*(1.-temple)*(1.-smoothstep(1661.,1686.,p.y))*smoothstep(1525.,1546.,p.y);
        float jaw=1596.-.47*(p.z-37.)+pore*9.+fleck*6.;
        float beard=cut.z*smoothstep(2.,39.,p.z)*smoothstep(47.,67.,length(p.xz))
                    *(1.-smoothstep(jaw-9.,jaw+9.,p.y));
        skinTint=mix(skinTint,pigment*(.87+pore),beard);
        diffuseColor.rgb=ear?skinTint*vMapUv.x:mix(skinTint,diffuseColor.rgb/source,portrait);
        `:`bool ear=false;
        diffuseColor.rgb=skinTint;`}
        // Density falls off over the nape, the temples and the preauricular tuft.
        float line=1597.+59.*smoothstep(-108.,-17.,p.z)+35.*smoothstep(14.,65.,p.z);
        line+=smoothstep(40.,61.,p.z)*(9.*smoothstep(33.,58.,x)-3.*smoothstep(0.,32.,x));
        line-=29.*exp(-pow(abs(p.z-16.)/10.,2.))*smoothstep(56.,70.,x);
        float rim=p.y-line+fleck*9.+pore*6.;
        float density=smoothstep(-10.,cut.y+8.*(1.-smoothstep(20.,68.,p.z)),rim)*mix(.71,1.,smoothstep(1650.,1720.,p.y));
        float fuzz=ear?0.:cut.x*density;
        vec3 strand=pigment*(1.+pore*.9+fleck*.34);
        ${face?'':`if(vMapUv.y>1.5)fuzz=1.;
        float flow=p.x+.12*p.z+6.*sin(p.z*.043+p.x*.022)-max(0.,cut.w)*.56*(p.y-1687.);
        float ridge=sin(flow*.48+sin(flow*.16))+.51*sin(flow*1.19+sin(p.z*.09));
        if(cut.w<0.){
          vec2 curl=(p.xy+p.z*vec2(.55,.67))*.48;
          ridge=1.6*sin(curl.x+1.6*sin(curl.y))*sin(curl.y+sin(curl.x));
        }
        float volume=smoothstep(1687.,1717.,p.y)*fuzz*step(.9,cut.x);
        strand*=1.+ridge*.16*volume;
        if(cut.w>0.)strand*=.47+.53*smoothstep(.5,4.,abs(p.x+47.-.31*(p.y-1687.)));
        float relief=(ridge*.29+pore*.14)*volume;`}
        diffuseColor.rgb=mix(diffuseColor.rgb,strand,fuzz);
      `).replace('#include <normal_fragment_maps>',face?'#include <normal_fragment_maps>':`
        // Bump from the same combed ridges as the albedo, in view space.
        vec3 dx=dFdx(-vViewPosition)*1000., dy=dFdy(-vViewPosition)*1000.;
        vec3 bx=cross(dy,normal), by=cross(normal,dx);
        float area=dot(dx,bx);
        normal=normalize(normal-(bx*dFdx(relief)+by*dFdy(relief))/max(.05,abs(area)));
      `).replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*mix(.105,.24,smoothstep(1.54,1.58,rest.y));');
  };
}

export class FootballAppearance {
  private parts = new Map<string,THREE.BufferGeometry>();
  private body!: Piece;
  private face!: Piece;
  private crown!: Piece;
  private original!: THREE.BufferGeometry;
  private ctx = document.createElement('canvas').getContext('2d')!;
  private cut = new THREE.Vector4();
  private pigment = new THREE.Color();
  private source = new THREE.Color();
  private badge?: HTMLImageElement;
  private current = NaN;

  constructor(private model: THREE.Group, actor: Actor, private kit: TeamKit, wardrobe: Promise<void>[]) {
    model.traverse(o=>{
      const mesh=o as Piece;
      if(!mesh.isSkinnedMesh)return;
      if(mesh.name.includes('Shirt'))this.body=mesh;
      else {
        this.parts.set(mesh.name,mesh.geometry);
        if(mesh.name==='Body_Head0')this.face=mesh;
        else if(mesh.name==='Hair_Shaved')this.crown=mesh;
      }
    });
    for(const name of this.parts.keys()){
      const mesh=model.getObjectByName(name)!;
      if(mesh!==this.face&&mesh!==this.crown)mesh.removeFromParent();
    }
    for(const m of [this.body,this.face,this.crown]){
      m.material=m.material.clone();
      m.frustumCulled=false;
      m.castShadow=true;
    }
    this.original=this.body.geometry;
    this.ctx.canvas.width=this.ctx.canvas.height=512;
    const map=new THREE.CanvasTexture(this.ctx.canvas);
    map.colorSpace=THREE.SRGBColorSpace;map.flipY=false;
    this.body.material.map=map;
    this.body.material.roughness=.81;
    this.body.material.emissive.setScalar(.105);
    this.body.material.emissiveMap=map;
    for(const m of [this.face,this.crown])
      complexion(m.material,this.cut,this.pigment,this.source,this.crown.material.map!,m===this.face);
    wardrobe.push(this.setKit(actor,kit));
  }


  async setKit(a: Actor, kit: TeamKit) {
    this.kit=kit;
    const {style,face,ref}=roster(a,kit);
    for(const [mesh,name] of [[this.face,'Body_Head'+face],[this.crown,'Hair_'+cuts[style]]] as const){
      mesh.geometry=this.parts.get(name)!;mesh.name=name;
    }
    if(this.body.geometry!==this.original)this.body.geometry.dispose();
    this.body.geometry=this.original.clone();
    fit(this.body.geometry,a,kit);
    this.model.userData.hairstyle=cuts[style];
    this.badge=undefined;
    this.current=NaN;
    this.apply(a);
    if(!ref){
      const image=new Image();image.src=kit.logo;
      try{await image.decode();}catch{return;}
      if(this.kit!==kit)return;
      this.badge=image;
      this.current=NaN;
      this.apply(a);
    }
  }

  apply(a: Actor) {
    const look=a.appearance??0;
    if(this.current===look)return;
    this.current=look;
    const {face,style,seed}=roster(a,this.kit);
    this.source.setHex(skin[face]);
    const tone=this.face.material.color.copy(this.source).multiplyScalar(.96+((look+seed)%5)*.045);
    this.crown.material.color.copy(tone);
    this.pigment.setHex(hair[face]);
    this.cut.set(style===0?0:style===1?.79:1,style===2?47:14,stubble[face],style===3?1:style===4?-1:0);
    this.model.userData.appearance={skin:tone.getHex(),hair:this.pigment.getHex(),face};
    printKit(this.ctx,a,this.kit,tone.getHex(),this.badge);
    this.body.material.map!.needsUpdate=true;
    this.body.material.userData.numbers={front:a.id%99+1,back:a.id%99+1};
  }
}
