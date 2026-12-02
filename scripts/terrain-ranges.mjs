// Bake outward-rounded world bounds over contiguous spans of the original index
// stream. Rendering a surviving span preserves its original vertices and order.
export async function bakeTerrain(manifest,chunk){
  const span=192,meshes={};
  for(const b of manifest.buckets){
    const mesh=manifest.meshes[b.mesh];
    if(!/pond-ground-cut-\d+$/.test(b.key)||b.count!==1||!mesh.ranges||mesh.vertexCount<32000)continue;
    const source=await chunk(mesh.buffer.chunk);
    const points=new Float32Array(source.buffer,source.byteOffset+mesh.buffer.offset,mesh.buffer.length);
    const data=await chunk(b.data.chunk);
    const m=new Float32Array(data.buffer,data.byteOffset+b.data.offset,b.data.length);
    if(m[22]!==0||m[3]||m[7]||m[11]||m[15]!==1)continue;
    let indices;
    if(mesh.indices){
      const raw=await chunk(mesh.indices.chunk),Type=mesh.indexType==='uint16'?Uint16Array:Uint32Array;
      indices=new Type(raw.buffer,raw.byteOffset+mesh.indices.offset,mesh.vertexCount);
    }
    const boxes=[];
    for(let first=0;first<mesh.vertexCount;first+=span){
      const a=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
      const end=Math.min(mesh.vertexCount,first+span);
      for(let i=first;i<end;i++){
        const j=(indices?indices[i]:i)*8,x=points[j],y=points[j+1],z=points[j+2];
        for(let k=0;k<3;k++){
          const w=m[k]*x+m[k+4]*y+m[k+8]*z+m[k+12];
          a[k]=Math.min(a[k],w);a[k+3]=Math.max(a[k+3],w);
        }
      }
      for(let k=0;k<6;k++)boxes.push(k<3?Math.floor((a[k]-.08)*8):Math.ceil((a[k]+.08)*8));
    }
    meshes[b.key]={hash:mesh.hash,count:mesh.vertexCount,boxes};
  }
  return {scene:manifest.sourceHash,span,meshes};
}
