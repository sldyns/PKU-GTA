// Warp the full-resolution colour of the last planar capture into the current
// reflected camera. Depth separates the near bank, distant treeline and sky.
const vertex=`#version 300 es
uniform mat4 fromLive;
out vec4 rayNear,rayFar;
void main(){
  vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
  gl_Position=vec4(p,0.,1.);
  rayNear=fromLive*vec4(p,-1.,1.);
  rayFar=fromLive*vec4(p,1.,1.);
}`;
const fragment=`#version 300 es
precision highp float;
in vec4 rayNear,rayFar;
uniform highp sampler2D colour,depthMap;
out vec4 pixel;
vec2 project(vec4 v){return .5*v.xy/v.w+.5;}
vec2 atDepth(float depth,vec2 skyUV){
  if(depth>=.999998)return skyUV;
  float z=2.*depth-1.;
  vec4 span=rayFar-rayNear;
  float den=span.z-z*span.w;
  if(abs(den)<1.e-9)return skyUV;
  vec4 hit=rayNear+span*((z*rayNear.w-rayNear.z)/den);
  return hit.w>0.?project(hit):skyUV;
}
void main(){
  vec2 skyUV=project(rayFar);
  float first=texture(depthMap,skyUV).r;
  vec2 sampleUV=atDepth(first,skyUV);
  vec2 difference=(sampleUV-skyUV)*vec2(textureSize(depthMap,0));
  if(dot(difference,difference)>.5){
    float next=texture(depthMap,sampleUV).r;
    vec2 refined=atDepth(next,skyUV);
    // If a foreground edge reveals a different depth, prefer that source
    // only if it projects back onto a surface of that depth.
    float actual=texture(depthMap,refined).r;
    if(abs(actual-next)<=abs(actual-first)+.000002)sampleUV=refined;
  }
  pixel=texture(colour,sampleUV);
}`;
export class ShoreReflection{
  constructor(engine){
    this.e=engine;this.program=engine.program(vertex,fragment);this.lastMatrix=new Float32Array(16);
  }
  present(capture,liveVP,refresh,visible){
    const e=this.e,g=e.gl,source=e.probeTarget,target=e.reflectTarget;
    if(!refresh&&this.valid&&liveVP.every((n,i)=>n===this.lastMatrix[i]))return;
    this.lastMatrix.set(liveVP);this.valid=true;
    const rect=shoreWindow(e,visible,liveVP,target);
    if(refresh){
      // The native probe adds the same number of guard pixels to either side.
      const x=(source.w-target.w)/2,y=(source.h-target.h)/2;
      g.bindFramebuffer(g.READ_FRAMEBUFFER,source.f);g.bindFramebuffer(g.DRAW_FRAMEBUFFER,target.f);
      // Subsequent moving frames sample the guarded probe directly. Only copy
      // pixels that the water can sample in this frame, including ripple padding.
      const [left,bottom,width,height]=rect||[0,0,target.w,target.h];
      g.blitFramebuffer(x+left,y+bottom,x+left+width,y+bottom+height,left,bottom,left+width,bottom+height,g.COLOR_BUFFER_BIT,g.NEAREST);
      return;
    }
    const M=window.YY.M,p=this.program;
    g.bindFramebuffer(g.FRAMEBUFFER,target.f);g.viewport(0,0,target.w,target.h);
    g.disable(g.DEPTH_TEST);g.depthMask(false);g.useProgram(p.p);
    e.uniform(p,'fromLive',M.multiply(capture.vp,M.inverse(liveVP)));
    e.sampler(p,'colour',0,source.tex);e.sampler(p,'depthMap',1,source.depth);
    if(rect){g.enable(g.SCISSOR_TEST);g.scissor(...rect);}
    g.bindVertexArray(e.emptyVAO);g.drawArrays(g.TRIANGLES,0,3);g.bindVertexArray(null);
    if(rect)g.disable(g.SCISSOR_TEST);
    g.depthMask(true);g.enable(g.DEPTH_TEST);g.activeTexture(g.TEXTURE0);
  }
  dispose(){this.e.gl.deleteProgram(this.program.p);}
}

// A horizontal line in the reflected image separates rays above and below the
// horizon. Test the actual padded water bounds against that line in clip space.
// This still works when the large lake box crosses the eye, where projecting
// eight corners would otherwise require the entire render target.
export function shoreWindow(e,visible,m,target){
  if(e.state.reflectionScissor===false)return null;
  const native=e.reflectionScissor(visible,m,e.state,target);
  const waterItems=visible.reflectionSources?.drawItems;
  if(native||!waterItems?.length||e.state.explode)return native;
  const horizontal=m[3]*m[3]+m[11]*m[11];
  if(horizontal<.00001)return null;
  const horizon=(m[1]*m[3]+m[9]*m[11])/horizontal;
  if(!Number.isFinite(horizon)||Math.abs(horizon)>=1)return null;
  const a=m[1]-horizon*m[3],b=m[5]-horizon*m[7],c=m[9]-horizon*m[11],d=m[13]-horizon*m[15];
  const near=e.projection[14]/(e.projection[10]-1);
  let below=true,above=true;
  for(const {b:water} of waterItems){
    if(water.uniformMaterial!==4||water.count!==1||!water.waterRanges?.length)return null;
    for(const [, ,x,y,z,rx,ry,rz] of water.waterRanges){
      const minW=m[3]*x+m[7]*y+m[11]*z+m[15]-(Math.abs(m[3])*rx+Math.abs(m[7])*ry+Math.abs(m[11])*rz);
      // For water that crosses the mirror eye, the main camera's near plane
      // still certifies positive W if the slab lies close to the mirror plane.
      if(minW<=.001&&near-2*Math.abs(e.vp[7])*(Math.abs(y-e.waterLevel)+ry)<=.01)return null;
      const centre=a*x+b*y+c*z+d,r=Math.abs(a)*rx+Math.abs(b)*ry+Math.abs(c)*rz+.004;
      below&&=centre+r<0;above&&=centre-r>0;
      if(!below&&!above)return null;
    }
  }
  const h=target.h,y=(horizon*.5+.5)*h,pad=.003*h+3;
  if(below)return [0,0,target.w,Math.min(h,Math.ceil(y+pad))];
  const bottom=Math.max(0,Math.floor(y-pad));return [0,bottom,target.w,h-bottom];
}
