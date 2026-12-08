import {stageCampus,releaseCampus,installCampus,campusPreview} from './campus-stream.js';
import {Simulation,makeAirspace,PLACES} from './simulation.js';
import {Scenery} from './scenery.js';
import {Surroundings} from './surroundings.js';
import {GameSound} from './audio.js';
import {Actors} from './actors.js';
import {CampusMap} from './map.js';
import {FrameBudget} from './frame-budget.js';
const $=id=>document.getElementById(id),scene=$('scene'),dialog=$('pause'),keys=new Set();
const state={labels:false,time:0,escalatorTime:0,hour:10.5,season:1,weather:0,selected:0,isolate:0,explode:0,selection:[0,0,0,0],contact:true,detailLOD:true,mapClarity:true,distantDetail:false,vegetation:true,people:true,routeEdges:new Set(),highVisibilityBatch:true,walkView:'third',firstPerson:true};
const query=new URLSearchParams(location.search);
const initialPlace=Object.hasOwn(PLACES,query.get('start'))?query.get('start'):'gate';
let engine,sim,map,vehicles,city,cityTask,frame=0,generation=0,last=null,lastHud=-Infinity,lastDistrict='',districtUntil=0,ready=false,drag=null;
let nextGreeting=0,readyTime=0,pendingMotion=0,mouseLooking=false,mousePoint=null;
let fullCampus=initialPlace!=='gate'||query.has('full'),regionalScene=null,layoutRequest=null;
let preview=null,expansion=null,expandAfter=0;
function wake(){if(ready&&!frame&&!document.hidden&&!dialog.open){last=null;frame=requestAnimationFrame(tick);}}
const tower={x:152.4245,z:-71.395,label:'博雅塔'};
const marks={...PLACES,tower};
const sound=new GameSound();
function soundButton(){const el=$('audio');el.textContent='游戏音效 · '+(sound.enabled?'开':'关');el.setAttribute('aria-pressed',String(sound.enabled));}
$('audio').onclick=()=>{sound.toggle();soundButton();};soundButton();
const distantSetting=$('distant-detail');
try{state.distantDetail=localStorage.getItem('pku-gta.distant-detail')==='on';}catch{}
function displayDistantSetting(){
  distantSetting.setAttribute('aria-pressed',String(state.distantDetail));
  distantSetting.textContent='远景细节 · '+(state.distantDetail?'校园原版':'游戏优化');
}
distantSetting.onclick=()=>{
  state.distantDetail=!state.distantDetail;
  try{localStorage.setItem('pku-gta.distant-detail',state.distantDetail?'on':'off');}catch{}
  displayDistantSetting();
};
displayDistantSetting();
const frameBudget=new FrameBudget(devicePixelRatio||1);
const renderPreference='pku-gta.render-profile';
let dynamicResolution=false,resolutionChanged=false;
try{dynamicResolution=localStorage.getItem(renderPreference)==='dynamic';}catch{}
const renderSetting=$('render-resolution');
function displayResolution(){
  renderSetting.setAttribute('aria-pressed',String(dynamicResolution));
  renderSetting.textContent='渲染精度 · '+(dynamicResolution?'动态':'清晰');
}
renderSetting.onclick=()=>{
  dynamicResolution=!dynamicResolution;
  frameBudget.reset(devicePixelRatio||1);
  try{localStorage.setItem(renderPreference,dynamicResolution?'dynamic':'clear');}catch{}
  displayResolution();
  resolutionChanged=true;
};
displayResolution();

