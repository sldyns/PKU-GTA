// Additional index streams only. All tiers keep the original skinned vertices and UVs.
import {readFileSync,writeFileSync} from 'node:fs';
import {MeshoptSimplifier} from 'meshoptimizer';
const dir=new URL('../art/actors/',import.meta.url),buffers=[],records={};
let offset=0;
await MeshoptSimplifier.ready;
for(const name of ['visitor','classmate','athlete']){
  const file=readFileSync(new URL(name+'.glb',dir)),length=file.readUInt32LE(12);
  const doc=JSON.parse(file.toString('utf8',20,20+length)),data=file.subarray(28+length);
  function values(index,width){
    const a=doc.accessors[index],view=doc.bufferViews[a.bufferView],type={5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType];
    if(view.byteStride&&view.byteStride!==width*type.BYTES_PER_ELEMENT)throw Error('Interleaved source');
    return new type(data.buffer,data.byteOffset+(view.byteOffset||0)+(a.byteOffset||0),a.count*width);
  }
  records[name]={};
  for(const node of doc.nodes.filter(n=>n.mesh!==undefined)){
    const [p]=doc.meshes[node.mesh].primitives,idx=Uint32Array.from(values(p.indices,1)),pos=values(p.attributes.POSITION,3);
    records[name][node.name]=[[.37,.023],[.085,.075]].map(([ratio,error])=>{
      const [indices]=MeshoptSimplifier.simplify(idx,pos,3,Math.max(24,3*Math.floor(idx.length*ratio/3)),error,['Permissive']);
      if(pos.length/3>=65536)throw Error('Crowd mesh exceeds 16-bit stream');
      const buf=Buffer.from(Uint16Array.from(indices).buffer),at=offset;buffers.push(buf);offset+=buf.length;return [at,indices.length];
    });
  }
}
const header=Buffer.from(JSON.stringify(records)),n=(header.length+3)&~3,prefix=Buffer.alloc(4+n,32);
prefix.writeUInt32LE(n);header.copy(prefix,4);writeFileSync(new URL('crowd-lod.bin',dir),Buffer.concat([prefix,...buffers]));
