"""Import an upstream website build and pin its exact public runtime bytes."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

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

def libraries(bundle):
    source = bundle.read_text()
    if source.count(MARKER) != 1 or not source.rstrip().endswith("})(YY);"):
        raise ValueError("Upstream viewer entry changed. Review the game adapter before syncing.")
    runtime = source.partition(MARKER)[0]
    near = "this.aspect,M.clamp(range*.012,.15,18),"
    if runtime.count(near) != 1:
        raise ValueError("Review campus projection before using game flight cameras.")
    runtime = runtime.replace(near, "this.aspect,Math.max(camera.depthNear||0,M.clamp(range*.012,.15,18)),")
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
    anchor = "const optical=(b.resource?.opticalCrowns"
    if runtime.count(anchor) == 1:
        runtime = runtime.replace(anchor, "const optical=this.gameScenery?.select(b,context,result.count,stream)||" + anchor.split("=", 1)[1])
    hooks = {
        "program(v,f,deferStatus=false){": """gameStaticProgram(rewrite,primary){
 const src=typeof pickR5Sources==='undefined'?null:pickR5Sources.get((primary&&this.primaryOpaque?this.primaryOpaque:this.main).p);
 return src?this.program(rewrite(src.vertex),src.fragment):null;
 }
 program(v,f,deferStatus=false){""",
        "if(cooperative&&++batch%16===0)yield;": "if(cooperative&&++batch%16===0)yield; if(this.gameScenery?.batches?.replaces(b,context)||this.gameScenery?.walls?.hidden(b,gameDepth))continue;",
        "const crossingPlanes=[];": "const crossingPlanes=[];const gameDepth=this.gameScenery?.walls?.forView(context);",
    }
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
        "const supported=probe&&probe.eligible(this,camera,state,mainVisible)": """const shore=this.gameScenery?.mirror?.atShore(camera,state,mainVisible)?this.gameScenery.mirror:null;
 const supported=probe&&(shore||(!this.gameScenery?.mirror||state.distantDetail)&&probe.eligible(this,camera,state,mainVisible))""",
        "const key=supported?probe.sceneKey(this,camera,state):null;": "const key=supported?(shore?shore.sceneKey(camera,state):probe.sceneKey(this,camera,state)):null;",
        "let use=!!(supported&&moving&&!jump&&(!tracker.live||tracker.live.key===key));": "let use=!!(supported&&(shore||(moving&&!jump&&(!tracker.live||tracker.live.key===key))));",
        "this.people?.prepare(this.vp,nextRefVP,this.state);": "this.people?.prepare(this.vp,nextRefVP,this.state);const shadowUpdated=this.shadowDirty;",
        "const refresh=use&&!probe.decide(": "const refresh=use&&(shore?shore.refresh(camera,state,tracker.live,key,shadowUpdated):!probe.decide(",
        "12,this,probeScene,nextRefVP);": "12,this,probeScene,nextRefVP));",
        "Math.ceil(t.w*.035),padY=Math.ceil(t.h*.035)": "Math.ceil(t.w*(shore ? .07 : .035)),padY=Math.ceil(t.h*(shore ? .07 : .035))",
        "if(use){\n  this.refVP=nextRefVP;this.probeMode=": """if(use&&shore){
  shore.projection.present(tracker.live,nextRefVP,refresh,mainVisible);
  this.refVP=nextRefVP;this.reflectionProbeActive=false;
 }else if(use){
  this.refVP=nextRefVP;this.probeMode=""",
        "if(mainVisible.hasWater&&(use?refresh:": "if(mainVisible.hasWater&&(use||this.gameScenery?.mirror?.needs(camera,state)!==false)&&(use?refresh:",
        "this.draw(this.main,this.vp,camera.eye,0);": "if(shore)shore.primeLake(mainVisible); this.draw(this.main,this.vp,camera.eye,0); if(!use)this.gameScenery?.mirror?.observe(camera,mainVisible);",
    }
    if all(runtime.count(key) == 1 for key in mirror):
        for key, replacement in mirror.items():
            runtime = runtime.replace(key, replacement)
    if all(runtime.count(key) == 1 for key in hooks):
        for key, replacement in hooks.items():
            runtime = runtime.replace(key, replacement)
    return runtime

def inventory(root):
    return {p.relative_to(root).as_posix(): digest(p) for p in sorted(root.rglob("*"))
            if p.is_file() and p.name != "campus.lock.json"}

def verify(root=None):
    root = CAMPUS if root is None else root
    lock = json.loads((root / "campus.lock.json").read_text())
    if inventory(root) != lock["files"]:
        raise ValueError("Campus files differ from the locked snapshot")
    return lock

def sync(upstream):
    dist = upstream / "dist"
    manifest = json.loads((dist / "assets/build-manifest.json").read_text())
    bundle = manifest["bundle"]
    libraries(dist / "assets" / bundle)
    with tempfile.TemporaryDirectory(dir=ROOT, prefix=".campus-import-") as tmp:
        stage = Path(tmp) / "next"
        shutil.copytree(dist / "assets", stage / "assets", ignore=shutil.ignore_patterns(".DS_Store", "style-*.css"))
        for name in ("LICENSE", "DATA_LICENSE.md", "docs/SOURCES.md", "docs/LICENSING.md"):
            (stage / name).parent.mkdir(exist_ok=True)
            shutil.copyfile(upstream / name, stage / name)
        entry = (dist / "index.html").read_text()
        scripts = re.findall(r'<script defer src="(assets/[^"]+\.js)">', entry)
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
        catalog = scenery / "catalog.json"
        refresh = not catalog.exists() or json.loads(catalog.read_text())["scene"] != manifest["sceneSourceHash"]
        replacements = [(stage, CAMPUS)]
        if refresh:
            node = shutil.which("node")
            if node and (ROOT / "node_modules" / "meshoptimizer").is_dir():
                output = Path(tmp) / "scenery"
                baked = subprocess.run([node, str(ROOT / "scripts" / "scenery-lod.mjs"),
                                        str(stage / "assets" / "runtime" / "scene"), str(output)])
                if baked.returncode == 0:
                    replacements.append((output, scenery))
                else:
                    print("Distance mesh generation failed; this scene will use native campus geometry.")
            else:
                print("Campus imported with native scenery. Run npm ci and npm run build:scenery for distance batches.")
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

def build():
    lock = verify()
    with tempfile.TemporaryDirectory(dir=ROOT, prefix=".site-build-") as tmp:
        out = Path(tmp) / "next"
        bundle = lock["scripts"][-1]
        shutil.copytree(CAMPUS / "assets", out / "assets", copy_function=link_or_copy,
                        ignore=shutil.ignore_patterns(Path(bundle).name))
        (out / "assets/campus-runtime.js").write_text(libraries(CAMPUS / bundle))
        for dirname in ("game", "art"):
            shutil.copytree(ROOT / dirname, out / dirname)
        for name in ("LICENSE", "DATA_LICENSE.md", "docs"):
            src = CAMPUS / name
            if src.is_dir():
                shutil.copytree(src, out / name)
            else:
                shutil.copyfile(src, out / name)
        scripts = lock["scripts"][:-1] + ["assets/campus-runtime.js"]
        tags = "\n".join(f'<script defer src="./{p}"></script>' for p in scripts)
        template = (ROOT / "index.html").read_text()
        (out / "index.html").write_text(template.replace("<!-- CAMPUS -->", tags))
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

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("action", choices=["sync", "verify", "build"])
    p.add_argument("upstream", nargs="?", type=Path)
    args = p.parse_args()
    if args.action == "sync":
        if not args.upstream:
            p.error("sync requires a PKU-3D checkout containing dist/")
        sync(args.upstream.resolve())
    elif args.action == "verify":
        print(f"Verified {len(verify()['files'])} files")
    else:
        build()
