// Each caster contributes one coverage value, even where its mesh overlaps
// after projection. The receiver follows the walking surface near the player.
import {Matrix4} from './vendor/actors.js';
const size=384, cells=4, width=cells+1;
const vertex=`#version 300 es
uniform mat4 vp;uniform vec2 center;uniform float radius,elevations[${width*width}];
out vec2 uv;
void main(){
 const ivec2 corners[6]=ivec2[6](ivec2(0,0),ivec2(1,0),ivec2(0,1),ivec2(0,1),ivec2(1,0),ivec2(1,1));
 int cell=gl_VertexID/6;
 ivec2 point=ivec2(cell%${cells},cell/${cells})+corners[gl_VertexID%6];
 uv=vec2(point)/${cells}.;
 vec2 xz=center+(uv*2.-1.)*radius;
 gl_Position=vp*vec4(xz.x,elevations[point.y*${width}+point.x],xz.y,1.);
}`;
const fragment=`#version 300 es
precision highp float;uniform sampler2D mask;uniform float spread,strength;in vec2 uv;out vec4 color;
void main(){
 float a=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
   a+=texture(mask,uv+vec2(x,y)*spread).a*float((2-abs(x))*(2-abs(y)));
 }
 color=vec4(.014,.018,.017,a*strength/16.);
}`;
export class ActorShadow{
  constructor(g){
    this.g=g;this.mat=new Matrix4();this.program=g.createProgram();
    for(const [type,src] of [[g.VERTEX_SHADER,vertex],[g.FRAGMENT_SHADER,fragment]]){
      const sh=g.createShader(type);g.shaderSource(sh,src);g.compileShader(sh);
      if(!g.getShaderParameter(sh,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(sh));
      g.attachShader(this.program,sh);g.deleteShader(sh);
    }
    g.linkProgram(this.program);if(!g.getProgramParameter(this.program,g.LINK_STATUS))throw Error(g.getProgramInfoLog(this.program));
    this.u=Object.fromEntries(['vp','center','elevations[0]','radius','mask','spread','strength'].map(n=>[n,g.getUniformLocation(this.program,n)]));
    this.receivers=[];
    // Rider and bicycle share one mask. A parked bicycle needs its own mask
    // when both its shadow and the walking player are visible.
    this.ground=[this.createMask(384)];
    this.aircraft=this.createMask(256);
  }
  createMask(maskSize=size){
    const g=this.g,texture=g.createTexture(),target=g.createFramebuffer();
    g.bindTexture(g.TEXTURE_2D,texture);g.texStorage2D(g.TEXTURE_2D,1,g.RGBA8,maskSize,maskSize);
    for(const [key,value] of [[g.TEXTURE_MIN_FILTER,g.LINEAR],[g.TEXTURE_MAG_FILTER,g.LINEAR],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,key,value);
    g.bindFramebuffer(g.DRAW_FRAMEBUFFER,target);g.framebufferTexture2D(g.DRAW_FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,texture,0);g.bindFramebuffer(g.DRAW_FRAMEBUFFER,null);
    return {texture,target,size:maskSize,elevations:new Float32Array(width*width)};
  }
  capture(actors,mask,radius){
    const g=this.g;
    this.mat.set(1/radius,0,0,0, 0,0,1/radius,0, 0,0,0,0, 0,0,0,1);
    g.bindFramebuffer(g.DRAW_FRAMEBUFFER,mask.target);g.viewport(0,0,mask.size,mask.size);
    g.disable(g.DEPTH_TEST);g.disable(g.BLEND);g.clearBufferfv(g.COLOR,0,[0,0,0,0]);
    g.uniformMatrix4fv(actors.u.vp,false,this.mat.elements);g.uniform1f(actors.u.floorY,0);
  }
  prepareGround(actors,casters,w,index){
    const mask=this.ground[index]??=this.createMask(384);
    const v=casters[0],sun=actors.engine.sun,dy=Math.max(.25,sun[1]);
    const floor=v.floorY??v.y,alt=Math.max(0,v.y-floor);
    const x=v.x-(alt+.85)*sun[0]/dy,z=v.z-(alt+.85)*sun[2]/dy;
    const radius=1.25+.9*Math.hypot(sun[0],sun[2])/dy;
    const bikeOnly=casters.length===1&&v.bike;
    const qSx=Math.round(sun[0]*500),qSy=Math.round(sun[1]*500),qSz=Math.round(sun[2]*500);
    const qYaw=Math.round(v.yaw*48),qPitch=Math.round(v.pitch*48),qBank=Math.round(v.bank*48),qAlt=Math.round(alt*20);
    const player=actors.player;
    let gaitKey=0;
    if(!bikeOnly&&player){
      const moving=(player.weight||0)>.03;
      const running=(player.runWeight||0)>.5;
      const clip=running&&player.run?player.run:player.walk;
      const dur=clip?.getClip?.().duration||1;
      const phase=moving?Math.round((((clip.time/dur)%1+1)%1)*16)&15:0;
      const qWeight=moving?Math.round(player.weight*4):0;
      const qRun=moving?Math.round(player.runWeight*4):0;
      const qLand=(player.landImpact||0)>.03?Math.round(player.landImpact*8):0;
      gaitKey=phase|(qWeight<<4)|(qRun<<7)|(qLand<<10);
    }
    const steerKey=Math.round((v.m?.steer||0)*24);
    const crankKey=Math.round((v.m?.crank||0)*4);
    const footPushKey=Math.round((v.m?.footPush||0)*4);
    const sameSun=mask.bSx===qSx&&mask.bSy===qSy&&mask.bSz===qSz;
    const bSame=bikeOnly&&mask.bYaw===qYaw&&mask.bBank===qBank&&mask.bSteer===steerKey&&mask.bModel===v.m&&sameSun;
    const pSame=!bikeOnly&&casters.length===1&&mask.pYaw===qYaw&&mask.pPitch===qPitch&&mask.pBank===qBank&&mask.pAlt===qAlt&&mask.pModel===v.m&&mask.pGait===gaitKey&&sameSun;
    const cSame=casters.length===2&&mask.cYaw===qYaw&&mask.cBank===qBank&&mask.cAlt===qAlt&&mask.cGait===gaitKey&&mask.cSteer===steerKey&&mask.cCrank===crankKey&&mask.cFootPush===footPushKey&&mask.cModel===v.m&&sameSun;
    if(!bSame&&!pSame&&!cSame){
      mask.bSx=qSx;mask.bSy=qSy;mask.bSz=qSz;
      if(bikeOnly){mask.bYaw=qYaw;mask.bBank=qBank;mask.bSteer=steerKey;mask.bModel=v.m;mask.pModel=null;mask.cModel=null;mask.cGait=-1;}
      else if(casters.length===1&&!v.bike){mask.bModel=null;mask.cModel=null;mask.cGait=-1;mask.pYaw=qYaw;mask.pPitch=qPitch;mask.pBank=qBank;mask.pAlt=qAlt;mask.pModel=v.m;mask.pGait=gaitKey;}
      else{mask.bModel=null;mask.pModel=null;mask.cYaw=qYaw;mask.cBank=qBank;mask.cAlt=qAlt;mask.cGait=gaitKey;mask.cSteer=steerKey;mask.cCrank=crankKey;mask.cFootPush=footPushKey;mask.cModel=v.m;}
      this.capture(actors,mask,radius);
      for(const caster of casters){
        actors.place(caster.x-x,caster.y-floor,caster.z-z,caster.yaw,caster.pitch,caster.bank);
        actors.paint(caster.bike&&actors.models?.bike2||caster.m,true,false,true);
      }
    }
    this.receiver(mask,x,z,radius,(px,pz)=>w.footSurface(px,pz)+.014,1.35+alt*.85,actors.engine.lighting.direct);
  }
  prepareAircraft(actors,v,model,w){
    const e=actors.engine,alt=Math.max(0,v.y-w.surface(v.x,v.z));
    if(alt>75)return;
    const sun=e.sun,dx=sun[0]/Math.max(.25,sun[1]),dz=sun[2]/Math.max(.25,sun[1]),radius=9.5;
    const x=v.x-alt*dx,z=v.z-alt*dz;
    const shadowModel=actors.models.heli2||model;
    const qYaw=Math.round(v.yaw*100),qBank=Math.round(v.bank*100),qPitch=Math.round(v.pitch*100),qDx=Math.round(dx*500),qDz=Math.round(dz*500);
    const phaseKey=v.rotor>.65?(Math.round(v.phase*1.5)%4):Math.round(v.phase*8);
    if(this.aYaw!==qYaw||this.aPhase!==phaseKey||this.aBank!==qBank||this.aPitch!==qPitch||this.aDx!==qDx||this.aDz!==qDz||shadowModel!==this.model){
      this.aYaw=qYaw;this.aPhase=phaseKey;this.aBank=qBank;this.aPitch=qPitch;this.aDx=qDx;this.aDz=qDz;this.model=shadowModel;
      // Project in aircraft-local space, so coordinates retain precision when far from origin.
      actors.poseVehicle(shadowModel,v);
      this.capture(actors,this.aircraft,radius);
      actors.place(0,0,0,v.yaw,v.pitch,v.bank);actors.paint(shadowModel,true,false,true);
    }
    this.receiver(this.aircraft,x,z,radius,(px,pz)=>w.surface(px,pz)+.055,Math.min(3.4,1.15+alt*.09),Math.max(0,1-alt/75)*1.45*e.lighting.direct);
  }
  receiver(mask,x,z,radius,sample,spread,strength){
    if(!Number.isFinite(mask.eX)||!Number.isFinite(mask.eZ)||!Number.isFinite(mask.eR)||
       Math.hypot(mask.eX-x,mask.eZ-z)>=.05||Math.abs(mask.eR-radius)>=.02){
      mask.eX=x;mask.eZ=z;mask.eR=radius;
      const step=2*radius/cells;
      for(let row=0;row<width;row++)for(let col=0;col<width;col++){
        mask.elevations[row*width+col]=sample(x-radius+step*col,z-radius+step*row);
      }
    }
    this.receivers.push({mask,x,z,radius,spread,strength});
  }
  draw(actors,vp){
    const g=this.g,u=this.u;g.useProgram(this.program);g.bindVertexArray(null);g.uniformMatrix4fv(u.vp,false,vp);
    g.depthMask(false);
    for(const {mask,x,z,radius,spread,strength} of this.receivers){
      g.uniform2f(u.center,x,z);g.uniform1fv(u['elevations[0]'],mask.elevations);
      g.uniform1f(u.radius,radius);g.uniform1f(u.spread,spread/mask.size);g.uniform1f(u.strength,strength);
      g.activeTexture(g.TEXTURE1);g.bindTexture(g.TEXTURE_2D,mask.texture);g.uniform1i(u.mask,1);
      g.drawArrays(g.TRIANGLES,0,6*cells*cells);
    }
    g.depthMask(true);
    g.useProgram(actors.program);g.uniformMatrix4fv(actors.u.vp,false,vp);
  }
  dispose(){
    const g=this.g;
    for(const {target,texture} of [...this.ground,this.aircraft]){g.deleteFramebuffer(target);g.deleteTexture(texture);}
    g.deleteProgram(this.program);
  }
}
