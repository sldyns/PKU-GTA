// Query the real water meshes against the finished scene depth without waiting
// for the GPU. The original planar capture and its projection travel together.
const vertex=`#version 300 es
layout(location=0) in vec3 aPosition;layout(location=3) in mat4 iMatrix;
uniform mat4 vp;
void main(){vec4 p=vp*(iMatrix*vec4(aPosition,1.));p.z-=.000008*p.w;gl_Position=p;}`;
const fragment=`#version 300 es
precision mediump float;out vec4 colour;void main(){colour=vec4(0.);}`;
function pose(c){const [x,y,z]=c.eye,dx=c.target[0]-x,dy=c.target[1]-y,dz=c.target[2]-z,length=Math.hypot(dx,dy,dz)||1;return [x,y,z,dx/length,dy/length,dz/length,c.fov||.8,c.offsetX||0,c.offsetY||0,...(c.up||[0,1,0])];}
function close(a,b,reach,cos){
  if(!a||a[6]!==b[6]||a[7]!==b[7]||a[8]!==b[8])return false;
  return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])<reach&&a[3]*b[3]+a[4]*b[4]+a[5]*b[5]>cos&&Math.hypot(a[9]-b[9],a[10]-b[10],a[11]-b[11])<.06;
}
export class GameMirror{
  constructor(e){this.e=e;this.gl=e.gl;this.program=e.program(vertex,fragment);this.pending=[];this.pool=[];this.step=0;this.lastSeen=null;this.skipped=0;}
  poll(){
    const g=this.gl;
    while(this.pending.length&&g.getQueryParameter(this.pending[0].q,g.QUERY_RESULT_AVAILABLE)){
      const ready=this.pending.shift();this.lastSeen={pose:ready.pose,index:ready.index,visible:!!g.getQueryParameter(ready.q,g.QUERY_RESULT)};this.pool.push(ready.q);
    }
  }
  needs(camera,s){
    this.poll();this.step++;if(s.distantDetail){this.capture=null;return true;}
    const e=this.e,current=pose(camera),stamp=[s.hour,s.season,s.weather,s.distantDetail,e.waterLevel,e.canvas.width,e.canvas.height].join('/');
    const seen=this.lastSeen,hidden=seen&&!seen.visible&&this.step-seen.index<=8&&close(seen.pose,current,5,.996);
    // Reprojection uses the saved capture matrix. Camera cuts, lighting changes
    // and water coming back into view must bypass the reuse window.
    const now=performance.now(),age=now-this.lastCaptureTime;
    const range=hidden?10:Math.max(1.25,Math.min(7,(camera.eye[1]-e.waterLevel)*.045));
    if(e.lastReflection>=0&&stamp===this.stamp&&!(this.hiddenAtCapture&&!hidden)&&
       age<(hidden?850:220)&&close(this.capture,current,range,hidden?.982:.998)){
      this.skipped++;return false;
    }
    this.capture=current;this.stamp=stamp;this.lastCaptureTime=now;this.hiddenAtCapture=hidden;return true;
  }
  observe(camera,visible){
    if(this.e.state.distantDetail||!visible.hasWater||this.step%2||this.pending.length>=3)return;
    const water=visible.reflectionSources?.drawItems;if(!water?.length||water.some(i=>!i.b.waterMaterial||i.combinedBuckets||i.pageRange208))return;
    const g=this.gl,e=this.e,q=this.pool.pop()||g.createQuery();if(!q)return;
    g.useProgram(this.program.p);e.uniform(this.program,'vp',e.vp);g.colorMask(false,false,false,false);g.depthMask(false);
    g.beginQuery(g.ANY_SAMPLES_PASSED_CONSERVATIVE,q);
    try{
      const stream=e.instanceStreams.get(0);
      for(const {b,record} of water){
        // Submitting full water meshes makes this a conservative visibility test.
        const resource=b.resource,indices=resource.indexType==='uint16'?g.UNSIGNED_SHORT:g.UNSIGNED_INT;
        e.instanceVAO(b,0,stream,record.offset,record.count,true);
        if(resource.indexBuffer)g.drawElementsInstanced(g.TRIANGLES,b.vertexCount,indices,resource.indexByteOffset208||resource.indexByteOffset||0,record.count);
        else g.drawArraysInstanced(g.TRIANGLES,0,b.vertexCount,record.count);
      }
    }finally{g.endQuery(g.ANY_SAMPLES_PASSED_CONSERVATIVE);g.colorMask(true,true,true,true);g.depthMask(true);g.bindVertexArray(null);}
    this.pending.push({q,pose:pose(camera),index:this.step});
  }
  dispose(){const g=this.gl;for(const q of [...this.pool,...this.pending.map(p=>p.q)])g.deleteQuery(q);g.deleteProgram(this.program.p);}
}
