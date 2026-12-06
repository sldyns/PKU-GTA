"""Import an upstream website build and pin its exact public runtime bytes."""
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
if __package__:
    from .scene_region import build_west
else:
    from scene_region import build_west

ROOT = Path(__file__).resolve().parents[1]
CAMPUS = ROOT / "campus"
MARKER = "(function(Y){'use strict';const D=Y.CAMPUS,F=Y.Footprints,M=Y.M,$=id=>document.getElementById(id)"
UPSTREAM = "https://github.com/sldyns/PKU-3D"

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1048576), b""):
            h.update(block)
    return h.hexdigest()

def specialize_post(runtime):
    # Schedule independent depth fetches together. Keep the same twelve sample
    # locations, reconstruction, accumulation order and full-resolution resolve.
    start = " for(int i=0;i<12;i++){"
    end = " }}\n return clamp(1.-occ/max(weight,1.)"
    if runtime.count(start) != 1 or runtime.count(end) != 1:
        return runtime
    begin = runtime.index(start)
    finish = runtime.index(end, begin)
    sample, marker, contribution = runtime[begin + len(start):finish].partition(" if(d<.999995){")
    if (not marker or "vec2 uv2=" not in sample or "float d=texture(uSceneDepth,uv2).r;" not in sample
            or re.search(r"\b(?:break|continue)\b", sample + contribution)):
        return runtime
    # Keep the upstream sampling and shading expressions so a campus update can
    # change the kernel. Only reorder independent reads ahead of accumulation.
    reads, sums = [], []
    for i in range(12):
        reads.append(f"vec2 tapUV{i};float depth{i};{{const int i={i};" +
                     sample + f"tapUV{i}=uv2;depth{i}=d;}}")
        sums.append(f"{{vec2 uv2=tapUV{i};float d=depth{i};" + marker + contribution + "}}")
    return runtime[:begin] + "\n".join(reads+sums) + runtime[finish+3:]


