// Build distance indices into the original campus vertex buffers. No vertices,
// texture coordinates or normals are rewritten by the game.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {gunzipSync,gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve,sep} from 'node:path';
import {bakeTerrain} from './terrain-ranges.mjs';
import {MeshoptSimplifier as simplify} from 'meshoptimizer';
const localUrl=path=>pathToFileURL(resolve(path)+sep);
const directory=process.argv[2]?localUrl(process.argv[2]):new URL('../campus/assets/runtime/scene/',import.meta.url);
const output=process.argv[3]?localUrl(process.argv[3]):new URL('../art/scenery/',import.meta.url);
const chunkDirectory=process.argv[4]?localUrl(process.argv[4]):directory;
const manifest=JSON.parse(await readFile(new URL('manifest.json',directory)));
const {meshes,buckets,chunks}=manifest;
const frequency=new Map(),cache=new Map(),exemptMeshes=new Set(),nonExemptMeshes=new Set();
const keepPrecision=k=>k.includes('-pond-ground-cut-')||/^(?:ground-plate|geographic-basemap|campus-land|mapped-green|lawn-|roads-|footpaths-|road-plazas|water-edge|site-verge-campus-|site-walk-campus-)/.test(k);
for(const b of buckets){
  frequency.set(b.mesh,(frequency.get(b.mesh)||0)+b.count);
  if(keepPrecision(b.key||''))exemptMeshes.add(b.mesh);
  else nonExemptMeshes.add(b.mesh);
}
async function chunk(index){
  if(cache.has(index))return cache.get(index);
  const c=chunks[index];
  let compressed;
  try{compressed=await readFile(new URL(c.file,directory));}
  catch{compressed=await readFile(new URL(c.file,chunkDirectory));}
  let raw=gunzipSync(compressed);
  if(c.shuffle){
    const bytes=Buffer.allocUnsafe(raw.length);let i=0;
    for(let lane=0;lane<c.shuffle;lane++)for(let j=lane;j<raw.length;j+=c.shuffle)bytes[j]=raw[i++];
    raw=bytes;
  }
  if(createHash('sha256').update(raw).digest('hex')!==c.sha256)throw Error('Unknown campus chunk encoding: '+c.file);
  if(cache.size>=10)cache.delete(cache.keys().next().value);
  cache.set(index,raw);return raw;
}
await simplify.ready;
const records={},parts=[],partsByHash=new Map();let bytes=0;
for(const [i,count] of [...frequency].sort(([a],[b])=>meshes[a].buffer.chunk-meshes[b].buffer.chunk)){
  const m=meshes[i];
  if((exemptMeshes.has(i)&&!nonExemptMeshes.has(i))||m.vertexCount<180||m.vertexCount*count<12000||m.buffer.length!==m.uniqueVertexCount*8)continue;
  const v=await chunk(m.buffer.chunk);
  const points=new Float32Array(v.buffer,v.byteOffset+m.buffer.offset,m.buffer.length);
  let indices;
  if(m.indices){
    const raw=await chunk(m.indices.chunk),Type=m.indexType==='uint16'?Uint16Array:Uint32Array;
    indices=new Uint32Array(new Type(raw.buffer,raw.byteOffset+m.indices.offset,m.vertexCount));
  }else indices=Uint32Array.from({length:m.vertexCount},(_,k)=>k);
  const scale=simplify.getScale(points,8);
  if(!scale)continue;
  const attr=new Float32Array(m.uniqueVertexCount*5);
  for(let j=0;j<m.uniqueVertexCount;j++)for(let k=0;k<5;k++)attr[j*5+k]=points[j*8+k+3];
  const [lod,error]=simplify.simplifyWithAttributes(indices,points,8,attr,5,[.025,.025,.025,.002,.002],null,Math.max(12,Math.floor(indices.length*.14/3)*3),.028,['Permissive']);
  if(lod.length>=indices.length*.82||!lod.length)continue;
  const Type=m.uniqueVertexCount<=65536?Uint16Array:Uint32Array;
  const data=Buffer.from(new Type(lod).buffer);
  records[m.hash]=[bytes,lod.length,Type.BYTES_PER_ELEMENT,error*scale];
  partsByHash.set(m.hash,data);parts.push(data);bytes+=data.length;
  if(bytes%4){parts.push(Buffer.alloc(2));bytes+=2;}
  // The horizon tier shares the high-resolution vertex and material buffers.
  // Keep normal and UV seams in the error metric even at the smallest scale.
  const [horizon,horizonError]=simplify.simplifyWithAttributes(indices,points,8,attr,5,
    [.018,.018,.018,.002,.002],null,Math.max(12,Math.floor(indices.length*.035/3)*3),.07,['Permissive']);
  if(horizon.length>0&&horizon.length<lod.length*.8){
    const far=Buffer.from(new Type(horizon).buffer);
    records[m.hash].push(bytes,horizon.length,Type.BYTES_PER_ELEMENT,horizonError*scale);
    parts.push(far);bytes+=far.length;
    if(bytes%4){parts.push(Buffer.alloc(2));bytes+=2;}
  }
}
await mkdir(output,{recursive:true});
await writeFile(new URL('terrain.json',output),JSON.stringify(await bakeTerrain(manifest,chunk)));
await writeFile(new URL('indices.bin',output),Buffer.concat(parts));
await writeFile(new URL('catalog.json',output),JSON.stringify({scene:manifest.sourceHash,bytes,records}));
console.log(Object.keys(records).length+' simplified meshes, '+(bytes/1048576).toFixed(1)+' MiB');

