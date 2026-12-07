from copy import deepcopy
import gzip
import hashlib
import json
from pathlib import Path
import struct
import tempfile
import unittest

from scripts.scene_region import Chunks, WEST_XZ, build_west, delta_stream


class SceneRegionTest(unittest.TestCase):
    def test_starter_preserves_original_geometry_and_decodes_packed_colours(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source"
            target = Path(tmp) / "target"
            source.mkdir()
            target.mkdir()
            chunks = []

            def chunk(raw, kind):
                name = f"input-{len(chunks)}.bin.gz"
                blob = gzip.compress(raw, mtime=0)
                (source / name).write_bytes(blob)
                chunks.append(dict(file=name, rawBytes=len(raw), shuffle=0, kind=kind,
                                   sha256=hashlib.sha256(raw).hexdigest()))

            vertex = struct.pack("<24f", *range(24))
            original_indices = struct.pack("<3H", 0, 1, 2)
            chunk(vertex, "mesh")
            chunk(original_indices, "mesh")
            row = struct.pack("<28f", *[0] * 28)
            x, z = WEST_XZ
            samples = struct.pack("<10f", x, 0, z, 1, 0, x + 900, 0, z, 1, 0)
            chunk(row * 2 + samples, "instances")
            colour = [0x3E800000, 0x3F000000, 0x3F400000, 0x3F800000]
            manifest = dict(version=3, normalTransformFormat194=2, sourceHash="west",
                            atlas="atlas.png", siteColours=[colour], chunks=chunks,
                            meshes=[dict(hash="mesh", uniqueVertexCount=3, vertexCount=3,
                                         indexType="uint16", buffer=dict(chunk=0, offset=0, length=24),
                                         indices=dict(chunk=1, offset=0, length=1.5))],
                            buckets=[dict(key="west", mesh=0, count=2, finishRuns=[0, 2, 0],
                                          data=dict(chunk=2, offset=0, length=56),
                                          spatial=dict(chunk=2, offset=224, length=10))])
            tree = deepcopy(manifest["buckets"][0])
            tree.update(key="tree46-broad-0-wood", qualityRole="tree", lods=[0, 0])
            manifest["buckets"].append(tree)
            (source / "manifest.json").write_text(json.dumps(manifest))
            packet = json.loads(gzip.decompress((target / build_west(source, target)).read_bytes()))
            self.assertEqual(packet["sourceHash"], "west")
            prepared = Chunks(target, packet["chunks"])
            mesh = packet["meshes"][0]
            self.assertEqual(prepared.read(mesh["buffer"], 4).tobytes(), vertex)
            self.assertEqual(prepared.read(mesh["indices"], 4).tobytes(), original_indices)
            bucket = packet["buckets"][0]
            self.assertEqual(bucket["count"], 1)
            self.assertEqual(prepared.read(bucket["spatial"], 4).tobytes(), samples[:20])
            self.assertEqual(struct.unpack_from("<4I", prepared.read(bucket["data"], 4), 64), tuple(colour))

            # Even when the full download is stalled, the second tree 900 m away
            # has its original transform, colour, bounds and all native LODs.
            tree = packet["buckets"][1]
            self.assertEqual(tree["count"], 2)
            self.assertEqual(tree["lods"], [bucket["mesh"], bucket["mesh"]])
            self.assertEqual(prepared.read(tree["spatial"], 4).tobytes(), samples)
            for row_index in range(2):
                self.assertEqual(struct.unpack_from("<4I", prepared.read(tree["data"], 4), 112*row_index+64), tuple(colour))
            parts = packet["transport"]["parts"]
            order = []
            for part in parts:
                blob = (target / part["file"]).read_bytes()
                self.assertEqual(hashlib.sha256(blob).hexdigest(), part["sha256"])
                self.assertEqual(sum(e["bytes"] for e in part["entries"]), len(blob))
                order.extend(e["index"] for e in part["entries"])
            self.assertEqual(order, [bucket["data"]["chunk"], mesh["buffer"]["chunk"], mesh["indices"]["chunk"]])

    def test_delta_stream_roundtrips_each_native_word_lane(self):
        for width in (2, 4, 32):
            unit = 2 if width == 2 else 4
            code = "H" if unit == 2 else "I"
            lanes = width // unit
            mask = (1 << (8*unit)) - 1
            words = [(v + i*17) & mask for v in (0, 1, mask, mask//2, mask//2+2, 7) for i in range(lanes)]
            raw = struct.pack("<" + code*len(words), *words)
            planes = gzip.decompress(delta_stream(raw, width))
            encoded = bytearray(len(raw))
            for lane in range(width):
                n = len(raw)//width
                encoded[lane::width] = planes[lane*n:(lane+1)*n]
            previous = [0]*lanes
            decoded = []
            for i, (z,) in enumerate(struct.iter_unpack("<"+code, encoded)):
                lane = i % lanes
                previous[lane] = (previous[lane] + ((z >> 1) ^ -(z & 1))) & mask
                decoded.append(previous[lane])
            self.assertEqual(decoded, words)
