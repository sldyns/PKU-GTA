import json
from pathlib import Path
import unittest

from scripts.scene_region import Chunks


SCENE = Path(__file__).resolve().parents[1] / "campus/assets/runtime/scene"
# Points inside both source ribbons in the original game snapshot. The four
# locations exercise independent junctions, including one in the starter area.
CROSSINGS = {
    "Alumni Bridge": (-411.25, -144.75),
    "west campus": (-272.5, -7.75),
    "Weiming Lake": (-121.25, -201.0),
    "south campus": (-138.5, 562.75),
}


def heights_at_crossings(mesh, chunks):
    vertices = chunks.read(mesh["buffer"], 4).cast("f")
    indices = (chunks.read(mesh["indices"], 4).cast("H" if mesh["indexType"] == "uint16" else "I")
               if mesh.get("indices") else range(mesh["vertexCount"]))
    hits = {name: [] for name in CROSSINGS}
    for i in range(0, len(indices), 3):
        a, b, c = (indices[k]*8 for k in range(i, i+3))
        ax, ay, az = vertices[a:a+3]
        bx, by, bz = vertices[b:b+3]
        cx, cy, cz = vertices[c:c+3]
        det = (bx-ax)*(cz-az) - (bz-az)*(cx-ax)
        if abs(det) < 1e-9:
            continue
        lo, hi = min(ax, bx, cx), max(ax, bx, cx)
        for name, (x, z) in CROSSINGS.items():
            if x < lo or x > hi:
                continue
            u = ((x-ax)*(cz-az) - (z-az)*(cx-ax)) / det
            v = ((bx-ax)*(z-az) - (bz-az)*(x-ax)) / det
            if min(u, v, 1-u-v) >= -1e-7:
                hits[name].append(ay + u*(by-ay) + v*(cy-ay))
    return hits


class SharedPavingTest(unittest.TestCase):
    def test_pinned_campus_has_one_finish_at_the_four_reported_crossings(self):
        scene = json.loads((SCENE / "manifest.json").read_bytes())
        chunks = Chunks(SCENE, scene["chunks"])
        layers = []
        for prefix in ("roads-pond-ground-cut-", "footpaths-pond-ground-cut-"):
            bucket, = [b for b in scene["buckets"] if b["key"].startswith(prefix)]
            layers.append(heights_at_crossings(scene["meshes"][bucket["mesh"]], chunks))
        roads, paths = layers
        for name in CROSSINGS:
            with self.subTest(name=name):
                self.assertTrue(roads[name] or paths[name], "missing pavement")
                self.assertFalse(any(abs(road-path) < .012 for road in roads[name] for path in paths[name]),
                                 "asphalt and paving cover the same point at the same height")
