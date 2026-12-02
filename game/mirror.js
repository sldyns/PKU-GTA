// Query the real water meshes against the finished scene depth without waiting
// for the GPU. The original planar capture and its projection travel together.
import {ShoreReflection} from './shore-reflection.js';
const vertex=`#version 300 es
layout(location=0) in vec3 aPosition;layout(location=3) in mat4 iMatrix;
uniform mat4 vp;uniform float depthBias;
void main(){vec4 p=vp*(iMatrix*vec4(aPosition,1.));p.z+=depthBias*p.w;gl_Position=p;}`;
const fragment=`#version 300 es
precision mediump float;out vec4 colour;void main(){colour=vec4(0.);}`;
function pose(c){const [x,y,z]=c.eye,dx=c.target[0]-x,dy=c.target[1]-y,dz=c.target[2]-z,length=Math.hypot(dx,dy,dz)||1;return [x,y,z,dx/length,dy/length,dz/length,c.fov||.8,c.offsetX||0,c.offsetY||0,...(c.up||[0,1,0])];}
function close(a,b,reach,cos,variableFov=false){
  if(!a||(!variableFov&&a[6]!==b[6])||a[7]!==b[7]||a[8]!==b[8])return false;
  return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])<reach&&a[3]*b[3]+a[4]*b[4]+a[5]*b[5]>cos&&Math.hypot(a[9]-b[9],a[10]-b[10],a[11]-b[11])<.06;
}
export class GameMirror{
  constructor(e){this.e=e;this.gl=e.gl;this.program=e.program(vertex,fragment);this.projection=new ShoreReflection(e);this.coverage={guard:.085};this.pending=[];this.pool=[];this.step=0;this.lastSeen=null;this.skipped=0;}
  poll(){
    const g=this.gl;
    while(this.pending.length&&g.getQueryParameter(this.pending[0].q,g.QUERY_RESULT_AVAILABLE)){
      const ready=this.pending.shift();this.lastSeen={pose:ready.pose,index:ready.index,visible:!!g.getQueryParameter(ready.q,g.QUERY_RESULT)};this.pool.push(ready.q);
    }
  }
  guardBand(){return this.e.gameAdaptive?.20:.07;}
  beginFrame(){
    this.coverage.guard=this.guardBand()+.015;
    this.poll();this.step++;
  }
  resetCapture(){
    const e=this.e;
    e.disposeTarget(e.probeTarget);
    e.probeTarget=null;
    e.reflectionProbeActive=false;
    e.reflectionProbeState=null;
    e.lastReflection=-1;
    this.lastSeen=null;
    for(const {q} of this.pending)this.gl.deleteQuery(q);
    this.pending.length=0;
    this.projection.valid=false;
  }
  canReproject(camera,s,visible){
    const height=camera.eye[1]-this.e.waterLevel;
    return visible.hasWater&&!s.distantDetail&&!s.isolate&&!s.explode&&!s.selected&&
      height>0&&this.e.qualityPreset==='high'&&
      (this.e.gameAdaptive||(s.firstPerson&&height<22));
  }
  sceneKey(c,s){
    const e=this.e;
    return [e.gameAdaptive?null:c.fov,c.offsetX,c.offsetY,s.hour,s.season,s.weather,s.vegetation,s.people,
      e.waterLevel,e.daylightGrade,e.bucketIndexGeneration,e.canvas.width,e.canvas.height].join('/');
  }
  refresh(camera,s,live,key,shadowUpdated){
    const e=this.e,current=pose(camera);
    // Use the actual guard pixels, including a target allocated earlier in flight.
    const target=e.reflectTarget,source=e.probeTarget;
    const guard=Math.min((source.w/target.w-1)*Math.min(e.aspect,1),source.h/target.h-1);
    // Zoom and angular motion share the padded capture's margin. Acceleration
    // changes the chase camera FOV continuously, even when its heading is fixed.
    const slope=Math.tan(current[6]/2);
    const zoom=e.gameAdaptive&&this.shorePose?Math.abs(slope-Math.tan(this.shorePose[6]/2)):0;
    const turn=Math.atan(Math.max(0,.82*guard*slope-zoom));
    const reusable=live&&live.key===key&&live.target===target&&e.lastReflection>=0&&s.time>=live.when;
    const height=Math.max(0,camera.eye[1]-e.waterLevel);
    const reach=e.gameAdaptive?Math.min(18,Math.max(2.2,height*.13)):1.4;
    if(reusable&&close(this.shorePose,current,reach,Math.cos(turn),e.gameAdaptive)){
      const age=s.time-live.when,seen=this.lastSeen;
      // Frustum water may be entirely behind a building. Only extend a valid
      // capture inside its existing reprojection guard and on a fresh GPU result.
      if(age<.85&&seen&&!seen.visible&&this.step-seen.index<=6&&close(seen.pose,current,.6,.99985))return false;
      // A still camera needs only animated scenery updates. Water ripples keep
      // running in the normal water pass. Avoid two heavy passes on the same frame.
      const still=close(this.shorePose,current,.001,.99999999);
      const interval=e.gameAdaptive?(still?.55:.52):(still?.36:.39);
      if(age<interval||shadowUpdated&&age<interval+.04)return false;
    }
    this.shorePose=current;return true;
  }
  needs(camera,s){
    if(s.distantDetail){this.capture=null;return true;}
    const e=this.e,current=pose(camera),stamp=[s.hour,s.season,s.weather,s.distantDetail,e.waterLevel,e.canvas.width,e.canvas.height].join('/');
    const seen=this.lastSeen,hidden=seen&&!seen.visible&&this.step-seen.index<=8&&close(seen.pose,current,5,.996);
    // Without sampled depth, visible moving shore views need a fresh planar draw.
    const now=performance.now(),age=now-this.lastCaptureTime;
    const height=camera.eye[1]-e.waterLevel;
    const walkingShore=s.firstPerson&&height>0&&height<22&&this.canReproject(camera,s,{hasWater:true});
    if(!hidden&&walkingShore&&!close(this.capture,current,.0001,.99999999)){
      this.capture=current;this.stamp=stamp;this.lastCaptureTime=now;this.hiddenAtCapture=false;return true;
    }
    const range=hidden?10:Math.max(1.25,Math.min(7,(camera.eye[1]-e.waterLevel)*.045));
    if(e.lastReflection>=0&&stamp===this.stamp&&!(this.hiddenAtCapture&&!hidden)&&
       age<(hidden?850:220)&&close(this.capture,current,range,hidden?.982:.998)){
      this.skipped++;return false;
    }
    this.capture=current;this.stamp=stamp;this.lastCaptureTime=now;this.hiddenAtCapture=hidden;return true;
  }
  primeLake(visible){
    const e=this.e,water=visible.reflectionSources?.drawItems;
    if(!water?.length||e.state.explode||e.state.isolate||e.state.distantDetail||e.camera.eye[1]-e.waterLevel>=22)return;
    // The surveyed lake is an opaque, static horizontal surface. Depth from
    // its actual mesh allows the GPU to skip shading submerged geometry.
    const lake=water.find(item=>item.b.waterMaterial&&item.b.uniformId===e.shoreId&&
      item.b.count===1&&item.record.count===1&&!item.ranges&&!item.pageRange208&&
      !item.combinedBuckets&&!item.b.animated&&item.b.data[22]===0);
    if(!lake)return;
    const g=this.gl;
    g.useProgram(this.program.p);e.uniform(this.program,'vp',e.vp);
    e.uniform(this.program,'depthBias',.000002);
    g.colorMask(false,false,false,false);
    try{this.drawWater(lake);}finally{g.colorMask(true,true,true,true);g.bindVertexArray(null);}
  }
  drawWater({b,record}){
    const e=this.e,g=this.gl,r=b.resource;
    e.instanceVAO(b,0,e.instanceStreams.get(0),record.offset,record.count,true);
    if(r.indexBuffer)g.drawElementsInstanced(g.TRIANGLES,b.vertexCount,r.indexType==='uint16'?g.UNSIGNED_SHORT:g.UNSIGNED_INT,r.indexByteOffset208||r.indexByteOffset||0,record.count);
    else g.drawArraysInstanced(g.TRIANGLES,0,b.vertexCount,record.count);
  }
  observe(camera,visible){
    if(this.e.state.distantDetail||!visible.hasWater||this.step%4||this.pending.length>=3)return;
    const current=pose(camera),seen=this.lastSeen;
    // A positive result already selects the full mirror. Recheck it less
    // often while walking the same bank; a significant turn probes immediately.
    if(seen?.visible&&this.step-seen.index<24&&close(seen.pose,current,4,.995))return;
    const water=visible.reflectionSources?.drawItems;if(!water?.length||water.some(i=>!i.b.waterMaterial||i.combinedBuckets||i.pageRange208))return;
    const g=this.gl,e=this.e,q=this.pool.pop()||g.createQuery();if(!q)return;
    g.useProgram(this.program.p);e.uniform(this.program,'vp',e.vp);e.uniform(this.program,'depthBias',-.000008);g.colorMask(false,false,false,false);g.depthMask(false);
    g.beginQuery(g.ANY_SAMPLES_PASSED_CONSERVATIVE,q);
    try{
      for(const item of water)this.drawWater(item);
    }finally{g.endQuery(g.ANY_SAMPLES_PASSED_CONSERVATIVE);g.colorMask(true,true,true,true);g.depthMask(true);g.bindVertexArray(null);}
    this.pending.push({q,pose:current,index:this.step});
  }
  dispose(){this.projection.dispose();const g=this.gl;for(const q of [...this.pool,...this.pending.map(p=>p.q)])g.deleteQuery(q);g.deleteProgram(this.program.p);}
}
