import * as THREE from 'three';
import type { Actor } from '../sim/match';
import type { TeamKit } from '../teams';
import { dressUniform } from './uniforms';

const cuts = ['Rows','Fade','Shaved','Buzz','Locks','Waves','Afro'];
const tones = [0xb5744d,0x825038,0x9e6346,0xda9671,0xc98d65,0x995937];
const references = [0xb57b53,0x805038,0xa86442,0xd18c66,0xcc916a,0xa25e36];

// Deal without replacement within a starting five. Use the saved club ID,
// independent of the order in which the match and album load their players.
function roster(club: string, id: number) {
  let seed = 1;
  for (const c of club) seed = (Math.imul(seed,33) ^ c.charCodeAt(0)) >>> 0;
  function deal<T>(deck: T[]) {
    for(let i=deck.length-1;i>0;i--) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const j=Math.floor(seed/4294967296*(i+1));
      [deck[i],deck[j]]=[deck[j],deck[i]];
    }
    return deck[id%5];
  }
  return { face:deal([0,1,2,3,4,5]), cut:deal([...cuts]), build:deal([-1,-.55,0,.54,1.08]),
    slot:deal([0,1,2,3,4])+5*(seed>>>31), seed };
}
const smooth = THREE.MathUtils.smoothstep;
const white = 0xfff9ef, black = 0x191b25;
const shapes = new Map<string, THREE.BufferGeometry>();

/** Shape muscle bellies around the bone axes. Keep the seams of skin and cloth
 * coincident and the wrist, ankle and neck pivots fixed. Bind space is in metres. */
function shape(mesh: THREE.Mesh, build: number) {
  const key = mesh.geometry.uuid + ':' + build;
  let geometry = shapes.get(key);
  if (!geometry) {
    geometry = mesh.geometry.clone();
    const p = geometry.getAttribute('position');
    for (let i=0; i<p.count; i++) {
      const x=p.getX(i), y=p.getY(i), z=p.getZ(i), r=Math.abs(x);
      if (y<.7 && mesh.name==='Body') {
        const calf = Math.exp(-(((y-.395)/.069)**2)), mass = build*(.05+.035*calf)*smooth(y,.27,.34);
        p.setXYZ(i,x+mass*(x-Math.sign(x)*(.128-(y-.503)*.063)),y,z+mass*(z+.02));
      } else if (mesh.name==='Body' && geometry.attributes.uv.getX(i)>.15 && r<.28) {
        // Scale the two shoulder surfaces about the same joint centre.
        const mass=(.036+.06*smooth(r,.18,.28))*build;
        p.setXYZ(i,x+mass*(x-Math.sign(x)*.198),y+mass*(y-1.428),z+mass*(z+.028));
      } else {
        const arm = smooth(r,.166,.28)*smooth(y,1.22,1.32);
        const bulk = build*(1-smooth(y,1.47,1.51))*(1-smooth(r,.58,.72));
        const muscle = bulk*arm*(.08+.07*Math.exp(-(((r-.38)/.08)**2)));
        const chest = smooth(y,1.13,1.39);
        const width = (.061+.051*chest)*(1-arm);
        p.setXYZ(i,x*(1+bulk*width),y+muscle*(y-1.42),z*(1+bulk*(.105+.065*chest)*(1-arm))+muscle*(z+.036));
      }
    }
    geometry.computeVertexNormals();
    // Preserve the neck seam normals shared with all six heads.
    if (mesh.name==='Body') {
      // Keep highlights continuous across the rotating shoulder surfaces.
      const normal=geometry.attributes.normal, src=mesh.geometry.attributes.normal;
      const radial=new THREE.Vector3(), n=new THREE.Vector3();
      for(let i=0;i<p.count;i++) {
        const x=p.getX(i), y=p.getY(i), z=p.getZ(i);
        if(y>1.509) normal.setXYZ(i,src.getX(i),src.getY(i),src.getZ(i));
        if(geometry.attributes.uv.getX(i)>.15 && Math.abs(x)<.295) {
          radial.set(x-Math.sign(x)*.198,y-1.428,z+.028);
          const socket=Math.abs(geometry.attributes.uv.getX(i)-.2)<.001;
          const blend=(1-smooth(Math.abs(x),.225,.295))*(socket?smooth(Math.abs(x),.143,.186):1);
          n.fromBufferAttribute(normal,i).lerp(radial.normalize(),blend).normalize();
          normal.setXYZ(i,n.x,n.y,n.z);
        }
      }
    }
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    shapes.set(key,geometry);
  }
  mesh.geometry=geometry;
}