def libraries(bundle):
    source = bundle.read_text()
    if source.count(MARKER) != 1 or not source.rstrip().endswith("})(YY);"):
        raise ValueError("Upstream viewer entry changed. Review the game adapter before syncing.")
    runtime = source.partition(MARKER)[0]
    loader = "async function load(engine,onProgress=()=>{},prepared){\n  const m=Y.SCENE_PACKAGE46;"
    if runtime.count(loader) != 1:
        raise ValueError("Review the game region loader against the new campus runtime")
    # Give the main view more time during background uploads. The native
    # workers and byte verification still prepare the same scene.
    begin = runtime.index(loader)
    end = runtime.index("Y.SceneCache46={warmup,load", begin)
    streaming = runtime[begin:end].replace(loader, "async function load(engine,onProgress=()=>{},prepared,m=Y.SCENE_PACKAGE46){\n  ")
    streaming = streaming.replace("performance.now()-checkpoint>7", "performance.now()-checkpoint>(engine.gameBackgroundLoad?3:7)")
    runtime = runtime[:begin] + streaming + runtime[end:]
    # The full mesh layout can arrive after the west gate packet. Keep the
    # native page recipe and resolve it against the full layout only on use.
    pages_start = "const P=Y.Engine.prototype,plans=((scene, pages) => {"
    pages_end = r"\}\)\(globalThis\.__PKU_RUNTIME_DATA\['YY\.SCENE_PACKAGE46'\],(\[.*?\])\);"
    dense_pages = "for(const plan of plans.concat(surfaces))"
    if runtime.count(pages_start) != 1 or len(re.findall(pages_end, runtime)) != 1 or runtime.count(dense_pages) != 1:
        raise ValueError("Review the lazy full-scene page plan against the campus runtime")
    runtime = runtime.replace(pages_start, "const P=Y.Engine.prototype,resolvePages=(scene,pages)=>{")
    runtime = re.sub(pages_end, r"};const scenePageRecipe=\1;let scenePages;", runtime)
    runtime = runtime.replace(dense_pages, "if(manifest===Y.SCENE_PACKAGE46&&!scenePages)"
                              "scenePages=resolvePages(manifest,scenePageRecipe.map(page=>page.slice()));"
                              "for(const plan of (manifest===Y.SCENE_PACKAGE46?scenePages:[]).concat(surfaces))")
    near = "this.aspect,M.clamp(range*.012,.15,18),"
    if runtime.count(near) != 1:
        raise ValueError("Review campus projection before using game flight cameras.")
    runtime = runtime.replace(near, "this.aspect,Math.max(camera.depthNear||0,M.clamp(range*.012,.15,18)),")
    # At the dry end of Alumni Bridge the radius can still reach the deck
    # while the centre is already beyond it. Wet footprint samples still
    # require the real walkable deck, including on both sides of the crossing.
    water_clear = "if(f.properties.kind==='water')return !onBridge(...p)||!footprintSamples(p,r,(x,z)=>!F.inside([x,z],f.geometry)||onBridge(x,z));"
    if runtime.count(water_clear) == 1:
        runtime = runtime.replace(water_clear, """if(f.properties.kind==='water'){
    const atAlumniLanding=f.properties.pickId===35&&
     (Math.abs(p[0]+414.986)<.6&&Math.abs(p[1]+144.656)<1.55||
      Math.abs(p[0]+437.481)<.6&&Math.abs(p[1]+144.867)<1.55);
    return (!onBridge(...p)&&!(atAlumniLanding&&!F.inside(p,f.geometry)))||
      !footprintSamples(p,r,(x,z)=>!F.inside([x,z],f.geometry)||onBridge(x,z));
   }""")
    # The bridge's east asphalt joins a transverse stone path at the same
    # height. Trim the asphalt in the exact ribbon footprint to stop z-fighting.
    surface = " if(uPass==3&&(vWorld.y<uWaterLevel-.025||abs(vMat-4.0)<.1))discard;"
    if runtime.count(surface) == 1:
        runtime = runtime.replace(surface, surface + """
 if(vMat==15.&&vWorld.x>-413.5&&vWorld.x<-409.9&&vWorld.z>-147.4&&vWorld.z<-142.){
  float d=vWorld.z+144.645;
  float west=-412.76599+d*(d<0.?-.20674:.32097);
  float east=-410.76599+d*(d<0.?-.20872:.32834);
  if(vWorld.x>west+.001&&vWorld.x<east-.001)discard;
 }""")
    # Use the general fragment only for the road batch at this junction. The
    # fast opaque shader drops its discard prelude for the rest of the campus.
    routing = "const next=water&&b.waterMaterial"
    if runtime.count(routing) == 1:
        runtime = runtime.replace(routing, """const alumniRoad=primary&&b.qualityKey==='roads-pond-ground-cut-5'&&
     Math.abs(eye[0]+412)<55&&Math.abs(eye[2]+145)<45;
    const next=alumniRoad?p:water&&b.waterMaterial""")
    # The stone path owns ties where the mapped paths cross asphalt. Apply
    # the same depth bias to its depth prepass, colour, pick and mirror draws.
    draw_start = "   const pending=cached.pendingDrawBindings;"
    draw_end = "   if(b.escalatorTreads)g.useProgram(active.p);"
    if runtime.count(draw_start) != 1 or runtime.count(draw_end) != 1:
        raise ValueError("Review the campus paving draw boundaries")
    runtime = runtime.replace(draw_start, """   const raisedPath=pass!==2&&b.qualityKey==='footpaths-pond-ground-cut-6';
   if(raisedPath){g.enable(g.POLYGON_OFFSET_FILL);g.polygonOffset(0,-4);}
""" + draw_start)
    runtime = runtime.replace(draw_end, "   if(raisedPath)g.disable(g.POLYGON_OFFSET_FILL);\n" + draw_end)
    # Keep the competition's measured hand/foot targets. The game supplies the
    # skinned people, while balls, nets, goals and scoreboard logic stay upstream.
    sports_hooks = {
        "// Torso, kit and number.": "if(!this.gameCrowd){ // Torso, kit and number.",
        "// Legs.\n  const kickT=": "} // Legs.\n  const kickT=",
        "this.segment('limb',p,hip,kn,": "if(!this.gameCrowd){this.segment('limb',p,hip,kn,",
        "// Arms: running swing": "} // Arms: running swing",
        "const tank=p.tank;if(!tank)": "if(this.gameCrowd)continue;const tank=p.tank;if(!tank)",
    }
    supports_pose_hook = all(runtime.count(key) == 1 for key in sports_hooks)
    if supports_pose_hook:
        for key, replacement in sports_hooks.items():
            runtime = runtime.replace(key, replacement)
        runtime = runtime.replace("const m=new Matches(e,c,s);attach(w,m);",
                                  "const m=new Matches(e,c,s);m.supportsGameCrowd=true;attach(w,m);")
        # The ball and match logic use field coordinates. Build the root for
        # culling, then solve limbs once the camera or mirror sees them.
        pose_hooks = {
            "pose(p,g){const F=g.F;p._F=F;": "pose(p,g,rootOnly=false){const F=g.F;p._F=F;",
            "const rx=f[1],rz=-f[0];": "if(rootOnly)return;const rx=f[1],rz=-f[0];",
            "for(const p of g.people)this.pose(p,g);": "for(const p of g.people)this.pose(p,g,this.gameCrowd);",
            "m.supportsGameCrowd=true;": "m.supportsGameCrowd=true;m.deferredGamePose=true;",
        }
        if all(runtime.count(key) == 1 for key in pose_hooks):
            for key, replacement in pose_hooks.items():
                runtime = runtime.replace(key, replacement)
    anchor = "const optical=(b.resource?.opticalCrowns"
    if runtime.count(anchor) == 1:
        runtime = runtime.replace(anchor, "const optical=this.gameScenery?.select(b,context,result.count,stream)||" + anchor.split("=", 1)[1])
    hooks = {
        "program(v,f,deferStatus=false){": """gameScenePublished(manifest){
 pickR5Prepare(this,manifest);this.preparedSceneComplete(manifest);
 }
 gameStaticProgram(rewrite,primary){
 const src=typeof pickR5Sources==='undefined'?null:pickR5Sources.get((primary&&this.primaryOpaque?this.primaryOpaque:this.main).p);
 return src?this.program(rewrite(src.vertex),src.fragment):null;
 }
 program(v,f,deferStatus=false){""",
        "if(cooperative&&++batch%16===0)yield;": "if(cooperative&&++batch%16===0)yield; if(this.gameScenery?.batches?.replaces(b,context)||this.gameScenery?.walls?.hidden(b,gameDepth))continue;",
        "const crossingPlanes=[];": "const crossingPlanes=[];const gameDepth=this.gameScenery?.walls?.forView(context);",
    }
    terrain = "const ranges=this.visibleRanges(b,planes,slot,state,waterLevel);"
    if runtime.count(terrain) == 1:
        runtime = runtime.replace(terrain, "const ranges=this.gameScenery?.terrain?.visible(b,planes,slot,state)??this.visibleRanges(b,planes,slot,state,waterLevel);")
    mirror = {
        # Include a guard around the visible water when filling a shore capture.
        # It is safe to cull draws outside this expanded union during capture.
        "const padX=.003+3/target.w+64*epsilon,padY=.003+3/target.h+64*epsilon;":
            "const guard=store.guard||0,padX=guard+.003+3/target.w+64*epsilon,padY=guard+.003+3/target.h+64*epsilon;",
        "const rx=4/canvas.width+64*epsilon,ry=4/canvas.height+64*epsilon,rect=":
            "const rx=2*(store.guard||0)+4/canvas.width+64*epsilon,ry=2*(store.guard||0)+4/canvas.height+64*epsilon,rect=",
        "this.activeWaterMask=!use&&this.qualityPreset===":
            "this.activeWaterMask=(!use||shore)&&this.qualityPreset===",
        "state,this.waterCoverageStore||(this.waterCoverageStore={}),this.gardenReflectionWindow)":
            "state,shore?shore.coverage:(this.waterCoverageStore||(this.waterCoverageStore={})),this.gardenReflectionWindow)",
        # The upstream depth reprojection is designed for high-altitude orbits.
        # Walking changes the target every frame, so the game keys a capture on
        # scene state and checks actual displacement and rotation separately.
        "const supported=probe&&probe.eligible(this,camera,state,mainVisible)": """this.gameScenery?.mirror?.beginFrame();
 const shore=this.gameScenery?.mirror?.canReproject(camera,state,mainVisible)?this.gameScenery.mirror:null;
 const supported=probe&&(shore||(!this.gameScenery?.mirror||state.distantDetail)&&probe.eligible(this,camera,state,mainVisible))""",
        "const key=supported?probe.sceneKey(this,camera,state):null;": "const key=supported?(shore?shore.sceneKey(camera,state):probe.sceneKey(this,camera,state)):null;",
        "let use=!!(supported&&moving&&!jump&&(!tracker.live||tracker.live.key===key));": "let use=!!(supported&&(shore||(moving&&!jump&&(!tracker.live||tracker.live.key===key))));",
        "this.people?.prepare(this.vp,nextRefVP,this.state);": "this.people?.prepare(this.vp,nextRefVP,this.state);const shadowUpdated=this.shadowDirty;",
        "const refresh=use&&!probe.decide(": "const refresh=use&&(shore?shore.refresh(camera,state,tracker.live,key,shadowUpdated):!probe.decide(",
        "12,this,probeScene,nextRefVP);": "12,this,probeScene,nextRefVP));",
        "Math.ceil(t.w*.035),padY=Math.ceil(t.h*.035)": "Math.ceil(t.w*(shore?.guardBand()??.035)),padY=Math.ceil(t.h*(shore?.guardBand()??.035))",
        "if(use){\n  this.refVP=nextRefVP;this.probeMode=": """if(use&&shore){
  shore.projection.present(tracker.live,nextRefVP,refresh,mainVisible);
  this.refVP=nextRefVP;this.reflectionProbeActive=false;
 }else if(use){
  this.refVP=nextRefVP;this.probeMode=""",
        "if(mainVisible.hasWater&&(use?refresh:": "if(mainVisible.hasWater&&(use||this.gameScenery?.mirror?.needs(camera,state)!==false)&&(use?refresh:",
        # The colour pass must also own water depth. A separate depth-only
        # projection can reject its pixels when the near plane cuts the lake.
        "this.draw(this.main,this.vp,camera.eye,0);": "this.draw(this.main,this.vp,camera.eye,0); if(shore||!use)this.gameScenery?.mirror?.observe(camera,mainVisible);",
    }
    # Sample the depth-reprojected capture in the actual water fragment. This
    # keeps a single colour filter and skips a separate full-target warp/copy.
    water_entry = "vec3 movingReflection(vec2 liveUV){"
    direct_water = """vec2 shoreProject(vec4 point){return .5*point.xy/point.w+.5;}
vec2 shoreAtDepth(vec4 rayNear,vec4 span,float depth,vec2 skyUV){
 if(depth>=.999998)return skyUV;
 float z=2.*depth-1.,den=span.z-z*span.w;
 if(abs(den)<1.e-9)return skyUV;
 vec4 hit=rayNear+span*((z*rayNear.w-rayNear.z)/den);
 return hit.w>0.?shoreProject(hit):skyUV;
}
vec3 shoreReflection(vec2 liveUV){
 vec4 rayFar=uProbeFromLive*vec4(liveUV*2.-1.,1.,1.);
 vec2 skyUV=shoreProject(rayFar);
 if(uProbeMode>4.5)return texture(uSpringStone,skyUV).rgb;
 vec4 span=uProbeFromLive[2]*2.,rayNear=rayFar-span;
 float first=texture(uCentennialCarving,skyUV).r;
 vec2 sampleUV=shoreAtDepth(rayNear,span,first,skyUV);
 vec2 delta=(sampleUV-skyUV)*vec2(textureSize(uCentennialCarving,0));
 if(dot(delta,delta)>.5){
  float next=texture(uCentennialCarving,sampleUV).r;
  vec2 refined=shoreAtDepth(rayNear,span,next,skyUV);
  float actual=texture(uCentennialCarving,refined).r;
  if(abs(actual-next)<=abs(actual-first)+.000002)sampleUV=refined;
 }
 return texture(uSpringStone,sampleUV).rgb;
}
vec3 movingReflection(vec2 liveUV){
 if(uProbeMode>3.5)return shoreReflection(liveUV);"""
    if runtime.count(water_entry) == 1:
        runtime = runtime.replace(water_entry, direct_water)
        key = "if(use){\n  this.refVP=nextRefVP;this.probeMode="
        mirror[key] = mirror[key].replace(
            "shore.projection.present(tracker.live,nextRefVP,refresh,mainVisible);\n  this.refVP=nextRefVP;this.reflectionProbeActive=false;",
            """this.refVP=nextRefVP;
  this.probeMode=refresh?5:4;
  this.probeFromLive=M.multiply(tracker.live.vp,M.inverse(nextRefVP));""")
    if all(runtime.count(key) == 1 for key in mirror):
        for key, replacement in mirror.items():
            runtime = runtime.replace(key, replacement)
    if all(runtime.count(key) == 1 for key in hooks):
        for key, replacement in hooks.items():
            runtime = runtime.replace(key, replacement)
    # The default framebuffer receives only the final full-screen colour pass.
    # The high-quality scene, mirror and shadow framebuffers own their own depth.
    runtime = runtime.replace("antialias:false,alpha:false,preserveDrawingBuffer:false,",
                              "antialias:false,alpha:false,depth:false,preserveDrawingBuffer:false,")
    # Primary opaque draws have already been certified by the renderer as
    # pass zero outside isolation. Keep the identical campus vertex shader.
    primary = "function primaryOpaque(fragment){"
    if runtime.count(primary) == 1:
        runtime = runtime.replace(primary, primary + """
 fragment=fragment.replace('uniform int uPass;', 'const int uPass=0;')
                  .replace('uniform float uIsolate;', 'const float uIsolate=0.;');""")
    leaves = {
        "this.foliage=this.program(FOLIAGEVERT,FOLIAGEFRAG);":
            "this.foliage=this.program(FOLIAGEVERT,FOLIAGEFRAG);this.summerFoliage=this.program(FOLIAGEVERT,SUMMER_FOLIAGE_FRAG);",
        "s.specializedFoliage!==false&&this.overviewMaterialView(eye)":
            "s.specializedFoliage!==false&&!s.selected&&!s.isolate&&!s.explode&&(this.gameScenery||this.overviewMaterialView(eye))",
    }
    if all(runtime.count(key) == 1 for key in leaves):
        for key, replacement in leaves.items():
            runtime = runtime.replace(key, replacement)
    # The game can tune screen pixel count without switching the campus's
    # geometry, material, shadow or antialiasing preset.
    resolution = "const d=Math.min(window.devicePixelRatio||1,1.5)*quality,"
    if runtime.count(resolution) == 1:
        runtime = runtime.replace(resolution, resolution[:-1] + "*(this.gameRenderScale??1),")
    # Match screen-size detail tests to the actual number of render pixels.
    focal = "const lodEye=camera.eye,focal=this.canvas.clientHeight/"
    if runtime.count(focal) == 1:
        runtime = runtime.replace(focal, "const lodEye=camera.eye,focal=(this.gameAdaptive?Math.min(slot===3?this.reflectTarget.h:this.canvas.height,this.canvas.clientHeight)*(this.gameDetailScale??1):this.canvas.clientHeight)/")
    # Retire the game scene at its own fence. The final resolve remains ordered
    # after it, while the next frame can start recording without waiting for it.
    # Permit a longer queue only at the lowest dynamic tiers.
    queue = {
        "return q.length<2;":
            "return q.length<2||q.length<(this.gameQueueLimit||2)&&"
            "performance.now()-(this.gameFenceTimes?.get(q[0])??-Infinity)<(this.gameQueueLimit===4?72:50);",
        "this.present();\n this.frameAvailable();const presentedFence=g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0);":
            "const sceneFence=this.gameQueueLimit>2?g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0):null;this.present();"
            "\n this.frameAvailable();const presentedFence=sceneFence||g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0);",
        "this.frameFences.push(presentedFence);g.flush();":
            "this.frameFences.push(presentedFence);if(this.gameQueueLimit>2&&presentedFence)"
            "(this.gameFenceTimes??=new WeakMap()).set(presentedFence,performance.now());g.flush();",
    }
    if all(runtime.count(key) == 1 for key in queue):
        for key, replacement in queue.items():
            runtime = runtime.replace(key, replacement)
    return specialize_post(runtime)

