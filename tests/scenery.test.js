import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {Occlusion} from '../game/occlusion.js';
import {GameMirror} from '../game/mirror.js';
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
  assert.ok(m.atShore(c,s,{hasWater:true}));
  assert.equal(m.atShore(c,{...s,distantDetail:true},{hasWater:true}),false);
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
  const select=z=>scenery.select(mesh,{slot:0,state:{},lodEye:[0,0,z],focal:1},1,{data,used:0});
  assert.equal(select(2000)[0].b.vertexCount,entry[5]);
  assert.equal(select(55)[0].b.vertexCount,entry[1]);
  assert.equal(select(5),null);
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
