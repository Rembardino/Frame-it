import assert from 'node:assert/strict';
import {existsSync,statSync,readdirSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from 'playwright';

const dir='src/assets/animals/', bytes=file=>statSync(dir+file).size;
assert(readdirSync(dir).reduce((total,f)=>total+bytes(f),0)<4286980,'Animal folder budget');
assert(['dog','cow','rabbit','birds','gull'].reduce((n,id)=>n+bytes(id+'.glb'),0)<=1300000,'New animal budget');
const out='artifacts/animals/review';await mkdir(out,{recursive:true});
const server=await createServer({cacheDir:'artifacts/vite-animal-check',server:{host:'127.0.0.1',port:0,hmr:false},logLevel:'error'});await server.listen();
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser=await chromium.launch({headless:true,...(existsSync(edge)?{executablePath:edge}:{})});
try{
  const page=await browser.newPage({viewport:{width:1000,height:720}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?debug&sport=ciclismo`);await page.waitForFunction(()=>window.frameit);
  const reports=[];
  for(const species of ['dog','cow','rabbit','birds','gull','deer','duck','eagle']){
    const report=await page.evaluate(async species=>{
      window.dispatchEvent(new Event('frameit:pause'));
      const T=await import('/node_modules/three/build/three.module.js');
      const {loadAnimalModels,importedAnimal}=await import('/src/render/animalModels.ts');await loadAnimalModels([species]);
      const asset=importedAnimal(species),scene=new T.Scene();scene.background=new T.Color(0xc4d3db);
      scene.add(new T.HemisphereLight(0xffffff,0x657055,2));const light=new T.DirectionalLight(0xfff1da,3);light.position.set(2,5,3);scene.add(light);
      scene.add(asset.root);
      const state=()=>{const values=[];asset.root.traverse(o=>{if(o.isBone)values.push(...o.quaternion.toArray(),...o.position.toArray(),...o.scale.toArray());});return values;};
      asset.sample(.7,.3,true);const first=state();asset.sample(1.7,.8,true);const second=state();asset.sample(.7,.3,true);const seek=state();
      const replayError=Math.max(...first.map((v,i)=>Math.abs(v-seek[i]))),motion=Math.max(...first.map((v,i)=>Math.abs(v-second[i])));
      // Seeking across water/flight or walking/idle must restore the original pose too.
      asset.sample(1.1,.4,false,false);const resting=state();asset.sample(2.7,.6,true,false);
      asset.sample(.7,.3,true);const switched=state();
      const switchError=Math.max(...first.map((v,i)=>Math.abs(v-switched[i])));
      const restMotion=Math.max(...first.map((v,i)=>Math.abs(v-resting[i])));
      asset.root.updateMatrixWorld(true);
      const meshes=[];
      asset.root.traverse(o=>{if(o.isSkinnedMesh){meshes.push(o);o.computeBoundingBox();}});
      const [mesh]=meshes;
      if(meshes.length!==1||Array.isArray(mesh.material))throw Error(species+' must use one primitive');
      const triangles=(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3;
      const tests=[];
      const speeds={dog:[1.1,2.4,6.12,10],cow:[1.03,1.61],rabbit:[8,12],deer:[4.16,8.5]}[species]??[];
      const {Fauna}=await import('/src/sim/fauna.ts');
      const {routePose}=await import('/src/render/animalMotion.ts');
      const fauna=new Fauna();
      for(const speed of speeds){
        const index=species==='deer'&&speed===8.5?1:0;
        const a=fauna.spawn(species,[{t:0,p:new T.Vector3()},{t:6,p:new T.Vector3(6*speed,0,0)}],0,index+1);
        asset.sample(0,0,false,false,0,0,index);
        asset.root.updateMatrixWorld(true);
        const point=new T.Vector3();
        const feet=Array.from({length:4},(_,k)=>{
          const bone=asset.root.getObjectByName('Foot'+k), joint=mesh.skeleton.bones.indexOf(bone);
          let lowest=Infinity,vertex;
          const {skinIndex,skinWeight}=mesh.geometry.attributes;
          for(let v=0;v<skinIndex.count;v++)for(let c=0;c<4;c++){
            if(skinIndex.getComponent(v,c)!==joint||skinWeight.getComponent(v,c)<.5)continue;
            const y=mesh.localToWorld(mesh.getVertexPosition(v,point)).y;
            if(y<lowest){lowest=y;vertex=v;}
          }
          if(vertex===undefined)throw Error('Missing sole '+k);
          return {bone,vertex,contacts:[],start:null};
        });
        const segments=mesh.skeleton.bones.filter(b=>/^(Hip|Knee|Heel)\d$/.test(b.name));
        let slide=0,air=0,maxScale=0;
        for(let frame=0;frame<1200;frame++){
          const t=frame/240,p=fauna.at(a,index,t),r=routePose(fauna,a,index,t,p.gait);
          asset.sample(t,r.cycle,true,false,r.speed,r.move,index);
          asset.root.updateMatrixWorld(true);
          for(const b of segments)maxScale=Math.max(maxScale,b.scale.x);
          let support=0;
          for(const foot of feet){
            const v=mesh.localToWorld(mesh.getVertexPosition(foot.vertex,point)).add(p.pos);
            if(Math.abs(foot.bone.rotation.z)<1e-6){
              if(Math.abs(v.y)>.04)throw Error(species+' sole y='+v.y);
              if(!foot.start){foot.contacts.push(t);foot.start=v.clone();}
              slide=Math.max(slide,v.distanceTo(foot.start));support++;
            }else foot.start=null;
          }
          if(!support)air++;
        }
        const rates=feet.map(({contacts:c})=>(c.length-2)/(c.at(-1)-c[1]));
        tests.push({speed,index,hz:Math.max(...rates),slide,air,maxScale});
      }
      asset.sample(.7,.3,true);asset.root.updateMatrixWorld(true);
      if(species==='gull'){
        asset.sample(4,0,false,false);asset.root.updateMatrixWorld(true);mesh.computeBoundingBox();
        if(Math.abs(mesh.boundingBox.min.y)>.003)throw Error('Gull landing offset');
        asset.sample(.7,.3,true);asset.root.updateMatrixWorld(true);mesh.computeBoundingBox();
      }
      if(species==='birds'){
        const {FaunaViews}=await import('/src/render/fauna.ts');
        const flockScene=new T.Scene(),view=new FaunaViews(flockScene);
        fauna.spawn('birds',[{p:new T.Vector3(0,30,0),t:0},{p:new T.Vector3(90,35,0),t:3}],0,22);
        const draw=t=>{view.update({fauna,time:t});const bird=flockScene.children[0];
          if(flockScene.children.length!==1||!bird.isInstancedMesh||bird.castShadow||bird.count!==22)throw Error('Flock budget');
          return [...bird.instanceMatrix.array,view.flock.clock.value];};
        const before=draw(.7);draw(2);const after=draw(.7);
        if(before.some((v,i)=>v!==after[i]))throw Error('Flock seek');
        // Keep the formation fixed. Only the shader clock changes between these captures.
        const renderer=frameit.stage.renderer,previous=renderer.getRenderTarget(),target=new T.WebGLRenderTarget(128,128);
        const camera=new T.OrthographicCamera(-.4,.4,.4,-.4,.01,5);
        const center=fauna.at(fauna.list[0],0,.7).pos;
        camera.position.copy(center).add(new T.Vector3(1,.2,0));camera.lookAt(center);
        flockScene.add(new T.AmbientLight(0xffffff,2));
        const pixels=time=>{
          view.flock.clock.value=time;
          renderer.setRenderTarget(target);renderer.render(flockScene,camera);
          if(renderer.info.render.calls!==1)throw Error('Flock draw count '+renderer.info.render.calls);
          const data=new Uint8Array(128*128*4);
          renderer.readRenderTargetPixels(target,0,0,128,128,data);
          return data;
        };
        try{
          const a=pixels(.7),b=pixels(.8),c=pixels(.7);
          if(!a.some((v,i)=>v!==b[i])||a.some((v,i)=>v!==c[i]))throw Error('Wing shader motion or seek');
        }finally{renderer.setRenderTarget(previous);target.dispose();}
      }
      const box=new T.Box3().setFromObject(asset.root),size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3()),heads=[];
      asset.root.traverse(o=>{if(o.isBone&&/head|pelvis/i.test(o.name))heads.push({name:o.name,at:o.getWorldPosition(new T.Vector3()).toArray()});});
      const camera=new T.PerspectiveCamera(35,innerWidth/innerHeight,.01,100);camera.position.copy(center).add({x:species==='dog'?1.7:1.9,y:species==='dog'?.7:1.1,z:species==='dog'?2.1:2.5});camera.lookAt(center);
      const floor=new T.Mesh(new T.PlaneGeometry(20,20),new T.MeshStandardMaterial({color:0x9dae92}));floor.rotation.x=-Math.PI/2;floor.position.y=-.015;if(species==='dog'||species==='deer')scene.add(floor);
      document.querySelectorAll('body > :not(#app)').forEach(e=>e.style.display='none');
      frameit.stage.renderer.setAnimationLoop(()=>frameit.stage.renderer.render(scene,camera));
      return{species,model:asset.root.userData.animal,triangles,tests,bones:first.length/10,replayError,switchError,restMotion,motion,size:size.toArray(),min:box.min.toArray(),heads};
    },species);
    const limit={dog:6000,cow:6000,rabbit:3500,gull:3000,birds:400}[species];
    report.bytes=bytes(species+'.glb');
    if(limit){
      assert(report.triangles<=limit,species+' triangle budget');
      assert(report.bytes<=350000,species+' size budget');
    }
    if(species==='deer')assert(report.bytes<=900000,'Deer size budget');
    assert(report.bones<=35,species+' joint budget');
    for(const test of report.tests){
      assert(test.hz>0 && test.hz<=({cow:1,deer:2.5}[species]??3.5),species+' cadence '+JSON.stringify(test));
      if(species!=='rabbit')assert(test.maxScale>0&&test.maxScale<=1.04,species+' stretch '+test.maxScale);
      assert(test.slide<.04,species+' slide '+test.slide);
      if(test.speed>=6)assert(test.air>0,species+' never airborne');
    }
    assert.equal(report.model,species);assert(report.bones>=10,`${species}: skeleton missing`);assert(report.motion>.01,`${species}: supplied animation did not play`);assert(report.replayError<1e-7,`${species}: replay seek changed pose`);
    assert(report.switchError<1e-7,`${species}: switching animation broke replay`);
    if(species==='duck'||species==='deer')assert(report.restMotion>.01,`${species}: water/idle pose missing`);
    assert(report.size.every(n=>Number.isFinite(n)&&n<2.6),`${species}: wrong scale`);
    if(species==='dog')assert(report.min[1]>-.12,`Dog paws below the road: ${report.min[1]}`);
    await page.screenshot({path:`${out}/${species}.png`});reports.push(report);console.log(JSON.stringify(report));
  }
  assert.deepEqual(errors,[],'Animal browser/shader errors');
  await writeFile(`${out}/report.json`,JSON.stringify(reports,null,2));
}finally{await browser.close();await server.close();}
