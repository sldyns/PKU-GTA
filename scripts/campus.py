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
    return runtime


def libraries(bundle):
    source = bundle.read_text()
    if source.count(MARKER) != 1 or not source.rstrip().endswith("})(YY);"):
        raise ValueError("Upstream viewer entry changed. Review the game adapter before syncing.")
    runtime = source.partition(MARKER)[0]
    if "YanyuanCore" not in runtime or "Core.Hooks=" not in runtime and "YanyuanCore.Hooks=" not in runtime:
        raise ValueError("Upstream campus runtime is missing YanyuanCore.Hooks.")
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
        old_data = json.loads(old_lock.read_bytes()) if old_lock.exists() else {}
        refresh = (old_data.get("sceneSourceHash") != manifest["sceneSourceHash"]
                   or not scenery_matches(manifest["sceneSourceHash"], scenery))
        replacements = [(stage, CAMPUS)]
        if refresh:
            node = shutil.which("node")
            if node and (ROOT / "node_modules" / "meshoptimizer").is_dir():
                output = Path(tmp) / "scenery"
                lod_input = stage / "assets" / "runtime" / "scene"
                chunk_input = lod_input
                first_chunk = json.loads((lod_input / "manifest.json").read_bytes())["chunks"][0]["file"]
                if not (chunk_input / first_chunk).is_file() and (upstream / "app/assets/runtime-v46/scene" / first_chunk).is_file():
                    chunk_input = upstream / "app/assets/runtime-v46/scene"
                baked = subprocess.run([node, str(ROOT / "scripts" / "scenery-lod.mjs"),
                                        str(lod_input), str(output), str(chunk_input)])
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


def build(upstream=None):
    lock = verify()
    with tempfile.TemporaryDirectory(dir=ROOT, prefix=".site-build-") as tmp:
        out = Path(tmp) / "next"
        bundle = lock["scripts"][-1]
        shutil.copytree(CAMPUS / "assets", out / "assets", copy_function=link_or_copy,
                        ignore=shutil.ignore_patterns(Path(bundle).name, "builder-data-*.js", "chunk-*.js", "walk-support-*.js", "textures-*.js"))
        scene_source = CAMPUS / "assets/runtime/scene"
        manifest = json.loads((scene_source / "manifest.json").read_bytes())
        chunk_source = scene_source
        if not (scene_source / manifest["chunks"][0]["file"]).is_file():
            fallback_src = (upstream or ROOT.with_name("pku")) / "app/assets/runtime-v46/scene"
            if (fallback_src / manifest["chunks"][0]["file"]).is_file():
                chunk_source = fallback_src
        starter = build_west(scene_source, out / "assets/runtime/scene", ROOT / "art/scenery", chunk_source=chunk_source, keep_chunks=False)
        layout = full_scene_script(lock["scripts"][:-1])
        header = {k: manifest[k] for k in ("campus", "sourceHash")}
        header.update(base="assets/runtime/scene/", layout=layout, layoutHash=digest(CAMPUS / layout))
        payload = ('(globalThis.__PKU_RUNTIME_DATA ||= {})["YY.SCENE_PACKAGE46"]='
                   + json.dumps(header, separators=(",", ":"), ensure_ascii=False)
                   + ';globalThis.__PKU_RUNTIME_DATA["YY.ARCHIVE"]={rows:[]};\n')
        header_path = "assets/game-campus-header-" + hashlib.sha256(payload.encode()).hexdigest()[:16] + ".js"
        (out / header_path).write_text(payload)
        (out / "assets/campus-runtime.js").write_text(libraries(CAMPUS / bundle))
        shutil.copytree(ROOT / "game", out / "game", ignore=shutil.ignore_patterns(".DS_Store"))
        shutil.copytree(ROOT / "art", out / "art", ignore=shutil.ignore_patterns("trailer", "scenery", "*.pbf", "*.ac", "*.fbx", "*.blend", "*.xcf", "*.psd", ".DS_Store"))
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
        def game_needs_script(rel):
            if Path(rel).name.startswith("campus-actors-"):
                return False
            with (CAMPUS / rel).open() as handle:
                head = handle.read(160)
            return '["YY.ARCHIVE"]=' not in head
        scripts = [header_path if p == layout else p for p in lock["scripts"][:-1] if p == layout or game_needs_script(p)] + [revision("assets/campus-runtime.js")]
        for unused in lock["scripts"][:-1]:
            if unused != layout and not game_needs_script(unused):
                (out / unused).unlink(missing_ok=True)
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
    build(upstream)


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