// Ink follows the UVs around the arm. One atlas for the rosette, chevrons and olive branch.
let ink: THREE.CanvasTexture | undefined;
function tattoo() {
  if (ink) return ink;
  const canvas = document.createElement('canvas'); canvas.width=512; canvas.height=768;
  const c=canvas.getContext('2d')!;
  c.fillStyle='#fff'; c.fillRect(0,0,512,768);
  c.strokeStyle='#222'; c.lineWidth=3;
  for (const [x,y,size] of [[195,126,69],[267,68,49],[297,159,60],[376,105,47],[424,162,28]]) {
    c.save(); c.translate(x,y); c.scale(size/60,size/60);
    for(let i=0;i<12;i++){
      c.rotate(Math.PI/6); c.beginPath(); c.moveTo(0,9);
      c.bezierCurveTo(-26,38,12,39,0,60); c.bezierCurveTo(25,26,-8,30,0,9); c.stroke();
      c.beginPath(); c.arc(0,0,22+i*2,0,1.4); c.stroke();
    }
    c.restore();
  }
  c.translate(0,256);
  for(const [x,width] of [[225,6],[239,3],[321,4],[335,9],[389,4]]){
    c.lineWidth=width; c.beginPath(); c.moveTo(x,0); c.lineTo(x,256); c.stroke();
  }
  c.lineWidth=7;
  for(let y=-16;y<272;y+=32){
    c.beginPath(); c.moveTo(251,y); c.lineTo(281,y+16); c.lineTo(311,y); c.stroke();
  }
  c.translate(0,256); c.fillStyle='#252525';
  c.lineWidth=3; c.beginPath(); c.moveTo(181,42); c.bezierCurveTo(263,156,325,65,463,209); c.stroke();
  for(let i=0;i<11;i++){
    const t=i/11, s=1-t;
    const x=181*s*s*s+789*s*s*t+975*s*t*t+463*t*t*t;
    const y=42*s*s*s+468*s*s*t+195*s*t*t+209*t*t*t;
    c.save(); c.translate(x,y); c.rotate(.49+(i%2?.93:-.96));
    c.beginPath(); c.moveTo(0,0); c.quadraticCurveTo(12,17,47,0);
    c.quadraticCurveTo(22,-12,0,0); c.fill(); c.restore();
  }
  ink=new THREE.CanvasTexture(canvas);
  return ink;
}

