// Flatten the aircraft once into a mask. Overlapping rotor, cabin and skid faces
// then contribute one coverage value on the grass, including on sloping ground.
import {Matrix4} from './vendor/actors.js';
const vertex=`#version 300 es
uniform mat4 vp;uniform vec3 origin;uniform vec2 slope;uniform float radius;
out vec2 uv;
void main(){
 uv=vec2((gl_VertexID&1)==0?0.:1.,(gl_VertexID&2)==0?0.:1.);
 vec2 d=(uv*2.-1.)*radius;
 gl_Position=vp*vec4(origin+vec3(d.x,dot(slope,d),d.y),1.);
}`;
const fragment=`#version 300 es
precision highp float;uniform sampler2D mask;uniform float spread,strength;in vec2 uv;out vec4 color;
void main(){
 float a=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
   a+=texture(mask,uv+vec2(x,y)*spread).a*float((2-abs(x))*(2-abs(y)));
 }
 color=vec4(.014,.018,.017,a*strength/16.);
}`;
export class AircraftShadow{
  constructor(g){
    this.g=g;this.mat=new Matrix4();this.program=g.createProgram();
    for(const [type,src] of [[g.VERTEX_SHADER,vertex],[g.FRAGMENT_SHADER,fragment]]){
      const sh=g.createShader(type);g.shaderSource(sh,src);g.compileShader(sh);
      if(!g.getShaderParameter(sh,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(sh));
      g.attachShader(this.program,sh);g.deleteShader(sh);
    }
    g.linkProgram(this.program);if(!g.getProgramParameter(this.program,g.LINK_STATUS))throw Error(g.getProgramInfoLog(this.program));
    this.u=Object.fromEntries(['vp','origin','slope','radius','mask','spread','strength'].map(n=>[n,g.getUniformLocation(this.program,n)]));
    this.texture=g.createTexture();g.bindTexture(g.TEXTURE_2D,this.texture);g.texStorage2D(g.TEXTURE_2D,1,g.RGBA8,256,256);
    for(const [key,value] of [[g.TEXTURE_MIN_FILTER,g.LINEAR],[g.TEXTURE_MAG_FILTER,g.LINEAR],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,key,value);
    this.target=g.createFramebuffer();g.bindFramebuffer(g.DRAW_FRAMEBUFFER,this.target);g.framebufferTexture2D(g.DRAW_FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,this.texture,0);g.bindFramebuffer(g.DRAW_FRAMEBUFFER,null);
  }
  draw(actors,v,model,sim,vp){
    const g=this.g,e=actors.engine,w=sim.walker,alt=v.y-w.surface(v.x,v.z);
    if(alt>18)return;
    const sun=e.sun,dx=sun[0]/Math.max(.25,sun[1]),dz=sun[2]/Math.max(.25,sun[1]),radius=12;
    const x=v.x-alt*dx,z=v.z-alt*dz,floor=w.surface(x,z),key=[v.yaw,v.phase,v.bank,v.pitch,dx,dz].join('/');
    if(key!==this.key||model!==this.model){
      this.key=key;this.model=model;
      // Project in aircraft-local space, so coordinates retain precision when far from origin.
      this.mat.set(1/radius,0,0,0, 0,0,1/radius,0, 0,0,0,0, 0,0,0,1);
      g.bindFramebuffer(g.DRAW_FRAMEBUFFER,this.target);g.viewport(0,0,256,256);g.disable(g.DEPTH_TEST);g.disable(g.BLEND);
      g.clearBufferfv(g.COLOR,0,[0,0,0,0]);g.uniformMatrix4fv(actors.u.vp,false,this.mat.elements);g.uniform1f(actors.u.floorY,0);
      actors.place(0,0,0,v.yaw,v.pitch,v.bank);actors.paint(model,true);
      g.bindFramebuffer(g.DRAW_FRAMEBUFFER,e.sceneTarget.msF);g.viewport(0,0,e.canvas.width,e.canvas.height);g.enable(g.DEPTH_TEST);g.enable(g.BLEND);
    }
    const u=this.u;g.useProgram(this.program);g.bindVertexArray(null);g.uniformMatrix4fv(u.vp,false,vp);
    g.uniform3f(u.origin,x,floor+.024,z);g.uniform2f(u.slope,(w.surface(x+2,z)-w.surface(x-2,z))/4,(w.surface(x,z+2)-w.surface(x,z-2))/4);
    g.uniform1f(u.radius,radius);g.uniform1f(u.spread,(1.15+alt*.34)/256);g.uniform1f(u.strength,Math.max(0,1-alt/18)*1.1);
    g.activeTexture(g.TEXTURE1);g.bindTexture(g.TEXTURE_2D,this.texture);g.uniform1i(u.mask,1);
    g.depthMask(false);g.drawArrays(g.TRIANGLE_STRIP,0,4);g.depthMask(true);
    g.useProgram(actors.program);g.uniformMatrix4fv(actors.u.vp,false,vp);
  }
  dispose(){const g=this.g;g.deleteFramebuffer(this.target);g.deleteTexture(this.texture);g.deleteProgram(this.program);}
}
