import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {Occlusion} from '../game/occlusion.js';
import {GameMirror} from '../game/mirror.js';
import {Actors} from '../game/actors.js';
import {shoreWindow} from '../game/shore-reflection.js';
import {TerrainRanges} from '../game/terrain.js';
import {Scenery} from '../game/scenery.js';

test('a wall hides only a fully covered box behind it',()=>{
  const walls=new Occlusion(new Float32Array([-1.5,-1.5,3, 1.5,-1.5,3, 1.5,1.5,3, -1.5,1.5,3]));
  const context={slot:0,vp:[1,0,0,0, 0,1,0,0, 0,0,1,1, 0,0,0,0],lodEye:[0,0,0]};
  const view=walls.forView(context);
  assert.ok(view.hides([-.1,-.1,6,.1,.1,6.2]));
  assert.equal(view.hides([-.1,-.1,2.5,.1,.1,2.7]),false);
  assert.equal(view.hides([2.7,-.1,6,4,.1,6.2]),false);
  const mirror=walls.forView({...context,slot:3,waterLevel:2});
  assert.equal(mirror.hides([-.1,-.1,6,.1,.1,6.2]),false);
});

test('mirror capture renews on a cut or a lighting change and has bounded reuse',()=>{
  const m=Object.create(GameMirror.prototype);
  Object.assign(m,{e:{waterLevel:0,lastReflection:1,canvas:{width:800,height:500}},pending:[],step:0,skipped:0});
  const c={eye:[0,2,0],target:[0,1,-6]},s={hour:10.5,season:1,weather:0};
  assert.ok(m.needs(c,s));assert.equal(m.needs(c,s),false);assert.equal(m.needs(c,s),false);m.lastCaptureTime-=240;assert.ok(m.needs(c,s));
  assert.ok(m.needs({...c,eye:[15,2,0]},s));
  assert.ok(m.needs(c,{...s,hour:11}));
});

test('shore reprojection reuses colour and depth only inside the captured camera guard',()=>{
  const m=Object.create(GameMirror.prototype),target={w:800,h:600};
  m.e={waterLevel:0,aspect:4/3,qualityPreset:'high',reflectTarget:target,probeTarget:{w:912,h:684},lastReflection:10};
  const c={eye:[0,2,0],target:[0,1,-5],fov:.85},s={firstPerson:true,time:10};
  const live={when:10,key:'day',target};
  assert.ok(m.canReproject(c,s,{hasWater:true}));
  assert.equal(m.canReproject(c,{...s,distantDetail:true},{hasWater:true}),false);
  assert.ok(m.refresh(c,s,null,'day',false));
  assert.equal(m.refresh({...c,eye:[.08,2,0],target:[.08,1,-5]},{...s,time:10.1},live,'day',false),false);
  assert.ok(m.refresh({...c,target:[4,1,-3]},s,live,'day',false));
  assert.ok(m.refresh(c,s,live,'night',false));
  assert.ok(m.refresh(c,{...s,time:10.4},live,'day',false));
  assert.ok(m.refresh(c,s,{...live,target:{}},'day',false));
});

test('approaching a campus mesh restores the medium tier then the original geometry',()=>{
  const records=JSON.parse(readFileSync(new URL('../art/scenery/catalog.json',import.meta.url))).records;
  const [hash,entry]=Object.entries(records).find(([,r])=>r.length===8);
  const scenery=Object.assign(Object.create(Scenery.prototype),{records,byBucket:new WeakMap(),views:[],buffer:{}});
  const data=new Float32Array(28);data[0]=data[5]=data[10]=data[15]=1;
  const mesh={resource:{hash},count:1,primaryOpaque:true,data,spatial:[0,0,0,1,0]};
  const select=(bucket,z)=>scenery.select(bucket,{slot:0,state:{},lodEye:[0,0,z],focal:1},1,{data,used:0});
  assert.equal(select(mesh,72)[0].b.vertexCount,entry[5]);
  assert.equal(select(mesh,26)[0].b.vertexCount,entry[1]);
  assert.equal(select(mesh,25),null);
  const crown={...mesh,uniformMaterial:45,qualityKey:'leaves'};
  assert.equal(select(crown,122)[0].b.vertexCount,entry[5]);
  assert.equal(select(crown,42)[0].b.vertexCount,entry[1]);
  assert.equal(select(crown,41),null);
});

