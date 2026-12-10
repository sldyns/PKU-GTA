// Shared YanyuanCore bridge: in browser uses window.YY.YanyuanCore bundled by
// campus-runtime.js; in Node unit tests loads the pinned campus bundle (with
// fallback to a sibling PKU-3D checkout if present).
let core=globalThis.YY?.YanyuanCore;
if(!core&&typeof process==='object'&&process.versions?.node){
 const [{readFileSync,existsSync},vm]=await Promise.all([import('node:fs'),import('node:vm')]);
 globalThis.YY=globalThis.YY||{};
 const files=['rhi.js','occlusion.js','terrain-ranges.js','districts.js','scenery-pipeline.js','hooks.js'];
 const assets=new URL('../campus/assets/',import.meta.url);
 const manifestUrl=new URL('build-manifest.json',assets);
 if(existsSync(manifestUrl)){
  const manifest=JSON.parse(readFileSync(manifestUrl,'utf8'));
  const bundleUrl=new URL(manifest.bundle,assets);
  if(existsSync(bundleUrl)){
   const bundle=readFileSync(bundleUrl,'utf8');
   for(const file of files){
    const marker=`/* src/core/${file} */`;
    const start=bundle.indexOf(marker);
    if(start<0)continue;
    const next=bundle.indexOf('\n/* src/',start+marker.length);
    vm.runInThisContext(bundle.slice(start,next<0?bundle.length:next),{filename:`campus/assets/${manifest.bundle}#${file}`});
   }
  }
 }
 if(!globalThis.YY.YanyuanCore?.Occlusion){
  const base=new URL('../../pku/app/src/core/',import.meta.url);
  for(const file of files){
   const url=new URL(file,base);
   if(existsSync(url))vm.runInThisContext(readFileSync(url,'utf8'),{filename:url.pathname});
  }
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