let lastCameraMode='',lastCamera=null,cameraBlend=null;
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const report=(s)=>{$('load-status').textContent=s;};
function gameQueueLimit(){
  if(!dynamicResolution||engine.software)return 2;
  return frameBudget.detailScale<.72?4:3;
}
function resizeScene(){
  if(!engine)return;
  if(engine.gameAdaptive!==dynamicResolution){
    engine.gameAdaptive=dynamicResolution;
    engine.visibilityCaches?.clear();
    engine.gameScenery?.mirror?.resetCapture();
  }
  engine.gameQueueLimit=gameQueueLimit();
  engine.gameRenderScale=dynamicResolution?frameBudget.scale:1;
  engine.gameDetailScale=dynamicResolution?frameBudget.detailScale:1;
  engine.resize(innerWidth,innerHeight);
  resolutionChanged=false;
}
function resize(){
  frameBudget.reset(devicePixelRatio||1);
  resizeScene();
  if(sim&&dialog.open)map.draw($('map'),sim,true);
}
function resetInput(){sound.silence();keys.clear();drag=null;mouseLooking=false;mousePoint=null;last=null;pendingMotion=0;frameBudget.resetTiming();}
function menu(){
  if(!ready)return;
  if(dialog.open){dialog.close();wake();scene.focus({preventScroll:true});}else{if(document.pointerLockElement===scene)document.exitPointerLock();resetInput();cancelAnimationFrame(frame);frame=0;dialog.showModal();showMap(true);$('pause-district').textContent=lastDistrict;$('pause-time').textContent=$('status').querySelector('time').textContent+'　/　彭于晏';$('resume').focus();}
}
function syncHud(force=false){
  const now=performance.now();if(!force&&document.body.dataset.mode===sim.mode&&now-lastHud<110)return;lastHud=now;
  const v=sim.vehicle,mode=sim.mode,[x,z]=sim.position;
  document.body.dataset.mode=mode;
  $('mode-label').textContent={foot:'',bike:'公路自行车',heli:'云雀直升机',parachute:'跳伞滑翔'}[mode];
  const altitude=Math.max(0,Math.round((sim.descent?.y??v?.y??0)-sim.walker.ground(x,z)));
  $('speed').textContent=v?(v.speed<0?'倒车　':'')+Math.round(Math.abs(v.speed)*3.6)+' km/h'+(mode==='heli'?'　'+altitude+' m':''):sim.descent?altitude+' m':'';
  $('health-bar').style.setProperty('--level',Math.round(sim.health*100)+'%');
  $('energy-bar').style.setProperty('--level',Math.round(sim.stamina*100)+'%');
  $('bearing').textContent=['北','东北','东','东南','南','西南','西','西北'][(Math.round(sim.cameraYaw/(Math.PI/4))%8+8)%8];
  const clock=Math.floor(state.hour*60)%1440;$('status').querySelector('time').textContent=String(Math.floor(clock/60)).padStart(2,'0')+':'+String(clock%60).padStart(2,'0');
  const near=!v&&sim.nearVehicle(),touch=matchMedia('(pointer:coarse)').matches;
  const use=touch?'交互':'F';
  const guidance=mode==='bike'?(touch?'▲ 蹬踏 · 加速冲刺 · ▼ 刹车／倒车':'W 蹬踏 · 鼠标／A D 转向 · S 刹车／倒车'):(touch?'方向键移动 · 点跳跃起跳':'点击画面后移动鼠标环顾 · WASD 移动');
  let prompt='';
  if(sim.time<sim.noticeUntil)prompt=sim.notice;
  else if(near)prompt=use+'　'+(near.type==='bike'?'骑自行车':'登上云雀直升机');
  else if(mode==='heli')prompt=v.airborne?(touch?'升降键调高度 · 点「跳伞」离机':'F　跳伞　·　R / C 升降'):(touch?'按住「升」垂直起飞':'R　垂直起飞');
  else if(sim.descent)prompt=touch?'◀ ▶ 转向　·　▼ 减速着陆':'A / D 转向　·　W 前滑　·　S 减速着陆';
  else if(now<nextGreeting)prompt=guidance;
  if($('prompt').dataset.message!==prompt){
    const el=$('prompt');el.replaceChildren();el.dataset.message=prompt;
    const split=prompt.indexOf('　');
    if(split>0&&split<6){const key=document.createElement('kbd');key.textContent=prompt.slice(0,split);el.append(key,document.createTextNode(prompt.slice(split+1)));}else el.textContent=prompt;
  }
  $('use').hidden=!!sim.descent;$('use').textContent=mode==='heli'&&v.airborne?'跳伞':v?'离开':'交互';$('boost').textContent=mode==='bike'?'加速':'跑';$('boost').hidden=mode==='heli'||mode==='parachute';$('jump').hidden=mode!=='foot';
  const district=map.district(x,z);
  $('street').textContent=district;
  if(map.pin){const gap=Math.hypot(x-map.pin.x,z-map.pin.z);$('route-readout').textContent=gap<9?'已到达 · '+map.pin.label:map.pin.label+'　'+(gap<1000?Math.round(gap)+' m':(gap/1000).toFixed(1)+' km');}else $('route-readout').textContent='';
  if(district!==lastDistrict){lastDistrict=district;districtUntil=now+6500;$('district').textContent=district;}
  $('district').style.opacity=now<districtUntil?'1':'0';
  map.draw($('radar'),sim);
}
function showFailure(err){console.error(err);ready=false;cancelAnimationFrame(frame);$('loading').hidden=false;$('hud').hidden=true;$('retry').hidden=false;report('校园未能载入。请使用支持 WebGL 2 的浏览器后重试。');}
async function westScene(full){
  const file=document.querySelector('meta[name="pku-game-region"]')?.content;
  if(fullCampus||!file||!/^https?:$/.test(location.protocol)||typeof DecompressionStream!=='function')return null;
  try{
    const response=await fetch(new URL(file,document.baseURI));
    if(!response.ok||!response.body)return null;
    const packet=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
    if(packet.sourceHash!==full.sourceHash)return null;
    return {...packet,base:full.base,campus:full.campus};
  }catch{return null;}
}
function fullScene(header){
  if(header.meshes)return Promise.resolve(header);
  if(!layoutRequest)layoutRequest=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=new URL(header.layout,document.baseURI);
    script.onload=()=>{
      const data=globalThis.__PKU_RUNTIME_DATA;
      const manifest=data?.['YY.SCENE_PACKAGE46'];
      if(data)delete data['YY.SCENE_PACKAGE46'];
      script.remove();
      if(manifest?.sourceHash!==header.sourceHash){reject(Error('校园完整布局校验失败'));return;}
      manifest.campus.walkAccess=header.campus.walkAccess;
      YY.SCENE_PACKAGE46=manifest;
      YY.ReflectionProbe?.registerScene?.(manifest,header.layoutHash);
      resolve(manifest);
    };
    script.onerror=()=>{script.remove();reject(Error('校园完整布局载入失败'));};
    document.head.append(script);
  }).catch(error=>{layoutRequest=null;throw error;});
  return layoutRequest;
}
function expandCampus(){
  if(!ready||!regionalScene||expansion||performance.now()<expandAfter)return;
  const current=engine,job=expansion={stage:null};
  const active=()=>engine===current&&!current.disposed&&ready&&expansion===job;
  void (async()=>{
    try{
      const manifest=await fullScene(YY.SCENE_PACKAGE46);
      if(!active())return;
      const stage=job.stage=stageCampus(current);
      await YY.SceneCache46.load(stage,undefined,undefined,manifest);
      if(!active())return;
      const old=current.gameScenery,scenery=new Scenery(current);
      installCampus(current,stage,manifest);
      current.gameScenery=scenery;
      old.mirror.resetCapture();
      old.dispose();
      preview?.dispose();preview=null;
      regionalScene=null;fullCampus=true;
      void scenery.loadDetails(()=>engine===current&&!current.disposed).catch(error=>console.warn('远景载入失败',error));
      void current.loadScan1119().catch(error=>console.warn('局部贴图载入失败',error));
    }catch(error){
      if(active()){expandAfter=performance.now()+8000;console.warn('校园细节会重新尝试载入',error);}
    }finally{
      releaseCampus(job.stage);
      if(expansion===job)expansion=null;
    }
  })();
}
function tick(now){
  if(!ready)return;
  try{
    frame=0;if(document.hidden||dialog.open){last=null;return;}
    frame=requestAnimationFrame(tick);
    const dt=last===null?0:Math.min(.16,(now-last)/1000);last=now;
    const down=(...codes)=>codes.some(c=>keys.has(c));
    const k={forward:Number(down('KeyW','ArrowUp'))-Number(down('KeyS','ArrowDown')),turn:Number(down('KeyD','ArrowRight'))-Number(down('KeyA','ArrowLeft')),run:down('ShiftLeft','ShiftRight'),lift:Number(down('KeyR'))-Number(down('KeyC'))};
    let rest=dt;while(rest>0){const step=Math.min(rest,1/40);sim.step(step,k);rest-=step;}
    if(regionalScene){
      const [x,z]=sim.position,[cx,cz]=regionalScene.region.center;
      if(Math.hypot(x-cx,z-cz)>regionalScene.region.prefetch)expandCampus();
    }
    if(!motion.matches){state.time+=dt;state.escalatorTime+=dt;}
    state.hour=10.5+Math.floor(Math.min(570,sim.time/5))/60;
    sound.update(sim);syncHud();
    if(!cityTask&&sim.mode==='heli'){
      const current=engine;
      cityTask=Surroundings.load(current).then(layer=>{
        if(engine===current&&ready)city=layer;else layer.dispose();
      }).catch(error=>console.warn('校外远景载入失败',error));
    }
    pendingMotion=motion.matches?0:Math.min(.16,pendingMotion+dt);
    if(!engine.frameAvailable())return;
    // Opening the parachute exposes more of the campus immediately. Leave
    // headroom before the new camera submits its first wide ground view.
    const openingChute=sim.mode==='parachute'&&lastCameraMode!=='parachute';
    const prepareDescent=dynamicResolution&&openingChute&&frameBudget.limitRatio(.61,now);
    if(resolutionChanged||prepareDescent||dynamicResolution&&frameBudget.sample(now))resizeScene();
    state.firstPerson=sim.mode!=='heli'&&!sim.descent;state.walkView=sim.mode==='foot'?'third':'first';
    engine.people.setPlayer(null);
    engine.people.setMotion(pendingMotion,!motion.matches);
    pendingMotion=0;
    const camera=sim.camera();
    // The tighter chase view puts the bike and the path ahead in the foreground.
    if(dynamicResolution&&sim.mode==='bike')camera.fov=.74;
    if(lastCamera&&lastCameraMode!==sim.mode&&!motion.matches)cameraBlend={from:lastCamera,start:now};
    if(cameraBlend){const t=Math.min(1,(now-cameraBlend.start)/300),ease=t*t*(3-2*t);
      for(const prop of ['eye','target'])camera[prop]=camera[prop].map((v,i)=>cameraBlend.from[prop][i]+(v-cameraBlend.from[prop][i])*ease);
      if(dynamicResolution)camera.fov=cameraBlend.from.fov+(camera.fov-cameraBlend.from.fov)*ease;
      if(t<1)camera.depthNear=.15; // The blended eye can pass close to the vehicle during boarding or egress.
      else cameraBlend=null;
    }
    lastCamera=camera;lastCameraMode=sim.mode;
    engine.render(camera,state);
  }catch(e){showFailure(e);}
}
async function boot(){
  const version=++generation;let warm,next,core,region;
  try{
    const Y=window.YY;
    if(!Y?.Engine||!Y?.WalkNetwork)throw Error('Incompatible campus runtime');
    $('loading').hidden=false;$('retry').hidden=true;
    region=await westScene(Y.SCENE_PACKAGE46);
    const manifest=region||await fullScene(Y.SCENE_PACKAGE46);
    if(version!==generation)return;
    warm=Y.SceneCache46.warmup();
    next=new Y.Engine(scene,{deferPrograms:true,qualityPreset:'high'});engine=next;resize();
    next.compilePrograms(true,true);
    const tasks=[next.loadMaterials(),Y.SceneCache46.load(next,(n,total)=>{
      if(version!==generation)return;
      const pct=Math.min(99,Math.round(n/total*100));
      $('loading').querySelector('progress').value=pct;
      report((region?'正在装入西校门':'正在装入校园')+'　'+pct+'%');
    },warm,manifest),region?null:next.loadScan1119(),next.waitForPrograms(),next.loadAppearance?.(),Y.loadWalkSupport?.(),Actors.load(next)];
    const results=await Promise.allSettled(tasks);
    core=results[6].value;
    if(version!==generation){core?.dispose();return;}
    for(const r of results)if(r.status==='rejected')throw r.reason;
    const campus=results[1].value;
    const w=Y.WalkNetwork.createWalker(Y.CAMPUS,campus,{clock:()=>performance.now(),immediate:()=>motion.matches});
    const previous=sim;
    sim=new Simulation(w,makeAirspace(Y,w));
    if(!previous&&initialPlace!=='gate')sim.travelTo(initialPlace);
    if(previous){
      Object.assign(sim,{bike:previous.bike,heli:previous.heli,descent:previous.descent,boarding:previous.boarding,mode:previous.mode,time:previous.time,stamina:previous.stamina,jump:previous.jump,groundSpeed:previous.groundSpeed,health:previous.health,recoveries:previous.recoveries||0,cameraYaw:previous.cameraYaw,cameraPitch:previous.cameraPitch,bikeAim:previous.bikeAim});
      w.position=[...previous.walker.position];w.yaw=previous.walker.yaw;w.travel=previous.walker.travel;w.supportY=previous.walker.supportFloor();w.supportPoint=w.position;
    }
    const previousMap=map;
    map=new CampusMap(Y.CAMPUS,campus);
    if(previousMap)Object.assign(map,{pin:previousMap.pin,zoom:previousMap.zoom,pan:previousMap.pan});
    vehicles=core;city=null;cityTask=null;const sceneryAtBoot=next.gameScenery=new Scenery(next);
    preview=region?campusPreview(next,w,region.region):null;
    const actors=next.people=Y.Pedestrians46.create(next,campus,state);
    actors.prepareGameShadows=(vp,eye)=>core.prepareMain(vp,eye,sim);
    actors.draw=(vp,eye,pass)=>{preview?.draw(vp,eye,pass);next.gameScenery.batches?.draw(vp,eye,pass);if(core.crowd)actors.matches?.draw(vp,eye,pass);if(sim.mode==='heli'||sim.descent)city?.draw(vp,eye,pass);core.draw(vp,eye,sim,pass);};
    regionalScene=region;ready=true;last=null;lastDistrict='';readyTime=performance.now();nextGreeting=readyTime+9000;
    document.body.dataset.ready='true';$('loading').hidden=true;$('hud').hidden=false;syncHud(true);scene.focus({preventScroll:true});
    cancelAnimationFrame(frame);frame=requestAnimationFrame(tick);
    const current=()=>version===generation&&!next.disposed&&!next.gl.isContextLost();
    setTimeout(()=>{
      if(!current())return;
      const scenery=sceneryAtBoot.loadDetails(()=>current()&&next.gameScenery===sceneryAtBoot,region).catch(error=>console.warn('远景载入失败',error));
      void scenery.then(()=>current()&&core.loadDetails(actors,current).catch(error=>console.warn('行人与载具细节载入失败',error)));
    },250);
  }catch(e){
    if(version===generation){
      preview?.dispose();preview=null;
      core?.dispose();next?.gameScenery?.dispose();next?.dispose();engine=null;
      if(region){fullCampus=true;void boot();}
      else showFailure(e);
    }
  }finally{warm?.dispose();}
}
// Read-only telemetry for local verification and performance captures.
Object.defineProperty(window,'PKUGTA',{get(){return ready?{mode:sim.mode,position:[...sim.position],heading:sim.heading,height:sim.descent?.y??sim.vehicle?.y??(sim.walker.supportHeight()+sim.jumpHeight),jumpHeight:sim.jumpHeight,jumping:!!sim.jump,sprinting:sim.mode==='bike'&&!!sim.bike.sprinting,stamina:sim.stamina,speed:sim.descent?.speed??sim.vehicle?.speed??0,airborne:!!(sim.descent||sim.vehicle?.airborne),canopy:sim.descent?.opening??0,bike:{x:sim.bike.x,z:sim.bike.z},heli:{x:sim.heli.x,z:sim.heli.z,y:sim.heli.y,returning:sim.heli.returning},sceneHash:YY.SCENE_PACKAGE46.sourceHash,renderedTriangles:engine.stats.drawnTriangles+(engine.gameScenery?.batches?.mainTriangles||0),quality:engine.qualityPreset,simulationSeconds:sim.time,readyTime,recoveries:sim.recoveries||0,actorTriangles:{...vehicles.counts},actorLod:{...vehicles.lod}}:null;}});
addEventListener('resize',resize);addEventListener('blur',resetInput);document.addEventListener('visibilitychange',()=>{resetInput();if(document.hidden){cancelAnimationFrame(frame);frame=0;}else wake();});
scene.addEventListener('webglcontextlost',e=>{e.preventDefault();generation++;ready=false;document.body.dataset.ready='recovering';resetInput();cancelAnimationFrame(frame);if(dialog.open)dialog.close();$('loading').hidden=false;$('hud').hidden=true;report('正在恢复校园画面…');const job=expansion;expansion=null;releaseCampus(job?.stage);preview?.dispose();preview=null;vehicles?.dispose();city?.dispose();engine?.gameScenery?.dispose();engine?.dispose();engine=null;});
scene.addEventListener('webglcontextrestored',boot);
scene.addEventListener('pointerdown',e=>{
  if(!ready||drag||dialog.open||e.button!==0)return;
  sound.unlock();
  if(e.pointerType==='mouse'){
    mouseLooking=true;mousePoint=[e.clientX,e.clientY];
    if(document.pointerLockElement!==scene)try{scene.requestPointerLock?.()?.catch(()=>{});}catch{}
    return;
  }
  drag={id:e.pointerId,x:e.clientX,y:e.clientY};scene.setPointerCapture(e.pointerId);
});
scene.addEventListener('pointermove',e=>{
  if(!ready||dialog.open||document.pointerLockElement===scene)return;
  if(drag?.id===e.pointerId){
    sim.look(e.clientX-drag.x,e.clientY-drag.y);drag.x=e.clientX;drag.y=e.clientY;
  }else if(e.pointerType==='mouse'&&mouseLooking){
    if(mousePoint)sim.look(e.clientX-mousePoint[0],e.clientY-mousePoint[1]);
    mousePoint=[e.clientX,e.clientY];
  }
});
document.addEventListener('mousemove',e=>{
  if(ready&&!dialog.open&&document.pointerLockElement===scene)sim.look(e.movementX,e.movementY);
});
document.addEventListener('pointerlockchange',()=>{
  if(document.pointerLockElement!==scene)resetInput();
});
scene.addEventListener('pointerleave',()=>{mousePoint=null;});
scene.addEventListener('lostpointercapture',()=>{drag=null;});
function showMap(show){
  $('map-pane').hidden=!show;$('help-pane').hidden=show;$('map-tab').setAttribute('aria-pressed',String(show));$('help-tab').setAttribute('aria-pressed',String(!show));if(show)map.draw($('map'),sim,true);
}
$('map-tab').onclick=()=>showMap(true);$('help-tab').onclick=()=>showMap(false);
function setPin(p){map.pin=p;for(const b of document.querySelectorAll('[data-mark]'))b.classList.toggle('active',!!p&&p===marks[b.dataset.mark]);map.draw($('map'),sim,true);syncHud(true);}
for(const b of document.querySelectorAll('[data-mark]'))b.onclick=()=>setPin(marks[b.dataset.mark]);
$('clear-pin').onclick=()=>setPin(null);
function zoom(factor){map.zoom=Math.max(1,Math.min(6,map.zoom*factor));if(map.zoom===1)map.pan=[0,0];map.draw($('map'),sim,true);}
$('zoom-in').onclick=()=>zoom(1.5);$('zoom-out').onclick=()=>zoom(1/1.5);
$('map').addEventListener('wheel',e=>{e.preventDefault();zoom(e.deltaY<0?1.2:1/1.2);},{passive:false});
let pan=null;
$('map').addEventListener('pointerdown',e=>{pan={id:e.pointerId,x:e.clientX,y:e.clientY,start:[...map.pan],drag:false};$('map').setPointerCapture(e.pointerId);});
$('map').addEventListener('pointermove',e=>{if(pan?.id!==e.pointerId)return;const {scale,w} = map.transform,dx=e.clientX-pan.x,dy=e.clientY-pan.y;
  if(Math.hypot(dx,dy)>4)pan.drag=true;if(!pan.drag)return;const r=w/$('map').clientWidth/scale;
  map.pan=[Math.max(-800,Math.min(800,pan.start[0]-dx*r)),Math.max(-750,Math.min(750,pan.start[1]-dy*r))];map.draw($('map'),sim,true);});