// Assemble fixed, opaque architectural pieces into geographical batches. Keep
// per-instance shading data in a lookup table so all native materials survive batching.
const sites=new Map(),instances=[],members={},vertexData=[],triData=[];
let vertices=0,triangleWords=0;
const excluded=new Set([4,8,16,44,45,46,47,54,55]);
const decodedMeshes=new Map();
const cost=b=>(records[meshes[b.mesh].hash]?.[1]??meshes[b.mesh].vertexCount)*b.count;
for(const b of [...buckets].sort((a,b)=>Math.floor(Math.log2(cost(a)))-Math.floor(Math.log2(cost(b)))||a.data.chunk-b.data.chunk)){
  const m=meshes[b.mesh];
  if(b.count>640||m.buffer.length!==m.uniqueVertexCount*8||b.qualityRole==='tree'||b.key.includes('ground-cut')||b.key.includes('escalator'))continue;
  const lod=records[m.hash],reduced=lod&&lod[1]<m.vertexCount*.7;
  const indexCount=reduced?lod[1]:m.vertexCount;
  if(indexCount*b.count>64000||m.uniqueVertexCount>170000)continue;
  const src=await chunk(b.data.chunk),d=new Float32Array(src.buffer,src.byteOffset+b.data.offset,b.data.length);
  // Shared meshes can contain multiple owners. Only real building-local pieces
  // are bundled. Keep vegetation, signs with cutouts, glass and moving parts native.
  let ok=true,scale=0;
  for(let j=0;j<d.length;j+=28){
    if(d[j+21]<1||d[j+21]>899||d[j+22]!==0||excluded.has(d[j+20])||d[j+19]<0){ok=false;break;}
    scale=Math.max(scale,Math.hypot(...d.subarray(j,j+3),...d.subarray(j+4,j+7),...d.subarray(j+8,j+11)));
  }
  if(!ok)continue;
  const spatialBytes=await chunk(b.spatial.chunk);
  const sp=new Float32Array(spatialBytes.buffer,spatialBytes.byteOffset+b.spatial.offset,b.spatial.length);
  const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(let j=0;j<sp.length;j+=5)for(let k=0;k<3;k++){box[k]=Math.min(box[k],sp[j+k]-sp[j+3]);box[k+3]=Math.max(box[k+3],sp[j+k]+sp[j+3]);}
  if(box[3]-box[0]>126||box[5]-box[2]>126)continue;
  let geometry=decodedMeshes.get(b.mesh);
  if(!geometry){
    const raw=await chunk(m.buffer.chunk),v=new Float32Array(raw.buffer,raw.byteOffset+m.buffer.offset,m.buffer.length);
    let ids;
    if(reduced){const data=partsByHash.get(m.hash);ids=lod[2]===2?new Uint16Array(data.buffer,data.byteOffset,lod[1]):new Uint32Array(data.buffer,data.byteOffset,lod[1]);}
    else if(m.indices){const raw=await chunk(m.indices.chunk),Type=m.indexType==='uint16'?Uint16Array:Uint32Array;ids=new Type(raw.buffer,raw.byteOffset+m.indices.offset,m.vertexCount);}
    else ids=Uint32Array.from({length:m.vertexCount},(_,i)=>i);
    const unique=[],seen=new Map(),local=[];
    for(const idx of ids){let remap=seen.get(idx);if(remap===undefined){remap=unique.length;unique.push(idx);seen.set(idx,remap);}local.push(remap);}
    const points=new Float32Array(unique.length*8);
    for(let i=0;i<unique.length;i++)points.set(v.subarray(unique[i]*8,unique[i]*8+8),i*8);
    geometry={points,indices:Uint32Array.from(local),n:unique.length};decodedMeshes.set(b.mesh,geometry);
  }
  if(geometry.n*b.count>18000||vertices+geometry.n*b.count>2400000)continue;
  const cellX=Math.floor((box[0]+box[3])/112),cellZ=Math.floor((box[2]+box[5])/112);
  const error=reduced?lod[3]*scale:0,band=error>.18?2:error>.06?1:0,key=cellX+','+cellZ+','+band;
  let group=sites.get(key);
  if(!group){group={id:sites.size,box:[...box],error:0,runs:[]};sites.set(key,group);}
  group.error=Math.max(group.error,error);for(let k=0;k<3;k++){group.box[k]=Math.min(group.box[k],box[k]);group.box[k+3]=Math.max(group.box[k+3],box[k+3]);}
  members[b.key]=[group.id,instances.length/28,b.count];
  const {n,points,indices}=geometry;
  const pointBlock=new Float32Array(n*b.count*9),faces=new Uint32Array(indices.length*b.count);
  for(let j=0;j<b.count;j++){
    const id=instances.length/28;for(let k=0;k<28;k++)instances.push(d[j*28+k]);
    for(let k=0;k<n;k++){const at=(j*n+k)*9;pointBlock.set(points.subarray(k*8,k*8+8),at);pointBlock[at+8]=id;}
    for(let k=0;k<indices.length;k++)faces[j*indices.length+k]=vertices+j*n+indices[k];
  }
  vertices+=n*b.count;vertexData.push(Buffer.from(pointBlock.buffer));group.runs.push(faces);
}
const groups=[];
for(const group of sites.values()){
  const start=triangleWords;for(const run of group.runs){triData.push(Buffer.from(run.buffer));triangleWords+=run.length;}
  groups.push({box:group.box,error:group.error,start,count:triangleWords-start});
}
const all=Buffer.concat([...vertexData,...triData]);
await writeFile(new URL('districts.bin.gz',output),gzipSync(all,{level:6}));
await writeFile(new URL('districts.json',output),JSON.stringify({scene:manifest.sourceHash,vertices,indices:triangleWords,instances:instances.length/28,groups,members}));
console.log(Object.keys(members).length+' buckets in '+groups.length+' batches, '+vertices+' vertices, '+(all.length/1048576).toFixed(1)+' MiB GPU data');

