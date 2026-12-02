// Rebuild the non-playable Beijing backdrop from the pinned OpenFreeMap vector tiles.
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {VectorTile,classifyRings} from '@mapbox/vector-tile';
import Pbf from 'pbf';
import earcut from 'earcut';
const dst=new URL('../art/surroundings/',import.meta.url),source=new URL('source/',dst);mkdirSync(source,{recursive:true});
const snapshot='20261122_124456_pt',tileBase='https://tiles.openfreemap.org/planet/'+snapshot+'/14/';
const frame={lon:116.304,lat:39.992,mx:85403.82148988487,mz:111034.47884251377},campus=[-1260,-735,530,795];
const tiles=[],output=[],groups=[];
function material(hex,k=1){return [(hex>>16)&255,(hex>>8)&255,hex&255].map(v=>Math.min(255,Math.round(v*k)));}
function emit(p,h,n,c,kind){output.push([p[0],h,p[1],...n,...c,kind]);}
function tri(a,b,c,y,col,kind=0){for(const p of [a,b,c])emit(p,y,[0,1,0],col,kind);}
function insideCampus(x,z){return x>campus[0]&&x<campus[2]&&z>campus[1]&&z<campus[3];}
function bake(tx,ty,data){
 const start=output.length,layers=new VectorTile(new Pbf(data)).layers;
 function toWorld(x,y,ext){const lng=(tx+x/ext)/16384*360-180,lat=Math.atan(Math.sinh(Math.PI*(1-2*(ty+y/ext)/16384)))*180/Math.PI;return [(lng-frame.lon)*frame.mx,(frame.lat-lat)*frame.mz];}
 const corner=toWorld(0,0,1),other=toWorld(1,1,1),ground=-2.7;
 if(insideCampus(...corner)&&insideCampus(...other))return;
 const soil=material(0x909384);
 tri(corner,[other[0],corner[1]],other,ground,soil);tri(corner,other,[corner[0],other[1]],ground,soil);
 for(const layer of ['landuse','landcover','water','transportation','building']){
  const l=layers[layer];if(!l)continue;
  for(let i=0;i<l.length;i++){
   const f=l.feature(i),prop=f.properties,kind=prop.class;
   if(layer==='landuse'&&!['residential','commercial','retail','industrial','park','cemetery','grass','school','university','hospital','pitch'].includes(kind))continue;
   const box=f.bbox(),low=toWorld(box[0],box[1],f.extent),high=toWorld(box[2],box[3],f.extent);
   if(insideCampus(...low)&&insideCampus(...high))continue;
   if(layer==='transportation'&&f.type===2){
    const widths={motorway:20,trunk:18,primary:14,secondary:11,tertiary:8,minor:5,service:3,rail:4,path:1.5};
    const width=widths[kind];if(!width||prop.brunnel==='tunnel')continue;
    const color=material(kind==='rail'?0x77796e:width>10?0x737873:0x838880);
    for(const line of f.loadGeometry()){const pts=line.map(p=>toWorld(p.x,p.y,f.extent));
     for(let j=1;j<pts.length;j++){const a=pts[j-1],b=pts[j],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);if(len<.5)continue;
      const ox=-dz/len*width/2,oz=dx/len*width/2,al=[a[0]+ox,a[1]+oz],ar=[a[0]-ox,a[1]-oz],bl=[b[0]+ox,b[1]+oz],br=[b[0]-ox,b[1]-oz];
      tri(al,ar,bl,ground+.52,color);tri(ar,bl,br,ground+.52,color);
     }
    }continue;
   }
   if(f.type!==3)continue;
   for(const rings of classifyRings(f.loadGeometry())){
    const xy=[],holes=[],world=[];
    for(const ring of rings){const pts=ring.slice(0,-1).map(p=>toWorld(p.x,p.y,f.extent));if(pts.length<3)continue;
     if(world.length)holes.push(xy.length/2);for(const q of pts)xy.push(...q);world.push(pts);}
    if(!xy.length)continue;
    const built=layer==='building',shade=.96+.06*(Math.abs(Math.round(xy[0]+xy[1]))%9)/8;
    const height=built?Math.min(160,Math.max(4,Number(prop.render_height)||8)):0;
    const surface=ground+(built?height:layer==='water'?.40:layer==='landcover'?.28:.16);
    const color=material(built?0xa8a79c:layer==='water'?0x708c91:layer==='landcover'||['park','pitch','grass','cemetery'].includes(kind)?0x70836b:0xa1a294,shade);
    const indices=earcut(xy,holes);for(const j of indices)emit([xy[2*j],xy[2*j+1]],surface,[0,1,0],color,0);
    if(built){const wall=material(0xb6b4a6,shade);
     for(const ring of world)for(let j=0;j<ring.length;j++){
      const a=ring[j],b=ring[(j+1)%ring.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);if(len<.1)continue;
      const n=[dz/len,0,-dx/len],bottom=ground+Math.max(0,Number(prop.render_min_height)||0);
      for(const [p,h] of [[a,bottom],[a,surface],[b,surface],[a,bottom],[b,surface],[b,bottom]])emit(p,h,n,wall,1);
     }
    }
   }
  }
 }
 groups.push({start,count:output.length-start,bounds:[...corner,...other]});
}
for(let x=13483;x<=13487;x++)for(let y=6201;y<=6205;y++){
 const name=x+'-'+y+'.pbf',p=new URL(name,source);
 if(!existsSync(p)){execFileSync('curl',['-fsSL','--retry','2',tileBase+x+'/'+y+'.pbf','-o',p.pathname]);}
 const bytes=readFileSync(p);tiles.push({file:name,sha256:createHash('sha256').update(bytes).digest('hex')});bake(x,y,bytes);
}
const packed=Buffer.alloc(output.length*16);
output.forEach(([x,y,z,nx,ny,nz,r,g,b,kind],i)=>{const o=i*16;
 for(const [j,v] of [x,y,z].entries())packed.writeInt16LE(Math.round(v*(j===1?32:4)),o+j*2);
 for(const [j,v] of [nx,ny,nz].entries())packed.writeInt8(Math.round(v*127),o+6+j);
 packed[o+9]=r;packed[o+10]=g;packed[o+11]=b;packed[o+12]=kind;
});
// Index identical packed vertices so adjacent roof, road and wall triangles reuse transforms.
const positions=new Map(),indices=Buffer.alloc(output.length*4),rows=[];
for(let i=0;i<output.length;i++){
 const record=packed.subarray(i*16,i*16+16),key=record.toString('hex');
 let index=positions.get(key);
 if(index===undefined){index=rows.length;positions.set(key,index);rows.push(record);}
 indices.writeUInt32LE(index,i*4);
}
const compact=Buffer.concat([...rows,indices]);
writeFileSync(new URL('city.bin',dst),compact);
writeFileSync(new URL('city.json',dst),JSON.stringify({snapshot,tileBase,attribution:'© OpenStreetMap contributors, OpenMapTiles, OpenFreeMap',frame,campus,tiles,groups,vertexBytes:rows.length*16,indexCount:output.length,sha256:createHash('sha256').update(compact).digest('hex')})+'\n');
console.log(tiles.length+' source tiles, '+output.length/3+' triangles, '+rows.length+' shared vertices, '+compact.length+' bytes');