def inventory(root):
    return {p.relative_to(root).as_posix(): digest(p) for p in sorted(root.rglob("*"))
            if p.is_file() and p.name != "campus.lock.json"}

NOTICES = ("LICENSE", "DATA_LICENSE.md", "docs/SOURCES.md", "docs/LICENSING.md")


def verify_actor_sources(assets, actors):
    """Match the game originals against the provenance inside the compiled viewer."""
    manifest = json.loads((assets / "build-manifest.json").read_bytes())
    packets = [r["file"] for r in manifest["runtimeData"] if r["file"].startswith("campus-actors-")]
    if len(packets) != 1:
        raise ValueError("The campus build must contain one shared character packet")

    def provenance(js):
        _, marker, source = js.partition("const source=")
        if not marker:
            raise ValueError("Missing shared character provenance in the campus build")
        return json.JSONDecoder().raw_decode(source)[0]

    model = provenance((assets / packets[0]).read_text())["sha256"]
    bundle = (assets / manifest["bundle"]).read_text()
    clips = provenance(bundle.partition("/* src/campus-actor-walk.js */")[2])
    checks = list(model.items())
    for name, clip in clips.items():
        file = {"studentRun": "run.json", "studentIdle": "student.glb"}.get(name, name + ".glb")
        checks.append((file, clip["sha256"]))
    for file, expected in checks:
        path = actors / file
        if not path.is_file() or digest(path) != expected:
            raise ValueError(f"Shared character differs: {file}. Rebuild the PKU-3D character assets from the same originals.")