// Conservative occlusion witnesses are actual opaque triangles. Join adjacent
// coplanar triangles only when their union is a convex four-sided surface.
const bins=new Map();
function sub(a,b){return a.map((v,i)=>v-b[i]);}
function cross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function dot(a,b){return a.reduce((s,v,i)=>s+v*b[i],0);}
function addFace(poly,area){
  const c=poly.reduce((sum,v)=>sum.map((a,k)=>a+v[k]/poly.length),[0,0,0]);
  const key=Math.floor(c[0]/24)+','+Math.floor(c[2]/24);
  let bin=bins.get(key);if(!bin){bin=[];bins.set(key,bin);}
  if(bin.length===32&&bin.at(-1).area>=area)return;
  bin.push({area,poly});bin.sort((a,b)=>b.area-a.area);if(bin.length>32)bin.pop();
}
const sourceTriangles=new Map();
for(const b of [...buckets].sort((a,b)=>a.data.chunk-b.data.chunk)){
  const m=meshes[b.mesh];
  const bigBox=(b.key==='box'||b.key==='v30-box')&&m.vertexCount===36;
  if(b.lods||(!bigBox&&(b.count>650||m.vertexCount*b.count>49000))||m.buffer.length!==m.uniqueVertexCount*8)continue;
  const raw=await chunk(b.data.chunk),d=new Float32Array(raw.buffer,raw.byteOffset+b.data.offset,b.data.length);
  let tris=sourceTriangles.get(b.mesh);
  for(let j=0;j<d.length;j+=28){
    if(d[j+21]<1||d[j+21]>899||d[j+22]!==0||excluded.has(d[j+20])||d[j+19]<0||d[j+20]===38||(bigBox&&d[j+20]===6))continue;
    if(!tris){
      const v=await chunk(m.buffer.chunk),p=new Float32Array(v.buffer,v.byteOffset+m.buffer.offset,m.buffer.length);
      let ix=null;if(m.indices){const k=await chunk(m.indices.chunk),Type=m.indexType==='uint16'?Uint16Array:Uint32Array;ix=new Type(k.buffer,k.byteOffset+m.indices.offset,m.vertexCount);}
      tris=[];for(let i=0;i<m.vertexCount;i+=3){const pts=[0,1,2].map(n=>{const k=(ix?ix[i+n]:i+n)*8;return [p[k],p[k+1],p[k+2]];});tris.push(pts);}
      sourceTriangles.set(b.mesh,tris);
    }
    const pending=new Set(),edges=new Map();
    for(const triangle of tris){
      const pts=triangle.map(([x,y,z])=>[0,1,2].map(k=>x*d[j+k]+y*d[j+4+k]+z*d[j+8+k]+d[j+12+k]));
      const norm=cross(sub(pts[1],pts[0]),sub(pts[2],pts[0])),area=Math.hypot(...norm)*.5;
      if(area<(bigBox?16:7)||area>2300||Math.max(...pts.map((p,i)=>Math.hypot(...sub(p,pts[(i+1)%3]))))>110)continue;
      const face={pts,n:norm.map(v=>v/(2*area)),area};let paired=false;
      for(let k=0;k<3;k++){
        const a=pts[k],b=pts[(k+1)%3],c=pts[(k+2)%3],other=edges.get(b+'|'+a);
        if(!other||!pending.has(other.face)||dot(face.n,other.face.n)<.9999999)continue;
        const q=[a,other.tip,b,c];
        if(q.some((v,i)=>dot(cross(sub(q[(i+1)%4],v),sub(q[(i+2)%4],q[(i+1)%4])),face.n)<=.001))continue;
        addFace(q,area+other.face.area);pending.delete(other.face);paired=true;break;
      }
      if(paired)continue;
      pending.add(face);for(let k=0;k<3;k++)edges.set(pts[k]+'|'+pts[(k+1)%3],{face,tip:pts[(k+2)%3]});
    }
    for(const f of pending)addFace(f.pts,f.area);
  }
}
const walls=[];
for(const bin of bins.values())for(const {poly} of bin){
  for(let i=0;i<4;i++)walls.push(...poly[Math.min(i,poly.length-1)]);
}
await writeFile(new URL('walls.bin',output),Buffer.from(Float32Array.from(walls).buffer));
console.log(walls.length/12+' opaque campus faces');
