import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
function gltf(name){const data=readFileSync(new URL('../art/actors/'+name+'.glb',import.meta.url));assert.equal(data.toString('ascii',0,4),'glTF');assert.equal(data.readUInt32LE(8),data.length);return JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));}
test('both dressed characters include a compatible rig, full material textures and mocap clips',()=>{
  for(const name of ['student','visitor']){const d=gltf(name);assert.deepEqual(d.animations.map(a=>a.name),['Idle','Walk']);assert.equal(d.skins[0].joints.length,80);assert.ok(d.images.length>=6);assert.ok(d.nodes.some(n=>n.name==='Outfit_original'&&n.mesh!==undefined));}
});
for(const [label,parts] of [['bike',['cranks','handlebar','pedal_L','pedal_R','wheel_F','wheel_R']],['plane',['propeller','aileron_L','aileron_R','rudder']]]){
  test(label+' retains articulated parts at each progressively cheaper LOD',()=>{let previous=Infinity;for(let i=0;i<3;i++){const d=gltf(label+i),names=d.nodes.map(n=>n.name);for(const p of parts)assert.ok(names.includes(p));const triangles=d.meshes.flatMap(m=>m.primitives).reduce((n,p)=>n+d.accessors[p.indices].count/3,0);assert.ok(triangles<previous);previous=triangles;}});
}