def scenery_matches(scene, scenery):
    for name in ("catalog.json", "districts.json", "terrain.json"):
        try:
            version = json.loads((scenery / name).read_bytes()).get("scene")
        except (FileNotFoundError, json.JSONDecodeError):
            return False
        if version != scene:
            return False
    return all((scenery / name).is_file() for name in ("indices.bin", "districts.bin.gz", "walls.bin"))


@contextmanager
def campus_lock():
    # Keep one writer across import, derived geometry generation and site installation.
    key = hashlib.sha256(os.fsencode(ROOT)).hexdigest()
    with (Path(tempfile.gettempdir()) / ("pku-gta-campus-" + key + ".lock")).open("a+b") as lock:
        if os.name == "nt":
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def verify(root=None):
    root = CAMPUS if root is None else root
    lock = json.loads((root / "campus.lock.json").read_text())
    if inventory(root) != lock["files"]:
        raise ValueError("Campus files differ from the locked snapshot")
    verify_actor_sources(root / "assets", ROOT / "art/actors")
    return lock

def entry_scripts(dist):
    return re.findall(r'<script defer src="(assets/[^"]+\.js)">', (dist / "index.html").read_text())


def sync(upstream, *, require_scenery=False):
    dist = upstream / "dist"
    manifest = json.loads((dist / "assets/build-manifest.json").read_text())
    bundle = manifest["bundle"]
    libraries(dist / "assets" / bundle)
    verify_actor_sources(dist / "assets", ROOT / "art/actors")
    with tempfile.TemporaryDirectory(dir=ROOT, prefix=".campus-import-") as tmp:
        stage = Path(tmp) / "next"
        shutil.copytree(dist / "assets", stage / "assets", ignore=shutil.ignore_patterns(".DS_Store", "style-*.css"))
        for name in NOTICES:
            (stage / name).parent.mkdir(exist_ok=True)
            shutil.copyfile(upstream / name, stage / name)
        scripts = entry_scripts(dist)
        if not scripts or scripts[-1] != "assets/" + bundle:
            raise ValueError("Incompatible build entry")
        for file in scripts:
            if digest(stage / file)[:16] != Path(file).stem.split("-")[-1]:
                raise ValueError(f"Mixed upstream build at {file}")
        if manifest != json.loads((stage / "assets/build-manifest.json").read_text()):
            raise ValueError("Upstream build changed during import")
        files = inventory(stage)
        for name, value in files.items():
            if name.startswith("assets/") and digest(dist / name) != value:
                raise ValueError(f"Upstream build changed during import: {name}")
        head = subprocess.check_output(["git", "-C", upstream, "rev-parse", "HEAD"], text=True).strip()
        lock = dict(repository=UPSTREAM, checkoutHeadAtImport=head, version=manifest["version"],
                    sceneSourceHash=manifest["sceneSourceHash"], scripts=scripts, files=files)
        (stage / "campus.lock.json").write_text(json.dumps(lock, indent=2, ensure_ascii=False) + "\n")
        scenery = ROOT / "art" / "scenery"
        old_lock = CAMPUS / "campus.lock.json"
        previous = json.loads(old_lock.read_bytes())["files"] if old_lock.exists() else {}
        def geometry_files(entries):
            return {k: v for k, v in entries.items() if k.startswith("assets/runtime/scene/")}
        refresh = (geometry_files(previous) != geometry_files(files)
                   or not scenery_matches(manifest["sceneSourceHash"], scenery))
        replacements = [(stage, CAMPUS)]
        if refresh:
            node = shutil.which("node")
            if node and (ROOT / "node_modules" / "meshoptimizer").is_dir():
                output = Path(tmp) / "scenery"
                baked = subprocess.run([node, str(ROOT / "scripts" / "scenery-lod.mjs"),
                                        str(stage / "assets" / "runtime" / "scene"), str(output)])
                if baked.returncode == 0 and scenery_matches(manifest["sceneSourceHash"], output):
                    replacements.append((output, scenery))
                else:
                    print("Distance mesh generation failed; this scene will use native campus geometry.")
            else:
                print("Campus imported with native scenery. Run npm ci and npm run build:scenery for distance batches.")
        if require_scenery and refresh and len(replacements) == 1:
            raise ValueError("Game scenery was not rebuilt. Install game dependencies with npm ci and retry.")
        # Publish both verified sets together, restoring the previous set on failure.
        installed, backups = [], []
        try:
            for source, dest in replacements:
                if dest.exists():
                    backup = Path(tmp) / ("previous-" + dest.name)
                    dest.rename(backup)
                    backups.append((backup, dest))
                source.rename(dest)
                installed.append(dest)
        except BaseException:
            for dest in reversed(installed):
                dest.rename(Path(tmp) / ("failed-" + dest.name))
            for backup, dest in reversed(backups):
                backup.rename(dest)
            raise
        print(f"Imported {len(files)} files, PKU-3D {manifest['version']}, scene {manifest['sceneSourceHash'][:12]}")

