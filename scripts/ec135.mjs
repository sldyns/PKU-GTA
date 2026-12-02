// Convert the pinned FlightGear EC135 and red mountain livery into game-space metres.
// The original AC meshes, UVs, textures and licence ship in art/actors/source/ec135.
import {readFile,writeFile} from 'node:fs/promises';
import * as T from 'three';
import {mergeVertices,toCreasedNormals,mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {MeshoptSimplifier} from 'meshoptimizer';

const assets=new URL('../art/actors/',import.meta.url),prefix='source/ec135/Models/';
const exterior=new Set(('fuselage lowskid nosefl IBF buckle triangle standardstep backdoor.L backdoor.R frontdoor.L frontdoor.R reardoor.L reardoor.R windscreen_tri glas backdoorglas.L backdoorglas.R frontdoorglas.L frontdoorglas.R frontdoorhandle.L frontdoorhandle.R backdoorhandle.L backdoorhandle.R Tblade engine exhaust antenna rotorcap wiper1 wiperblade frontlight frontlight2 strobes').split(' '));
const models=[
  ['ec135.ac',n=>exterior.has(n)],['interior.ac',n=>!n.startsWith('reardoor_win')],
  ['cpdsa_single.ac',()=>true],['rotors/mainrotor.ac',n=>!n.startsWith('blurred')&&n!=='blade1.002']
];
const parent=(name,offset)=>{const g=new T.Group();g.name=name;g.position.set(...offset);return g;};
const root=parent('EC135',[0,0,0]),main=parent('main_rotor',[0,3.151,-1.713]),tail=parent('tail_rotor',[-.09757,2.22736,-7.55316]);
root.add(main,tail);
const materials=new Map(),textures=new Map(),groups=new Map([[root,new Map()],[main,new Map()],[tail,new Map()]]);
function material(source,filename,isGlass){
  const tex=isGlass?'':filename==='WhiteDefault.png'?'liveries/air_zermatt.png':filename;
  const key=isGlass?'Cockpit_glazing':tex||source;
  if(materials.has(key))return materials.get(key);
  const rgb=source.match(/ rgb ([.\d]+) ([.\d]+) ([.\d]+)/)?.slice(1).map(Number)||[1,1,1];
  const m=new T.MeshStandardMaterial({name:key,color:new T.Color(...rgb),metalness:tex?.13:.24,roughness:.47});
  if(isGlass){m.color.set(0x547b89);m.opacity=.50;m.transparent=true;m.metalness=.5;m.roughness=.16;}
  if(tex)textures.set(key,prefix+tex);
  materials.set(key,m);return m;
}
for(const [file,include] of models){
  const src=(await readFile(new URL(prefix+file,assets),'utf8')).replace(/\r/g,''),mats=src.match(/^MATERIAL .+$/gm);
  for(const section of src.split(/^OBJECT poly$/m).slice(1)){
    const name=section.match(/^name "(.+)"$/m)?.[1];if(!include(name))continue;
    const rotor=file.startsWith('rotors/'),owner=rotor||name==='rotorcap'?main:name==='Tblade'?tail:root;
    const part=section.split(/^kids \d+/m)[0];
    if(/^rot |^loc |^texoff |^texrep (?!1 1$)/m.test(part))throw Error('Review source transform '+name);
    if(/^numsurf 0$/m.test(part))continue;
    const v=part.match(/^numvert (\d+)\n([\s\S]+?)\nnumsurf/m),verts=v[2].trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
    const texture=part.match(/^texture "([^"]+)"/m)?.[1]||'',crease=Number(part.match(/^crease (.+)/m)?.[1]||45);
    const sets=new Map();
    for(const match of part.matchAll(/^SURF (\S+)\nmat (\d+)\nrefs (\d+)\n((?:[-.\deE+]+ [^\n]+\n?)+)/gm)){
      const count=Number(match[3]);if(count<3||(parseInt(match[1],16)&15)!==0)continue;
      const m=material(mats[Number(match[2])],rotor&&texture?'rotors/'+texture:texture,/glas|windscreen|rearwin/.test(name)||/ trans 0\.[1-9]/.test(mats[Number(match[2])]));
      if(!sets.has(m))sets.set(m,{p:[],uv:[]});const {p,uv}=sets.get(m);
      const refs=match[4].trim().split('\n').slice(0,count).map(l=>l.trim().split(/\s+/).map(Number));
      for(let k=2;k<count;k++)for(const [idx,u,v] of [refs[0],refs[k-1],refs[k]]){
        let [aft,up,right]=verts[idx];
        if(file==='cpdsa_single.ac'){
          const pitch=-21*Math.PI/180,c=Math.cos(pitch),s=Math.sin(pitch);
          [aft,up]=[.634+aft*c+up*s,-.019-aft*s+up*c];
        }
        if(rotor)p.push(right,up,-aft);else p.push(right-owner.position.x,up+1.35-owner.position.y,1.31-aft-owner.position.z);
        uv.push(u,1-v);
      }
    }
    for(const [m,{p,uv}] of sets){
      const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(p,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      const batches=groups.get(owner);if(!batches.has(m))batches.set(m,[]);
      batches.get(m).push(mergeVertices(toCreasedNormals(geo,Math.max(1,crease)*Math.PI/180)));
    }
  }
}
globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend?.();}};
await MeshoptSimplifier.ready;
function reduce(g,tier){
  if(!tier)return g;
  const ix=Uint32Array.from(g.index.array),pos=g.attributes.position.array;
  const target=Math.max(12,Math.floor(ix.length*[1,.40,.105][tier]/3)*3);
  if(target>=ix.length)return g;
  const [indices]=MeshoptSimplifier.simplify(ix,pos,3,target,tier===1?.013:.064,['Permissive']);
  const [remap,count]=MeshoptSimplifier.compactMesh(indices),out=new T.BufferGeometry();
  for(const [name,attr] of Object.entries(g.attributes)){
    const values=new Float32Array(count*attr.itemSize);
    for(let i=0;i<remap.length;i++)if(remap[i]!==0xffffffff)values.set(attr.array.subarray(i*attr.itemSize,(i+1)*attr.itemSize),remap[i]*attr.itemSize);
    out.setAttribute(name,new T.BufferAttribute(values,attr.itemSize));
  }
  out.setIndex(new T.BufferAttribute(indices,1));return out;
}
function assignTextures(glb){
  const len=glb.readUInt32LE(12),json=JSON.parse(glb.toString('utf8',20,20+len));
  json.images=[];json.textures=[];
  for(const m of json.materials){const uri=textures.get(m.name);if(!uri)continue;
    const index=json.images.push({uri})-1;json.textures.push({source:index,sampler:0});m.pbrMetallicRoughness.baseColorTexture={index};
  }
  json.samplers=[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}];
  json.asset.copyright='Heiko Schulz and the FlightGear EC135 contributors. See source/ec135/LICENSE.';
  const bytes=Buffer.from(JSON.stringify(json)),aligned=(bytes.length+3)&~3,head=Buffer.alloc(20+aligned,32);
  glb.copy(head,0,0,20);bytes.copy(head,20);head.writeUInt32LE(aligned,12);const result=Buffer.concat([head,glb.subarray(20+len)]);result.writeUInt32LE(result.length,8);return result;
}
for(let tier=0;tier<3;tier++){
  for(const [owner,batches] of groups){
    for(const mesh of owner.children.filter(o=>o.isMesh))owner.remove(mesh);
    for(const [m,geos] of batches){const mesh=new T.Mesh(reduce(mergeGeometries(geos),tier),m);mesh.name=owner.name+'_'+m.name.replace(/\W/g,'_');owner.add(mesh);}
  }
  const glb=await new GLTFExporter().parseAsync(root,{binary:true});
  await writeFile(new URL('heli'+tier+'.glb',assets),assignTextures(Buffer.from(glb)));
}
