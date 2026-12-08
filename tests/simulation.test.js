import test from 'node:test';
import assert from 'node:assert/strict';
import {Simulation,PLACES} from '../game/simulation.js';
const idle={forward:0,turn:0,lift:0,run:false};
function world(){
  const w={position:[0,0],yaw:0,travel:0,surface:()=>0,ground:()=>0,supportHeight:()=>0,allowed:()=>true,clear:()=>true,crosses:()=>false,
    resetCamera(){},enterNearby(p,yaw){this.position=[...p];this.yaw=yaw;return true;},tryStep(q){this.position=q;return true;},
    move(f,s,dt,run){const d=dt*(run?8.4:2.1);this.position=[this.position[0]+d*Math.sin(this.yaw),this.position[1]-d*Math.cos(this.yaw)];this.travel+=d;this.moving=true;}};
  return new Simulation(w,{bounds:[-1260,-735,530,795],hits:()=>false});
}
function advance(s,t,keys={}){for(let i=0;i<Math.round(t*100);i++)s.step(.01,{...idle,...keys});}
function board(s){s.interact();advance(s,.45);}
test('a pedestrian can approach and mount, pedal, brake and leave the bicycle at its new position',()=>{
  const s=world(),start=[...s.position];board(s);assert.equal(s.mode,'bike');
  advance(s,2,{forward:1,turn:.4});assert.ok(s.bike.speed>3);assert.ok(s.bike.crank>0);
  s.interact();assert.equal(s.mode,'bike');while(s.bike.speed>0)s.step(.01,{...idle,forward:-1});assert.equal(s.bike.speed,0);
  board(s);assert.equal(s.mode,'foot');assert.ok(Math.hypot(s.bike.x-start[0],s.bike.z-start[1])>3);assert.ok(s.nearVehicle()===s.bike);
});
test('solid steps stop a bicycle before entering an obstacle',()=>{
  const s=world();board(s);const x=s.bike.x;s.walker.tryStep=()=>false;advance(s,1,{forward:1});assert.equal(s.bike.x,x);assert.equal(s.bike.speed,0);
});
test('the bicycle steers towards the mouse view while pedalling and accepts keyboard override',()=>{
  const s=world();board(s);const yaw=s.bike.yaw;
  s.look(110,0);advance(s,.4);
  assert.equal(s.bike.yaw,yaw);
  advance(s,1.4,{forward:1});
  assert.ok(s.bike.yaw-yaw>.35&&s.bike.yaw-yaw<.62);
  const aimed=s.bike.yaw;
  advance(s,.5,{forward:1,turn:-1});
  assert.ok(s.bike.yaw<aimed-.18);
  assert.equal(s.bikeAim,null);
});
test('the bicycle follows swept walking support at a paved transition and rejects an excessive rise',()=>{
  const s=world();board(s);
  const w=s.walker,x=s.bike.x;
  w.surface=()=>2;
  w.footSurface=()=>s.bike.y;
  w.supportHeight=()=>w.position[0]>x+1?.52:w.position[0]>x+.2?.263:0;
  advance(s,1.4,{forward:1});
  assert.ok(s.bike.x>x+1);
  assert.equal(s.bike.y,.52);
  const limit=s.bike.x+.15;
  w.supportHeight=()=>w.position[0]>limit?1.1:.52;
  advance(s,1,{forward:1});
  assert.ok(s.bike.x<=limit);
  assert.equal(s.bike.x,w.position[0]);
  assert.equal(s.bike.speed,0);
});
test('helicopter lifts vertically from the east lawn, hovers, turns and lands there',()=>{
  const s=world();s.travelTo('field');assert.equal(s.nearVehicle(),undefined);
  s.travelTo('east-lawn');board(s);assert.equal(s.mode,'heli');
  const start=s.position,h=s.heli;
  advance(s,2.5,{lift:1});assert.ok(h.y>10&&h.airborne);assert.deepEqual(s.position,start);
  advance(s,2);const height=h.y,yaw=h.yaw;
  advance(s,1,{turn:1});assert.ok(h.yaw>yaw+.8);assert.ok(Math.abs(height-h.y)<.03);assert.deepEqual(s.position,start);
  advance(s,1,{forward:1});assert.ok(h.speed>7&&h.pitch<0);
  advance(s,4);assert.equal(h.speed,0);advance(s,7,{lift:-1});
  assert.equal(h.airborne,false);assert.equal(s.recoveries||0,0);board(s);assert.equal(s.mode,'foot');
});
test('F in flight opens one steerable canopy and the vacant helicopter returns to the lawn',()=>{
  const s=world();s.travelTo('east-lawn');board(s);advance(s,4,{lift:1});advance(s,1,{forward:1});
  s.interact();const j=s.descent;assert.equal(s.mode,'parachute');assert.ok(s.heli.returning);assert.equal(s.vehicle,null);
  assert.equal(s.travelTo('gate'),false);s.interact();s.startJump();assert.equal(s.descent,j);
  const height=j.y,yaw=j.yaw;advance(s,1.1,{turn:1,forward:1});
  assert.equal(j.opening,1);assert.ok(j.y<height&&j.yaw>yaw);
  advance(s,2,{forward:-1});assert.ok(j.speed<2&&j.vertical>-2.1);
  advance(s,32);assert.equal(s.mode,'foot');assert.equal(s.descent,null);assert.equal(s.heli.returning,false);
  assert.equal(s.heli.x,PLACES['east-lawn'].x);assert.equal(s.heli.y,0);
  const p=s.position;advance(s,.2,{forward:1});assert.notDeepEqual(s.position,p);
});
test('low exits and parachute approaches over unwalkable areas both finish on valid ground',()=>{
  const s=world();s.travelTo('east-lawn');board(s);advance(s,.6,{lift:1});assert.ok(s.heli.airborne);s.interact();advance(s,4);assert.equal(s.mode,'foot');
  s.walker.allowed=([x])=>x>8;s.airspace.roof=(x)=>x<4?12:-Infinity;
  s.deploy(0,0,19,0,0,0);
  let redirected=false;for(let i=0;i<250;i++){
    s.step(.01,idle);if(s.descent.x<4)assert.ok(s.descent.y>=12);else redirected=true;
  }
  assert.ok(redirected);
  advance(s,12);assert.equal(s.mode,'foot');assert.ok(s.walker.allowed(s.position));
});
test('a rotor strike returns to the east lawn and parked aircraft keep their location on map travel',()=>{
  const s=world();s.travelTo('east-lawn');board(s);advance(s,3,{lift:1});
  s.airspace.hits=()=>true;s.step(.02,idle);assert.equal(s.heli.x,PLACES['east-lawn'].x);assert.equal(s.heli.airborne,false);assert.equal(s.heli.speed,0);assert.equal(s.recoveries,1);
  board(s);s.heli.x=50;s.heli.z=70;s.travelTo('east-lawn');assert.equal(s.heli.x,50);assert.equal(s.nearVehicle(),undefined);
});
test('brake, plant the right foot, then push the bike backwards without moving its cranks',()=>{
  const s=world();board(s);advance(s,1,{forward:1});const b=s.bike;
  while(b.speed>0)s.step(.01,{...idle,forward:-1});
  const [x,z]=s.position,crank=b.crank,yaw=b.yaw,wheel=b.phase;
  advance(s,.35,{forward:-1});assert.deepEqual(s.position,[x,z]);
  advance(s,1.4,{forward:-1});
  const back=(x-b.x)*Math.sin(yaw)-(z-b.z)*Math.cos(yaw);
  assert.ok(back>.7&&back<1.5);assert.ok(b.footPush>.98&&b.phase<wheel);assert.equal(b.crank,crank);
  advance(s,.4);assert.equal(b.speed,0);
  s.walker.tryStep=()=>false;const parked=[...s.position];advance(s,1,{forward:-1});assert.deepEqual(s.position,parked);
});
test('bike sprint increases acceleration and top speed, consumes stamina and releases cleanly',()=>{
  const normal=world(),fast=world();board(normal);board(fast);
  advance(normal,4,{forward:1});advance(fast,4,{forward:1,run:true});
  assert.ok(fast.bike.speed>normal.bike.speed+3);assert.ok(fast.stamina<.7);assert.ok(fast.bike.sprinting);
  const peak=fast.bike.speed;advance(fast,.5);assert.ok(fast.bike.speed<peak);assert.equal(fast.bike.sprinting,false);
});
test('jump has a single apex, sustains a running takeoff, and lands on the reached support',()=>{
  const s=world();s.walker.supportHeight=()=>s.position[0]>PLACES.gate.x+3?.18:0;
  advance(s,.05,{forward:1,run:true});s.startJump();const x=s.position[0];advance(s,.23,{forward:1,run:true});
  const j=s.jump;s.startJump();s.interact();assert.equal(s.jump,j);assert.equal(s.boarding,null);
  advance(s,.13);assert.ok(s.jumpHeight>.68);advance(s,.55);assert.equal(s.jump,null);assert.ok(s.position[0]-x>4);
  s.startJump();assert.ok(s.jump);advance(s,1);assert.equal(s.jumpHeight,0);
});
test('jump respects a low ceiling and is unavailable during mounting or while riding',()=>{
  const s=world();s.walker.canStand=(_,y)=>y===undefined||y<.31;s.startJump();let peak=0;
  for(let i=0;i<80;i++){s.step(.01,idle);peak=Math.max(peak,s.jumpHeight);}
  assert.ok(peak>.18&&peak<=.31);assert.equal(s.jump,null);
  s.interact();s.startJump();assert.equal(s.jump,null);advance(s,.5);s.startJump();assert.equal(s.jump,null);
});
test('open flight and gliding gain depth precision while obstructed chase cameras retain near detail',()=>{
  const s=world();s.travelTo('east-lawn');board(s);s.heli.y=180;
  const flight=s.camera().depthNear;
  assert.ok(flight>5&&flight<8);
  s.airspace.blocked=()=>true;assert.equal(s.camera().depthNear,.15);
  s.airspace.blocked=()=>false;s.airspace.roof=()=>179;assert.equal(s.camera().depthNear,.15);
  s.airspace.roof=()=>-Infinity;s.heli.airborne=true;s.interact();
  assert.ok(s.camera().depthNear<flight);
  s.heli.x+=50;
  for(const pitch of [-.75,0,.5]){
    s.cameraPitch=pitch;
    const {depthNear,eye,target}=s.camera(),aim=target.map((x,i)=>x-eye[i]);
    const j=s.descent,center=[j.x,j.y,j.z];
    const depth=aim.reduce((sum,n,i)=>sum+n*(center[i]-eye[i]),0)/Math.hypot(...aim);
    assert.ok(depthNear>2.2&&depthNear<=depth-5+1e-9);
  }
  s.descent.y=2;assert.equal(s.camera().depthNear,.15);
});