$('map').addEventListener('pointerup',e=>{if(pan?.id!==e.pointerId)return;
  if(!pan.drag){const r=$('map').getBoundingClientRect(),{w,h,px,pz,scale}=map.transform;
    const x=px+((e.clientX-r.left)/r.width-.5)*w/scale,z=pz+((e.clientY-r.top)/r.height-.5)*h/scale;
    if(x>=map.bounds[0]&&z>=map.bounds[1]&&x<=map.bounds[2]&&z<=map.bounds[3])setPin({x,z,label:'导航点'});}
  pan=null;});
$('map').addEventListener('pointercancel',()=>{pan=null;});
const bound=new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight','ShiftLeft','ShiftRight','Space','KeyF','KeyR','KeyC','Escape','KeyM']);
addEventListener('keydown',e=>{if(!ready||e.metaKey||e.ctrlKey||e.altKey||!bound.has(e.code))return;
  if(dialog.open&&e.code==='Space')return;
  e.preventDefault();if(!dialog.open)sound.unlock();if(e.code==='Escape'||e.code==='KeyM'){if(!e.repeat)menu();return;}if(dialog.open)return;
  if(e.code==='Space'){if(!e.repeat)sim.startJump();}else if(e.code==='KeyF'){if(!e.repeat)sim.interact();}else keys.add(e.code);
});
addEventListener('keyup',e=>keys.delete(e.code));dialog.addEventListener('cancel',e=>{e.preventDefault();menu();});
for(const id of ['menu-button','radar-button','resume'])$(id).addEventListener('click',menu);
for(const b of document.querySelectorAll('[data-start]'))b.addEventListener('click',()=>{
  const start=b.dataset.start;
  if(sim.travelTo(start)){
    lastDistrict='';sim.say(PLACES[start].label,1.1);
    if(start!=='gate')expandCampus();
  }
  menu();syncHud(true);
});
for(const b of document.querySelectorAll('[data-key]')){
  b.addEventListener('pointerdown',e=>{e.preventDefault();sound.unlock();b.setPointerCapture(e.pointerId);keys.add(b.dataset.key);});
  b.addEventListener('lostpointercapture',()=>keys.delete(b.dataset.key));
}
$('jump').addEventListener('click',()=>{sound.unlock();sim?.startJump();});
$('use').addEventListener('click',()=>{sound.unlock();sim?.interact();});$('retry').addEventListener('click',()=>location.reload());
if(document.readyState==='complete')boot();else addEventListener('DOMContentLoaded',boot,{once:true});
