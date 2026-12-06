// Original game assets. Static pieces sharing a finish are batched around each moving pivot.
import {writeFile} from 'node:fs/promises';
import * as T from 'three';
import {brakeGrip,brakeGuideY} from '../game/grips.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';

globalThis.FileReader=class {
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend?.();}
};
const out=new URL('../art/actors/',import.meta.url);
const mat=(name,color,metalness=0,roughness=.46)=>Object.assign(new T.MeshStandardMaterial({color,metalness,roughness}),{name});
const ink=mat('Midnight blue',0x203540,.36,.3),rubber=mat('Charcoal',0x232b2e,.08,.65);
const fabric=mat('Saffron ripstop',0xf4a332,0,.84),cream=mat('Ivory ripstop',0xffebc9,0,.82),teal=mat('Petrol ripstop',0x225664,0,.83);
const line=mat('Braided cord',0xe6dbc0,0,.75);
function group(name,parent){const g=new T.Group();g.name=name;parent?.add(g);return g;}
const V=a=>new T.Vector3(...a);
function put(g,geo,m,position=[0,0,0],rotation=[0,0,0]){
  const mesh=new T.Mesh(geo,m);mesh.position.set(...position);mesh.rotation.set(...rotation);g.add(mesh);return mesh;
}
function beam(g,a,b,r,m,n=8,tip=r){
  const A=V(a),B=V(b),dir=B.clone().sub(A);
  const mesh=put(g,new T.CylinderGeometry(tip,r,dir.length(),n),m,A.add(B).multiplyScalar(.5).toArray());
  mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),dir.normalize());return mesh;
}
function skin(g,m,nx,ny,point,reverse=false){
  const p=[],ix=[];
  for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++)p.push(...point(i/nx,j/ny));
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const a=j*(nx+1)+i,b=a+1,c=a+nx+1,d=c+1;
    ix.push(...(reverse?[a,c,b,b,c,d]:[a,b,c,b,d,c]));
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(p,3));geo.setIndex(ix);geo.computeVertexNormals();return put(g,geo,m);
}
function compact(root){
  for(const child of [...root.children])if(child.isGroup)compact(child);
  const byMat=new Map();
  for(const obj of [...root.children])if(obj.isMesh){
    obj.updateMatrix();const geo=obj.geometry.index?obj.geometry.toNonIndexed():obj.geometry;
    geo.applyMatrix4(obj.matrix);geo.deleteAttribute('uv');const list=byMat.get(obj.material)||[];
    list.push(geo);byMat.set(obj.material,list);root.remove(obj);
  }
  for(const [m,list] of byMat){const geo=mergeGeometries(list);geo.setIndex(Array.from({length:geo.attributes.position.count},(_,i)=>i));const mesh=put(root,geo,m);mesh.name=m.name.replaceAll(' ','_');}
}
async function save(root,name){
  compact(root);const result=await new GLTFExporter().parseAsync(root,{binary:true});await writeFile(new URL(name+'.glb',out),new Uint8Array(result));
}
function chute(){
  const root=group('Ram_air'),half=3.18,cells=9;
  // Inflated nine-cell parafoil: cambered top, cupped underside and open leading-edge inlets.
  function foil(t,v,top){
    const x=(t*2-1)*half,billow=Math.pow(Math.abs(Math.sin(t*cells*Math.PI)),.8);
    const thickness=(.24+.20*Math.sin(Math.PI*v))*(1-.83*v)*(.62+.38*billow);
    return [x,4.12-.79*(x/half)**2+.25*Math.sin(Math.PI*v)+(top?thickness:0),1.46-2.58*v-.45*(x/half)**2];
  }
  for(let i=0;i<cells;i++){
    const m=[teal,cream,fabric,fabric,cream,fabric,fabric,cream,teal][i],t=u=>(i+u)/cells;
    skin(root,m,6,10,(u,v)=>foil(t(u),v,true));skin(root,m,6,10,(u,v)=>foil(t(u),v,false),true);
    skin(root,rubber,5,1,(u,v)=>{const a=foil(t(u),.035,false),b=foil(t(u),.035,true);return [a[0],a[1]+v*(b[1]-a[1]),a[2]];});
    for(const end of i===cells-1?[i,i+1]:[i]){
      skin(root,m,1,10,(u,v)=>{const a=foil(end/cells,v,false),b=foil(end/cells,v,true);return [a[0],a[1]+u*(b[1]-a[1]),a[2]];},end===0);
    }
  }
  for(const s of [-1,1]){
    const name=s>0?'left':'right',x=s*brakeGrip.x;
    const toggle=group('toggle_'+name,root);
    toggle.position.set(x,brakeGrip.y,brakeGrip.z);
    const a=[-brakeGrip.halfWidth,0,0],b=[brakeGrip.halfWidth,0,0],tip=[0,brakeGrip.loopHeight,0];
    beam(toggle,a,b,.013,fabric);beam(toggle,a,tip,.009,fabric);beam(toggle,b,tip,.009,fabric);
    const cord=group('brake_line_'+name,root);
    cord.position.set(s*.85,brakeGuideY,.05+(.79-.5)*.64);
    beam(cord,[0,0,0],[x-cord.position.x,brakeGrip.y+brakeGrip.loopHeight-brakeGuideY,brakeGrip.z-cord.position.z],.006,line,5);
    for(const v of [.16,.79]){
      const riser=[s*.146,1.43,.024+(v-.5)*.13],junction=[s*.85,2.51,.05+(v-.5)*.64];
      beam(root,riser,junction,.014,ink,5);
      for(const span of [.17,.40,.64,.86,1])beam(root,junction,foil((1+s*span)/2,v,false),.009,line,4);
    }
  }
  return root;
}
await save(chute(),'canopy');