test('the offline distance meshes address valid source indices and district rows',()=>{
  const get=(base,f)=>readFileSync(new URL(base+f,import.meta.url));
  const path='../art/scenery/',scene=JSON.parse(get('../campus/assets/runtime/scene/','manifest.json'));
  const catalog=JSON.parse(get(path,'catalog.json')),districts=JSON.parse(get(path,'districts.json'));
  // A newly synced campus can render natively until a new source-matched pack is baked.
  assert.equal(catalog.scene,districts.scene);
  const bytes=get(path,'indices.bin');assert.equal(bytes.length,catalog.bytes);
  const source=new Map(scene.meshes.map(m=>[m.hash,m]));
  for(const [hash,record] of Object.entries(catalog.records)){
    const mesh=source.get(hash);
    assert.ok(record.length===4||record.length===8);
    if(record.length===8)assert.ok(record[5]<record[1]);
    for(let tier=0;tier<record.length;tier+=4){
      const [offset,count,width,error]=record.slice(tier,tier+4);
      assert.ok(offset%4===0&&count%3===0&&count>0&&error>=0&&offset+count*width<=bytes.length);
      assert.ok([2,4].includes(width));
      if(mesh)for(let i=offset,end=i+count*width;i<end;i+=width)assert.ok((width===2?bytes.readUInt16LE(i):bytes.readUInt32LE(i))<mesh.uniqueVertexCount);
    }
  }
  const data=gunzipSync(get(path,'districts.bin.gz'));
  assert.equal(data.length,districts.vertices*36+districts.indices*4);
  let consumed=0;for(const {start,count} of districts.groups){assert.equal(start,consumed);consumed+=count;}
  assert.equal(consumed,districts.indices);
  for(const [group,start,count] of Object.values(districts.members))assert.ok(group<districts.groups.length&&start+count<=districts.instances);
  for(let i=districts.vertices*36;i<data.length;i+=4)assert.ok(data.readUInt32LE(i)<districts.vertices);
});


test('layered terrain retains original indices through detail transitions',()=>{
  const catalog=JSON.parse(readFileSync(new URL('../art/scenery/terrain.json',import.meta.url)));
  const scenery=Object.create(Scenery.prototype);
  scenery.byBucket=new WeakMap();
  for(const qualityKey of Object.keys(catalog.meshes)){
    const bucket={qualityKey};
    assert.equal(scenery.prepare(bucket),null);
    assert.ok(scenery.byBucket.has(bucket));
  }
});

test('terrain keeps crossing triangles, original index order, and the partial final leaf',()=>{
  const bucket={resource:{hash:'mesh'},count:1,vertexCount:21,data:new Float32Array(28)};
  const meshes={land:{hash:'mesh',count:21,boxes:[
    -8,-8,-8, 8,8,8, -80,-8,-8,-72,8,8, -64,-8,-8,-56,8,8, 0,-8,-8,16,8,8,
  ]}};
  const terrain=new TerrainRanges({meshes,span:6},{buckets:new Map([['land',bucket]])});
  const first=terrain.visible(bucket,[[1,0,0,0]],0,{});
  assert.deepEqual(first,[[0,6],[18,3]]);
  assert.equal(terrain.visible(bucket,[[1,0,0,.5]],0,{}),first);
  assert.deepEqual(terrain.visible(bucket,[[1,0,0,12]],0,{}),[[0,21]]);
  assert.deepEqual(terrain.visible(bucket,[[-1,0,0,-20]],0,{}),[]);
  assert.deepEqual(terrain.visible(bucket,[],0,{}),[[0,21]]);
  assert.equal(terrain.visible(bucket,[],0,{distantDetail:true}),null);
  assert.equal(terrain.visible(bucket,[],2,{}),null);
});