/** Compression garments and tape replace the skin surface, even on a bent elbow or knee. */
function skin(mat: THREE.MeshStandardMaterial, gear: THREE.Vector4, sleeve: THREE.Color, inkDesign: {value:number}) {
  mat.roughness=.46;
  mat.onBeforeCompile=shader=>{
    shader.uniforms.ink={value:tattoo()};
    shader.uniforms.gear={value:gear};
    shader.uniforms.inkDesign=inkDesign;
    shader.uniforms.sleeveColour={value:sleeve};
    shader.vertexShader='varying vec3 rest; varying vec2 armUV;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nrest=position; armUV=uv;');
    shader.fragmentShader='varying vec3 rest; varying vec2 armUV; uniform vec4 gear; uniform vec3 sleeveColour; uniform float inkDesign; uniform sampler2D ink;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        float neck=(1.0-smoothstep(.07,.12,abs(rest.x)))*smoothstep(1.37,1.49,rest.y);
        diffuseColor.rgb*=1.0-.33*neck;
        totalEmissiveRadiance+=diffuseColor.rgb*.06;
        if(inkDesign>0. && rest.y>1.2 && rest.x<0. && armUV.x>.30){
          vec2 uv=vec2(armUV.x,(3.-inkDesign+armUV.y)/3.);
          diffuseColor.rgb*=mix(1.0,texture2D(ink,uv).r,.8*smoothstep(.30,.39,armUV.x));
        }
        float arm=min(rest.x-.363,.713-rest.x);
        float leg=min(rest.y-.234,.64-rest.y);
        float wrist=.024-abs(rest.x+.686);
        float tape=.015-abs(rest.y-.455-rest.z*.12);
        if(gear.x>0.5 && rest.y>1.2 && arm>0.0) diffuseColor.rgb=sleeveColour*(arm<.009?.68:1.0);
        if(gear.y>0.5 && rest.y>1.2 && wrist>0.0) diffuseColor.rgb=sleeveColour*(wrist<.005?.55:1.0);
        if(gear.z>0.5 && rest.x<0.0 && leg>0.0) diffuseColor.rgb=sleeveColour;
        if(gear.w>0.5 && rest.x>0.0 && tape>0.0) diffuseColor.rgb=vec3(.88,.85,.77);
      `).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor+=.15*neck;
        if((gear.z>0.5 && rest.x<0.0 && leg>0.0) || (gear.x>0.5 && arm>0.0)) roughnessFactor=.84;
      `);
  };
  mat.customProgramCacheKey=()=>'basket-skin';
}

