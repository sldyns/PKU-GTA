import {brakeGrip,brakeGuideY,brakePull} from './grips.js';
import {GLTFLoader,KTX2Loader,MeshoptDecoder,Matrix4,Quaternion,Vector3,Euler} from './vendor/actors.js';
import {Crowd} from './crowd.js';
import {ActorShadow} from './actor-shadow.js';
import {PlayerPose} from './poses.js';
const base=new URL('../art/actors/',import.meta.url);
async function loadModels(names){
  const ktx=new KTX2Loader().setTranscoderPath(new URL('./vendor/basis/',import.meta.url).href).setWorkerLimit(1);
  // Request RGBA mips for direct upload into the campus WebGL context.
  ktx.workerConfig={};
  try{
    const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx);
    const entries=await Promise.all(names.map(async name=>{
      const url=new URL(name+'.glb',base);
      if(name==='canopy')url.search=new URL(import.meta.url).search;
      return [name,await loader.loadAsync(url.href)];
    }));
    return Object.fromEntries(entries);
  }finally{ktx.dispose();}
}
const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 pos;layout(location=1) in vec3 normal;layout(location=2) in vec2 uv;
layout(location=3) in vec4 joints;layout(location=4) in vec4 weights;
uniform mat4 vp,model,lightVP,bindMatrix,bindInverse,partMatrix;
uniform bool skin,shadowPass,rigidNorm;
uniform highp sampler2D palette;uniform vec3 sun;uniform float floorY;
out vec2 texUV;out vec3 nrm,world,shadowCoord,local;
mat4 bone(float i){int y=int(i);return mat4(texelFetch(palette,ivec2(0,y),0),texelFetch(palette,ivec2(1,y),0),texelFetch(palette,ivec2(2,y),0),texelFetch(palette,ivec2(3,y),0));}
void main(){mat4 m=model;if(skin)m=m*bindInverse*(weights.x*bone(joints.x)+weights.y*bone(joints.y)+weights.z*bone(joints.z)+weights.w*bone(joints.w))*bindMatrix;
vec4 w=m*vec4(pos,1.);texUV=uv;
if(shadowPass){float dy=max(0.,w.y-floorY);w.xz-=sun.xz*dy/max(.25,sun.y);w.y=floorY;gl_Position=vp*w;return;}
world=w.xyz;local=(partMatrix*vec4(pos,1.)).xyz;nrm=normalize(rigidNorm?(mat3(m)*normal):(transpose(inverse(mat3(m)))*normal));
vec4 light=lightVP*w;shadowCoord=light.xyz/light.w*.5+.5;gl_Position=vp*w;}`;
const fragment=`#version 300 es
precision highp float;precision highp sampler2DShadow;
uniform sampler2D albedo,normalMap,roughMap;uniform sampler2DShadow shade;
uniform vec3 tint,sun,eye,uSunColor,uAmbientSky,uAmbientGround,uFogSky;
uniform float opacity,roughness,metalness,uFog,uRotorDisc,uRotorPhase;
uniform bool hasNormal,shadowPass,hdr,cutout;uniform int garment;
in vec2 texUV;in vec3 nrm,world,shadowCoord,local;out vec4 outColor;
void main(){
if(uRotorDisc>.001){
  vec2 p=texUV*2.-1.;float r2=dot(p,p);if(r2>1.||r2<.02)discard;
  float r=sqrt(r2);vec2 q=p/r;
  float c2=q.x*q.x-q.y*q.y,s2=2.*q.x*q.y,c4=c2*c2-s2*s2,s4=2.*c2*s2;
  float cos4p=cos(4.*uRotorPhase),sin4p=sin(4.*uRotorPhase);
  float streak=.60+.40*(c4*cos4p-s4*sin4p);
  float ring=smoothstep(.15,.30,r)*(1.-smoothstep(.82,1.,r));
  float tip=smoothstep(.86,.92,r)*(1.-smoothstep(.96,1.,r));
  vec3 dCol=mix(vec3(.16,.18,.19),vec3(.78,.79,.76),tip*.85+.25*streak);
  dCol*=mix(uAmbientGround,uAmbientSky,.65)+max(0.,sun.y)*uSunColor*.45;
  dCol=clamp(dCol,vec3(.02),vec3(4.));
  float alpha=clamp(ring*uRotorDisc*(.14+.28*streak+.20*tip),0.,.52);
  if(alpha<.003)discard;
  outColor=vec4(hdr?dCol:pow(dCol,vec3(.4545)),alpha);
  return;
}
vec4 c=texture(albedo,texUV);if(c.a*opacity<(cutout?.42:.025))discard;
if(shadowPass){outColor=vec4(.014,.018,.017,.48);return;}
vec3 n=dot(nrm,nrm)>1e-6?normalize(nrm):vec3(0.,1.,0.);
if(hasNormal){vec3 p=dFdx(world),q=dFdy(world);vec2 u=dFdx(texUV),v=dFdy(texUV);vec3 t=cross(q,n)*u.x+cross(n,p)*v.x;vec3 b=cross(q,n)*u.y+cross(n,p)*v.y;float sz=max(dot(t,t),dot(b,b));if(sz>1e-8){vec3 detail=texture(normalMap,texUV).xyz*2.-1.;if(garment==4)detail.xy*=.56;vec3 perturbed=mat3(t*inversesqrt(sz),b*inversesqrt(sz),n)*detail;if(dot(perturbed,perturbed)>1e-6)n=normalize(perturbed);}}
float vis=1.;
if(all(greaterThan(shadowCoord,vec3(0)))&&all(lessThan(shadowCoord,vec3(1)))){
  vec2 ts=1.15/vec2(textureSize(shade,0));
  vis=.25*(
    texture(shade,vec3(shadowCoord.xy+vec2(-.5,-.7)*ts,shadowCoord.z-.00055))+
    texture(shade,vec3(shadowCoord.xy+vec2(.7,-.5)*ts,shadowCoord.z-.00055))+
    texture(shade,vec3(shadowCoord.xy+vec2(.5,.7)*ts,shadowCoord.z-.00055))+
    texture(shade,vec3(shadowCoord.xy+vec2(-.7,.5)*ts,shadowCoord.z-.00055))
  );
}
vec3 base=c.rgb*tint;
// Bind-pose coordinates keep the panels and trim sewn to the animated mesh.
if(garment==1){
  float x=abs(local.x),edge=1.447-.40*x,aa=max(.0012,fwidth(local.y));
  vec3 ink=vec3(.19,.31,.33);
  float panel=smoothstep(edge-aa,edge+aa,local.y);
  float sleeve=smoothstep(.16,.225,x);
  base*=mix(vec3(1.),ink,max(panel,sleeve));
  float piping=1.-smoothstep(.0015,.0015+aa,abs(local.y-edge+.006));
  base=mix(base,vec3(.68,.48,.26),piping*(1.-sleeve)*.8);
  if(local.z>.018&&x<.015){float zip=1.-smoothstep(.0018,.004+fwidth(local.x),x);base=mix(base,vec3(.055,.077,.079),zip);}
  if(local.y<1.027&&x<.19)base*=vec3(.72,.77,.75);
}
if(garment==5){
  float composite=smoothstep(.025,.19,c.g-c.r)*smoothstep(.015,.10,c.b-c.r);
  base=mix(base,vec3(.042,.052,.059)*(.65+1.6*c.g),composite);
}
if(garment==2){
  // A small woven contrast at the ankle.
  base*=mix(vec3(1.),vec3(.66,.72,.73),1.-smoothstep(.09,.12,local.y));
}
if(garment==3&&local.y<.026)base=mix(base,vec3(.54,.55,.48),.72);
vec4 mr=texture(roughMap,texUV);float r=clamp(mr.g*roughness,.12,1.),metal=mr.b*metalness;
float wrap=(garment==4?.22:0.);
float lambert=max((dot(n,sun)+wrap)/(1.+wrap),0.);
vec3 toEye=eye-world;float dist=length(toEye);vec3 V=toEye/max(dist,.001);
float NoV=max(dot(n,V),.001);vec3 hv=V+sun;vec3 H=dot(hv,hv)>1e-6?normalize(hv):n;float NoH=max(dot(n,H),0.);
float a=r*r,a2=a*a,den=max(NoH*NoH*(a2-1.)+1.,1e-4);
float dGGX=a2/(3.14159*den*den);
float F0=mix(.04,dot(base,vec3(.333)),metal),F=F0+(1.-F0)*pow(clamp(1.-NoV,0.,1.),5.);
vec3 R=reflect(-V,n);vec3 envSky=mix(uAmbientGround,uAmbientSky,smoothstep(-.15,.75,R.y));
vec3 ambient=mix(uAmbientGround,uAmbientSky,n.y*.5+.5);
float rim=pow(clamp(1.-NoV,0.,1.),3.0)*(cutout?.24:.08)*clamp(.5+uAmbientSky.g,.35,1.1);
vec3 skinRim=garment==4?vec3(.12,.06,.04)*pow(clamp(1.-NoV,0.,1.),2.4)*(.35+.65*vis):vec3(0.);
vec3 lit=base*(ambient+lambert*vis*uSunColor)*(1.-.22*metal)+vis*uSunColor*min(dGGX*.16,2.2)*mix(vec3(.16),base,metal)*(1.-.55*r)+envSky*F*(1.-r*.82)+uAmbientSky*base*rim+skinRim;
float fog=min(.92,1.-exp(-pow(max(dist*uFog,0.),1.5)));
lit=clamp(mix(lit,uFogSky,fog),vec3(0.),vec3(12.));
outColor=vec4(hdr?lit:pow(lit,vec3(.4545)),cutout?1.:c.a*opacity);}`;
const yAxis=new Vector3(0,1,0),xAxis=new Vector3(1,0,0),zAxis=new Vector3(0,0,1);
function program(gl){
  const p=gl.createProgram();
  for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(p,s);gl.deleteShader(s);
  }
  gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;
}
function attribute(g,name,size,count){
  const attr=g.getAttribute(name),array=new Float32Array(count*size);
  if(attr)for(let i=0;i<count;i++)for(let j=0;j<size;j++)array[i*size+j]=attr.getComponent(i,j);
  return array;
}
export class Actors{
  static async load(engine){
    const [models,run]=await Promise.all([
      loadModels(['student','bike0','heli0','canopy']),
      fetch(new URL('run.json',base)).then(r=>{if(!r.ok)throw Error('跑步动作载入失败');return r.json();}),
    ]);
    if(engine.disposed||engine.gl.isContextLost())throw Error('角色载入已中断');
    const a=new Actors(engine);
    try{
      models.student.animations.push(models.student.animations[0].constructor.parse(run));
      for(const [name,model] of Object.entries(models))a.addModel(name,model);
      a.player=new PlayerPose(models.student);
      return a;
    }catch(e){a.dispose();throw e;}
  }
  async loadDetails(layer,current){
    const crowdNames=['visitor','classmate','athlete'];
    const [models,indices]=await Promise.all([
      loadModels(['bike1','bike2','heli1','heli2',...crowdNames]),
      fetch(new URL('crowd-lod.bin',base)).then(r=>{if(!r.ok)throw Error('行人远景模型载入失败');return r.arrayBuffer();}),
    ]);
    for(const [name,model] of Object.entries(models)){
      await new Promise(requestAnimationFrame);
      if(!current())return;
      await this.addModelAsync(name,model,current);
      if(!current())return;
    }
    await new Promise(requestAnimationFrame);
    if(!current())return;
    const crowd=await Crowd.create(this,Object.fromEntries(crowdNames.map(name=>[name,models[name]])),indices,current);
    if(!crowd||!current()){crowd?.dispose();return;}
    this.crowd=crowd;
    this.crowd.attach(layer);
  }
  constructor(engine){
    this.engine=engine;this.gl=engine.gl;const g=this.gl;this.program=program(g);
    this.u=Object.fromEntries(('vp model partMatrix garment lightVP bindMatrix bindInverse skin shadowPass rigidNorm palette sun floorY albedo normalMap roughMap shade tint eye opacity roughness metalness hasNormal hdr cutout uSunColor uAmbientSky uAmbientGround uFogSky uFog uRotorDisc uRotorPhase').split(' ').map(k=>[k,g.getUniformLocation(this.program,k)]));
    g.useProgram(this.program);
    for(const [unit,name] of ['shade','albedo','normalMap','roughMap','palette'].entries())g.uniform1i(this.u[name],unit);
    this.models={};this.textures=new Map();this.resources=[];this.lastTime=-1;this.placement=new Matrix4();this.combined=new Matrix4();this.p=new Vector3();this.q=new Quaternion();this.euler=new Euler();this.scale=new Vector3(1,1,1);this.openingOffset=new Vector3();
    const makePalette=()=>{const palette=g.createTexture();g.bindTexture(g.TEXTURE_2D,palette);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
    g.texImage2D(g.TEXTURE_2D,0,g.RGBA32F,4,80,0,g.RGBA,g.FLOAT,null);return palette;};
    this.palette=makePalette();
    this.white=this.texture(null,false);this.whiteColor=this.texture(null,true);
    this.shadow=new ActorShadow(g);this.counts={};this.lod={bike:0,heli:0};this.smoothFootY=null;this.lastFootPos=null;
    this.rotorMesh=this.makeRotorDisc(g);
  }
  makeRotorDisc(gl){
    const seg=24,rIn=.14,verts=new Float32Array((seg+1)*2*8),idx=[];
    for(let i=0;i<=seg;i++){
      const a=i/seg*Math.PI*2,x=Math.cos(a),z=Math.sin(a);
      for(let k=0;k<2;k++){
        const rad=k?1:rIn,o=(i*2+k)*8;
        verts[o]=x*rad;verts[o+1]=0;verts[o+2]=z*rad;verts[o+4]=1;
        verts[o+6]=x*rad*.5+.5;verts[o+7]=z*rad*.5+.5;
      }
      if(i>0){const b=(i-1)*2;idx.push(b,b+1,b+2,b+1,b+3,b+2);}
    }
    const vao=gl.createVertexArray(),vb=gl.createBuffer(),eb=gl.createBuffer();
    this.resources.push({vao,buffers:[vb,eb]});
    gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,vb);gl.bufferData(gl.ARRAY_BUFFER,verts,gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,32,0);
    gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,32,12);
    gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,2,gl.FLOAT,false,32,24);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,eb);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(idx),gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.discMatrix=new Matrix4();this.mainDiscScale=new Matrix4().makeScale(5.05,1,5.05).setPosition(0,.08,0);
    this.tailDiscScale=new Matrix4().makeRotationZ(Math.PI/2).multiply(new Matrix4().makeScale(.46,1,.46));
    return {vao,n:idx.length};
  }
  texture(map,srgb){
    const key=(map?.source?.uuid||'white')+Number(srgb);
    if(this.textures.has(key))return this.textures.get(key);
    const g=this.gl,t=g.createTexture(),fmt=srgb?g.SRGB8_ALPHA8:g.RGBA8;
    g.bindTexture(g.TEXTURE_2D,t);g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL,false);g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    if(map?.mipmaps?.length){
      map.mipmaps.forEach((m,i)=>g.texImage2D(g.TEXTURE_2D,i,fmt,m.width,m.height,0,g.RGBA,g.UNSIGNED_BYTE,m.data));
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAX_LEVEL,map.mipmaps.length-1);
    }else if(map){g.texImage2D(g.TEXTURE_2D,0,fmt,g.RGBA,g.UNSIGNED_BYTE,map.image);g.generateMipmap(g.TEXTURE_2D);}
    else{g.texImage2D(g.TEXTURE_2D,0,fmt,1,1,0,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAX_LEVEL,0);}
    g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);
    if(map)this.engine.applyTextureAnisotropy?.(g.TEXTURE_2D);
    this.textures.set(key,t);return t;
  }
  async textureAsync(map,srgb,current){
    const key=(map?.source?.uuid||'white')+Number(srgb);
    if(map&&!this.textures.has(key)){
      await new Promise(requestAnimationFrame);
      if(current&&!current())return null;
    }
    return this.texture(map,srgb);
  }
  prepareMeshPart(name,o){
    const gl=this.gl,g=o.geometry,count=g.getAttribute('position').count,vao=gl.createVertexArray();gl.bindVertexArray(vao);
    const attributes=[];this.resources.push({vao,buffers:[]});const res=this.resources.at(-1);
    for(const [i,[label,size]] of [['position',3],['normal',3],['uv',2],['skinIndex',4],['skinWeight',4]].entries()){
      if(!g.hasAttribute(label))continue;
      const buf=gl.createBuffer();attributes[i]=buf;res.buffers.push(buf);gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,attribute(g,label,size,count),gl.STATIC_DRAW);gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,size,gl.FLOAT,false,0,0);
    }
    const idx=g.index,eb=gl.createBuffer();res.buffers.push(eb);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,eb);
    const indices=idx?idx.array:Uint32Array.from({length:count},(_,i)=>i);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const m=o.material;
    return {o,vao,attributes,indices:eb,n:indices.length,type:indices.BYTES_PER_ELEMENT===4?gl.UNSIGNED_INT:indices.BYTES_PER_ELEMENT===2?gl.UNSIGNED_SHORT:gl.UNSIGNED_BYTE,
      m,garment:name==='student'?({Top_shirt:1,Trousers:2,Shoes:3,m008_head:4}[m.name]||0):m.name==='rotors/Rotorblade.png'?5:0,hair:o.name==='Hair',glass:m.transparent&&o.name!=='Hair'};
  }
  addModel(name,asset){
    const list=[],parts={};
    asset.scene.traverse(o=>{
      parts[o.name]=o;if(!o.isMesh)return;
      const part=this.prepareMeshPart(name,o),m=part.m;
      part.tex=this.texture(m.map,true);part.normal=this.texture(m.normalMap,false);part.rough=this.texture(m.roughnessMap,false);
      list.push(part);
    });
    asset.scene.updateMatrixWorld(true);
    list.sort((a,b)=>Number(a.glass)-Number(b.glass));this.models[name]={root:asset.scene,list,parts,hasGlass:list.some(p=>p.glass)};
    this.counts[name]=list.reduce((n,o)=>n+o.n/3,0);
  }
  async addModelAsync(name,asset,current){
    const list=[],parts={},meshes=[];
    asset.scene.traverse(o=>{parts[o.name]=o;if(o.isMesh)meshes.push(o);});
    for(const o of meshes){
      const part=this.prepareMeshPart(name,o),m=part.m;
      const tex=await this.textureAsync(m.map,true,current);if(current&&!current())return;
      const normal=await this.textureAsync(m.normalMap,false,current);if(current&&!current())return;
      const rough=await this.textureAsync(m.roughnessMap,false,current);if(current&&!current())return;
      part.tex=tex;part.normal=normal;part.rough=rough;
      list.push(part);
    }
    asset.scene.updateMatrixWorld(true);
    list.sort((a,b)=>Number(a.glass)-Number(b.glass));this.models[name]={root:asset.scene,list,parts,hasGlass:list.some(p=>p.glass)};
    this.counts[name]=list.reduce((n,o)=>n+o.n/3,0);
  }
  update(sim){
    if(this.lastTime===sim.time)return;
    const dt=Math.min(.16,Math.max(0,sim.time-this.lastTime));this.lastTime=sim.time;
    const w=sim.walker,[px,pz]=w.position,rawY=w.supportHeight();
    if(sim.mode==='foot'&&!sim.jump&&!sim.boarding&&!sim.descent){
      const teleported=!this.lastFootPos||Math.hypot(px-this.lastFootPos[0],pz-this.lastFootPos[1])>2.5;
      if(this.smoothFootY===null||teleported||Math.abs(rawY-this.smoothFootY)>.35)this.smoothFootY=rawY;
      else{
        this.smoothFootY+=(rawY-this.smoothFootY)*(-Math.expm1(-dt/.055));
        if(Math.abs(rawY-this.smoothFootY)<.0002)this.smoothFootY=rawY;
      }
    }else this.smoothFootY=rawY;
    this.lastFootPos=[px,pz];
    this.poseVehicle(this.models.bike0,sim.bike);
    if(sim.descent){
      const canopy=this.models.canopy;
      for(const [name,side] of [['left',1],['right',-1]]){
        const pull=brakePull(sim.descent,side);
        canopy.parts['toggle_'+name].position.y=brakeGrip.y-pull;
        canopy.parts['brake_line_'+name].scale.y=1+pull/(brakeGuideY-brakeGrip.y-brakeGrip.loopHeight);
      }
      canopy.root.updateMatrixWorld(true);
    }
    if(!sim.isFirstPersonView?.()){
      this.player.update(sim,dt,this.models.bike0.parts.handlebar);
      const g=this.gl,s=this.models.student.list[0].o.skeleton;s.update();g.activeTexture(g.TEXTURE4);g.bindTexture(g.TEXTURE_2D,this.palette);g.texSubImage2D(g.TEXTURE_2D,0,0,0,4,s.bones.length,g.RGBA,g.FLOAT,s.boneMatrices);
    }
  }
  poseVehicle(model,v){
    if(model.phase===v.phase&&model.crank===v.crank&&model.steer===v.steer&&model.bank===v.bank&&model.pitch===v.pitch&&model.footPush===v.footPush)return;
    Object.assign(model,{phase:v.phase,crank:v.crank,steer:v.steer,bank:v.bank,pitch:v.pitch,footPush:v.footPush});
    const p=model.parts;
    if(v.type==='bike'){
      for(const k of ['wheel_F','wheel_R'])p[k].rotation.x=(p[k].userData.rest??=p[k].rotation.x)+v.phase;
      p.cranks.rotation.x=v.crank||0;for(const k of ['pedal_L','pedal_R'])p[k].rotation.x=-(v.crank||0);
      p.handlebar.rotation.y=(p.handlebar.userData.rest??=p.handlebar.rotation.y)-v.steer;
    }else{
      p.main_rotor.rotation.y=v.phase;
      p.tail_rotor.rotation.x=-v.phase*5;
    }
    model.root.updateMatrixWorld(true);
  }
  choose(v,eye){
    const dist=Math.max(1,Math.hypot(v.x-eye[0],v.y-eye[1],v.z-eye[2]));
    const pixels=(v.type==='bike'?1.7:11.3)*this.engine.canvas.height/dist;
    let level=this.lod[v.type];
    if(pixels>185)level=0;else if(pixels<125&&pixels>32)level=1;else if(pixels<23)level=2;
    if(!this.models[v.type+level])level=0;
    this.lod[v.type]=level;return this.models[v.type+level];
  }
  place(x,y,z,yaw,pitch=0,bank=0,opening){
    this.p.set(x,y,z);this.q.setFromAxisAngle(yAxis,Math.PI-yaw);
    this.q.multiply(this.tiltQuaternion(xAxis,-pitch)).multiply(this.tiltQuaternion(zAxis,bank));
    this.scale.set(1,1,1);
    if(opening!==undefined){
      this.scale.set(.075+.925*opening,.06+.94*opening,.12+.88*opening);
      this.p.add(this.openingOffset.set(0,(1-this.scale.y)*1.48,0).applyQuaternion(this.q));
    }
    this.placement.compose(this.p,this.q,this.scale);
  }
  tiltQuaternion(axis,angle){this.tilt||=new Quaternion();return this.tilt.setFromAxisAngle(axis,angle);}
  paint(model,shadow,glassOnly=false,rigidNorm=true){
    const g=this.gl,u=this.u;g.uniform1i(u.shadowPass,Number(shadow));g.uniform1i(u.rigidNorm,Number(rigidNorm));
    if(!shadow)g.uniform1f(u.uRotorDisc,0);
    for(const part of model.list){
      const {o,m}=part;if(part.glass!==glassOnly||shadow&&part.glass)continue;
      g.uniformMatrix4fv(u.model,false,this.combined.multiplyMatrices(this.placement,o.matrixWorld).elements);
      g.uniform1i(u.skin,Number(!!o.isSkinnedMesh));
      if(o.isSkinnedMesh){
        g.activeTexture(g.TEXTURE4);g.bindTexture(g.TEXTURE_2D,this.palette);
        g.uniformMatrix4fv(u.bindMatrix,false,o.bindMatrix.elements);g.uniformMatrix4fv(u.bindInverse,false,o.bindMatrixInverse.elements);
      }
      g.uniform1i(u.cutout,Number(part.hair||m.alphaTest>0));g.uniform1f(u.opacity,m.opacity);
      g.activeTexture(g.TEXTURE1);g.bindTexture(g.TEXTURE_2D,part.tex);
      if(!shadow){
        g.uniformMatrix4fv(u.partMatrix,false,o.matrixWorld.elements);g.uniform1i(u.garment,part.garment);
        g.uniform3f(u.tint,m.color.r,m.color.g,m.color.b);g.uniform1i(u.hasNormal,Number(!!m.normalMap));
        g.uniform1f(u.roughness,m.roughness);g.uniform1f(u.metalness,m.metalness);
        g.activeTexture(g.TEXTURE2);g.bindTexture(g.TEXTURE_2D,part.normal);
        g.activeTexture(g.TEXTURE3);g.bindTexture(g.TEXTURE_2D,part.rough);
      }
      if(!shadow&&part.glass){g.enable(g.BLEND);g.blendFunc(g.SRC_ALPHA,g.ONE_MINUS_SRC_ALPHA);g.depthMask(false);}
      g.bindVertexArray(part.vao);g.drawElements(g.TRIANGLES,part.n,part.type,0);
      if(!shadow&&part.glass){g.disable(g.BLEND);g.depthMask(true);}
    }
  }
  paintRotors(v){
    if(!v.rotor||v.rotor<=.35)return;
    const g=this.gl,u=this.u,parts=v.m.parts,strength=Math.min(1,(v.rotor-.35)/.65);
    g.uniform1i(u.shadowPass,0);g.uniform1i(u.skin,0);g.uniform1i(u.rigidNorm,1);
    g.uniform1f(u.uRotorDisc,strength);g.uniform1f(u.uRotorPhase,v.phase);
    g.enable(g.BLEND);g.blendFunc(g.SRC_ALPHA,g.ONE_MINUS_SRC_ALPHA);g.depthMask(false);
    g.bindVertexArray(this.rotorMesh.vao);
    this.discMatrix.multiplyMatrices(parts.main_rotor.matrixWorld,this.mainDiscScale);
    g.uniformMatrix4fv(u.model,false,this.combined.multiplyMatrices(this.placement,this.discMatrix).elements);
    g.drawElements(g.TRIANGLES,this.rotorMesh.n,g.UNSIGNED_SHORT,0);
    if(parts.tail_rotor){
      g.uniform1f(u.uRotorDisc,strength*.82);g.uniform1f(u.uRotorPhase,-v.phase*5);
      this.discMatrix.multiplyMatrices(parts.tail_rotor.matrixWorld,this.tailDiscScale);
      g.uniformMatrix4fv(u.model,false,this.combined.multiplyMatrices(this.placement,this.discMatrix).elements);
      g.drawElements(g.TRIANGLES,this.rotorMesh.n,g.UNSIGNED_SHORT,0);
    }
    g.uniform1f(u.uRotorDisc,0);g.disable(g.BLEND);g.depthMask(true);
  }
  visibleActors(vp,eye,sim,pass){
    const e=this.engine,active=[];
    for(const v of [sim.bike,sim.heli]){
      if(Math.hypot(v.x-eye[0],v.z-eye[2])>(v.type==='bike'?300:1900))continue;
      const m=this.choose(v,eye);
      this.poseVehicle(m,v);active.push({m,x:v.x,y:v.y,z:v.z,yaw:v.yaw,pitch:v.pitch,bank:v.bank,heli:v.type==='heli',rotor:v.rotor||0,phase:v.phase||0,ground:v.type==='bike',bike:v.type==='bike'});
    }
    if(pass!==0||!sim.isFirstPersonView?.()){
      const w=sim.walker,[x,z]=w.position,v=sim.vehicle,pilot=v?.type==='heli';
      const side=pilot?-.33:0,j=sim.descent,yaw=j?.yaw??v?.yaw??sim.visualYaw??w.yaw;
      if(j?.opening>0)active.push({m:this.models.canopy,x:j.x,y:j.y,z:j.z,yaw:j.yaw,pitch:0,bank:j.bank,opening:j.opening,ground:false});
      const rawFootY=w.supportHeight(),footY=(!j&&!v&&!sim.jump&&this.smoothFootY!==null)?this.smoothFootY:(rawFootY+sim.jumpHeight);
      active.push({m:this.models.student,x:(j?.x??v?.x??x)+side*Math.cos(v?.yaw||0),y:j?.y??v?.y??footY,floorY:v?.y??(sim.jump?rawFootY:(this.smoothFootY??rawFootY)),z:(j?.z??v?.z??z)+side*Math.sin(v?.yaw||0),yaw,pitch:v?.pitch??0,bank:j?.bank??v?.bank??0,ground:!pilot&&!j});
    }
    // Include the projected ground shadow when rejecting an entire actor group.
    const planes=window.YY.M.frustum(vp);
    return active.filter(v=>{
      const radius=v.m===this.models.student||v.m===this.models.visitor?2:v.bike?2:8;
      const extra=pass===0&&v.ground?radius/Math.max(e.sun[1],.25):0;
      return planes.every(p=>p[0]*v.x+p[1]*(v.y+radius*.5)+p[2]*v.z+p[3]>=-radius-extra);
    });
  }
  bind(vp,eye){
    const g=this.gl,e=this.engine,u=this.u;
    g.useProgram(this.program);
    g.uniformMatrix4fv(u.vp,false,vp);g.uniformMatrix4fv(u.lightVP,false,e.lightVP);g.uniform3fv(u.sun,e.sun);g.uniform3fv(u.eye,eye);g.uniform1i(u.hdr,Number(e.hdr));
    g.uniform3fv(u.uSunColor,e.sunColor||[.9,.82,.71]);
    g.uniform3fv(u.uAmbientSky,e.ambientSky||[.56,.64,.70]);
    g.uniform3fv(u.uAmbientGround,e.ambientGround||[.22,.24,.23]);
    g.uniform3fv(u.uFogSky,e.fogSky||[.65,.73,.78]);
    g.uniform1f(u.uFog,e.fog||0);
    g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,e.shadowTarget.tex);g.activeTexture(g.TEXTURE4);g.bindTexture(g.TEXTURE_2D,this.palette);
  }
  prepareMain(vp,eye,sim){
    this.update(sim);
    const visible=this.mainActors=this.visibleActors(vp,eye,sim,0),e=this.engine,g=this.gl;
    this.shadow.receivers.length=0;
    if(!visible.length||e.lighting.direct<=.025)return;
    const ground=visible.filter(v=>v.ground&&Math.hypot(v.x-eye[0],v.z-eye[2])<42);
    const heli=visible.find(v=>v.heli&&Math.hypot(v.x-eye[0],v.z-eye[2])<125);
    if(!ground.length&&!heli)return;
    const cull=g.isEnabled(g.CULL_FACE);g.disable(g.CULL_FACE);this.bind(vp,eye);
    if(heli)this.shadow.prepareAircraft(this,sim.heli,heli.m,sim.walker);
    if(sim.mode==='bike'&&ground.length)this.shadow.prepareGround(this,ground,sim.walker,0);
    else ground.forEach((v,i)=>this.shadow.prepareGround(this,[v],sim.walker,i));
    g.enable(g.DEPTH_TEST);g.disable(g.BLEND);g.bindVertexArray(null);g.activeTexture(g.TEXTURE0);
    if(cull)g.enable(g.CULL_FACE);
  }
  draw(vp,eye,sim,pass){
    const g=this.gl;this.update(sim);
    this.crowd?.draw(vp,eye,sim,pass);
    const visible=pass===0?this.mainActors:this.visibleActors(vp,eye,sim,pass);
    if(!visible?.length)return;
    const cull=g.isEnabled(g.CULL_FACE);g.disable(g.CULL_FACE);this.bind(vp,eye);
    if(pass===0&&this.shadow.receivers.length){
      g.enable(g.BLEND);g.blendFunc(g.SRC_ALPHA,g.ONE_MINUS_SRC_ALPHA);g.depthFunc(g.LESS);
      this.shadow.draw(this,vp);
      g.depthFunc(g.LEQUAL);g.disable(g.BLEND);
    }
    for(const v of visible){this.place(v.x,v.y,v.z,v.yaw,v.pitch,v.bank,v.opening);this.paint(v.m,false,false,v.opening===undefined);}
    for(const v of visible)if(v.m.hasGlass){this.place(v.x,v.y,v.z,v.yaw,v.pitch,v.bank,v.opening);this.paint(v.m,false,true,v.opening===undefined);}
    for(const v of visible)if(v.heli&&v.rotor>.35){this.place(v.x,v.y,v.z,v.yaw,v.pitch,v.bank);this.paintRotors(v);}
    g.bindVertexArray(null);g.activeTexture(g.TEXTURE0);if(cull)g.enable(g.CULL_FACE);
  }
  dispose(){const g=this.gl;this.crowd?.dispose();this.shadow.dispose();for(const r of this.resources){g.deleteVertexArray(r.vao);for(const b of r.buffers)g.deleteBuffer(b);}for(const t of this.textures.values())g.deleteTexture(t);g.deleteTexture(this.palette);g.deleteProgram(this.program);}
}