def link_or_copy(src, dst):
    try:
        os.link(src, dst)
    except OSError:
        shutil.copyfile(src, dst)

def full_scene_script(scripts):
    for path in scripts:
        with (CAMPUS / path).open() as source:
            if '["YY.SCENE_PACKAGE46"]=' in source.read(160):
                return path
    raise ValueError("The packed campus scene layout is missing")


def build():
    lock = verify()
    with tempfile.TemporaryDirectory(dir=ROOT, prefix=".site-build-") as tmp:
        out = Path(tmp) / "next"
        bundle = lock["scripts"][-1]
        shutil.copytree(CAMPUS / "assets", out / "assets", copy_function=link_or_copy,
                        ignore=shutil.ignore_patterns(Path(bundle).name))
        scene_source = CAMPUS / "assets/runtime/scene"
        starter = build_west(scene_source, out / "assets/runtime/scene", ROOT / "art/scenery")
        layout = full_scene_script(lock["scripts"][:-1])
        manifest = json.loads((scene_source / "manifest.json").read_bytes())
        header = {k: manifest[k] for k in ("campus", "sourceHash")}
        header.update(base="assets/runtime/scene/", layout=layout, layoutHash=digest(CAMPUS / layout))
        payload = ' (globalThis.__PKU_RUNTIME_DATA ||= {})["YY.SCENE_PACKAGE46"]=' + json.dumps(
            header, separators=(",", ":"), ensure_ascii=False) + ";\n"
        header_path = "assets/game-campus-header-" + hashlib.sha256(payload.encode()).hexdigest()[:16] + ".js"
        (out / header_path).write_text(payload)
        (out / "assets/campus-runtime.js").write_text(libraries(CAMPUS / bundle))
        for dirname in ("game", "art"):
            shutil.copytree(ROOT / dirname, out / dirname)
        for name in ("LICENSE", "DATA_LICENSE.md", "docs"):
            src = CAMPUS / name
            if src.is_dir():
                shutil.copytree(src, out / name)
            else:
                shutil.copyfile(src, out / name)
        def revision(path):
            return f"{path}?v={digest(out / path)[:12]}"

        # Keep every mutable game module in the same build. Hosted browsers
        # can still have an earlier dependency cached when the entry changes.
        modules = sorted((out / "game").glob("*.js"))
        game_revision = hashlib.sha256("".join(digest(path) for path in modules).encode()).hexdigest()[:12]
        imports = re.compile(r"(^import .+? from ['\"])(\./[^'\"\n]+\.js)(['\"])", re.MULTILINE)
        for path in modules:
            path.write_text(imports.sub(rf"\g<1>\g<2>?v={game_revision}\g<3>", path.read_text()))
        scripts = lock["scripts"][:-1] + [revision("assets/campus-runtime.js")]
        scripts[scripts.index(layout)] = header_path
        tags = "\n".join(f'<script defer src="./{p}"></script>' for p in scripts)
        template = (ROOT / "index.html").read_text()
        template = template.replace("<!-- STARTER -->", f'<meta name="pku-game-region" content="assets/runtime/scene/{starter}">')
        entry = template.replace("./game/main.js", "./" + revision("game/main.js"))
        (out / "index.html").write_text(entry.replace("<!-- CAMPUS -->", tags))
        shutil.copyfile(ROOT / "CREDITS.html", out / "CREDITS.html")
        (out / ".nojekyll").touch()
        dest = ROOT / "dist"
        old = Path(tmp) / "previous"
        if dest.exists():
            dest.rename(old)
        try:
            out.rename(dest)
        except BaseException:
            if old.exists():
                old.rename(dest)
            raise
        print(f"Built independent site with {len(lock['files'])} checked campus files")

