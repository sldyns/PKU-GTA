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
test('the aircraft takes off, banks, lands and allows leaving only after braking',()=>{
  const s=world();s.travelTo('field');board(s);assert.equal(s.mode,'plane');
  advance(s,3,{forward:1,lift:1});assert.ok(s.plane.airborne);
  const yaw=s.plane.yaw;advance(s,.5,{turn:1,lift:1});assert.ok(s.plane.yaw>yaw);
  s.interact();assert.equal(s.mode,'plane');assert.equal(s.travelTo('lake'),false);
  advance(s,4,{lift:-1});advance(s,4,{forward:-1});assert.equal(s.plane.airborne,false);
  assert.equal(s.recoveries||0,0);board(s);assert.equal(s.mode,'foot');
});
test('a wing strike recovers at the field and clears flight motion',()=>{
  const s=world();s.travelTo('field');board(s);advance(s,3,{forward:1,lift:1});
  s.airspace.hits=()=>true;s.step(.02,idle);assert.equal(s.plane.x,PLACES.field.x);assert.equal(s.plane.airborne,false);assert.equal(s.plane.speed,0);assert.equal(s.recoveries,1);
});
test('map travel leaves parked vehicles where the player left them',()=>{
  const s=world();s.plane.x=50;s.plane.z=70;s.travelTo('field');assert.equal(s.plane.x,50);assert.equal(s.position[1],PLACES.field.z);assert.equal(s.nearVehicle(),undefined);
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
  const s=world();s.walker.supportHeight=()=>s.position[0]>-475?.18:0;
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
