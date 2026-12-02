import {AnimationMixer,Vector3,Quaternion} from './vendor/actors.js';
const axis=new Vector3(1,0,0);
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
export class PlayerPose{
  constructor(asset){
    this.root=asset.scene;this.mixer=new AnimationMixer(this.root);
    this.idle=this.mixer.clipAction(asset.animations.find(a=>a.name==='Idle')).play();
    this.walk=this.mixer.clipAction(asset.animations.find(a=>a.name==='Walk')).play();
    const run=asset.animations.find(a=>a.name==='Run');this.run=run?this.mixer.clipAction(run).play():null;this.run?.setEffectiveWeight(0);this.runWeight=0;
    this.walk.setEffectiveWeight(0);this.weight=0;this.lastTravel=0;
    this.bones={};this.root.traverse(o=>{if(o.isBone)this.bones[o.name.replace(/^mixamorig[:_]?/,'')]=o;});
    this.relaxed=this.bones.Hips.position.clone();
    this.targets=[point(),point()];this.poles=[point(),point()];this.orient=new Quaternion();this.invert=new Quaternion();
  }
  update(sim,dt){
    const {walker:w}=sim,travel=w.travel-this.lastTravel;this.lastTravel=w.travel;
    const ground=sim.mode==='foot'&&!sim.boarding;
    const speed=ground?Math.min(8.4,travel/Math.max(dt,.001)):0;
    this.weight+=(Number(speed>.1)-this.weight)*(-Math.expm1(-12*dt));
    this.runWeight+=(Number(speed>3.5&&!!this.run)-this.runWeight)*(-Math.expm1(-11*dt));
    this.run?.setEffectiveWeight(this.weight*this.runWeight);if(this.run)this.run.timeScale=Math.max(.85,Math.min(1.65,speed/6.5));
    this.walk.setEffectiveWeight(this.weight*(1-this.runWeight));this.idle.setEffectiveWeight(1-this.weight);
    this.walk.timeScale=Math.max(1,Math.min(2.65,speed/1.55));this.mixer.update(dt);
    const h=this.bones.Hips;h.position.x=this.relaxed.x;h.position.z=this.relaxed.z;
    const pilot=sim.mode==='plane'||sim.boarding?.vehicle.type==='plane';
    let sit=sim.mode==='bike'||sim.mode==='plane'?1:0;
    if(sim.boarding)sit=sim.boarding.exit?1-sim.boarding.elapsed/.42:sim.boarding.elapsed/.42;
    sit=Math.max(0,Math.min(1,sit));
    if(sit){
      h.position.z+=((pilot?.07:-.19)-h.position.z)*sit;h.position.y+=((pilot?1.27:.998)-h.position.y)*sit;
      this.root.updateMatrixWorld(true);
      worldTurn(this.bones.Spine,swing.setFromAxisAngle(axis,(pilot?.06:.32)*sit));
      worldTurn(this.bones.Spine1,swing.setFromAxisAngle(axis,(pilot?.03:.17)*sit));
      worldTurn(this.bones.Neck,swing.setFromAxisAngle(axis,(pilot?-.03:-.23)*sit));
      for(const [i,side] of ['Left','Right'].entries()){
        const sign=i===0?1:-1,b=this.bones;
        const phase=(sim.bike?.crank||0)+(i===0?Math.PI:0);
        const foot=b[side+'Foot'],hand=b[side+'Hand'];
        const t=this.targets[0].set(sign*.117,.34-.1725*Math.sin(phase),-.073+.1725*Math.cos(phase));
        const handTarget=this.targets[1].set(sign*.19,.89,.41);
        if(pilot){t.set(sign*.15,.69,.50);handTarget.set(sign*.16,1.49,.46);}
        if(sit<1){t.lerp(foot.getWorldPosition(scratch[9]),1-sit);handTarget.lerp(hand.getWorldPosition(scratch[9]),1-sit);}
        foot.getWorldQuaternion(this.orient);
        chain(b[side+'UpLeg'],b[side+'Leg'],foot,t,this.poles[0].set(sign*.10,0,1));
        foot.parent.getWorldQuaternion(this.invert);foot.quaternion.copy(this.invert.invert().multiply(this.orient));
        chain(b[side+'Arm'],b[side+'ForeArm'],hand,handTarget,this.poles[1].set(sign*.76,-.85,-.3));
      }
    }
    this.root.updateMatrixWorld(true);
  }
}
