// The animation palette is indexed by person, so everyone sharing a mesh can be drawn at once.
import {AnimationMixer,Matrix4,Quaternion,Vector3} from './vendor/actors.js';
import {visitorPaths,localVisitors} from './visitors.js';
const frames=36,bones=80,stride=16; // floats per instance
const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 pos;layout(location=1) in vec3 normal;layout(location=2) in vec2 uv;
layout(location=3) in vec4 joints;layout(location=4) in vec4 weights;
layout(location=5) in vec4 origin;layout(location=6) in vec4 pose;
layout(location=7) in vec4 shirt;layout(location=8) in vec4 pants;
uniform mat4 vp,lightVP;uniform highp sampler2D poses;uniform bool shadow,sports;uniform highp int fabric;
uniform vec3 sun;
out vec2 texUV;out vec3 nrm,world,litPos,rest;flat out vec4 jersey;flat out vec4 lower;
mat4 bone(int row,int joint){ivec2 p=ivec2(joint*4,row);return mat4(texelFetch(poses,p,0),texelFetchOffset(poses,p,0,ivec2(1,0)),texelFetchOffset(poses,p,0,ivec2(2,0)),texelFetchOffset(poses,p,0,ivec2(3,0)));}
mat4 joint(float j){int row=int(pose.z);mat4 m=bone(row,int(j));float t=fract(pose.z);if(t>0.)m=m*(1.-t)+bone(row+1,int(j))*t;return m;}
void main(){
 mat4 skin=joint(joints.x)*weights.x;
 if(weights.y>0.)skin+=joint(joints.y)*weights.y;if(weights.z>0.)skin+=joint(joints.z)*weights.z;if(weights.w>0.)skin+=joint(joints.w)*weights.w;
 mat3 turn=mat3(pose.y,0.,-pose.x,0.,1.,0.,pose.x,0.,pose.y);
 vec3 bind=pos;
 if(sports&&fabric==3&&pos.y<.65){
   // Taper the training shorts into the knee, calf and ankle of the bound leg.
   float calf=.50+.34*exp(-pow((pos.y-.32)/.11,2.))+.24*smoothstep(.38,.58,pos.y);
   float width=mix(calf,1.,smoothstep(.57,.62,pos.y));
   vec2 centre=vec2(sign(pos.x)*mix(.115,.094,smoothstep(.12,.60,pos.y)),mix(-.02,.005,smoothstep(.15,.58,pos.y)));
   bind.xz=centre+(pos.xz-centre)*width;
 }
 world=origin.xyz+turn*(skin*vec4(bind,1.)).xyz*origin.w;nrm=normalize(turn*mat3(skin)*normal);
 rest=pos;texUV=uv;jersey=shirt;lower=pants;vec4 light=lightVP*vec4(world,1.);litPos=light.xyz/light.w*.5+.5;
 if(shadow){world.xz-=sun.xz*max(0.,world.y-pose.w)/max(.25,sun.y);world.y=pose.w+.014;}
 gl_Position=vp*vec4(world,1.);
}`;
const fragment=`#version 300 es
precision highp float;precision highp sampler2DShadow;
in vec2 texUV;in vec3 nrm,world,litPos,rest;flat in vec4 jersey;flat in vec4 lower;
uniform sampler2D diffuse,detail;uniform sampler2DShadow shade;uniform vec3 tint,sun;
uniform bool hdr,hair,shadow,nearDetail,sports;uniform highp int fabric;out vec4 color;
float digit(int n,vec2 p){
 const int masks[10]=int[10](119,36,93,109,46,107,123,37,127,111);
 int mask=masks[clamp(n,0,9)];float d=1.;
 for(int i=0;i<7;i++){if((mask&(1<<i))==0)continue;
 vec2 c=i==0?vec2(0,.84):i==1?vec2(-.48,.43):i==2?vec2(.48,.43):i==3?vec2(0,0):i==4?vec2(-.48,-.43):i==5?vec2(.48,-.43):vec2(0,-.84);
 vec2 size=i==0||i==3||i==6?vec2(.43,.075):vec2(.075,.35);
 d=min(d,max(abs(p.x-c.x)-size.x,abs(p.y-c.y)-size.y));}
 return 1.-smoothstep(-.015,max(.02,fwidth(p.y)*.55),d);
}
void main(){
 vec4 c=texture(diffuse,texUV);if(hair&&c.a<.43)discard;
 if(shadow){color=vec4(.022,.025,.025,.22);return;}
 vec3 base=c.rgb*tint,n=normalize(nrm);
 if(fabric==1){
   // Ethan's body atlas also contains his bare calves and shoes.
   vec3 cloth=mix(lower.rgb,jersey.rgb,smoothstep(.98,1.10,rest.y));
   base*=mix(vec3(1.),cloth,smoothstep(.52,.61,rest.y));
 }
 if(fabric==2||fabric==3){float weave=clamp(dot(c.rgb,vec3(.21,.72,.07))*1.8+.45,.5,1.45);base=(fabric==2?jersey.rgb:lower.rgb)*weave;
   if(sports&&fabric==3&&rest.y<.59){
     vec3 skin=vec3(.59,.34,.21)*lower.w;
     float sock=1.-smoothstep(.282,.288,rest.y);
     base=mix(skin,vec3(.74,.75,.72)*(.88+.12*cos(rest.y*280.)),sock);
     if(rest.y>.246&&rest.y<.265)base=mix(base,jersey.rgb,.8);
   }
   if(sports&&fabric==2){
     float side=smoothstep(.12,.17,abs(rest.x))*(1.-smoothstep(1.17,1.42,rest.y));
     base=mix(base,jersey.rgb*.57,side);
   }
   if(sports&&fabric==2&&jersey.a>=1.&&rest.z<-.05){
    vec2 p=vec2(-rest.x/.055,(rest.y-1.32)/.087);int num=int(jersey.a);
    float mark=num>9?max(digit(num/10,p+vec2(.66,0)),digit(num%10,p-vec2(.66,0))):digit(num,p);
    vec3 ink=dot(jersey.rgb,vec3(.21,.72,.07))>.44?vec3(.04,.07,.09):vec3(.94,.92,.83);base=mix(base,ink,mark);
   }
 }
 if(sports&&fabric==4){float sole=1.-smoothstep(.023,.036,rest.y);base=mix(vec3(.17,.20,.22)+.34*c.rgb,vec3(.80,.80,.74),sole);}
 if(nearDetail){
   vec3 p=dFdx(world),q=dFdy(world);vec2 u=dFdx(texUV),v=dFdy(texUV);
   vec3 t=cross(q,n)*u.x+cross(n,p)*v.x,b=cross(q,n)*u.y+cross(n,p)*v.y;float sz=max(dot(t,t),dot(b,b));
   if(sz>1e-12)n=normalize(mat3(t*inversesqrt(sz),b*inversesqrt(sz),n)*(texture(detail,texUV).xyz*2.-1.));
 }
 float vis=1.;if(all(greaterThan(litPos,vec3(0)))&&all(lessThan(litPos,vec3(1))))vis=texture(shade,vec3(litPos.xy,litPos.z-.00055));
 vec3 lit=base*(mix(vec3(.24,.24,.22),vec3(.57,.65,.71),n.y*.5+.5)+max(0.,dot(n,sun))*vis*vec3(.90,.82,.72));
 color=vec4(hdr?lit:pow(lit,vec3(.4545)),1.);
}`;
function makeProgram(g){
  const program=g.createProgram();for(const [type,source] of [[g.VERTEX_SHADER,vertex],[g.FRAGMENT_SHADER,fragment]]){
    const sh=g.createShader(type);g.shaderSource(sh,source);g.compileShader(sh);if(!g.getShaderParameter(sh,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(sh));
    g.attachShader(program,sh);g.deleteShader(sh);
  }
  g.linkProgram(program);if(!g.getProgramParameter(program,g.LINK_STATUS))throw Error(g.getProgramInfoLog(program));return program;
}
const wardrobe=[
  [[.62,.76,.85],[.20,.24,.28]],[[.50,.18,.10],[.09,.12,.16]],
  [[.26,.43,.32],[.37,.31,.22]],[[.77,.65,.47],[.08,.16,.23]],
  [[.42,.55,.69],[.18,.19,.23]],[[.40,.17,.24],[.22,.25,.22]],[[.65,.52,.32],[.10,.16,.22]]
];
function soleVertices(mesh){
  // Only shoe-sole vertices participate when grounding the motion-capture clip.
  const g=mesh.geometry,pos=g.attributes.position,sole=[];for(let i=0;i<pos.count;i++)if(pos.getY(i)<.045)sole.push(i);return sole;
}
function walkCycle(asset){
  const clip=asset.animations.find(c=>c.name==='Walk'),rig=asset.scene,mixer=new AnimationMixer(rig);
  const action=mixer.clipAction(clip).play(),data=new Float32Array((frames+1)*bones*16),v=new Vector3();
  let skeleton,feet,sole;rig.traverse(o=>{if(o.isSkinnedMesh){skeleton=o.skeleton;if(o.name==='Shoes'||o.name==='Outfit_original'){feet=o;sole=soleVertices(o);}}});
  const hips=skeleton.bones.find(b=>b.name.endsWith('Hips')),foot=skeleton.bones.find(b=>b.name.endsWith('LeftFoot'));let zmin=Infinity,zmax=-Infinity;
  for(let i=0;i<frames;i++){
    mixer.setTime(clip.duration*i/frames);hips.position.x=hips.position.z=0;rig.updateMatrixWorld(true);
    let floor=Infinity;for(const j of sole)floor=Math.min(floor,feet.getVertexPosition(j,v).y);
    foot.getWorldPosition(v);zmin=Math.min(zmin,v.z);zmax=Math.max(zmax,v.z);
    hips.position.y-=floor;rig.updateMatrixWorld(true);skeleton.update();data.set(skeleton.boneMatrices,i*bones*16);
  }
  data.set(data.subarray(0,bones*16),frames*bones*16);action.stop();mixer.uncacheRoot(rig);return {data,stride:Math.max(.85,Math.min(1.8,(zmax-zmin)*2))};
}
const sides=['Right','Left'];
class SportsRig{
  constructor(asset){
    let sk;asset.scene.traverse(o=>{if(o.isSkinnedMesh)sk=o.skeleton;});
    const byName=new Map(sk.bones.map((b,i)=>[b.name.replace(/^mixamorig[:_]?/,''),i]));
    const rest=i=>new Vector3().setFromMatrixPosition(new Matrix4().copy(sk.boneInverses[i]).invert());
    this.hip=rest(byName.get('Hips'));this.body=new Matrix4();this.links=[];
    const owner=new Map();
    for(const [i,side] of sides.entries()){
      for(const [from,to,a,b] of [['UpLeg','Leg','hip','knee'],['Leg','Foot','knee','foot'],['Arm','ForeArm','sh','el'],['ForeArm','Hand','el','hand'],['Foot','ToeBase','foot',null]]){
        const joint=byName.get(side+from),start=rest(joint),end=rest(byName.get(side+to)),axis=end.sub(start),len=axis.length();
        const link={i,a,b,start,axis:axis.divideScalar(len),len,mat:new Matrix4()};this.links.push(link);owner.set(sk.bones[joint],link.mat);
      }
    }
    // The sports pose gives all descendants of a joint the same transform.
    // Share that matrix across toes, fingers, head and clothing vertices.
    this.palette=[this.body,...this.links.map(link=>link.mat)];
    this.jointSlots=sk.bones.map(b=>{
      for(let p=b;p;p=p.parent)if(owner.has(p))return this.palette.indexOf(owner.get(p));
      return 0;
    });
    this.start=new Vector3();this.end=new Vector3();this.q=new Quaternion();
  }
  write(p,data,offset){
    const root=p.root,k=p.scale;
    this.body.identity();this.body.elements[6]=p.lean;this.body.elements[13]=p.hipY-this.hip.y;this.body.elements[14]=-p.lean*this.hip.y;
    const local=(v,out)=>{const x=(v.x-root.x)/k,z=(v.z-root.z)/k;return out.set(root.fz*x-root.fx*z,(v.y-root.y)/k,root.fx*x+root.fz*z);};
    for(const link of this.links){
      const a=local(p[link.a][link.i],this.start),m=link.mat;
      if(link.b){
        const b=local(p[link.b][link.i],this.end).sub(a);const len=b.length();if(len<.00001){m.copy(this.body);continue;}
        this.q.setFromUnitVectors(link.axis,b.divideScalar(len));m.makeRotationFromQuaternion(this.q);
        // Match both endpoints and keep the transverse width of the limb.
        const s=len/link.len-1,axis=link.axis,e=m.elements;
        for(let col=0;col<3;col++){const c=s*axis.getComponent(col);e[col*4]+=b.x*c;e[col*4+1]+=b.y*c;e[col*4+2]+=b.z*c;}
      }else m.identity();
      this.end.copy(link.start).applyMatrix4(m);m.setPosition(a.x-this.end.x,a.y-this.end.y,a.z-this.end.z);
    }
    for(const m of this.palette){m.toArray(data,offset);offset+=16;}
  }
}
function sportsAttributes(g,part,jointSlots,ownedBuffers){
  const {skinIndex,skinWeight}=part.o.geometry.attributes,count=skinIndex.count;
  const slots=new Float32Array(count*4),weights=new Float32Array(count*4);
  for(let v=0;v<count;v++){
    const base=v*4;let used=0;
    for(let j=0;j<4;j++){
      const weight=skinWeight.getComponent(v,j);if(!weight)continue;
      const slot=jointSlots[skinIndex.getComponent(v,j)];
      let k=0;while(k<used&&slots[base+k]!==slot)k++;
      if(k===used){slots[base+k]=slot;used++;}
      weights[base+k]+=weight;
    }
  }
  return [...part.attributes.slice(0,3),...[slots,weights].map(data=>{
    const buffer=g.createBuffer();ownedBuffers.push(buffer);
    g.bindBuffer(g.ARRAY_BUFFER,buffer);g.bufferData(g.ARRAY_BUFFER,data,g.STATIC_DRAW);return buffer;
  })];
}
function texture(g,width,height,data){
  const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST);
  g.texImage2D(g.TEXTURE_2D,0,g.RGBA32F,width,height,0,g.RGBA,g.FLOAT,data);return t;
}
export class Crowd{
  constructor(actors,assets,lod){
    this.e=actors.engine;this.g=actors.gl;const g=this.g;
    this.program=makeProgram(g);this.u=Object.fromEntries('vp lightVP poses shadow sun diffuse detail shade tint hdr hair nearDetail fabric sports'.split(' ').map(k=>[k,g.getUniformLocation(this.program,k)]));
    this.rigs={};this.groups=[];this.vaos=[];this.skinBuffers=[];
    const header=new DataView(lod).getUint32(0,true),indices=JSON.parse(new TextDecoder().decode(new Uint8Array(lod,4,header)));
    this.index=g.createBuffer();g.bindVertexArray(null);g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,this.index);g.bufferData(g.ELEMENT_ARRAY_BUFFER,new Uint8Array(lod,4+header),g.STATIC_DRAW);
    for(const [name,asset] of Object.entries({...assets,teammate:assets.classmate})){
      const modelName=name==='teammate'?'classmate':name;
      const sport=name==='athlete'||name==='teammate',walk=sport?null:walkCycle(asset),rig={name,walk,sport,tiers:[],parts:actors.models[modelName].list};
      if(sport)rig.skeleton=new SportsRig(asset);else rig.texture=texture(g,bones*4,frames+1,walk.data);
      const skinAttributes=new Map();
      if(sport)for(const part of rig.parts)skinAttributes.set(part,sportsAttributes(g,part,rig.skeleton.jointSlots,this.skinBuffers));
      for(let level=0;level<3;level++){
        const group={rig,level,count:0,buffer:g.createBuffer(),parts:[]};this.groups.push(group);rig.tiers.push(group);
        for(const part of rig.parts){
          const vao=g.createVertexArray();this.vaos.push(vao);g.bindVertexArray(vao);
          const attrs=skinAttributes.get(part)||part.attributes;
          for(let i=0;i<5;i++){g.bindBuffer(g.ARRAY_BUFFER,attrs[i]);g.enableVertexAttribArray(i);g.vertexAttribPointer(i,[3,3,2,4,4][i],g.FLOAT,false,0,0);}
          g.bindBuffer(g.ARRAY_BUFFER,group.buffer);
          for(let i=0;i<4;i++){g.enableVertexAttribArray(i+5);g.vertexAttribPointer(i+5,4,g.FLOAT,false,stride*4,i*16);g.vertexAttribDivisor(i+5,1);}
          const [offset,n]=level?indices[modelName][part.o.name][level-1]:[0,part.n];
          g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,level?this.index:part.indices);group.parts.push({part,vao,n,offset,type:level?g.UNSIGNED_SHORT:part.type});
        }
      }
      this.rigs[name]=rig;
    }
    g.bindVertexArray(null);this.sportCache=new WeakMap();
  }
  attach(layer){
    this.layer=layer;
    layer.pose=(person,distance)=>{const route=layer.routes[person.ri];window.YY.Pedestrians46.sample(route,distance,person.root);person.gameTravel=distance;};
    const matches=layer.matches;
    if(matches){
      matches.gameCrowd=true;
      // An upstream revision may move the optional pose-only hooks. Its pose still
      // provides the joints. Discard only that body's legacy geometry in that case.
      if(!matches.supportsGameCrowd){
        const pose=matches.pose,meshes=[...matches.meshes.values()],counts=new Int32Array(meshes.length);
        matches.pose=function(person,game){
          for(let i=0;i<meshes.length;i++)counts[i]=meshes[i].count;
          pose.call(this,person,game);
          for(let i=0;i<meshes.length;i++)meshes[i].count=counts[i];
        };
      }
    }
    this.capacity=layer.people.length+(layer.matches?.games.reduce((n,g)=>n+g.people.length,0)||0)+8;
    for(const group of this.groups){group.data=new Float32Array(this.capacity*stride);this.g.bindBuffer(this.g.ARRAY_BUFFER,group.buffer);this.g.bufferData(this.g.ARRAY_BUFFER,group.data.byteLength,this.g.DYNAMIC_DRAW);}
    this.sportSlots=this.rigs.athlete.skeleton.palette.length;this.nextRow=0;
    this.sports=new Float32Array(this.capacity*this.sportSlots*16);
    this.rigs.teammate.texture=this.rigs.athlete.texture=texture(this.g,this.sportSlots*4,this.capacity,null);
  }
  draw(vp,eye,sim,pass){
    const layer=this.layer;if(!layer?.active)return;
    const e=this.e,g=this.g,u=this.u,frustum=window.YY.M.frustum(vp);for(const group of this.groups)group.count=0;
    const depth=e.gameScenery?.walls?.forView({slot:pass,vp,lodEye:eye,state:e.state,waterLevel:e.waterLevel});
    let firstDirty=this.capacity,lastDirty=-1;
    const add=(rig,x,y,z,fx,fz,scale,travel,shirt,lower,num,floor,player,game)=>{
      const shadowReach=pass===0&&e.day>.01?2/Math.max(.25,e.sun[1]):0;
      if(!frustum.every(p=>p[0]*x+p[1]*(y+.95)+p[2]*z+p[3]>-2.25-shadowReach))return;
      if(pass===3&&e.reflectedActorVisible&&!e.reflectedActorVisible(vp,[x,y+.95,z,.8,1.2,.8]))return;
      const distance=Math.hypot(x-eye[0],y-eye[1],z-eye[2]),px=1.8*scale*e.canvas.height/Math.max(1,distance);
      if(px<1.2)return;
      const margin=px>34?1.2+shadowReach:1.2;
      if(distance>40&&depth?.hides([x-margin,y-.10,z-margin,x+margin,y+2.4,z+margin]))return;
      const group=rig.tiers[px>100?0:px>34?1:2],d=group.data,i=group.count++*stride;
      let pose;
      if(player){
        let cache=this.sportCache.get(player);
        if(!cache){cache={row:this.nextRow++,time:-Infinity};this.sportCache.set(player,cache);}
        // Sub-pixel joint changes at a distance can reuse the pose. Root motion stays continuous.
        const interval=px>60?0:px>22?.05:.12;
        if(cache.time!==sim.time&&sim.time-cache.time>=interval){
          if(layer.matches.deferredGamePose)layer.matches.pose(player,game);
          rig.skeleton.write(player,this.sports,cache.row*this.sportSlots*16);cache.time=sim.time;
          firstDirty=Math.min(firstDirty,cache.row);lastDirty=Math.max(lastDirty,cache.row);
        }
        pose=cache.row;
      }
      else pose=((travel/rig.walk.stride)%1+1)%1*frames;
      d.set([x,y,z,scale,fx,fz,pose,floor,shirt[0],shirt[1],shirt[2],num,lower[0],lower[1],lower[2],player?.skin[0]||1],i);
    };
    for(const p of layer.people){
      if(!(layer.mask&(1<<p.ri)))continue;const q=p.root,style=wardrobe[p.id%wardrobe.length];
      add(p.id%2?this.rigs.classmate:this.rigs.visitor,q.x,q.y,q.z,q.fx,q.fz,p.scale,p.gameTravel,...style,0,q.y);
    }
    this.paths??=visitorPaths(sim.walker);
    for(const p of localVisitors(this.paths,layer.progress[0],sim.walker))add(this.rigs.visitor,p.x,p.y,p.z,p.fx,p.fz,1,p.travel,...wardrobe[0],0,p.y);
    const games=layer.matches;
    if(games)for(const [i,game] of games.games.entries()){
      if(!(games.mask&(1<<i)))continue;
      for(const [slot,p] of game.people.entries()){
        const rig=(slot+3*i)%4===1?this.rigs.teammate:this.rigs.athlete,q=p.root;
        add(rig,q.x,q.y,q.z,q.fx,q.fz,p.scale,0,(p.gameShirt??=p.kit.shirt.map(c=>c**2.2)),(p.gameShorts??=p.kit.shorts.map(c=>c**2.2)),p.number||0,game.F.y,p,game);}
    }
    if(!this.groups.some(t=>t.count))return;
    if(lastDirty>=firstDirty){
      g.activeTexture(g.TEXTURE4);g.bindTexture(g.TEXTURE_2D,this.rigs.athlete.texture);
      g.texSubImage2D(g.TEXTURE_2D,0,0,firstDirty,this.sportSlots*4,lastDirty-firstDirty+1,g.RGBA,g.FLOAT,this.sports,firstDirty*this.sportSlots*16);
    }
    const cull=g.isEnabled(g.CULL_FACE);g.disable(g.CULL_FACE);g.useProgram(this.program);
    g.uniformMatrix4fv(u.vp,false,vp);g.uniformMatrix4fv(u.lightVP,false,e.lightVP);g.uniform3fv(u.sun,e.sun);g.uniform1i(u.hdr,e.hdr);
    g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,e.shadowTarget.tex);
    for(const [key,unit] of [['shade',0],['diffuse',1],['detail',2],['poses',4]])g.uniform1i(u[key],unit);
    for(const group of this.groups){
      if(!group.count)continue;
      g.bindBuffer(g.ARRAY_BUFFER,group.buffer);g.bufferSubData(g.ARRAY_BUFFER,0,group.data,0,group.count*stride);
      g.activeTexture(g.TEXTURE4);g.bindTexture(g.TEXTURE_2D,group.rig.texture);
      for(const shadow of pass===0&&group.level<2&&e.day>.01?[true,false]:[false]){
        if(shadow){g.enable(g.BLEND);g.blendFunc(g.SRC_ALPHA,g.ONE_MINUS_SRC_ALPHA);g.depthFunc(g.LESS);}
        g.uniform1i(u.shadow,shadow);
        for(const {part,vao,n,offset,type} of group.parts){
          const {o,m}=part;g.bindVertexArray(vao);g.uniform1i(u.sports,group.rig.sport);
          g.activeTexture(g.TEXTURE1);g.bindTexture(g.TEXTURE_2D,part.tex);g.activeTexture(g.TEXTURE2);g.bindTexture(g.TEXTURE_2D,part.normal);
          g.uniform3f(u.tint,m.color.r,m.color.g,m.color.b);g.uniform1i(u.nearDetail,!shadow&&group.level===0&&!!m.normalMap);
          g.uniform1i(u.fabric,o.name==='Outfit_original'?1:o.name==='Top_tee'?2:o.name==='Trousers'?3:o.name==='Shoes'?4:0);g.uniform1i(u.hair,part.hair);
          g.drawElementsInstanced(g.TRIANGLES,n,type,offset,group.count);
        }
        if(shadow){g.disable(g.BLEND);g.depthFunc(g.LEQUAL);}
      }
    }
    g.bindVertexArray(null);g.activeTexture(g.TEXTURE0);if(cull)g.enable(g.CULL_FACE);
  }
  dispose(){
    const g=this.g;g.deleteProgram(this.program);for(const vao of this.vaos)g.deleteVertexArray(vao);for(const group of this.groups)g.deleteBuffer(group.buffer);for(const buffer of this.skinBuffers)g.deleteBuffer(buffer);
    for(const t of new Set(Object.values(this.rigs).map(r=>r.texture)))g.deleteTexture(t);g.deleteBuffer(this.index);
  }
}
