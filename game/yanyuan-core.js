// Shared YanyuanCore bridge: in browser uses window.YY.YanyuanCore bundled by
// campus-runtime.js; in Node unit tests lazily loads the upstream core modules.
let core=globalThis.YY?.YanyuanCore;
if(!core&&typeof process==='object'&&process.versions?.node){
 const [{readFileSync,existsSync},vm]=await Promise.all([import('node:fs'),import('node:vm')]);
 globalThis.YY=globalThis.YY||{};
 const base=new URL('../../pku/app/src/core/',import.meta.url);
 for(const file of ['rhi.js','occlusion.js','terrain-ranges.js','districts.js','scenery-pipeline.js','hooks.js']){
  const url=new URL(file,base);
  if(existsSync(url))vm.runInThisContext(readFileSync(url,'utf8'),{filename:url.pathname});
 }
 core=globalThis.YY.YanyuanCore;
}
export const YanyuanCore=core;

export function isAlumniBridgeWaterClear(f,p,r,F,onBridge,footprintSamples){
 if(!p||!f?.properties||f.properties.kind!=='water')return false;
 const atAlumniLanding=f.properties.pickId===35&&
  ((Math.abs(p[0]+414.986)<.6&&Math.abs(p[1]+144.656)<1.55)||
   (Math.abs(p[0]+437.481)<.6&&Math.abs(p[1]+144.867)<1.55));
 return (!onBridge(...p)&&!(atAlumniLanding&&!F.inside(p,f.geometry)))||
        !footprintSamples(p,r,(x,z)=>!F.inside([x,z],f.geometry)||onBridge(x,z));
}

export function configureGameHooks(opts={}){
 const hooks=YanyuanCore?.Hooks;
 if(!hooks)return null;
 if(!configureGameHooks._waterRegistered){
  hooks.registerWaterClear?.(isAlumniBridgeWaterClear);
  configureGameHooks._waterRegistered=true;
 }
 return hooks.configure({
  gameCrowd:true,
  defaultDepth:false,
  lazyPages:true,
  ...opts,
 });
}
