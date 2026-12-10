// Campus X is east, Z is south. All distances are metres, speeds metres/second.
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export const PLACES = {
  // Start on the outer approach, aligned with the open central doorway.
  gate: {x:-477.5, z:-142.335, yaw:Math.PI/2, pitch:.13, label:'西校门外'},
  lake: {x:-102, z:-76, yaw:.42, label:'未名湖'},
  'lake-path': {x:-89.6, z:-70.9, yaw:-1.23, label:'未名湖南步道'},
  'boya-shore': {x:79, z:-71, yaw:5.67, label:'博雅塔湖岸'},
  'east-lawn': {x:382, z:-17, yaw:-1.15, label:'东侧门 · 恬园草坪'},
  field: {x:267, z:693, yaw:0, label:'五四运动场'},
  jingyuan: {x:-163, z:180, yaw:0, label:'静园草坪'},
  library: {x:84, z:112, yaw:-1.57, label:'图书馆广场'},
  yannan: {x:-76, z:455, yaw:.4, label:'燕南园'}
};
const PRESETS=['standard','close','wide','first'];
const PRESET_NAMES={standard:'标准跟随',close:'近景特写',wide:'开阔远景',first:'第一人称'};
const bikeName = '燕园单车', heliName = '云雀直升机';
const direction = yaw => [Math.sin(yaw), -Math.cos(yaw)];
function makeVehicle(type, p, y) {
  return {type, name:type==='bike'?bikeName:heliName, x:p.x,z:p.z,y,yaw:p.yaw,
    speed:0, bank:0,pitch:0, airborne:false,vertical:0,rotor:0,returning:false,phase:0,steer:0};
}
export class Simulation {
  constructor(walker, airspace) {
    this.walker=walker; this.airspace=airspace; this.mode='foot';
    this.health=1;this.stamina=1; this.cameraYaw=0; this.cameraPitch=0; this.notice=''; this.noticeUntil=0;
    this.time=0; this.lookHold=0; this.bikeAim=null;this.boarding=null;this.jump=null;this.descent=null;this.groundSpeed=0;
    this.visualYaw=0;this.turnRate=0;this.jumpBuffer=0;this.landTimer=0;this.landForce=0;this.justLanded=0;
    this.cameraZoom=1;this.cameraPreset='standard';this.smoothDist=0;this.smoothFov=0;this.footWinded=false;this.footSpeed=0;this.lastCamTime=null;
    this.travelTo('gate');
    const p=PLACES['east-lawn'];
    this.heli=makeVehicle('heli',p,walker.surface(p.x,p.z));
    const [x,z]=walker.position;
    const choices=[[1.30,.55],[1.30,0],[1.30,1.88],[1.6,1.2],[-1,-1],[1.2,-1.4]];
    const [dx,dz]=choices.find(([a,b])=>walker.clear([x+a,z+b],.43)&&!walker.crosses([x,z],[x+a,z+b]))||[0,0];
    this.bike=makeVehicle('bike',{x:x+dx,z:z+dz,yaw:PLACES.gate.yaw},walker.surface(x+dx,z+dz));
    this.bike.bank=-.11;
  }
  get vehicle(){return this.mode==='bike'?this.bike:this.mode==='heli'?this.heli:null;}
  get position(){const v=this.vehicle;if(this.descent)return [this.descent.x,this.descent.z];return v?[v.x,v.z]:this.walker.position;}
  get heading(){return this.descent?.yaw??this.vehicle?.yaw??this.walker.yaw;}
  get jumpHeight(){return this.jump?Math.max(0,this.jump.y-this.walker.supportHeight()):0;}
  isFirstPersonView(){return this.cameraPreset==='first'&&!this.descent&&this.mode!=='heli'&&!this.boarding;}
  cycleCamera(){
    const i=(PRESETS.indexOf(this.cameraPreset)+1)%PRESETS.length;
    this.cameraPreset=PRESETS[i];
    if(this.cameraPreset!=='first')this.cameraZoom=1;
    this.say(PRESET_NAMES[this.cameraPreset],1.1);
    return this.cameraPreset;
  }
  zoomCamera(delta){
    if(this.cameraPreset==='first'&&delta>0){this.cameraPreset='close';this.cameraZoom=.78;return;}
    this.cameraZoom=clamp(this.cameraZoom+delta,.62,1.55);
  }
  startJump(){
    if(this.mode!=='foot'||this.boarding)return;
    if(this.jump){this.jumpBuffer=.14;return;}
    this.jumpBuffer=0;
    this.jump={y:this.walker.supportHeight(),vertical:4.9,speed:this.groundSpeed,yaw:this.walker.yaw,launch:true};
  }
  summonBike(){
    if(this.mode!=='foot'||this.boarding||this.jump||this.descent)return false;
    const [x,z]=this.walker.position,w=this.walker;
    for(const r of [2.1,2.9,3.7]){
      for(let i=0;i<8;i++){
        const a=this.walker.yaw+Math.PI/2+i*Math.PI/4,px=x+Math.sin(a)*r,pz=z-Math.cos(a)*r;
        if(w.allowed([px,pz])&&w.clear([px,pz],.43)&&(!w.canStand||w.canStand([px,pz]))&&!w.crosses([x,z],[px,pz])){
          Object.assign(this.bike,{x:px,z:pz,y:w.surface(px,pz),yaw:this.walker.yaw,speed:0,steer:0,bank:-.11,footPush:0,braking:false,coasting:false});
          this.say('燕园单车已停在身旁',1.4);return true;
        }
      }
    }
    this.say('附近空间不足，换处空地试试',1.5);return false;
  }
  nearVehicle(){
    const [x,z]=this.walker.position;
    if(this.mode!=='foot')return;
    return [this.bike,this.heli].filter(Boolean).filter(v=>!v.airborne&&!v.returning&&Math.hypot(v.x-x,v.z-z)<(v.type==='heli'?5:2.8))
      .sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z))[0];
  }
  say(message,seconds=2){this.notice=message;this.noticeUntil=this.time+seconds;}
  travelTo(key){
    const dest=PLACES[key];if(!dest)return false;
    const v=this.vehicle;
    if(this.descent||v?.airborne){this.say('先降落，再切换出发点');return false;}
    const lawn=key==='east-lawn',p=lawn?[dest.x+.45,dest.z-4.45]:[dest.x,dest.z];
    const heading=lawn?Math.atan2(dest.x-1.6*Math.sin(dest.yaw)-p[0],p[1]-dest.z-1.6*Math.cos(dest.yaw)):dest.yaw;
    if(!this.walker.enterNearby(p,heading))return false;
    if(v)v.speed=0;
    this.jump=null;this.jumpBuffer=0;this.landTimer=0;this.justLanded=0;this.groundSpeed=0;this.footSpeed=0;this.footWinded=false;this.lastCamTime=null;this.visualYaw=this.walker.yaw;this.smoothDist=0;
    this.mode='foot';this.boarding=null;this.bikeAim=null;this.cameraYaw=this.walker.yaw;this.cameraPitch=dest.pitch??0;return true;
  }
  interact(){
    if(this.boarding||this.descent)return;
    if(this.jump){
      if(this.jumpHeight>2.5)this.deploy(...this.walker.position,this.jump.y,this.walker.yaw,this.jump.speed,this.jump.vertical);
      return;
    }
    const v=this.vehicle;
    if(v){
      if(v.type==='heli'&&v.airborne){
        const side=[1,-1,0].find(sign=>{
          const x=v.x+Math.cos(v.yaw)*1.75*sign,z=v.z+Math.sin(v.yaw)*1.75*sign;
          return this.insideFlightArea(x,z)&&!this.airspace.blocked?.(x,v.y+1,z);
        })??0;
        this.deploy(v.x+Math.cos(v.yaw)*side*1.75,v.z+Math.sin(v.yaw)*side*1.75,v.y+.86,v.yaw,v.speed,Math.min(0,v.vertical));
        this.descent.exitDrift=side*4;v.returning=true;v.climbing=true;v.returnHeight=Math.min(430,Math.max(85,v.y+10));return;
      }
      if(Math.abs(v.speed)>1.8){this.say('刹停后按 F 下车');return;}
      const reach=v.type==='heli'?3.1:.82;
      const offsets=[1,-1,1.5,-1.5];
      for(const side of offsets){
        const p=[v.x+Math.cos(v.yaw)*reach*side,v.z+Math.sin(v.yaw)*reach*side];
        if(!this.walker.allowed(p)||this.walker.canStand&&!this.walker.canStand(p)||this.walker.crosses([v.x,v.z],p))continue;
        v.speed=0;this.walker.position=[v.x,v.z];this.walker.supportPoint=null;this.walker.yaw=v.yaw;this.walker.resetCamera();
        this.boarding={vehicle:v,elapsed:0,from:[v.x,v.z],to:p,exit:true};
        this.mode='foot';this.cameraYaw=v.yaw;this.cameraPitch=0;this.say(v.type==='heli'?'已离机':'已下车',1);return;
      }
      this.say('这里太窄，请换一侧空地');return;
    }
    const next=this.nearVehicle();if(!next){this.say('走近自行车或直升机后按 F');return;}
    this.boarding={vehicle:next,elapsed:0,from:[...this.walker.position]};
    this.say(next.name,1.1);
  }
  look(dx,dy){
    this.cameraYaw+=dx*.005;this.cameraPitch=clamp(this.cameraPitch-dy*.003,-.75,.50);this.lookHold=1.4;
    if(this.mode==='bike'&&dx)this.bikeAim=this.cameraYaw;
  }
  step(dt,k){
    if(!dt)return;
    this.time+=dt;this.health=Math.min(1,this.health+.008*dt);this.walker.moving=false;
    this.jumpBuffer=Math.max(0,this.jumpBuffer-dt);
    this.landTimer=Math.max(0,this.landTimer-dt);this.justLanded=this.landTimer>0?this.landForce:0;
    if(this.mode!=='bike'&&this.bike){this.bike.bank+=((-.11)-this.bike.bank)*(-Math.expm1(-6*dt));this.bike.braking=false;this.bike.coasting=false;this.bike.idleStand=0;}
    if(this.heli.returning)this.returnHelicopter(dt);
    else if(this.mode!=='heli'&&this.heli.rotor>0){
      const h=this.heli;h.rotor=Math.max(0,h.rotor-dt*.23);h.phase=(h.phase+27*h.rotor*dt)%(2*Math.PI);
    }
    if(this.descent){this.glide(dt,k);this.followHeading(this.heading,dt);return;}
    if(this.boarding){
      const b=this.boarding;b.elapsed+=dt;
      const t=clamp(b.elapsed/.42,0,1),u=t*t*(3-2*t),v=b.vehicle;
      const end=b.to||[v.x,v.z];
      this.walker.position=[b.from[0]+(end[0]-b.from[0])*u,b.from[1]+(end[1]-b.from[1])*u];
      this.walker.yaw=v.yaw;this.visualYaw=v.yaw;this.walker.moving=true;this.walker.travel+=dt;
      if(t===1){this.mode=b.exit?'foot':v.type;this.cameraYaw=v.yaw;this.cameraPitch=0;this.bikeAim=null;this.boarding=null;this.footSpeed=0;}
      return;
    }
    const v=this.vehicle;
    if(!v){
      if(this.stamina>=.22)this.footWinded=false;
      if(this.stamina<=.02)this.footWinded=true;
      const run=!!(k.run&&!this.footWinded&&(k.forward||k.turn));
      if(this.jump){this.stepJump(dt,k,run);return;}
      this.stamina=clamp(this.stamina+dt*(run?-.065:.035),0,1);
      if(this.stamina<=.02)this.footWinded=true;
      if(k.forward||k.turn){
        this.walker.yaw=this.cameraYaw+Math.atan2(k.turn,k.forward);
        const turnDelta=wrap(this.walker.yaw-this.visualYaw),stepTurn=turnDelta*(-Math.expm1(-14*dt));
        this.visualYaw=wrap(this.visualYaw+stepTurn);this.turnRate=stepTurn/Math.max(dt,.001);
        const targetSpeed=run?8.4:2.1;
        if(this.footSpeed<.1)this.footSpeed=2.1;
        this.footSpeed+=(targetSpeed-this.footSpeed)*(-Math.expm1(-(run?11:8)*dt));
        if(Math.abs(targetSpeed-this.footSpeed)<.02)this.footSpeed=targetSpeed;
        const travel=this.walker.travel,mag=Math.min(1,Math.hypot(k.forward,k.turn));
        this.walker.move(1,0,dt*(mag<.88?mag:1)*(this.footSpeed/8.4),true);
        this.groundSpeed=(this.walker.travel-travel)/dt;
      }else{this.footSpeed=0;this.groundSpeed=0;this.turnRate*=Math.exp(-10*dt);this.walker.rideEscalator?.(dt);}
      return;
    }
    this.visualYaw=v.yaw;this.turnRate=0;
    if(v.type==='bike')this.ride(v,dt,k);else this.fly(v,dt,k);
    if(v.type!=='bike'||this.bikeAim===null)this.followHeading(v.yaw,dt);
  }
  followHeading(yaw,dt){
    this.lookHold=Math.max(0,this.lookHold-dt);
    if(!this.lookHold)this.cameraYaw+=wrap(yaw-this.cameraYaw)*(-Math.expm1(-4*dt));
  }
  stepJump(dt,k,run){
    const j=this.jump,w=this.walker;
    if(j.launch){
      if(k.forward||k.turn){j.yaw=this.cameraYaw+Math.atan2(k.turn,k.forward);j.speed=run?8.4:2.1;}
      j.launch=false;
    }
    w.yaw=j.yaw;
    if(j.speed>0){
      const position=w.position,point=w.supportPoint,y=w.supportY,travel=w.travel;
      w.move(1,0,dt*clamp(j.speed/8.4,0,1),true);
      if(w.canStand&&!w.canStand(w.position,Math.max(w.supportHeight(),j.y))){
        w.position=position;w.supportPoint=point;w.supportY=y;w.travel=travel;w.moving=false;
      }
    }
    const next=j.y+j.vertical*dt-.5*12.5*dt*dt;
    if(j.vertical>0&&w.canStand&&!w.canStand(w.position,next)){j.vertical=0;}
    else{j.y=next;j.vertical-=12.5*dt;}
    if(j.vertical<=0&&j.y<=w.supportHeight()){
      this.landForce=clamp(-j.vertical/6,.35,1);this.landTimer=.08;
      this.jump=null;this.groundSpeed=0;this.footSpeed=0;
      if(this.jumpBuffer>0)this.startJump();
    }
  }
  ride(v,dt,k){
    const w=this.walker,front=[v.x+Math.sin(v.yaw)*.8,v.z-Math.cos(v.yaw)*.8];
    const slope=((w.footSurface?.(...front)??w.surface(...front))-v.y)/.8;
    const pedal=k.forward>0||(k.run&&k.forward===0);
    const reverse=k.forward<0&&!pedal;
    const brake=reverse||!!k.brake;
    const stationary=!pedal&&!reverse&&Math.abs(v.speed)<.22;
    v.idleStand=(v.idleStand||0)+((stationary?1:0)-(v.idleStand||0))*(-Math.expm1(-12*dt));
    const planting=reverse&&v.speed<=0&&!(v.reverseWait>0);
    v.braking=brake&&v.speed>.25;
    v.coasting=!pedal&&!brake&&v.speed>1.2;
    v.footPush=(v.footPush||0)+((planting||v.speed<0?1:0)-(v.footPush||0))*(-Math.expm1(-14*dt));
    if(!v.footStroke)v.footStroke={travel:0,returning:false,recovery:0};
    const stroke=v.footStroke;
    if(v.footPush<.02){stroke.travel=0;stroke.returning=false;stroke.recovery=0;}
    if(stroke.returning){
      stroke.recovery=Math.min(1,stroke.recovery+dt/.22);
      if(stroke.recovery===1){stroke.travel=0;stroke.returning=false;stroke.recovery=0;}
    }
    if(this.stamina>=.22)v.winded=false;
    if(this.stamina<=.02)v.winded=true;
    v.sprinting=!!(k.run&&pedal&&v.speed>=0&&!v.winded);
    this.stamina=clamp(this.stamina+dt*(v.sprinting?-.09:.05),0,1);
    if(brake&&!pedal){
      if(v.speed>0){v.speed=Math.max(0,v.speed-(k.brake?14:10.5)*dt);if(reverse)v.reverseWait=v.idleStand>.7?0:.16;}
      else if(reverse){
        if(v.reverseWait>0)v.reverseWait=Math.max(0,v.reverseWait-dt);
        else if(v.footPush>.55){
          if(stroke.returning)v.speed=Math.min(0,v.speed+.40*dt);
          else v.speed+=(-2.20-v.speed)*(-Math.expm1(-11*dt));
        }
      }
    }else{
      v.reverseWait=0;
      if(v.speed<0)v.speed=Math.min(0,v.speed+(pedal?8:5)*dt);
      else{
        const drive=pedal?(v.sprinting?8.6:4.2):0;
        v.speed=clamp(v.speed+(drive-.46-.035*v.speed*v.speed-4*clamp(slope,-.5,.5))*dt,0,15.5);
      }
    }
    if(k.turn)this.bikeAim=null;
    const aim=(pedal||v.speed>.12)&&k.forward>=0&&v.speed>=0&&this.bikeAim!==null?wrap(this.bikeAim-v.yaw):0;
    const turn=k.turn||clamp(aim/.72,-1,1);
    v.steer+=(turn*.55-v.steer)*(-Math.expm1(-7*dt));
    const turnRate=Math.min(v.speed/1.1,3.25);
    v.yaw+=v.steer*(pedal&&v.speed>=0?Math.max(.8,turnRate):turnRate)*dt;
    const [fx,fz]=direction(v.yaw),d=v.speed*dt,n=Math.max(1,Math.ceil(Math.abs(d)/.16));
    for(let i=0;i<n;i++){
      const q=[v.x+fx*d/n,v.z+fz*d/n];
      if(!d)break;
      const next=w.clear(q,.43)?this.bikeStep(w,q,v.y):null;
      if(next===null){if(v.speed>5)this.health=Math.max(.2,this.health-v.speed*.015);v.speed=0;break;}
      v.x=q[0];v.z=q[1];v.y=next;v.phase+=d/n/.34;
      if(d<0&&!stroke.returning){stroke.travel-=d/n;if(stroke.travel>=.58)stroke.returning=true;}
    }
    if(pedal&&v.speed>0)v.crank=((v.crank||0)+Math.min(v.sprinting?14:9,v.speed*1.32)*dt)%(Math.PI*2);
    const stand=Math.max(v.footPush||0,v.idleStand||0);
    v.bank+=(v.steer*clamp(v.speed/13,0,.42)+.075*stand-v.bank)*(-Math.expm1(-6*dt));
  }
  bikeStep(w,q,feet){
    const {position,supportPoint,supportY}=w;
    if(!w.tryStep(q))return null;
    const next=w.supportHeight();
    // The west gate approach and bridge joints use the campus walk surfaces,
    // including their reachable layer below overlapping geometry.
    if(Number.isFinite(next)&&Math.abs(next-feet)<=.28&&(!w.canStand||w.canStand(q,next)))return next;
    Object.assign(w,{position,supportPoint,supportY});
    return null;
  }
  fly(v,dt,k){
    const powered=k.lift>0||v.airborne;
    v.rotor+=((powered?1:.62)-v.rotor)*(-Math.expm1(-2.6*dt));
    const lift=v.rotor>.62?k.lift:0;
    const flying=v.airborne||lift>0;
    const cruise=k.run?46:37;
    const speed=flying?k.forward*(k.forward>0?cruise:10):0;
    v.speed+=(speed-v.speed)*(-Math.expm1(-(k.forward?.62:1.9)*dt));
    const strafeTarget=flying?(k.strafe||0)*14:0;
    v.strafe=(v.strafe||0)+(strafeTarget-(v.strafe||0))*(-Math.expm1(-3.2*dt));
    if(Math.abs(v.strafe)<.02&&!k.strafe)v.strafe=0;
    v.vertical+=((lift>0?12*lift:7*lift)-v.vertical)*(-Math.expm1(-(lift?2.2:4)*dt));
    if(Math.abs(v.speed)<.025&&!k.forward)v.speed=0;
    if(Math.abs(v.vertical)<.02&&!lift)v.vertical=0;
    v.pitch+=((-v.speed*.0065)-v.pitch)*(-Math.expm1(-3*dt));
    const targetBank=flying?k.turn*clamp(v.speed/45,-.22,.48)+(v.strafe||0)*.016:0;
    v.bank+=(targetBank-v.bank)*(-Math.expm1(-3*dt));
    if(flying)v.yaw+=k.turn*(1.10-.38*Math.abs(v.speed)/46)*dt;
    const [fx,fz]=direction(v.yaw),x=v.x+(fx*v.speed+Math.cos(v.yaw)*(v.strafe||0))*dt,z=v.z+(fz*v.speed+Math.sin(v.yaw)*(v.strafe||0))*dt;
    const floor=this.walker.surface(x,z),y=clamp(v.y+v.vertical*dt,floor,430);
    if(!this.insideFlightArea(x,z)||this.airspace.hits(x,y,z,v.yaw)||
       (y-floor<.06&&!this.walker.allowed([x,z]))){this.resetHelicopter(true);return;}
    v.x=x;v.z=z;v.y=y;v.airborne=y-floor>.035;
    if(!v.airborne&&v.vertical<=0){v.vertical=0;v.speed=0;}
    if(y===430&&v.vertical>0)v.vertical=0;
    v.phase=(v.phase+v.rotor*27*dt)%(Math.PI*2);
  }
  insideFlightArea(x,z){
    const [west,north,east,south]=this.airspace.bounds;
    return x>=west+5&&x<=east-5&&z>=north+5&&z<=south-5;
  }
  resetHelicopter(collision=false){
    const p=PLACES['east-lawn'];
    Object.assign(this.heli,makeVehicle('heli',p,this.walker.surface(p.x,p.z)));
    if(collision&&this.mode==='heli'){
      this.health=Math.max(.2,this.health-.28);this.recoveries=(this.recoveries||0)+1;
      this.cameraYaw=p.yaw;this.cameraPitch=0;this.say('直升机已返回东侧门草坪',3);
    }
  }
  returnHelicopter(dt){
    const v=this.heli,p=PLACES['east-lawn'],gap=Math.hypot(p.x-v.x,p.z-v.z);
    v.phase=(v.phase+27*dt)%(Math.PI*2);
    v.speed*=Math.exp(-2*dt);v.bank*=Math.exp(-2*dt);v.pitch*=Math.exp(-2*dt);
    if(v.climbing){
      v.y=Math.min(v.returnHeight,v.y+7*dt);
      if(v.y>=v.returnHeight)v.climbing=false;
    }else if(gap<.4){
      v.y=Math.max(this.walker.surface(p.x,p.z),v.y-6*dt);
      if(v.y<=this.walker.surface(p.x,p.z))this.resetHelicopter();
    }else{
      const yaw=Math.atan2(p.x-v.x,v.z-p.z),d=Math.min(gap,24*dt);
      v.yaw+=wrap(yaw-v.yaw)*(-Math.expm1(-2*dt));
      v.x+=d*(p.x-v.x)/gap;v.z+=d*(p.z-v.z)/gap;
      if(this.airspace.hits(v.x,v.y,v.z,v.yaw))this.resetHelicopter();
    }
  }
  deploy(x,z,y,yaw,speed,vertical){
    this.descent={x,z,y,yaw,speed:Math.max(0,speed),vertical,opening:0,bank:0,elapsed:0};
    this.jump=null;this.mode='parachute';this.groundSpeed=0;
    this.cameraYaw=yaw;this.cameraPitch=0;this.say('已离机 · 降落伞展开',1.3);
  }
  landable(x,z){
    const w=this.walker;
    return this.insideFlightArea(x,z)&&w.allowed([x,z])&&(!w.canStand||w.canStand([x,z]))&&!this.airspace.blocked?.(x,w.surface(x,z)+1,z);
  }
  landingPoint(x,z){
    if(this.landable(x,z))return [x,z];
    // If over water or a roof, aim for the closest walkable bank or courtyard.
    for(let radius=3;radius<=180;radius+=5){
      const samples=Math.min(72,Math.ceil(radius*1.2));
      for(let i=0;i<samples;i++){
        const a=i/samples*Math.PI*2,px=x+Math.sin(a)*radius,pz=z+Math.cos(a)*radius;
        if(this.landable(px,pz))return [px,pz];
      }
    }
    const p=PLACES['east-lawn'];return [p.x,p.z];
  }
  glide(dt,k){
    const j=this.descent,w=this.walker;
    j.elapsed+=dt;j.opening=clamp((j.elapsed-.13)/.72,0,1);
    const flare=k.forward<0;
    j.flare=(j.flare||0)+(Number(flare)-(j.flare||0))*(-Math.expm1(-5*dt));
    j.speed+=((flare?1.15:k.forward?10:5.4)-j.speed)*(-Math.expm1(-1.9*dt));
    j.vertical+=((-10+ j.opening*(flare?8.05:6.7))-j.vertical)*(-Math.expm1(-3*dt));
    j.bank+=(k.turn*.25-j.bank)*(-Math.expm1(-4*dt));
    j.yaw+=k.turn*(flare?.9:1.28)*dt;
    let [fx,fz]=direction(j.yaw),x=j.x+fx*j.speed*dt,z=j.z+fz*j.speed*dt;
    if(j.exitDrift){
      x+=Math.cos(j.yaw)*j.exitDrift*dt;z+=Math.sin(j.yaw)*j.exitDrift*dt;
      j.exitDrift*=Math.exp(-2.5*dt);
    }
    if(!this.insideFlightArea(x,z)||this.airspace.blocked?.(x,j.y+.8,z)){x=j.x;z=j.z;}
    const floor=Math.max(w.surface(x,z),this.airspace.roof?.(x,z)??-Infinity);
    if(j.y-floor<6&&!j.approach&&!this.landable(x,z))j.approach=this.landingPoint(x,z);
    if(j.approach){
      const dx=j.approach[0]-j.x,dz=j.approach[1]-j.z,dist=Math.hypot(dx,dz),t=Math.min(1,7*dt/Math.max(.01,dist));
      x=j.x+dx*t;z=j.z+dz*t;j.yaw+=wrap(Math.atan2(dx,-dz)-j.yaw)*(-Math.expm1(-3*dt));
      if(dist<.2)j.approach=null;
    }
    j.x=x;j.z=z;
    const ground=w.surface(x,z);
    const clearance=j.approach?Math.max(ground,this.airspace.roof?.(x,z)??-Infinity)+1.6:ground;
    j.y=Math.max(clearance,j.y+j.vertical*dt);
    if(j.y<=ground+.025&&this.landable(x,z)){
      w.position=[x,z];w.yaw=j.yaw;this.visualYaw=j.yaw;w.pitch=0;w.supportPoint=w.position;w.supportY=ground;w.component=null;w.resetCamera();
      this.landForce=.95;this.landTimer=.1;
      this.mode='foot';this.descent=null;this.cameraYaw=w.yaw;this.say('已着陆',1.2);
    }
  }
  camera(){
    const v=this.vehicle||this.descent,w=this.walker;
    if(!v||v.type==='bike'){
      if(this.isFirstPersonView()){
        const eyeY=(v?v.y+1.45:w.supportHeight()+1.62+this.jumpHeight),pos=v?[v.x,v.z]:w.position;
        const [fx,fz]=direction(this.cameraYaw),cp=Math.cos(this.cameraPitch),sp=Math.sin(this.cameraPitch);
        return {eye:[pos[0]+fx*.12,eyeY,pos[1]+fz*.12],target:[pos[0]+fx*18*cp,eyeY+sp*18,pos[1]+fz*18*cp],depthNear:.15,up:[0,1,0],fov:v?.sprinting?.94:.88,offsetX:0,offsetY:0};
      }
      const yaw=w.yaw,pitch=w.pitch;
      const distanceToHeli=this.heli.airborne?20:Math.hypot(w.position[0]-this.heli.x,w.position[1]-this.heli.z);
      const scale=({close:.72,standard:1,wide:1.32}[this.cameraPreset]||1)*this.cameraZoom;
      const baseDist=(v?5.5:3.9+2*clamp((14-distanceToHeli)/8,0,1))*scale;
      const camDt=this.lastCamTime===null?0:clamp(this.time-this.lastCamTime,0,.1);this.lastCamTime=this.time;
      const distAlpha=camDt>0?-Math.expm1(-11*camDt):1,fovAlpha=camDt>0?-Math.expm1(-7.5*camDt):1;
      this.smoothDist=this.smoothDist?(Math.abs(baseDist-this.smoothDist)<.002?baseDist:this.smoothDist+(baseDist-this.smoothDist)*distAlpha):baseDist;
      w.yaw=this.cameraYaw;w.pitch=this.cameraPitch;w.thirdDistance=this.smoothDist;
      const c=w.thirdCamera();w.yaw=yaw;w.pitch=pitch;c.target[1]+=.42*this.jumpHeight;
      const goalFov=v?(v.sprinting?.93:.85):(.85+.05*clamp((this.groundSpeed-2.1)/6.3,0,1));
      this.smoothFov=this.smoothFov?(Math.abs(goalFov-this.smoothFov)<.001?goalFov:this.smoothFov+(goalFov-this.smoothFov)*fovAlpha):goalFov;
      c.fov=this.smoothFov;return c;
    }
    const chute=!!this.descent,[fx,fz]=direction(this.cameraYaw+(chute?0:.52)),scale=({close:.78,standard:1,wide:1.28}[this.cameraPreset]||1)*this.cameraZoom;
    const range=(chute?9.8:15.8+Math.abs(v.speed)*.09)*scale,angle=(chute?.22:.19)-this.cameraPitch;
    const dx=-fx*range*Math.cos(angle),dy=1.2+range*Math.sin(angle),dz=-fz*range*Math.cos(angle);
    let reach=1;
    for(let d=2;d<range;d+=1.1){
      const t=d/range,x=v.x+dx*t,y=v.y+1.2+dy*t,z=v.z+dz*t;
      if(this.airspace.blocked?.(x,y,z)||y<w.ground(x,z)+.3){reach=Math.max(.09,(d-1.1)/range);break;}
    }
    const eye=[v.x+dx*reach,v.y+1.2+dy*reach,v.z+dz*reach];
    const target=[v.x+fx*3,v.y+(chute?1.9:1.25)+(v.pitch||0)*1.9,v.z+fz*3];
    let depthNear=.15;
    if(reach===1){
      const surface=(x,z)=>Math.max(w.ground(x,z),this.airspace.roof?.(x,z)??-Infinity);
      const clearance=Math.min(v.y-surface(v.x,v.z),eye[1]-surface(eye[0],eye[2]));
      const vx=target[0]-eye[0],vy=target[1]-eye[1],vz=target[2]-eye[2];
      const aimLength=Math.hypot(vx,vy,vz);
      const eyeDepth=obj=>((obj.x-eye[0])*vx+(obj.y-eye[1])*vy+(obj.z-eye[2])*vz)/aimLength;
      // Model-space spheres cover the EC135 tail and turning rotors (9.5 m)
      // and the entire banked parafoil with its pilot (5 m) in every pose.
      let foreground=eyeDepth(v)-(chute?5:9.5);
      if(chute&&Math.hypot(this.heli.x-eye[0],this.heli.y-eye[1],this.heli.z-eye[2])<32){
        // The departing aircraft can pass between the opening canopy and the chase camera.
        foreground=Math.min(foreground,eyeDepth(this.heli)-9.5);
      }
      depthNear=Math.max(.15,Math.min(foreground,(clearance-12)*.12));
    }
    return {eye,target,depthNear,up:[Math.cos(v.yaw)*v.bank*.17,1,Math.sin(v.yaw)*v.bank*.17],
      fov:.85+.15*v.speed/68,offsetX:0,offsetY:0};
  }
}
export function makeAirspace(Y,w){
  const cells=new Map(),size=42;
  for(const f of Y.CAMPUS.features){
    const p=f.properties;if(p.kind!=='building'||p.supersededBy43||!p.bounds)continue;
    const [x0,z0,x1,z1]=p.bounds,polys=Y.Footprints.polygons(f.geometry);
    if(!polys.length)continue;
    const item={polys,top:w.ground(...p.centre)+(p.height||6),bounds:p.bounds};
    for(let i=Math.floor(x0/size);i<=Math.floor(x1/size);i++)
      for(let j=Math.floor(z0/size);j<=Math.floor(z1/size);j++){
        const key=i+','+j;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(item);
      }
  }
  function roof(x,z,above=-Infinity){
    let top=-Infinity;
    for(const b of cells.get(Math.floor(x/size)+','+Math.floor(z/size))||[]){
      if(above>b.top+.3||x<b.bounds[0]||x>b.bounds[2]||z<b.bounds[1]||z>b.bounds[3])continue;
      if(b.polys.some(poly=>Y.Footprints.insideRing([x,z],poly[0])&&!poly.slice(1).some(r=>Y.Footprints.insideRing([x,z],r))))top=Math.max(top,b.top);
    }
    return top;
  }
  const blocked=(x,y,z)=>roof(x,z,y)>-Infinity;
  return {bounds:Y.CAMPUS.displayScope45.bounds,roof,blocked,hits(x,y,z,yaw){
    const c=Math.cos(yaw),s=Math.sin(yaw);
    if(blocked(x,y+1.2,z)||blocked(x-8.4*s,y+2.65,z+8.4*c))return true;
    for(let i=0;i<8;i++){
      const a=yaw+i*Math.PI/4;
      if(blocked(x-1.71*s+5.1*Math.sin(a),y+3.15,z+1.71*c-5.1*Math.cos(a)))return true;
    }
    return false;
  }};
}
