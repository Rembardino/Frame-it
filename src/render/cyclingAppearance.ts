import * as THREE from 'three';
import type { Actor } from '../sim/match';
import type { TeamKit } from '../teams';
import { playerLook, PLAYER_HAIRSTYLES } from './playerAppearance';
import { riderBuild } from './cyclingRig';
import { riderKit } from './cyclingKit';

type Piece = THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const ink = '#121b30', white = '#f6f9ff';
const tones = [0xc88660, 0xe9a67c, 0x874c35, 0xd88c62];

// One sheet for the peloton. Each 256px tile unfolds from the side seam,
// front on the left. The strip below the hem wraps around both sleeves.
let print: THREE.CanvasTexture;
function jerseySheet(actor: Actor, team: TeamKit) {
  if (print) return print;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d')!;
  for (let id=0; id<14; id++) {
    const design=id%4, colour=new THREE.Color(riderKit({...actor,id},team).shirt);
    const main='#'+colour.getHexString(), accent='#'+colour.clone().lerp(new THREE.Color(white),.43).getHexString();
    const logo=[4,8,9,12,13].includes(id)?ink:white;
    ctx.save();
    ctx.translate(256*(id%4),256*Math.floor(id/4));
    ctx.beginPath();ctx.rect(0,0,256,256);ctx.clip();
    const fill=(c:string|CanvasGradient,x:number,y:number,w:number,h:number)=>{
      ctx.fillStyle=c;ctx.fillRect(x,y,w,h);
    };
    const fade=ctx.createLinearGradient(0,30,0,212);
    fade.addColorStop(0,main);fade.addColorStop(.58,main);
    fade.addColorStop(1,'#'+colour.clone().multiplyScalar(.42).getHexString());
    fill(fade,0,0,256,256);
    fill(ink,0,0,256,10);
    for(const mid of [66,190]){
      ctx.save();ctx.translate(mid,0);
      if(design===0){
        for(let i=0;i<3;i++)fill(i===2?ink:white,-64,96+i*10,128,5);
        ctx.transform(1,0,-.52,1,0,0);
        for(let i=0;i<3;i++)fill(i===1?accent:ink,100+i*19,121,15,99);
      }else if(design===1){
        for(const [i,c] of [ink,accent,main].entries()){
          ctx.beginPath();ctx.moveTo(-64,160+i*16);ctx.quadraticCurveTo(-15,94+i*16,64,78+i*16);
          ctx.lineTo(64,160+i*16);ctx.closePath();ctx.fillStyle=c;ctx.fill();
        }
      }else{
        ctx.transform(1,design===2?.35:-.42,0,1,0,0);
        fill(ink,-64,108,128,25);fill(accent,-64,135,128,6);
        for(let i=0;i<4;i++)fill(white,-50+i*8,111,4,19);
      }
      ctx.restore();
      ctx.fillStyle=logo;ctx.textAlign='center';ctx.font='italic 900 21px Arial';
      ctx.fillText(['ELVIK','VEQRA','NORYX','ZELVO'][design],mid,76,88);
      for(let j=0;j<3;j++)fill(logo,mid-6-j*2,39+j*4,12+4*j,2);
    }
    fill('#16203788',65,7,2,193);fill(white,65,11,2,10);
    fill(ink,0,201,256,14);
    fill(main,147,157,86,44);fill('#0005',150,157,80,2);
    for(const x of [151,177,203,229])fill('#0006',x,157,1,42);

    fill(main,0,215,256,41);
    fill(ink,217,215,39,41);
    for(let i=0;i<=design;i++)fill(i%2?white:accent,207-i*13,215,7,41);
    fill(white,230,215,5,41);
    ctx.restore();
  }
  // Reserve the last two tiles for the bib numbers.
  ctx.textAlign='center';ctx.font='900 57px Arial';
  for(let id=0;id<14;id++){
    const x=512+73*(id%7),y=784+96*Math.floor(id/7);
    ctx.fillStyle=white;ctx.fillRect(x,y,73,70);
    ctx.fillStyle=ink;ctx.fillText(String(id+1),x+36, y+55,58);
    for(const dx of [5,65])for(const dy of [6,61])ctx.fillRect(x+dx,y+dy,3,3);
  }
  print=new THREE.CanvasTexture(canvas);print.flipY=false;
  print.colorSpace=THREE.SRGBColorSpace;print.anisotropy=4;
  return print;
}

