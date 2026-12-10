import {brakeGrip,brakePull} from './grips.js';
import {AnimationMixer,Vector3,Quaternion,Matrix4} from './vendor/actors.js';
const axis=new Vector3(1,0,0),yAxis=new Vector3(0,1,0),zAxis=new Vector3(0,0,1);
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const point=()=>new Vector3();
const scratch=Array.from({length:10},point),q1=new Quaternion(),q2=new Quaternion();
function worldTurn(bone,rotation){
  bone.parent.getWorldQuaternion(q1);
  q2.copy(q1).invert().multiply(rotation).multiply(q1);
  bone.quaternion.premultiply(q2);bone.updateWorldMatrix(false,true);
}
const swing=new Quaternion();
function aim(bone,child,to){
  const base=bone.getWorldPosition(scratch[6]);
  const prev=child.getWorldPosition(scratch[7]).sub(base).normalize();
  const next=scratch[8].copy(to).sub(base).normalize();
  worldTurn(bone,swing.setFromUnitVectors(prev,next));
}
function chain(upper,middle,end,target,pole){
  const from=upper.getWorldPosition(scratch[0]),joint=middle.getWorldPosition(scratch[1]),tip=end.getWorldPosition(scratch[2]);
  const a=from.distanceTo(joint),b=joint.distanceTo(tip);
  const delta=scratch[3].subVectors(target,from),length=Math.max(.001,delta.length());delta.divideScalar(length);
  const reach=Math.max(Math.abs(a-b)+.001,Math.min(a+b-.001,length));
  const along=(a*a-b*b+reach*reach)/(2*reach);
  const bend=scratch[4].copy(pole).addScaledVector(delta,-pole.dot(delta)).normalize();
  const knee=scratch[5].copy(from).addScaledVector(delta,along).addScaledVector(bend,Math.sqrt(Math.max(0,a*a-along*along)));
  aim(upper,middle,knee);aim(middle,end,target);
}
// Finger bones extend along local +X and flex about +Z on this rig.
function palmRotation(rise){
  const reach=new Vector3(0,rise,1).normalize(),inward=new Vector3(0,-reach.z,reach.y);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(reach,inward,new Vector3(1,0,0)));
}
const bikePalm=palmRotation(-.24),togglePalm=palmRotation(.56);
const palmContact=new Vector3(.085,.021,0),curlAxis=new Vector3(0,0,1);
export class PlayerPose{
  constructor(asset){
    this.root=asset.scene;this.mixer=new AnimationMixer(this.root);
    this.idle=this.mixer.clipAction(asset.animations.find(a=>a.name==='Idle')).play();
    this.walk=this.mixer.clipAction(asset.animations.find(a=>a.name==='Walk')).play();
    const run=asset.animations.find(a=>a.name==='Run');this.run=run?this.mixer.clipAction(run).play():null;this.run?.setEffectiveWeight(0);this.runWeight=0;
    this.walk.setEffectiveWeight(0);this.weight=0;this.lastTravel=0;this.smoothSpeed=0;
    this.bones={};this.root.traverse(o=>{if(o.isBone)this.bones[o.name.replace(/^mixamorig[:_]?/,'')]=o;});
    this.fingers={};
    for(const side of ['Left','Right']){
      this.fingers[side]=[];
      for(const digit of ['Thumb','Index','Middle','Ring','Pinky']){
        for(let n=1;n<=3;n++){
          const bone=this.bones[side+'Hand'+digit+n];
          const angle=(digit==='Thumb'?[.25,.55,.46]:[.64,1.15,.72])[n-1];
          this.fingers[side].push({bone,closed:bone.quaternion.clone().multiply(new Quaternion().setFromAxisAngle(curlAxis,angle))});
        }
      }
    }
    // The mixer can skip constant tracks. Restore their animated values before
    // sampling again so the procedural bend never accumulates between frames.
    this.animated=Object.values(this.bones).map(bone=>({bone,rotation:bone.quaternion.clone()}));
    this.baseHips=this.bones.Hips.position.clone();
    this.palmQ=new Quaternion();this.bikeQ=new Quaternion();
    this.relaxed=this.bones.Hips.position.clone();
    this.targets=[point(),point()];this.poles=[point(),point()];this.orient=new Quaternion();this.invert=new Quaternion();
    this.headYaw=0;this.headPitch=0;this.leanBank=0;this.landImpact=0;this.sprintLean=0;
  }
  grip(side,center,rotation,pole,weight){
    const b=this.bones,hand=b[side+'Hand'];
    const wrist=this.targets[1].copy(center).sub(scratch[9].copy(palmContact).applyQuaternion(rotation));
    if(weight<1)wrist.lerp(hand.getWorldPosition(scratch[9]),1-weight);
    chain(b[side+'Arm'],b[side+'ForeArm'],hand,wrist,pole);
    hand.parent.getWorldQuaternion(this.invert);
    this.palmQ.copy(this.invert).invert().multiply(rotation);
    hand.quaternion.slerp(this.palmQ,weight);
    for(const {bone,closed} of this.fingers[side])bone.quaternion.slerp(closed,weight);
  }
  update(sim,dt,bar){
    if(this.restorePose){
      for(const {bone,rotation} of this.animated)bone.quaternion.copy(rotation);
      this.bones.Hips.position.copy(this.baseHips);
    }
    const {walker:w}=sim,travel=w.travel-this.lastTravel;this.lastTravel=w.travel;
    const ground=sim.mode==='foot'&&!sim.boarding&&!sim.jump;
    if(!ground){
      this.smoothSpeed=0;
    }else if(dt>0){
      const rawSpeed=Math.min(8.4,travel/Math.max(dt,.001));
      this.smoothSpeed+=(rawSpeed-this.smoothSpeed)*(-Math.expm1(-(rawSpeed>this.smoothSpeed?16:12)*dt));
      if(rawSpeed===0&&this.smoothSpeed<.01)this.smoothSpeed=0;
    }
    const speed=this.smoothSpeed;
    this.weight+=(Number(speed>.12)-this.weight)*(-Math.expm1(-12*dt));
    const runTarget=this.run?clamp((speed-2.8)/2.6,0,1):0;
    if(this.run&&this.runWeight<.02&&runTarget>.05){
      const walkDur=this.walk.getClip().duration||1,runDur=this.run.getClip().duration||1;
      this.run.time=(((this.walk.time/walkDur)%1)+1)%1*runDur;
    }else if(this.run&&this.runWeight>.98&&runTarget<.95){
      const walkDur=this.walk.getClip().duration||1,runDur=this.run.getClip().duration||1;
      this.walk.time=(((this.run.time/runDur)%1)+1)%1*walkDur;
    }
    this.runWeight+=(runTarget-this.runWeight)*(-Math.expm1(-11*dt));
    this.run?.setEffectiveWeight(this.weight*this.runWeight);if(this.run)this.run.timeScale=Math.max(.85,Math.min(1.65,speed/6.5));
    this.walk.setEffectiveWeight(this.weight*(1-this.runWeight));this.idle.setEffectiveWeight(1-this.weight);
    this.walk.timeScale=Math.max(1,Math.min(2.65,speed/1.55));this.mixer.update(dt);
    // Capture clean mixer output BEFORE applying procedural look/lean/IK offsets so they never accumulate.
    for(const entry of this.animated)entry.rotation.copy(entry.bone.quaternion);
    this.baseHips.copy(this.bones.Hips.position);
    this.restorePose=true;
    if(sim.justLanded>0)this.landImpact=Math.max(this.landImpact,sim.justLanded);
    else this.landImpact=Math.max(0,this.landImpact-dt*4.2);
    const h=this.bones.Hips;h.position.x=this.relaxed.x;h.position.z=this.relaxed.z;
    if(ground){
      const breath=Math.sin((sim.time||0)*2.1)*.014*(1-this.weight*.6);
      const facing=sim.visualYaw??w.yaw;
      const aimYaw=clamp(wrap(facing-(sim.cameraYaw??facing)),-.62,.62);
      const aimPitch=clamp(-(sim.cameraPitch||0)*.55,-.24,.24);
      this.headYaw+=(aimYaw-this.headYaw)*(-Math.expm1(-9*dt));
      this.headPitch+=(aimPitch-this.headPitch)*(-Math.expm1(-9*dt));
      const targetBank=clamp(-(sim.turnRate||0)*.045,-.11,.11)*(this.weight>.2?1:0);
      this.leanBank+=(targetBank-this.leanBank)*(-Math.expm1(-10*dt));
      this.sprintLean+=(this.runWeight*.075-this.sprintLean)*(-Math.expm1(-8*dt));
      if(this.landImpact>.01){
        const dip=this.landImpact*this.landImpact;
        h.position.y-=0.14*dip;
        this.root.updateMatrixWorld(true);
        for(const side of ['Left','Right']){
          worldTurn(this.bones[side+'UpLeg'],swing.setFromAxisAngle(axis,-.46*dip));
          worldTurn(this.bones[side+'Leg'],swing.setFromAxisAngle(axis,.88*dip));
        }
        worldTurn(this.bones.Spine,swing.setFromAxisAngle(axis,.18*dip));
      }else this.root.updateMatrixWorld(true);
      if(Math.abs(this.leanBank)>.003)worldTurn(this.bones.Spine,swing.setFromAxisAngle(zAxis,this.leanBank));
      if(this.sprintLean>.003)worldTurn(this.bones.Spine,swing.setFromAxisAngle(axis,this.sprintLean));
      if(Math.abs(breath)>.001)worldTurn(this.bones.Spine1,swing.setFromAxisAngle(axis,breath));
      if(this.bones.Neck)worldTurn(this.bones.Neck,swing.setFromAxisAngle(yAxis,this.headYaw*.42));
      if(this.bones.Head){
        worldTurn(this.bones.Head,swing.setFromAxisAngle(yAxis,this.headYaw*.58));
        worldTurn(this.bones.Head,swing.setFromAxisAngle(axis,this.headPitch));
      }
    }
    if(sim.jump){
      this.root.updateMatrixWorld(true);
      const tuck=Math.min(1,sim.jumpHeight*1.55);
      const falling=sim.jump.vertical<0?clamp(-sim.jump.vertical/4.5,0,1):0;
      for(const [i,side] of ['Left','Right'].entries()){
        const b=this.bones,stride=sim.jump.speed>.5?(i===0?.24:-.24):0;
        const reach=falling*.35;
        worldTurn(b[side+'UpLeg'],swing.setFromAxisAngle(axis,(-.54-stride+reach*.5)*tuck));
        worldTurn(b[side+'Leg'],swing.setFromAxisAngle(axis,(1.04+stride-reach)*tuck));
        worldTurn(b[side+'Arm'],swing.setFromAxisAngle(axis,(-.46+stride-falling*.22)*tuck));
        worldTurn(b[side+'ForeArm'],swing.setFromAxisAngle(axis,-.45*tuck));
      }
    }
    if(sim.descent){
      const j=sim.descent,b=this.bones;
      this.root.updateMatrixWorld(true);
      worldTurn(b.Spine,swing.setFromAxisAngle(zAxis,-j.bank*.45));
      const flareTuck=(j.flare||0)*.28;
      for(const [i,side] of ['Left','Right'].entries()){
        const sign=i===0?1:-1;
        const o=j.opening,scaleY=.06+.94*o;
        const hand=this.targets[0].set(sign*brakeGrip.x*(.075+.925*o),
          1.48+scaleY*(brakeGrip.y-brakePull(j,sign)-1.48),brakeGrip.z*(.12+.88*o));
        this.grip(side,hand,togglePalm,this.poles[0].set(sign,-.76,-.21),o*o*(3-2*o));
        worldTurn(b[side+'UpLeg'],swing.setFromAxisAngle(axis,(-.27-.12*j.opening-flareTuck)*(i?1:.72)));
        worldTurn(b[side+'Leg'],swing.setFromAxisAngle(axis,.43+.17*j.opening+flareTuck*1.5));
      }
    }
    const pilot=sim.mode==='heli'||sim.boarding?.vehicle.type==='heli';
    let sit=sim.mode==='bike'||sim.mode==='heli'?1:0;
    if(sim.boarding)sit=sim.boarding.exit?1-sim.boarding.elapsed/.42:sim.boarding.elapsed/.42;
    sit=Math.max(0,Math.min(1,sit));
    if(sit){
      const stand=pilot?0:Math.max(sim.bike?.footPush||0,sim.bike?.idleStand||0),revPush=pilot?0:(sim.bike?.footPush||0),effort=sim.mode==='bike'&&sim.bike.sprinting ? .14 : 0;
      const standSprint=sim.mode==='bike'&&sim.bike.sprinting&&sim.bike.speed>4?clamp((sim.bike.speed-4)/5,0,1):0;
      const sway=standSprint?Math.sin(sim.bike.crank||0)*.032:0;
      const brakeBrace=sim.mode==='bike'&&sim.bike.braking?-.12:0;
      h.position.x-=.045*stand-sway*.45;
      h.position.z+=((pilot?.07:-.14+.09*stand-.03*standSprint)-h.position.z)*sit;
      h.position.y+=((pilot?1.27:.998-.15*stand+.055*standSprint)-h.position.y)*sit;
      if(sim.boarding&&!pilot){const legArc=Math.sin(Math.PI*sit)*.09;h.position.y+=legArc;}
      this.root.updateMatrixWorld(true);
      worldTurn(this.bones.Spine,swing.setFromAxisAngle(axis,(pilot?.06:.69-.14*stand+effort+brakeBrace)*sit));
      if(Math.abs(sway)>.002)worldTurn(this.bones.Spine,swing.setFromAxisAngle(zAxis,sway*2.2));
      worldTurn(this.bones.Spine1,swing.setFromAxisAngle(axis,(pilot?.03:.17)*sit));
      worldTurn(this.bones.Neck,swing.setFromAxisAngle(axis,(pilot?-.03:-.44-.08*brakeBrace)*sit));
      if(!pilot&&sim.bike){worldTurn(this.bones.Neck,swing.setFromAxisAngle(yAxis,clamp(-sim.bike.steer*.55,-.35,.35)));}
      else if(pilot&&sim.heli){worldTurn(this.bones.Neck,swing.setFromAxisAngle(yAxis,clamp(-sim.heli.bank*.65,-.32,.32)));}
      for(const [i,side] of ['Left','Right'].entries()){
        const sign=i===0?1:-1,b=this.bones;
        const phase=(sim.bike?.crank||0)+(i===0?Math.PI:0);
        const foot=b[side+'Foot'],hand=b[side+'Hand'];
        const t=this.targets[0].set(sign*.117,.34-.1725*Math.sin(phase),-.073+.1725*Math.cos(phase));
        // The left shoe stays on its original crank. The right ankle is fixed
        // against the ground during the push, then lifts and reaches back.
        if(stand>.01&&side==='Right'){
          if(revPush>.01&&(sim.bike?.speed||0)<-.05){
            const stroke=sim.bike.footStroke,returning=stroke?.recovery||0;
            const smooth=returning*returning*(3-2*returning);
            const z=-.22+(stroke?.travel||0)*(1-smooth);
            t.lerp(scratch[9].set(-.245,.078+.115*Math.sin(Math.PI*returning),z),stand);
          }else{
            t.lerp(scratch[9].set(-.245,.078,-.14),stand);
          }
        }else if(sim.boarding&&!pilot&&sit>.05&&sit<.95&&side==='Right'){
          t.y+=Math.sin(Math.PI*sit)*.26;
        }
        if(pilot)t.set(sign*.15,.69,.50);
        if(sit<1)t.lerp(foot.getWorldPosition(scratch[9]),1-sit);
        foot.getWorldQuaternion(this.orient);
        chain(b[side+'UpLeg'],b[side+'Leg'],foot,t,this.poles[0].set(sign*.10,0,1));
        foot.parent.getWorldQuaternion(this.invert);foot.quaternion.copy(this.invert.invert().multiply(this.orient));
        const pole=this.poles[1].set(sign*.52,-.88,-.55);
        if(pilot){
          const pitchShift=i===1?(sim.heli?.pitch||0)*.25:0,collShift=i===0?clamp((sim.heli?.vertical||0)*.008,-.05,.06):0;
          const handTarget=this.targets[1].set(sign*.16-(i===1?(sim.heli?.bank||0)*.08:0),1.49+collShift,.46+pitchShift);
          if(sit<1)handTarget.lerp(hand.getWorldPosition(scratch[9]),1-sit);
          chain(b[side+'Arm'],b[side+'ForeArm'],hand,handTarget,pole);
        }else{
          // Centre of the wrapped top tube, in the steering pivot's frame.
          const center=this.targets[0].set(sign*.158,.041,.100).applyMatrix4(bar.matrixWorld);
          bar.getWorldQuaternion(this.bikeQ);
          this.bikeQ.multiply(swing.setFromAxisAngle(axis,.296706)).multiply(bikePalm);
          if(sim.boarding){
            const dx=sim.bike.x-w.position[0],dz=sim.bike.z-w.position[1];
            center.x-=dx*Math.cos(w.yaw)+dz*Math.sin(w.yaw);
            center.z+=dx*Math.sin(w.yaw)-dz*Math.cos(w.yaw);
          }
          this.grip(side,center,this.bikeQ,pole,sit);
        }
      }
    }
    this.root.updateMatrixWorld(true);
  }
}
