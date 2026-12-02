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
    if(refresh){
      // The native probe adds the same number of guard pixels to either side.
      const x=(source.w-target.w)/2,y=(source.h-target.h)/2;
      g.bindFramebuffer(g.READ_FRAMEBUFFER,source.f);g.bindFramebuffer(g.DRAW_FRAMEBUFFER,target.f);
      g.blitFramebuffer(x,y,x+target.w,y+target.h,0,0,target.w,target.h,g.COLOR_BUFFER_BIT,g.NEAREST);
      return;
    }
    const M=window.YY.M,p=this.program;
    const rect=e.reflectionScissor(visible,liveVP,e.state,target);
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