test('an occluded shore capture resumes when the query expires, water reappears or the camera cuts',()=>{
  const m=Object.create(GameMirror.prototype),target={w:800,h:600};
  m.e={waterLevel:0,aspect:4/3,reflectTarget:target,probeTarget:{w:912,h:684},lastReflection:10};
  const c={eye:[0,2,0],target:[0,2,-5],fov:.85},s={time:10},live={when:10,key:'view',target};
  m.refresh(c,s,null,'view',false);m.step=20;
  m.lastSeen={pose:m.shorePose,index:18,visible:false};
  s.time=10.6;assert.equal(m.refresh(c,s,live,'view',false),false);
  m.step=26;assert.equal(m.refresh(c,s,live,'view',false),true);
  m.lastSeen.index=26;m.lastSeen.visible=true;assert.equal(m.refresh(c,s,live,'view',false),true);
  m.lastSeen.visible=false;assert.equal(m.refresh({...c,target:[4,2,-5]},s,live,'view',false),true);
});


test('shore warp only clips a proven half-plane and preserves wave sampling at the horizon',()=>{
  // Camera reflected one metre below the surface, horizontal and looking down -Z.
  const m=new Float32Array(16);m[0]=1;m[5]=-1;m[11]=-1;m[13]=-1;
  const projection=new Float32Array(16);projection[10]=-1;projection[14]=-.3;
  const e={state:{},waterLevel:0,vp:m,projection,reflectionScissor:()=>null};
  const water={uniformMaterial:4,count:1,waterRanges:[[0,6,0,0,0,5,.05,10]]};
  const visible={reflectionSources:{drawItems:[{b:water}]}},target={w:600,h:400};
  assert.deepEqual(shoreWindow(e,visible,m,target),[0,0,600,205]);
  water.waterRanges[0][6]=2;assert.equal(shoreWindow(e,visible,m,target),null);
  water.count=2;assert.equal(shoreWindow(e,visible,m,target),null);
});


test('a moving flight camera can reuse a reflection through small FOV changes',()=>{
  const m=Object.create(GameMirror.prototype),target={w:640,h:500};
  m.e={waterLevel:0,aspect:1.28,qualityPreset:'high',gameAdaptive:true,
    reflectTarget:target,probeTarget:{w:896,h:700},canvas:{width:860,height:680},lastReflection:12};
  const camera={eye:[60,42,0],target:[60,40,-10],fov:.85},s={time:12};
  const key=m.sceneKey(camera,s),live={when:12,key,target};
  const changed={eye:[60,42,-1],target:[60,40,-11],fov:.87};
  assert.ok(m.canReproject(camera,s,{hasWater:true}));
  assert.ok(m.refresh(camera,s,null,key,false));
  assert.equal(m.sceneKey(changed,s),key);
  assert.equal(m.refresh(changed,{time:12.2},live,key,false),false);
  assert.ok(m.refresh({...camera,fov:1.4},{time:12.2},live,key,false));
});

test('ground shadow masks stay separate on foot and combine while riding',()=>{
  const bike={ground:true,x:0,z:0},person={ground:true,x:1,z:0};
  const gl={isEnabled:()=>false,disable(){},enable(){},bindVertexArray(){},activeTexture(){}};
  const receivers=[];
  const actors=Object.assign(Object.create(Actors.prototype),{
    engine:{lighting:{direct:1}},gl,update(){},bind(){},
    visibleActors:()=>[bike,person],
    shadow:{receivers,prepareGround(actors,casters,walker,index){receivers.push({casters,index});}}
  });
  const eye=[0,2,0];
  actors.prepareMain(null,eye,{mode:'foot'});
  assert.deepEqual(receivers,[{casters:[bike],index:0},{casters:[person],index:1}]);
  actors.prepareMain(null,eye,{mode:'bike'});
  assert.deepEqual(receivers,[{casters:[bike,person],index:0}]);
  actors.engine.lighting.direct=0;
  actors.prepareMain(null,eye,{mode:'foot'});
  assert.deepEqual(receivers,[]);
});
