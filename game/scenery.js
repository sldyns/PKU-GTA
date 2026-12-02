// Each far draw uses the original vertex buffer, materials, transforms and textures.
// Only its triangle index list changes; approaching the surface restores the original.
import {GameMirror} from './mirror.js';
import {Occlusion} from './occlusion.js';
import {TerrainRanges} from './terrain.js';
import {Districts} from './districts.js';
const root=new URL('../art/scenery/',import.meta.url);
export class Scenery{
  static async load(engine){
    const s=new Scenery(engine);
    try{
      const response=await fetch(new URL('catalog.json',root));if(!response.ok)return s;
      const catalog=await response.json();if(catalog.scene!==window.YY.SCENE_PACKAGE46.sourceHash)return s;
      const data=await fetch(new URL('indices.bin',root));if(!data.ok)return s;
      const bytes=new Uint8Array(await data.arrayBuffer());if(bytes.length!==catalog.bytes)return s;
      const g=engine.gl;s.buffer=g.createBuffer();g.bindVertexArray(null);g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,s.buffer);
      g.bufferData(g.ELEMENT_ARRAY_BUFFER,bytes.length,g.STATIC_DRAW);
      for(let offset=0;offset<bytes.length;offset+=1048576){
        g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,s.buffer);
        g.bufferSubData(g.ELEMENT_ARRAY_BUFFER,offset,bytes.subarray(offset,offset+1048576));
        if(offset%4194304===3145728)await new Promise(resolve=>setTimeout(resolve,0));
      }
      g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,null);s.records=catalog.records;
      s.batches=await Districts.load(engine,root);
      const wr=await fetch(new URL('walls.bin',root));if(wr.ok){const raw=await wr.arrayBuffer();if(raw.byteLength%48===0)s.walls=new Occlusion(new Float32Array(raw));}
      const terrain=await fetch(new URL('terrain.json',root));
      if(terrain.ok){
        const pack=await terrain.json();
        if(pack.scene===catalog.scene)s.terrain=new TerrainRanges(pack,engine);
      }
      return s;
    }catch{return s;}
  }
  constructor(engine){this.scratch=new Float32Array(0);this.levels=new Uint8Array(0);this.engine=engine;this.mirror=new GameMirror(engine);this.records={};this.views=[];this.byBucket=new WeakMap();}
  prepare(b){
    if(this.byBucket.has(b))return this.byBucket.get(b);
    const r=b.resource,entry=this.records[r.hash];
    let choice=null;
    const leaves=b.uniformMaterial===45&&/leaves|crown/.test(b.qualityKey||'');
    // The campus tree tiers preserve the authored silhouette and alpha coverage.
    // Collapsing those cards can cost more fill time than the vertices it saves.
    if(b.qualityRole!=='tree'&&entry&&!r.page208&&!b.animated&&(b.primaryOpaque||leaves)&&!b.escalatorTreads){
      const makeView=(offset,count,width)=>{
        const resource=Object.assign(Object.create(r),{indexBuffer:this.buffer,indexType:width===2?'uint16':'uint32',indexByteOffset:offset,indexByteOffset208:0,vertexCount:count,ranges:null});
        const view=Object.assign(Object.create(b),{resource,vertexCount:count,passes:new Map(),lodViews:null,rangeAccept:null,worldRanges:null,rangeBounds:null,distantRoofFit:null});
        this.views.push(view);return view;
      };
      const mid=makeView(...entry.slice(0,3));
      const far=entry.length===8?makeView(...entry.slice(4,7)):mid;
      choice={mid,far,midError:entry[3],farError:entry[7]??entry[3],leaves};
    }else if(b.lodViews?.length===3){
      const tree=b.qualityRole==='tree';
      choice={mid:b.lodViews[1],far:b.lodViews[2],midError:0,farError:0,tree};
    }
    if(choice){
      // Measure the source surface around the instance origin. A bucket can
      // span the entire campus and have both nearby and distant instances.
      const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
      let reach=0,maxScale=0;
      for(let i=0,j=0;j<b.spatial.length;i+=28,j+=5){
        const d=b.data,sp=b.spatial,radius=sp[j+3];
        reach=Math.max(reach,Math.hypot(sp[j]-d[i+12],sp[j+1]-d[i+13],sp[j+2]-d[i+14])+radius);
        for(let k=0;k<3;k++){box[k]=Math.min(box[k],sp[j+k]-radius);box[k+3]=Math.max(box[k+3],sp[j+k]+radius);}
        maxScale=Math.max(maxScale,Math.hypot(d[i],d[i+1],d[i+2],d[i+4],d[i+5],d[i+6],d[i+8],d[i+9],d[i+10]));
      }
      Object.assign(choice,{box,reach,maxScale});
    }
    this.byBucket.set(b,choice);return choice;
  }
  select(b,context,count,stream){
    if(context.slot!==0&&context.slot!==3||context.state.distantDetail||context.state.isolate||context.state.explode)return null;
    const option=this.prepare(b);if(!option)return null;
    const a=option.box,[x,y,z]=context.lodEye,focal=context.focal,scale=option.maxScale;
    const dx=Math.max(a[0]-x,x-a[3],0),dy=Math.max(a[1]-y,y-a[4],0),dz=Math.max(a[2]-z,z-a[5],0);
    const mid=Math.max(option.leaves?55:32,option.midError*scale*focal,option.tree?option.reach*focal/230:0);
    const far=Math.max(mid+28,option.leaves?160:95,option.farError*scale*focal/1.4,option.tree?option.reach*focal/95:0);
    const boxDistance=dx*dx+dy*dy+dz*dz;
    if(boxDistance>far*far)return [{b:option.far,count}];
    // For a single item the spatial box is already specific to the surface.
    if(count===1&&b.count===1)return boxDistance>mid*mid?[{b:option.mid,count}]:null;
    const far2=(far+option.reach)**2,near2=(mid+option.reach)**2;
    const offset=stream.used,data=stream.data;
    if(this.levels.length<count)this.levels=new Uint8Array(count);
    const totals=[0,0,0];
    for(let n=0,i=offset;n<count;n++,i+=28){
      const distance=(data[i+12]-x)**2+(data[i+13]-y)**2+(data[i+14]-z)**2;
      const tier=distance>far2?2:distance>near2?1:0;
      this.levels[n]=tier;totals[tier]++;
    }
    if(totals[0]===count)return null;
    const views=[b,option.mid,option.far],only=totals.indexOf(count);if(only>=0)return [{b:views[only],count}];
    if(this.scratch.length<count*28)this.scratch=new Float32Array(count*28);
    this.scratch.set(data.subarray(offset,offset+count*28));
    const write=[offset,offset+totals[0]*28,offset+(totals[0]+totals[1])*28];
    for(let i=0;i<count;){
      const tier=this.levels[i];let j=i+1;while(j<count&&this.levels[j]===tier)j++;
      data.set(this.scratch.subarray(i*28,j*28),write[tier]);write[tier]+=(j-i)*28;i=j;
    }
    return totals.flatMap((n,i)=>n?[{b:views[i],count:n}]:[]);
  }
  dispose(){
    const g=this.engine.gl;
    for(const v of this.views)for(const pass of v.passes.values())g.deleteVertexArray(pass.vao);
    this.batches?.dispose();this.mirror.dispose();if(this.buffer)g.deleteBuffer(this.buffer);
  }
}
