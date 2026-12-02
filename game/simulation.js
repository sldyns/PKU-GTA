// Campus X is east, Z is south. All distances are metres, speeds metres/second.
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export const PLACES = {
  gate: {x:-478, z:-150.5, yaw:1.87, label:'西校门'},
  lake: {x:-102, z:-76, yaw:.42, label:'未名湖'},
  field: {x:267, z:693, yaw:0, label:'五四运动场'}
};
const bikeName = '燕园单车', planeName = '燕园 · 云雀';
const direction = yaw => [Math.sin(yaw), -Math.cos(yaw)];
function makeVehicle(type, p, y) {
  return {type, name:type==='bike'?bikeName:planeName, x:p.x,z:p.z,y,yaw:p.yaw,
    speed:0, bank:0,pitch:0, airborne:false,phase:0,steer:0};
}
export class Simulation {
  constructor(walker, airspace) {
    this.walker=walker; this.airspace=airspace; this.mode='foot';
    this.health=1;this.stamina=1; this.cameraYaw=0; this.cameraPitch=0; this.notice=''; this.noticeUntil=0;
    this.time=0; this.lookHold=0; this.boarding=null;
    this.travelTo('gate');
    const p=PLACES.field;
    this.plane=makeVehicle('plane',p,walker.surface(p.x,p.z));
    const [x,z]=walker.position;
    const choices=[[1.30,1.88],[1.6,1.2],[-1,-1],[1.2,-1.4]];
    const [dx,dz]=choices.find(([a,b])=>walker.allowed([x+a,z+b])&&!walker.crosses([x,z],[x+a,z+b]))||[0,0];
    this.bike=makeVehicle('bike',{x:x+dx,z:z+dz,yaw:1.70},walker.surface(x+dx,z+dz));
  }
  get vehicle(){return this.mode==='foot'?null:this[this.mode];}
  get position(){const v=this.vehicle;return v?[v.x,v.z]:this.walker.position;}
  get heading(){return this.vehicle?.yaw??this.walker.yaw;}
  nearVehicle(){
    const [x,z]=this.walker.position;
    return [this.bike,this.plane].filter(Boolean).filter(v=>!v.airborne&&Math.hypot(v.x-x,v.z-z)<(v.type==='plane'?5:2.8))
      .sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z))[0];
  }
  say(message,seconds=2){this.notice=message;this.noticeUntil=this.time+seconds;}
  travelTo(key){
    const dest=PLACES[key];if(!dest)return false;
    const v=this.vehicle;
    if(v?.airborne){this.say('先降落，再切换出发点');return false;}
    const p=key==='field'?[dest.x+3,dest.z]:[dest.x,dest.z];
    if(!this.walker.enterNearby(p,dest.yaw))return false;
    if(v)v.speed=0;
    this.mode='foot';this.boarding=null;this.cameraYaw=this.walker.yaw;this.cameraPitch=0;return true;
  }
  interact(){
    if(this.boarding)return;
    const v=this.vehicle;
    if(v){
      if(v.airborne||Math.abs(v.speed)>1.8){this.say(v.airborne?'降落并停稳后可离机':'刹停后按 F 下车');return;}
      const reach=v.type==='plane'?3.1:.82;
      const offsets=[1,-1,1.5,-1.5];
      for(const side of offsets){
        const p=[v.x+Math.cos(v.yaw)*reach*side,v.z+Math.sin(v.yaw)*reach*side];
        if(!this.walker.allowed(p)||this.walker.canStand&&!this.walker.canStand(p)||this.walker.crosses([v.x,v.z],p))continue;
        v.speed=0;this.walker.position=[v.x,v.z];this.walker.supportPoint=null;this.walker.yaw=v.yaw;this.walker.resetCamera();
        this.boarding={vehicle:v,elapsed:0,from:[v.x,v.z],to:p,exit:true};
        this.mode='foot';this.cameraYaw=v.yaw;this.cameraPitch=0;this.say(v.type==='plane'?'已离机':'已下车',1);return;
      }
      this.say('这里太窄，请换一侧空地');return;
    }
    const next=this.nearVehicle();if(!next){this.say('走近自行车或飞机后按 F');return;}
    this.boarding={vehicle:next,elapsed:0,from:[...this.walker.position]};
    this.say(next.name,1.1);
  }
  look(dx,dy){this.cameraYaw+=dx*.005;this.cameraPitch=clamp(this.cameraPitch-dy*.003,-.75,.50);this.lookHold=1.4;}
  step(dt,k){
    if(!dt)return;
    this.time+=dt;this.health=Math.min(1,this.health+.008*dt);this.walker.moving=false;
    if(this.boarding){
      const b=this.boarding;b.elapsed+=dt;
      const t=clamp(b.elapsed/.42,0,1),u=t*t*(3-2*t),v=b.vehicle;
      const end=b.to||[v.x,v.z];
      this.walker.position=[b.from[0]+(end[0]-b.from[0])*u,b.from[1]+(end[1]-b.from[1])*u];
      this.walker.yaw=v.yaw;this.walker.moving=true;this.walker.travel+=dt;
      if(t===1){this.mode=b.exit?'foot':v.type;this.cameraYaw=v.yaw;this.cameraPitch=0;this.boarding=null;}
      return;
    }
    const v=this.vehicle;
    if(!v){
      const run=k.run&&this.stamina>.02&&(k.forward||k.turn);
      this.stamina=clamp(this.stamina+dt*(run?-.065:.035),0,1);
      if(k.forward||k.turn){
        this.walker.yaw=this.cameraYaw+Math.atan2(k.turn,k.forward);
        this.walker.move(1,0,dt,run);
      }else this.walker.rideEscalator?.(dt);
      return;
    }
    if(v.type==='bike')this.ride(v,dt,k);else this.fly(v,dt,k);
    this.lookHold=Math.max(0,this.lookHold-dt);
    if(!this.lookHold)this.cameraYaw+=wrap(v.yaw-this.cameraYaw)*(-Math.expm1(-4*dt));
  }
  ride(v,dt,k){
    const w=this.walker,slope=(w.surface(v.x+Math.sin(v.yaw)*.8,v.z-Math.cos(v.yaw)*.8)-v.y)/.8;
    const accel=k.forward>0?4.2:k.forward<0?-9:0;
    v.speed=clamp(v.speed+(accel-.46-.035*v.speed*v.speed-4*clamp(slope,-.5,.5))*dt,0,11.5);
    v.steer+=(k.turn*.55-v.steer)*(-Math.expm1(-7*dt));
    v.yaw+=v.steer*Math.min(v.speed/1.1,3.25)*dt;
    const [fx,fz]=direction(v.yaw),d=v.speed*dt,n=Math.max(1,Math.ceil(d/.16));
    for(let i=0;i<n;i++){
      const q=[v.x+fx*d/n,v.z+fz*d/n];
      if(!d)break;
      if(!w.clear(q,.43)||Math.abs(w.surface(...q)-v.y)>.21||!w.tryStep(q)){if(v.speed>5)this.health=Math.max(.2,this.health-v.speed*.015);v.speed=0;break;}
      v.x=q[0];v.z=q[1];v.y=w.supportHeight();v.phase+=d/n/.34;
    }
    if(k.forward>0)v.crank=((v.crank||0)+v.speed*dt*1.32)%(Math.PI*2);
    v.bank+=(v.steer*Math.min(v.speed/13,.42)-v.bank)*(-Math.expm1(-5*dt));
  }
  fly(v,dt,k){
    const w=this.walker;
    const accel=k.forward>0?8:k.forward<0?-12:v.airborne?-1.4:-2.5;
    v.speed=clamp(v.speed+accel*dt,0,68);
    v.bank+=(k.turn*(v.airborne?.62:0)-v.bank)*(-Math.expm1(-2.8*dt));
    v.yaw+=(v.airborne?v.bank*.81:k.turn*Math.min(v.speed*.08,.8))*dt;
    const targetPitch=v.airborne?clamp(k.lift*.44-(v.speed<17?.26:0),-.48,.45):k.lift>0&&v.speed>13?.32:0;
    v.pitch+=(targetPitch-v.pitch)*(-Math.expm1(-3.7*dt));
    const [fx,fz]=direction(v.yaw),d=v.speed*dt,x=v.x+fx*d,z=v.z+fz*d;
    const floor=w.surface(x,z),y=Math.min(430,Math.max(floor,v.y+Math.sin(v.pitch)*d));
    if(this.airspace.hits(x,y,z,v.yaw)||x<this.airspace.bounds[0]+4||x>this.airspace.bounds[2]-4||z<this.airspace.bounds[1]+4||z>this.airspace.bounds[3]-4||
       (y-floor<.25&&!w.allowed([x,z]))){
      this.recoverPlane();return;
    }
    v.x=x;v.z=z;v.y=y;v.airborne=y-floor>.16;
    if(!v.airborne&&v.pitch<0)v.pitch=0;
    v.phase=(v.phase+(5+v.speed)*dt*3)%(2*Math.PI);
  }
  recoverPlane(){
    const p=PLACES.field;
    this.health=Math.max(.2,this.health-.28);this.recoveries=(this.recoveries||0)+1;
    Object.assign(this.plane,makeVehicle('plane',p,this.walker.surface(p.x,p.z)));
    this.cameraYaw=p.yaw;this.cameraPitch=0;this.say('飞机已返回五四起降点',3);
  }
  camera(){
    const v=this.vehicle,w=this.walker;
    if(!v||v.type==='bike'){
      const yaw=w.yaw,pitch=w.pitch;
      w.yaw=this.cameraYaw;w.pitch=this.cameraPitch;w.thirdDistance=v?5.5:3.9;
      const c=w.thirdCamera();w.yaw=yaw;w.pitch=pitch;return c;
    }
    const [fx,fz]=direction(this.cameraYaw),range=14+v.speed*.075,angle=.18-this.cameraPitch;
    const dx=-fx*range*Math.cos(angle),dy=1.2+range*Math.sin(angle),dz=-fz*range*Math.cos(angle);
    let reach=1;
    for(let d=2;d<range;d+=1.1){
      const t=d/range,x=v.x+dx*t,y=v.y+1.2+dy*t,z=v.z+dz*t;
      if(this.airspace.blocked?.(x,y,z)||y<w.ground(x,z)+.3){reach=Math.max(.09,(d-1.1)/range);break;}
    }
    return {eye:[v.x+dx*reach,v.y+1.2+dy*reach,v.z+dz*reach],
      target:[v.x+fx*3,v.y+1.2+v.pitch*1.9,v.z+fz*3],up:[Math.cos(v.yaw)*v.bank*.17,1,Math.sin(v.yaw)*v.bank*.17],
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
  function blocked(x,y,z){
    for(const b of cells.get(Math.floor(x/size)+','+Math.floor(z/size))||[]){
      if(y>b.top+.3||x<b.bounds[0]||x>b.bounds[2]||z<b.bounds[1]||z>b.bounds[3])continue;
      if(b.polys.some(poly=>Y.Footprints.insideRing([x,z],poly[0])&&!poly.slice(1).some(r=>Y.Footprints.insideRing([x,z],r))))return true;
    }
    return false;
  }
  return {bounds:Y.CAMPUS.displayScope45.bounds,blocked,hits(x,y,z,yaw){
    const c=Math.cos(yaw),s=Math.sin(yaw);
    return blocked(x,y+.7,z)||blocked(x+5.55*c,y+1.25,z+5.55*s)||blocked(x-5.55*c,y+1.25,z-5.55*s)||blocked(x+2.7*s,y+.8,z-2.7*c);
  }};
}
