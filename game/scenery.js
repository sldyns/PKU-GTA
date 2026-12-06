// Each far draw uses the original vertex buffer, materials, transforms and textures.
// Only its triangle index list changes; approaching the surface restores the original.
import {GameMirror} from './mirror.js';
import {Occlusion} from './occlusion.js';
import {TerrainRanges} from './terrain.js';
import {Districts} from './districts.js';
const root=new URL('../art/scenery/',import.meta.url);
export class Scenery{
  constructor(engine){this.scratch=new Float32Array(0);this.levels=new Uint8Array(0);this.engine=engine;this.mirror=new GameMirror(engine);this.records=null;this.views=[];this.byBucket=new WeakMap();}
  async loadDetails(current,regional=null){
    const e=this.engine,g=e.gl;
    const load=async(name,method)=>{
      const r=await fetch(new URL(name,root));
      return r.ok?r[method]():null;
    };
    const invalidate=()=>{e.visibilityCaches?.clear();e.lastReflection=-1;};
    const scene=window.YY.SCENE_PACKAGE46.sourceHash;
    const [walls,terrain]=await Promise.all([load('walls.bin','arrayBuffer'),load('terrain.json','json')]);
    if(!current())return;
    if(walls&&walls.byteLength%48===0)this.walls=new Occlusion(new Float32Array(walls));
    if(terrain?.scene===scene)this.terrain=new TerrainRanges(terrain,e);
    invalidate();

    const catalog=regional?regional.lod:await load('catalog.json','json');
    if(!catalog||!current()||(!regional&&catalog.scene!==scene))return;
    const indices=async()=>{
      if(!regional)return load('indices.bin','arrayBuffer');
      const r=await fetch(new URL(catalog.file,new URL(regional.base,document.baseURI)));
      return r.ok&&r.body?new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():null;
    };
    const data=await indices();
    if(!data||data.byteLength!==catalog.bytes||!current())return;
    const bytes=new Uint8Array(data);
    this.buffer=g.createBuffer();g.bindVertexArray(null);g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,this.buffer);
    g.bufferData(g.ELEMENT_ARRAY_BUFFER,bytes.length,g.STATIC_DRAW);
    for(let offset=0;offset<bytes.length;offset+=1048576){
      g.bindVertexArray(null);g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,this.buffer);
      g.bufferSubData(g.ELEMENT_ARRAY_BUFFER,offset,bytes.subarray(offset,offset+1048576));
      if(offset%4194304===3145728){
        await new Promise(requestAnimationFrame);
        if(!current())return;
      }
    }
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,null);this.records=catalog.records;
    invalidate();

    if(regional)return;
    const batches=await Districts.load(e,root);
    if(!current()){batches?.dispose();return;}
    this.batches=batches;invalidate();
  }
  prepare(b){
    if(this.byBucket.has(b))return this.byBucket.get(b);
    // These meshes meet or overlap at centimetre scale. Independent index
    // simplification can span a shoreline or pull the map through its grass.
    const key=b.qualityKey||'';
    if(key.includes('-pond-ground-cut-')||/^(?:ground-plate|geographic-basemap|campus-land|mapped-green|lawn-|roads-|footpaths-|road-plazas|water-edge)/.test(key)){
      this.byBucket.set(b,null);
      return null;
    }
    const r=b.resource,entry=this.records[r.hash];
    let choice=null;
    const leaves=b.uniformMaterial===45&&/leaves|crown/.test(b.qualityKey||'');
    const trunk=b.qualityRole==='tree'&&b.uniformMaterial===6&&b.lodViews?.length===3&&
      b.qualityKey?.endsWith('-wood');
    // The campus tree tiers preserve the authored silhouette and alpha coverage.
    // Collapsing those cards can cost more fill time than the vertices it saves.
    if((b.qualityRole!=='tree'||trunk)&&entry&&!r.page208&&!b.animated&&(b.primaryOpaque||leaves)&&!b.escalatorTreads){
      const makeView=(offset,count,width)=>{
        const resource=Object.assign(Object.create(r),{indexBuffer:this.buffer,indexType:width===2?'uint16':'uint32',indexByteOffset:offset,indexByteOffset208:0,vertexCount:count,ranges:null});
        const view=Object.assign(Object.create(b),{resource,vertexCount:count,passes:new Map(),lodViews:null,rangeAccept:null,worldRanges:null,rangeBounds:null,distantRoofFit:null});
        this.views.push(view);return view;
      };
      const farEntry=trunk||entry.length===4?entry.slice(0,3):entry.slice(4,7);
      const reduced=makeView(...farEntry);
      if(trunk){
        choice={mid:b.lodViews[1],far:b.lodViews[2],midError:0,farError:0,tree:true,
          distantTrunk:reduced,trunkError:entry[3]};
      }else{
        const mid=entry.length===4?reduced:makeView(...entry.slice(0,3));
        choice={mid,far:reduced,midError:entry[3],farError:entry[7]??entry[3],leaves};
      }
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
    if(!this.records||context.slot!==0&&context.slot!==3||context.state.distantDetail||context.state.isolate||context.state.explode)return null;
    const option=this.prepare(b);if(!option)return null;
    const [x,y,z]=context.lodEye,focal=context.focal,scale=option.maxScale;
    const a=option.box;
    const exact=this.engine?.gameAdaptive&&b.count===1&&b.resource.waterLocalBox&&
      b.waterBoundSource===b.resource.waterLocalBox&&b.waterDrawBounds;
    const dx=exact?Math.max(0,Math.abs(x-exact[0])-exact[3]):Math.max(a[0]-x,x-a[3],0);
    const dy=exact?Math.max(0,Math.abs(y-exact[1])-exact[4]):Math.max(a[1]-y,y-a[4],0);
    const dz=exact?Math.max(0,Math.abs(z-exact[2])-exact[5]):Math.max(a[2]-z,z-a[5],0);
    const adaptive=this.engine?.gameAdaptive;
    // Small, opaque ornaments and finely tessellated relief can exceed their
    // projected detail budget well before the standard building transition.
    const fineRelief=adaptive&&!option.leaves&&!option.tree&&b.count===1&&b.vertexCount>=18000&&option.midError*scale<=.025;
    const smallOrnament=adaptive&&b.count>1&&scale<=.15&&!option.leaves&&!option.tree;
    const localTier=fineRelief||smallOrnament;
    const midFloor=localTier?3.5:option.leaves?40:24;
    const farFloor=localTier?(smallOrnament?8:25):option.leaves?120:70;
    const mid=Math.max(midFloor,option.midError*scale*focal*(localTier?2.2:1),option.tree?option.reach*focal/270:0);
    const trunkView=adaptive&&option.distantTrunk;
    const farView=trunkView||option.far;
    const far=Math.max(mid+(localTier?4:22),farFloor,
      (trunkView?option.trunkError*.7:option.farError*(localTier?1.4:1/1.4))*scale*focal,
      option.tree?option.reach*focal/115:0);
    const boxDistance=dx*dx+dy*dy+dz*dz;
    if(boxDistance>far*far)return [{b:farView,count}];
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
    const views=[b,option.mid,farView],only=totals.indexOf(count);if(only>=0)return [{b:views[only],count}];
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
