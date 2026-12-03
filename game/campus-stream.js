// Keep the visible renderer, controls and world simulation alive while the
// native decoder prepares a second set of static scene buffers on the same GL.
import {Surroundings} from './surroundings.js';

const fields=['buckets','meshResources','geometryPages','pages208','geometryUploadPlans',
  'geometryPagesDisabled','preparedInstanceCount'];

export function stageCampus(engine){
  const stage=Object.create(window.YY.Engine.prototype);
  Object.assign(stage,{
    gl:engine.gl,canvas:engine.canvas,qualityPreset:engine.qualityPreset,state:engine.state,
    buckets:new Map(),visibilityCaches:new Map(),stats:{},gameBackgroundLoad:true,
    treads:engine.treads,setAtlas(){},preparedSceneComplete(){},
  });
  return stage;
}

export function releaseCampus(stage){
  if(!stage)return;
  // Treads borrow the live shader for a capability check in preparedInstances.
  stage.treads=null;
  stage.dispose();
}

export function installCampus(engine,stage,manifest){
  engine.invalidateBucketIndex();
  engine.visibilityCaches.clear();
  const bindings=engine.staticInstanceBindings;
  if(bindings)engine.gl.deleteBuffer(bindings.buffer);
  engine.staticInstanceBindings=undefined;
  for(const key of fields)[engine[key],stage[key]]=[stage[key],engine[key]];
  engine.opticalWaterCheck=null;engine.opticalWaterDraws=null;engine.opticalCopy=null;engine.opticalLevels=null;
  engine.stats.instances=stage.stats.instances;
  engine.stats.triangles=stage.stats.triangles;
  engine.shadowDirty=true;
  engine.lastReflection=-1;
  engine.gameScenePublished(manifest);
}

// The temporary skyline uses the campus' own footprints and heights. Roads,
// ground, water, collision and the local building models are already native.
export function campusPreview(engine,walker,{center:[x,z],radius}){
  const {Footprints:F,CAMPUS}=window.YY,cells=new Map();
  for(const {geometry,properties:p} of CAMPUS.features){
    if(p.kind!=='building'||p.supersededBy43||!p.bounds||!p.centre||!Number.isFinite(p.height))continue;
    const [x0,z0,x1,z1]=p.bounds,[cx,cz]=p.centre;
    if(Math.hypot(Math.max(x0-x,x-x1,0),Math.max(z0-z,z-z1,0))<radius)continue;
    const base=walker.ground(cx,cz),top=base+p.height;
    const key=Math.floor(cx/112)+','+Math.floor(cz/112);
    let cell=cells.get(key);
    if(!cell){cell={bounds:[x0,z0,x1,z1],meshes:[]};cells.set(key,cell);}
    const b=cell.bounds;b[0]=Math.min(b[0],x0);b[1]=Math.min(b[1],z0);b[2]=Math.max(b[2],x1);b[3]=Math.max(b[3],z1);
    const facade=p.height>20?[181,178,164]:[167,159,143];
    cell.meshes.push([F.walls(geometry,base-1,top).v,facade,1],[F.surface(geometry,top).v,[132,137,132],0]);
  }
  const count=[...cells.values()].reduce((n,c)=>n+c.meshes.reduce((m,[v])=>m+v.length/8,0),0);
  if(!count)return null;
  const vertexBytes=count*16,bytes=new ArrayBuffer(count*20),v=new DataView(bytes),indices=new Uint32Array(bytes,vertexBytes),groups=[];
  let vertex=0;
  for(const {bounds,meshes} of cells.values()){
    const start=vertex;
    for(const [mesh,rgb,wall] of meshes)for(let i=0;i<mesh.length;i+=8){
      const at=vertex*16;
      v.setInt16(at,Math.round(mesh[i]*4),true);
      v.setInt16(at+2,Math.round(mesh[i+1]*32),true);
      v.setInt16(at+4,Math.round(mesh[i+2]*4),true);
      for(let k=0;k<3;k++){
        v.setInt8(at+6+k,Math.round(mesh[i+3+k]*127));
        v.setUint8(at+9+k,rgb[k]);
      }
      v.setUint8(at+12,wall);indices[vertex]=vertex;vertex++;
    }
    groups.push({bounds,start,count:vertex-start});
  }
  return new Surroundings(engine,{groups,vertexBytes,indexCount:count,campus:[0,0,0,0]},bytes);
}
