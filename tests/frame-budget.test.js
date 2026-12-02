import test from 'node:test';
import assert from 'node:assert/strict';
import {FrameBudget} from '../game/frame-budget.js';

test('slow presentations lower scene scale within a bounded range',()=>{
  const budget=new FrameBudget(2);
  assert.equal(budget.scale,.95/1.5);
  let changes=0;
  for(let now=0;now<6000;now+=40)changes+=Number(budget.sample(now));
  assert.ok(changes>1);
  assert.equal(budget.scale,.53/1.5);
});

test('resolution recovers only after repeated fast windows and restarts timing on resume',()=>{
  const budget=new FrameBudget(1);
  for(let now=0;now<2200;now+=1000/60)assert.equal(budget.sample(now),false);
  assert.equal(budget.scale,.95);
  budget.resetTiming();
  let changes=0;
  for(let now=5000;now<9000;now+=1000/60)changes+=Number(budget.sample(now));
  assert.equal(changes,1);
  assert.equal(budget.scale,1);
});


test('the parachute can reserve headroom before its first frame',()=>{
  const budget=new FrameBudget(2);
  assert.equal(budget.limitRatio(.61,10),true);
  assert.equal(budget.scale,.61/1.5);
  assert.equal(budget.limitRatio(.61,20),false);
  assert.equal(budget.sample(150),false);
  assert.equal(budget.scale,.61/1.5);
});
