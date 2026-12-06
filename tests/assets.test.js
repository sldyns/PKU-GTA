import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
function gltf(name){const data=readFileSync(new URL('../art/actors/'+name+'.glb',import.meta.url));assert.equal(data.toString('ascii',0,4),'glTF');assert.equal(data.readUInt32LE(8),data.length);return JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));}
test('both dressed characters include a compatible rig, full material textures and mocap clips',()=>{
  for(const name of ['student','visitor']){const d=gltf(name);assert.deepEqual(d.animations.map(a=>a.name),['Idle','Walk']);assert.equal(d.skins[0].joints.length,80);assert.ok(d.images.length>=6);const outfit=name==='student'?['Top_shirt','Trousers','Shoes','Skin_shirt','Canvas_daypack']:['Outfit_original'];for(const part of outfit)assert.ok(d.nodes.some(n=>n.name===part&&n.mesh!==undefined));}
});
for(const [label,parts] of [['bike',['cranks','handlebar','pedal_L','pedal_R','wheel_F','wheel_R']],['heli',['main_rotor','tail_rotor']]]){
  test(label+' retains articulated parts at each progressively cheaper LOD',()=>{let previous=Infinity;for(let i=0;i<3;i++){const d=gltf(label+i),names=d.nodes.map(n=>n.name);for(const p of parts)assert.ok(names.includes(p));const triangles=d.meshes.flatMap(m=>m.primitives).reduce((n,p)=>n+d.accessors[p.indices].count/3,0);assert.ok(triangles<previous);previous=triangles;}});
}
test('the city backdrop indexes complete triangles and matches its pinned source tiles',async()=>{
  const {createHash}=await import('node:crypto');
  const root=new URL('../art/surroundings/',import.meta.url);
  const manifest=JSON.parse(readFileSync(new URL('city.json',root)));
  const bytes=readFileSync(new URL('city.bin',root));
  const hash=data=>createHash('sha256').update(data).digest('hex');
  assert.equal(hash(bytes),manifest.sha256);
  assert.equal(bytes.length,manifest.vertexBytes+manifest.indexCount*4);
  assert.equal(manifest.indexCount%3,0);
  assert.equal(manifest.groups.reduce((n,g)=>n+g.count,0),manifest.indexCount);
  for(const tile of manifest.tiles)assert.equal(hash(readFileSync(new URL('source/'+tile.file,root))),tile.sha256);
});
test('sprinting uses a looped capture targeting the actual player skeleton',()=>{
  const rig=gltf('student');
  const names=new Set(rig.nodes.map(n=>n.name.replace(/:/g,'')));
  const clip=JSON.parse(readFileSync(new URL('../art/actors/run.json',import.meta.url)));
  assert.equal(clip.name,'Run');assert.ok(clip.duration>.4&&clip.duration<1);
  assert.ok(clip.tracks.some(t=>t.name==='mixamorigLeftUpLeg.quaternion'));
  for(const track of clip.tracks){assert.ok(names.has(track.name.split('.')[0]));assert.equal(track.times.length,31);assert.equal(track.times[0],0);assert.ok(track.values.every(Number.isFinite));}
});

test('parachute bundles a multi-panel canopy and suspension lines',()=>{
  const asset=gltf('canopy');
  const names=asset.materials.map(m=>m.name);
  for(const side of ['left','right']){
    for(const part of ['toggle_','brake_line_'])assert.ok(asset.nodes.some(node=>node.name===part+side&&node.children?.length));
  }
  for(const finish of ['Saffron ripstop','Petrol ripstop','Braided cord'])assert.ok(names.includes(finish));
});
test('EC135 textures are available offline at every level of detail',()=>{
  for(const level of [0,1,2]){
    const asset=gltf('heli'+level);
    for(const image of asset.images){assert.ok(image.uri.startsWith('source/ec135/Models/'));assert.ok(readFileSync(new URL('../art/actors/'+image.uri,import.meta.url)).length>0);}
    assert.ok(asset.images.some(i=>i.uri.endsWith('air_zermatt.png')));
  }
});

test('each campus crowd skin has two valid reduced index streams and a matching skeleton',()=>{
  const bytes=readFileSync(new URL('../art/actors/crowd-lod.bin',import.meta.url));
  const start=4+bytes.readUInt32LE(0),records=JSON.parse(bytes.toString('utf8',4,start));
  for(const name of ['visitor','classmate','athlete']){
    const asset=gltf(name);assert.equal(asset.skins[0].joints.length,80);
    assert.ok(asset.animations.some(c=>c.name==='Walk'));
    for(const node of asset.nodes.filter(n=>n.mesh!==undefined)){
      const p=asset.meshes[node.mesh].primitives[0],verts=asset.accessors[p.attributes.POSITION].count;
      let previous=asset.accessors[p.indices].count;
      for(const [offset,count] of records[name][node.name]){
        assert.ok(count>0&&count%3===0&&count<=previous);previous=count;
        for(let i=0;i<count;i++)assert.ok(bytes.readUInt16LE(start+offset+2*i)<verts);
      }
    }
  }
});
