// Retarget the Rocketbox running capture in the same Y-up, +Z-forward metre frame as the player.
import {readFileSync,writeFileSync} from 'node:fs';
import {Vector3,Quaternion,Matrix4,Bone,Object3D,AnimationMixer,LoopOnce,AnimationClip,QuaternionKeyframeTrack,VectorKeyframeTrack,PropertyBinding} from 'three';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
const dir=new URL('../art/actors/',import.meta.url);
const fbx=readFileSync(new URL('source/sprint.fbx',dir)),src=new FBXLoader().parse(fbx.buffer.slice(fbx.byteOffset,fbx.byteOffset+fbx.byteLength),'');
const glb=readFileSync(new URL('student.glb',dir)),doc=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
const target=doc.nodes.map(n=>{const b=new Bone();b.name=PropertyBinding.sanitizeNodeName(n.name);if(n.translation)b.position.fromArray(n.translation);if(n.rotation)b.quaternion.fromArray(n.rotation);if(n.scale)b.scale.fromArray(n.scale);return b;});
doc.nodes.forEach((n,i)=>n.children?.forEach(child=>target[i].add(target[child])));
const root=new Object3D();doc.scenes[0].nodes.forEach(i=>root.add(target[i]));root.updateMatrixWorld(true);
const bone=n=>root.getObjectByName('mixamorig'+n),source=n=>src.getObjectByName('Bip01_'+n),wp=o=>o.getWorldPosition(new Vector3());
const rest=target.map(b=>b.quaternion.clone()),hips=bone('Hips');
const mixer=new AnimationMixer(src),clip=src.animations[0],action=mixer.clipAction(clip);action.setLoop(LoopOnce,1);action.clampWhenFinished=true;action.play();src.updateMatrixWorld(true);
function orient(o,change){
 const parent=o.parent.getWorldQuaternion(new Quaternion());
 o.quaternion.premultiply(parent.clone().invert().multiply(change).multiply(parent));o.updateWorldMatrix(false,true);
}
function basis(up,across){
 const y=up.normalize(),x=across.addScaledVector(y,-across.dot(y)).normalize(),z=new Vector3().crossVectors(x,y);
 return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z));
}
const limbPairs=[];
for(const [s,prefix] of [['Left','L_'],['Right','R_']]){
 for(const [parent,child,p,q] of [['Shoulder','Arm','Clavicle','UpperArm'],['Arm','ForeArm','UpperArm','Forearm'],['ForeArm','Hand','Forearm','Hand'],['Hand','HandMiddle1','Hand','Finger2'],['UpLeg','Leg','Thigh','Calf'],['Leg','Foot','Calf','Foot'],['Foot','ToeBase','Foot','Toe0']]){
  if(source(prefix+p)&&source(prefix+q))limbPairs.push([s+parent,s+child,prefix+p,prefix+q]);
 }
}
const spine=[['Spine','Spine1','Spine','Spine1'],['Spine1','Spine2','Spine1','Spine2'],['Spine2','Neck','Spine2','Neck'],['Neck','Head','Neck','Head']];
function aim([a,b,s,t]){
 const delta=new Quaternion().setFromUnitVectors(wp(bone(b)).sub(wp(bone(a))).normalize(),wp(source(t)).sub(wp(source(s))).normalize());
 orient(bone(a),delta);
}
const l1=wp(bone('LeftLeg')).distanceTo(wp(bone('LeftUpLeg')))+wp(bone('LeftFoot')).distanceTo(wp(bone('LeftLeg')));
const l2=wp(source('L_Calf')).distanceTo(wp(source('L_Thigh')))+wp(source('L_Foot')).distanceTo(wp(source('L_Calf')));
const ratio=l1/l2,names=['Hips',...spine.map(v=>v[0]),...limbPairs.map(v=>v[0])],values=new Map(names.map(n=>[n,[]])),xyz=[],times=[];
for(let i=0;i<=30;i++){
 const t=i/30*clip.duration;mixer.setTime(Math.min(t,clip.duration-.00001));src.updateMatrixWorld(true);
 target.forEach((b,j)=>b.quaternion.copy(rest[j]));const hipSource=wp(source('Pelvis'));
 hips.position.set(0,hipSource.y*ratio,0);root.updateMatrixWorld(true);
 const original=basis(wp(bone('Spine')).sub(wp(hips)),wp(bone('LeftUpLeg')).sub(wp(bone('RightUpLeg'))));
 const captured=basis(wp(source('Spine')).sub(hipSource),wp(source('L_Thigh')).sub(wp(source('R_Thigh'))));
 orient(hips,captured.multiply(original.invert()));
 for(const pair of [...spine,...limbPairs])aim(pair);
 times.push(t);xyz.push(...hips.position.toArray());
 for(const n of names){const q=bone(n).quaternion.clone(),v=values.get(n);if(v.length&&q.toArray().reduce((sum,elem,j)=>sum+elem*v[v.length-4+j],0)<0)q.set(-q.x,-q.y,-q.z,-q.w);v.push(...q.toArray());}
}
const tracks=[new VectorKeyframeTrack(hips.name+'.position',times,xyz),...names.map(n=>new QuaternionKeyframeTrack(bone(n).name+'.quaternion',times,values.get(n)))];
const result=AnimationClip.toJSON(new AnimationClip('Run',clip.duration,tracks));delete result.uuid;
writeFileSync(new URL('run.json',dir),JSON.stringify(result,(k,v)=>typeof v==='number'?+v.toFixed(6):v)+'\n');console.log(tracks.length+' running tracks');