export class CyclingAppearance {
  private current = NaN;
  private body!: Piece;
  private head!: Piece;
  constructor(private model: THREE.Group, actor: Actor, team: TeamKit) {
    const {id}=actor, build=riderBuild(id), face=id%4, main=new THREE.Color(riderKit(actor,team).shirt);
    const dark=new THREE.Color(ink), light=new THREE.Color(white), unused: Piece[]=[];
    const shoe=[2,7,11].includes(id)?main:[3,8,12].includes(id)?new THREE.Color(0x394765):light;
    const lens=new THREE.Color([0x00bfff,0xff7900,0xff2564,0x24edd9][id%4]);
    model.traverse(o=>{
      const mesh=o as Piece;
      if(!mesh.isMesh)return;
      const name=mesh.name;
      if(name.startsWith('Shell') && name!=='Shell'+(id%2) || name==='Gear_Visor' && [1,6,11].includes(id)){
        unused.push(mesh);return;
      }
      const mat=mesh.material=mesh.material.clone();
      mat.side=THREE.DoubleSide;mat.roughness=.76;
      mesh.frustumCulled=false;mesh.castShadow=true;
      const g=mesh.geometry=mesh.geometry.clone(), p=g.getAttribute('position'), uv=g.getAttribute('uv');
      const colors=new THREE.BufferAttribute(new Float32Array(p.count*3),3);
      if(name==='Body'){
        this.body=mesh;
        mat.onBeforeCompile=shader=>{
          shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
            float glove=smoothstep(.48,.52,vColor.g);
            diffuseColor.rgb=mix(diffuseColor.rgb*vColor.r,vec3(.012,.019,.036),glove);
          `);
        };
      }
      if(name==='Body_Head')this.head=mesh;
      if(name==='Shirt'){
        mat.color.copy(main);
        mat.map=jerseySheet(actor,team);
        mat.onBeforeCompile=shader=>{
          shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor = texture2D(map, vMapUv);');
        };
      }else if(name.startsWith('Shell')){
        mesh.name='cycling-helmet-shell';mat.roughness=.32;
        // Dark channels remain legible even when the bevel is sub-pixel.
        mat.onBeforeCompile=shader=>{
          shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',
            'diffuseColor.rgb *= mix(vec3(.006,.009,.014),vColor.rgb,smoothstep(.018,.056,max(max(vColor.r,vColor.g),vColor.b)));');
        };
      }else if(name==='Shorts'){
        // Signed distance to the side panel in bind space. Keep the
        // gripper and its keyline crisp through the whole pedal stroke.
        mat.onBeforeCompile=shader=>{
          shader.uniforms.panel={value:main};
          shader.fragmentShader='uniform vec3 panel;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
            float h=vColor.g;
            float edge=vColor.r-.77-.14*smoothstep(.70,.84,h);
            float band=1.-smoothstep(.611,.614,h);
            float stripe=smoothstep(.621,.623,h)*(1.-smoothstep(.628,.630,h));
            float trim=smoothstep(-.075,-.06,edge)*(1.-smoothstep(-.038,-.023,edge));
            float side=smoothstep(.635,.638,h)*(1.-smoothstep(.804,.811,h));
            diffuseColor.rgb=mix(vec3(.006,.011,.029),panel,max(band,side*smoothstep(-.01,.01,edge)));
            diffuseColor.rgb=mix(diffuseColor.rgb,mix(panel,vec3(1.),.55),max(side*trim,stripe));
          `);
        };
      }else if(name==='Gear_Visor'){
        mat.roughness=.16;
        mat.onBeforeCompile=shader=>{
          shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
            vec3 ray=reflect(-normalize(vViewPosition),normal);
            float horizon=smoothstep(-.075,.02,ray.y);
            outgoingLight += diffuseColor.rgb*(.18+.65*horizon)+vec3(.48)*exp(-abs(ray.y)*13.);
            #include <opaque_fragment>`);
        };
      }
      for(let i=0;i<p.count;i++){
        const x=p.getX(i), y=p.getY(i), z=p.getZ(i), u=uv.getX(i), v=uv.getY(i);
        const c=new THREE.Color();
        if(name==='Body'||name==='Shirt'||name==='Shorts'){
          const a=Math.abs(x), s=Math.sign(x), smooth=THREE.MathUtils.smoothstep;
          const arm=y>1.3?smooth(a,.155,.245):0;
          const thigh=smooth(y,.50,.66)*(1-smooth(y,.79,.93));
          const leg=smooth(y,.31,.4)*(1-smooth(y,.81,.94));
          const width=.09+.10*smooth(y,1.15,1.4);
          const gain=build*(1-smooth(y,1.44,1.54))*(1-smooth(a,.42,.71))*
            (width+leg*(.048+.073*thigh));
          const center=leg*(.09+(.92-y)*.09)+arm*.194;
          p.setXYZ(i,x+gain*(x-s*center),y+arm*gain*(y-1.42),z*(1+gain*.85));
        }
        if(name==='Shirt'){
          const a=u>3?190-(u-4)*89:u<0?230:u>1?5+245*(u-2):u*256, b=u>3?157+43*v:u<0?221:u>1?231:v>.74?155+(v-.74)*6:v*211;
          if(u>5)uv.setXY(i,(548+73*(id%7)+67*(u-6))/1024,(787+96*Math.floor(id/7)+64*v)/1024);
          else uv.setXY(i,((id%4)*256+a)/1024,(Math.floor(id/4)*256+b)/1024);
        }else if(name==='Shorts'){
          c.setRGB(v,u||1,0);
        }else if(name==='Shoes_Socks')c.copy(u<.5?dark:u>2.5?shoe:u>1.5?main:light);
        else if(name==='Body'){
          c.setRGB(1+u*.16,id%3===1?0:v,0);
        }else if(name==='Body_Head'){
          const jaw=THREE.MathUtils.smoothstep(1.644-y,0,.1);
          p.setXYZ(i,x*(1+jaw*[-.04,.04,.08,-.09][face]),y,z+Math.max(0,z-.09)*[.08,0,-.16,-.25][face]);
          uv.setXY(i,(face%2+u)/2,(Math.floor(face/2)+v)/2);
          // UVs wrap around the cheek. The crop is pigment on the scalp
          // so the nape follows the skull even in a full head turn.
          const ear=u>1, depth=z-.005, height=y+.013;
          const line=1.558+.055*THREE.MathUtils.smoothstep(depth,-.083,-.018)
            +.044*THREE.MathUtils.smoothstep(depth,.014,.044);
          const hairline=line-.036*Math.exp(-(((depth-.021)/.015)**2));
          const crop=THREE.MathUtils.smoothstep(height-hairline,-.018,.018);
          const portrait=THREE.MathUtils.smoothstep(depth,.034,.074);
          c.setRGB(ear?0:portrait,ear||id===6||id===12?0:crop,ear?v:1);
        } else if(name.startsWith('Shell')){
          c.copy(u<.5?dark:main);
          if(y<1.6){
            const jaw=THREE.MathUtils.smoothstep(1.644-y,0,.1);
            p.setX(i,x*(1+jaw*[-.04,.04,.08,-.09][face]));
          }
        }
        else if(name==='Gear_Visor')c.copy(u<.5?dark:lens).multiplyScalar([1,.18,1,.32,.05][Math.round(u)]);
        colors.setXYZ(i,c.r,c.g,c.b);
      }
      if(name!=='Shirt'){g.setAttribute('color',colors);mat.vertexColors=true;}
    });
    unused.forEach(o=>o.removeFromParent());
    const hair={value:new THREE.Color()};
    this.head.material.userData.hair=hair;
    this.head.material.onBeforeCompile=shader=>{
      shader.uniforms.skinBase={value:new THREE.Color(tones[face])};
      shader.uniforms.hairTint=hair;
      shader.fragmentShader='uniform vec3 skinBase, hairTint;\n'+shader.fragmentShader.replace('#include <color_fragment>',
        `
        float grain = fract(52.982 * fract(dot(vMapUv, vec2(376.49, 812.31))));
        float hair = smoothstep(.20,.69,vColor.g + .13*(grain-.5));
        vec3 base = mix(diffuse*vColor.b*(.96+.08*grain),hairTint*(.72+grain*.58),hair*.94);
        diffuseColor.rgb = mix(base, diffuseColor.rgb / skinBase, vColor.r);`);
    };
    this.apply(actor);
  }

  apply(actor: Actor) {
    const value=actor.appearance??0;
    if(this.current===value)return;
    this.current=value;
    const face=actor.id%4, skin=this.body.material.color.setHex(tones[face]).multiplyScalar(.88+((value+actor.id*7)%17)*.016);
    this.head.material.color.copy(skin);
    const look=playerLook(actor);
    this.head.material.userData.hair.value.setHex(look.hair);
    this.model.userData.hairstyle=PLAYER_HAIRSTYLES[look.style];
    this.model.userData.appearance={face,skin:skin.getHex(),hair:look.hair,build:riderBuild(actor.id)};
  }
}