function scalp(mat: THREE.MeshStandardMaterial, face: boolean, source: THREE.Color, hair: THREE.Color,
               cut: THREE.Vector4, grain: THREE.Texture, mouth: THREE.Vector3) {
  mat.roughness=.46;
  mat.onBeforeCompile=shader=>{
    shader.uniforms.mouthScale={value:mouth};
    shader.uniforms.source={value:source};
    shader.uniforms.hair={value:hair};
    shader.uniforms.cut={value:cut};
    shader.uniforms.grainMap={value:grain};
    shader.vertexShader='varying vec3 rest;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nrest=position;');
    shader.fragmentShader=`varying vec3 rest; uniform vec3 source, hair, mouthScale;
      uniform vec4 cut; uniform sampler2D grainMap;\n`+shader.fragmentShader.replace('#include <map_fragment>',`
      ${face ? `#include <map_fragment>
        float mask=smoothstep(.021,.071,rest.z)*(1.0-smoothstep(1.653,1.674,rest.y))*smoothstep(1.522,1.54,rest.y);
        float ear=smoothstep(.075,.085,abs(rest.x))*(1.0-smoothstep(.018,.04,abs(rest.z)));
        mask=max(mask,ear*(1.0-smoothstep(.024,.043,abs(rest.y-1.614))));
        float throat=1.0-smoothstep(1.548,1.58,rest.y);
        diffuseColor.rgb=mix(diffuse*(1.0-.33*throat),diffuseColor.rgb/source,mask);
        // Rest-space eyelids stay separate from the brow as the atlas
        // mipmaps shrink. Coordinates below are millimetres on the head.
        if(rest.z>.044 && rest.y>1.602 && rest.y<1.673){
          vec2 eye=vec2(abs(rest.x)*1000.0-32.0,rest.y*1000.0-1632.0);
          eye.y-=eye.x*.065;
          float socket=1.0-smoothstep(.57,1.0,length((eye-vec2(0.,6.))/vec2(37.,32.)));
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuse*.91,socket*.78);
          float aa=clamp(fwidth(eye.y)*.55,.55,3.8);
          float arch=15.5-.012*(eye.x-3.)*(eye.x-3.);
          float brow=(1.-smoothstep(13.,23.,abs(eye.x+1.)))*
            (1.-smoothstep(1.65-aa,3.3+aa,abs(eye.y-arch)));
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuse*.13,brow*.86);
          float lid=abs(eye.y-.4)+.023*eye.x*eye.x+.015*eye.x;
          float opening=1.-smoothstep(4.55-aa,4.55+aa,lid);
          float pupil=length(eye-vec2(0.,1.4));
          vec3 iris=mix(vec3(.012,.008,.006),vec3(.11,.049,.022),smoothstep(2.,4.,pupil));
          iris+=.48*(1.-smoothstep(.3,1.45,length(eye-vec2(-2.,3.))));
          vec3 white=mix(iris,vec3(.59,.53,.47),smoothstep(6.2-aa,6.2+aa,pupil));
          white*=1.-.52*smoothstep(1.7,5.5,lid)-.23*smoothstep(0.,4.,eye.y);
          float lash=smoothstep(0.,3.,eye.y)*(1.-smoothstep(5.,7.3+aa,lid));
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuse*.19,.73*lash);
          diffuseColor.rgb=mix(diffuseColor.rgb,white,opening);
        }
        // Speech follows the existing mouth driver at the sculpted lip line.
        if(rest.z>.074 && mouthScale.y>1.0) {
          vec2 lips=vec2(rest.x,rest.y-1.568)/vec2(.022*mouthScale.z,.003*(mouthScale.y-1.0));
          diffuseColor.rgb=mix(vec3(.032,.006,.008),diffuseColor.rgb,smoothstep(.72,1.0,length(lips)));
        }` : ''}
      // In bind space the temple recedes above the outer brow, leaving a small sideburn.
      float z=rest.z;
      float line=1.644+.047*smoothstep(.031,.055,z)-.009*smoothstep(.059,.09,z)
                -.059*smoothstep(.018,.1,-z)-.019*exp(-pow(abs(z-.021)/.009,2.0));
      vec2 uv=rest.xz+rest.y*vec2(.53,.87);
      float temples=smoothstep(.028,.052,z)*(1.0-smoothstep(.057,.086,z));
      line-=.006+.012*cut.w*temples;
      float noise=texture2D(grainMap,uv*3.1).r;
      float coverage=cut.x*smoothstep(-.008,.014+cut.y,rest.y-line+(noise-.5)*.009);
      ${face ? '' : 'if(vMapUv.y>1.5) coverage=1.0;'}
      float wave=cut.z*sin(640.0*rest.y+4.0*sin(55.0*rest.x)+rest.z*45.0);
      float curls=cut.w*texture2D(grainMap,uv*.74).r;
      vec3 strands=hair*(.31+noise*1.35+curls+.42*wave)+.013*noise*cut.w;
      diffuseColor.rgb=mix(diffuseColor.rgb,strands,coverage);
      totalEmissiveRadiance+=diffuseColor.rgb*.06;
    `).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      roughnessFactor=mix(.46+.15*(1.0-smoothstep(1.548,1.58,rest.y)),.93,coverage);`);
  };
  mat.customProgramCacheKey=()=>face?'basket-face':'basket-hair';
}

type Piece = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

export class BasketAppearance {
  private current = NaN;
  private originals = new Map<string, Pick<Piece,'geometry'|'material'>>();
  private body!: Piece;
  private face!: Piece;
  private hair!: Piece;
  private gear = new THREE.Vector4();
  private sleeve = new THREE.Color();
  private inkDesign = {value:0};
  private source = new THREE.Color();
  private hairColour = new THREE.Color();
  private cut = new THREE.Vector4();
  get build() { return this.look.build; }
  private look!: ReturnType<typeof roster>;

  constructor(private model: THREE.Group, actor: Actor, kit: TeamKit, wardrobe: Promise<void>[], mouth: THREE.Vector3) {
    // Keep references to shared source geometry. Only one head and one crown
    // enter the scene, even after changing clubs several times.
    const unused: Piece[]=[];
    model.traverse(o=>{
      const mesh=o as Piece, {name}=mesh;
      if (!mesh.isMesh) return;
      this.originals.set(name,{geometry:mesh.geometry,material:mesh.material});
      if (name==='Body') this.body=mesh;
      else if (name==='Body_Head0') this.face=mesh;
      else if (name==='Hair_Shaved') this.hair=mesh;
      else if (name.startsWith('Body_Head') || name.startsWith('Hair_')) {
        unused.push(mesh);
        return;
      }
      mesh.material=mesh.material.clone();
      mesh.material.roughness=.82;
      mesh.frustumCulled=false;
      mesh.castShadow=true;
    });
    unused.forEach(o=>o.removeFromParent());
    skin(this.body.material,this.gear,this.sleeve,this.inkDesign);
    for(const mesh of [this.face,this.hair])
      scalp(mesh.material,mesh===this.face,this.source,this.hairColour,this.cut,this.hair.material.map!,mouth);
    this.setKit(actor,kit);
    for(const name of ['Shirt','Shorts'])
      wardrobe.push(dressUniform(model.getObjectByName(name) as Piece,model,kit,actor.id%99+1,true,false,name==='Shorts'));
  }

  apply(actor: Actor) {
    const appearance=actor.appearance??0;
    if (this.current===appearance) return;
    this.current=appearance;
    const {face,seed}=this.look, tone=seed+actor.id*7+appearance*13;
    const skin=this.body.material.color.setHex(tones[face]).multiplyScalar(.82+(tone%7)*.066);
    this.face.material.color.copy(skin);
    this.hair.material.color.copy(skin);
    this.hairColour.setHex(face===3 ? [0x563623,0x322522,0x201c1a][tone%3] : 0x201b1a);
    this.model.userData.appearance={skin:skin.getHex(),hair:this.hairColour.getHex(),face};
  }

  setKit(actor: Actor, kit: TeamKit) {
    const {face,cut,build,slot}=this.look=roster(kit.id,actor.id);
    for(const mesh of [this.body,this.model.getObjectByName('Shirt') as Piece,this.model.getObjectByName('Shorts') as Piece]) {
      mesh.geometry=this.originals.get(mesh.name)!.geometry;
      shape(mesh,build);
    }
    this.face.name='Body_Head'+face;
    const head=this.originals.get(this.face.name)!;
    this.face.geometry=head.geometry;
    this.face.material.map=head.material.map;
    this.source.setHex(references[face]);
    this.hair.name='Hair_'+cut;
    this.hair.geometry=this.originals.get(this.hair.name)!.geometry;
    this.cut.set(cut==='Shaved'?0:cut==='Buzz'?.89:.99,cut==='Fade'?.026:cut==='Buzz'?.018:.007,
      +(cut==='Waves'),+['Afro','Fade','Locks'].includes(cut));
    this.model.userData.hairstyle=cut;
    this.gear.set(+[0,3,7].includes(slot),+[1,5,9].includes(slot),+[2,4,8].includes(slot),+[0,6,9].includes(slot));
    this.sleeve.setHex(slot%2 ? white : black);
    // Each five gets exactly two tattooed players, on the exposed right arm.
    const stencil=[1,4,6,8].indexOf(slot);
    this.inkDesign.value=stencil<0?0:1+(this.look.seed%3+stencil)%3;
    const band=this.model.getObjectByName('Gear_Headband') as Piece;
    band.visible=['Buzz','Waves','Shaved'].includes(cut) && slot%2===1;
    band.material.color.setHex(kit.shirt);
    this.current=NaN;
    this.apply(actor);

    const mesh=this.model.getObjectByName('Shoes_Socks') as Piece, mat=mesh.material;
    const main=[black,kit.shirt,white,kit.accent][slot%4];
    const palette=[black,white,kit.socks,main,main===kit.shirt?kit.accent:kit.shirt,main===white?black:white].map(c=>new THREE.Color(c));
    if (!mat.vertexColors) {
      mesh.geometry=mesh.geometry.clone();
      mesh.geometry.setAttribute('color',new THREE.BufferAttribute(new Float32Array(mesh.geometry.attributes.position.count*3),3));
      mat.vertexColors=true; mat.side=THREE.DoubleSide;
    }
    const {color,uv}=mesh.geometry.attributes;
    for(let i=0;i<uv.count;i++) {
      const c=palette[Math.round(uv.getX(i))];
      color.setXYZ(i,c.r,c.g,c.b);
    }
    color.needsUpdate=true;
  }
}
