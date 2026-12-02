// Low-detail, non-interactive city outside the upstream campus rectangle.
const vert=`#version 300 es
layout(location=0) in vec3 position;layout(location=1) in vec3 normal;layout(location=2) in vec3 rgb;layout(location=3) in float wall;
uniform mat4 vp;out vec3 world,n,col;flat out float facade;
void main(){world=position*vec3(.25,.03125,.25);n=normal;col=rgb;facade=wall;gl_Position=vp*vec4(world,1.);}`;
const frag=`#version 300 es
precision highp float;in vec3 world,n,col;flat in float facade;uniform vec3 eye,sun,sky;
uniform vec4 campus;uniform float hdr;out vec4 color;
void main(){
 if(world.x>campus.x&&world.x<campus.z&&world.z>campus.y&&world.z<campus.w)discard;
 float dist=length(eye-world);
 vec3 base=pow(col,vec3(2.2));float facing=abs(dot(n,sun)),light=.48+.58*max(0.,n.y>.5?dot(n,sun):facing);
 if(facade>.5){
   float u=dot(world.xz,vec2(-n.z,n.x))*.22,v=(world.y+2.7)*.31;
   float aa=clamp(1.-max(fwidth(u),fwidth(v))*1.35,0.,1.);
   float windows=smoothstep(.19,.30,fract(u))*(1.-smoothstep(.72,.86,fract(u)))*smoothstep(.16,.28,fract(v))*(1.-smoothstep(.67,.83,fract(v)));
   base=mix(base,vec3(.15,.22,.24),windows*aa*.52);
 }
 float haze=max(.13,smoothstep(470.,3500.,dist)*.92);
 vec3 lit=mix(base*light,sky,haze);
 color=vec4(hdr>.5?lit:pow(lit,vec3(.4545)),1.);
}`;
export class Surroundings{
  static async load(e){
    const src=new URL('../art/surroundings/',import.meta.url);
    const [meta,bytes]=await Promise.all(['city.json','city.bin'].map(async f=>{const r=await fetch(new URL(f,src));if(!r.ok)throw Error('周边远景资源缺失 '+f);return f.endsWith('json')?r.json():r.arrayBuffer();}));
    return new Surroundings(e,meta,bytes);
  }
  constructor(e,meta,bytes){
    this.engine=e;this.meta=meta;
    for(const group of meta.groups){
      const [x0,z0,x1,z1]=group.bounds;
      group.reflectionBox=[(x0+x1)*.5,80,(z0+z1)*.5,(x1-x0)*.5+80,85,(z1-z0)*.5+80];
    }
    const g=e.gl,p=this.program=g.createProgram();
    for(const [type,src] of [[g.VERTEX_SHADER,vert],[g.FRAGMENT_SHADER,frag]]){const s=g.createShader(type);g.shaderSource(s,src);g.compileShader(s);if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(s));g.attachShader(p,s);g.deleteShader(s);}
    g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p));
    this.u=Object.fromEntries(['vp','eye','sun','sky','campus','hdr'].map(k=>[k,g.getUniformLocation(p,k)]));this.vao=g.createVertexArray();this.buffer=g.createBuffer();g.bindVertexArray(this.vao);g.bindBuffer(g.ARRAY_BUFFER,this.buffer);g.bufferData(g.ARRAY_BUFFER,new Uint8Array(bytes,0,meta.vertexBytes),g.STATIC_DRAW);
    this.indices=g.createBuffer();g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,this.indices);g.bufferData(g.ELEMENT_ARRAY_BUFFER,new Uint32Array(bytes,meta.vertexBytes,meta.indexCount),g.STATIC_DRAW);
    for(const [i,[size,type,normalized,offset]] of [[3,g.SHORT,false,0],[3,g.BYTE,true,6],[3,g.UNSIGNED_BYTE,true,9],[1,g.UNSIGNED_BYTE,false,12]].entries()){g.enableVertexAttribArray(i);g.vertexAttribPointer(i,size,type,normalized,16,offset);}
    g.bindVertexArray(null);
  }
  draw(vp,eye,pass){
    const e=this.engine,g=e.gl,u=this.u,planes=YY.M.frustum(vp);g.useProgram(this.program);g.bindVertexArray(this.vao);
    g.uniformMatrix4fv(u.vp,false,vp);g.uniform3fv(u.eye,eye);g.uniform3fv(u.sun,e.sun);g.uniform3fv(u.sky,e.fogSky);g.uniform4fv(u.campus,this.meta.campus);g.uniform1f(u.hdr,Number(e.hdr));
    const cull=g.isEnabled(g.CULL_FACE);g.disable(g.CULL_FACE);
    for(const {start,count,bounds:b,reflectionBox} of this.meta.groups){
      if(pass===3&&e.reflectedActorVisible&&!e.reflectedActorVisible(vp,reflectionBox))continue;
      if(planes.some(p=>p[0]*(p[0]>0?b[2]+80:b[0]-80)+p[1]*(p[1]>0?165:-5)+p[2]*(p[2]>0?b[3]+80:b[1]-80)+p[3]<0))continue;
      g.drawElements(g.TRIANGLES,count,g.UNSIGNED_INT,start*4);
    }
    if(cull)g.enable(g.CULL_FACE);g.bindVertexArray(null);
  }
  dispose(){const g=this.engine.gl;g.deleteVertexArray(this.vao);g.deleteBuffer(this.buffer);g.deleteBuffer(this.indices);g.deleteProgram(this.program);}
}