def paired_build(upstream):
    # Compare the complete distribution. A material, a walking surface or a character
    # can change even when the static scene hash stays the same.
    dist = upstream / "dist"
    assets = dist / "assets"
    manifest = json.loads((assets / "build-manifest.json").read_bytes())
    expected = {p.relative_to(dist).as_posix(): digest(p) for p in assets.rglob("*")
                if p.is_file() and p.name != ".DS_Store" and not p.match("style-*.css")}
    expected.update({name: digest(upstream / name) for name in NOTICES})
    lock_path = CAMPUS / "campus.lock.json"
    lock = json.loads(lock_path.read_bytes()) if lock_path.exists() else {}
    scene = manifest["sceneSourceHash"]
    if (lock.get("files") != expected or lock.get("sceneSourceHash") != scene
            or lock.get("scripts") != entry_scripts(dist)
            or inventory(CAMPUS) != expected or not scenery_matches(scene, ROOT / "art/scenery")):
        sync(upstream, require_scenery=True)
    build()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("action", choices=["sync", "verify", "build"])
    p.add_argument("upstream", nargs="?", type=Path)
    args = p.parse_args()
    with campus_lock():
        upstream = args.upstream or ROOT.with_name("pku")
        paired = args.upstream or (upstream / "scripts/verify_shared_campus.py").is_file()
        if args.action == "sync":
            if not args.upstream:
                p.error("sync requires a PKU-3D checkout containing dist/")
            sync(args.upstream.resolve())
        elif args.action == "verify":
            print(f"Verified {len(verify()['files'])} files")
            if paired:
                subprocess.run([sys.executable, str(upstream / "scripts/verify_shared_campus.py"), str(ROOT)], check=True)
        else:
            if paired:
                paired_build(upstream.resolve())
            else:
                build()
