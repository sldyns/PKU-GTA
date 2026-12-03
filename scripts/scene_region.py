"""Extract a small playable West Gate scene from the checked campus snapshot."""
from collections import OrderedDict
from pathlib import Path
import gzip
import hashlib
import json
import struct

# Reuse the authored west gate and bridge at full detail. Begin streaming the
# rest of the campus well before the outer edge of this area.
WEST_XZ = (-459.5, -145.65)
WEST_RADIUS = 175
WEST_PREFETCH = 64


def encode(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode()


class Chunks:
    def __init__(self, source, descriptors):
        self.source = source
        self.descriptors = descriptors
        self.cache = OrderedDict()

    def read(self, ref, unit):
        index = ref["chunk"]
        if index not in self.cache:
            c = self.descriptors[index]
            raw = gzip.decompress((self.source / c["file"]).read_bytes())
            if c["shuffle"]:
                width = c["shuffle"]
                ordered = bytearray(len(raw))
                offset = 0
                for i in range(width):
                    length = (len(raw) + width - i - 1) // width
                    ordered[i::width] = raw[offset:offset + length]
                    offset += length
                raw = ordered
            if len(raw) != c["rawBytes"] or hashlib.sha256(raw).hexdigest() != c["sha256"]:
                raise ValueError(f"Starter source chunk failed verification: {c['file']}")
            self.cache[index] = raw
            if len(self.cache) > 12:
                self.cache.popitem(last=False)
        self.cache.move_to_end(index)
        offset = ref["offset"]
        return memoryview(self.cache[index])[offset:offset + int(ref["length"] * unit)]


class Packed:
    def __init__(self, target):
        self.target = target
        self.chunks = []
        self.raw = bytearray()
        self.layout = None

    def add(self, kind, data, count, shuffle):
        layout = (kind, shuffle)
        if self.layout != layout or len(self.raw) + len(data) > 5 * 1024 * 1024:
            self.flush()
        self.layout = layout
        offset = len(self.raw)
        self.raw.extend(data)
        return {"chunk": len(self.chunks), "offset": offset, "length": count}

    def flush(self):
        if not self.raw:
            return
        kind, shuffle = self.layout
        raw = self.raw
        sha = hashlib.sha256(raw).hexdigest()
        data = b"".join(raw[i::shuffle] for i in range(shuffle)) if shuffle else raw
        blob = gzip.compress(data, compresslevel=5, mtime=0)
        key = "west-" + sha[:24]
        name = key + ".bin.gz"
        (self.target / name).write_bytes(blob)
        self.chunks.append({"kind": kind, "key": key, "file": name, "bytes": len(blob),
                            "rawBytes": len(raw), "sha256": sha, "shuffle": shuffle})
        self.raw = bytearray()


def near_indices(spatial, center, radius):
    cx, cz = center
    return [i for i, (x, _, z, extent, _) in enumerate(struct.iter_unpack("<5f", spatial))
            if (x - cx) ** 2 + (z - cz) ** 2 <= (radius + extent) ** 2]


def region_lod(scene, meshes, source, target):
    if not source:
        return None
    catalog = json.loads((source / "catalog.json").read_bytes())
    if catalog.get("scene") != scene:
        return None
    original = (source / "indices.bin").read_bytes()
    data = bytearray()
    records = {}
    for mesh in meshes:
        key = mesh["hash"]
        entry = catalog["records"].get(key)
        if entry is None or key in records:
            continue
        out = []
        for i in range(0, len(entry), 4):
            offset, count, width, error = entry[i:i + 4]
            out.extend((len(data), count, width, error))
            data.extend(original[offset:offset + count * width])
            data.extend(bytes((-len(data)) % 4))
        records[key] = out
    blob = gzip.compress(data, compresslevel=5, mtime=0)
    name = "west-lod-" + hashlib.sha256(blob).hexdigest()[:20] + ".bin.gz"
    (target / name).write_bytes(blob)
    return {"file": name, "bytes": len(data), "records": records}


def build_west(source: Path, target: Path, lod_source=None):
    m = json.loads((source / "manifest.json").read_bytes())
    source_meshes = m["meshes"]
    packed = Packed(target)
    chunks = Chunks(source, m["chunks"])
    selected = []
    for order, b in sorted(enumerate(m["buckets"]), key=lambda item: item[1]["spatial"]["chunk"]):
        spatial = chunks.read(b["spatial"], 4)
        rows = near_indices(spatial, WEST_XZ, WEST_RADIUS)
        if not rows and b["count"] == 1 and b["key"].startswith("water-"):
            # Preserve the shared map's water surfaces throughout the walk.
            data = chunks.read(b["data"], 4)
            if struct.unpack_from("<f", data, 80)[0] == 4:
                rows = [0]
        if rows:
            selected.append((order, b, rows))
    selected.sort()
    ids = sorted({i for _, b, _ in selected for i in [b["mesh"], *b.get("lods", [])]})
    remap = {old: i for i, old in enumerate(ids)}
    meshes = [dict(source_meshes[i]) for i in ids]
    for field in ("buffer", "indices"):
        for mesh in sorted((item for item in meshes if item.get(field)),
                           key=lambda item: item[field]["chunk"]):
            ref = mesh[field]
            unit = 2 if field == "indices" and mesh["indexType"] == "uint16" else 4
            shuffle = 32 if field == "buffer" else unit
            mesh[field] = packed.add("mesh", chunks.read(ref, 4), ref["length"], shuffle)
        packed.flush()

    buckets = []
    instances = triangles = 0
    for _, source_bucket, rows in selected:
        b = dict(source_bucket)
        b["count"] = len(rows)
        b["mesh"] = remap[b["mesh"]]
        if b.get("lods"):
            b["lods"] = [remap[i] for i in b["lods"]]
        data = bytearray(chunks.read(b["data"], 4))
        # Decode compact display colours exactly as the upstream worker does
        # before extracting the selected rows.
        runs = b.pop("finishRuns", [])
        for i in range(0, len(runs), 3):
            start, count, colour = runs[i:i + 3]
            for row in range(start, start + count):
                struct.pack_into("<4I", data, row * 112 + 64, *m["siteColours"][colour])
        for key, raw, width in (("data", data, 112),
                                ("spatial", chunks.read(b["spatial"], 4), 20)):
            kept = b"".join(raw[row * width:(row + 1) * width] for row in rows)
            b[key] = packed.add("instances", kept, len(kept) // 4, 4)
            b[key + "Hash"] = hashlib.sha256(kept).hexdigest()
        instances += len(rows)
        triangles += len(rows) * meshes[b["mesh"]]["vertexCount"] // 3
        buckets.append(b)
    packed.flush()
    total = sum(c["bytes"] for c in packed.chunks)
    packet = {
        "version": m["version"],
        "normalTransformFormat194": m["normalTransformFormat194"],
        "sourceHash": m["sourceHash"],
        "siteColours": [],
        "atlas": m["atlas"],
        "stats": {"instances": instances, "triangles": triangles},
        "packedStats": {"compressedBytes": total},
        "region": {"center": WEST_XZ, "radius": WEST_RADIUS, "prefetch": WEST_PREFETCH},
        "meshes": meshes,
        "buckets": buckets,
        "chunks": packed.chunks,
        "lod": region_lod(m["sourceHash"], meshes, lod_source, target),
    }
    blob = gzip.compress(encode(packet), compresslevel=6, mtime=0)
    stem = "game-west-" + hashlib.sha256(blob).hexdigest()[:16] + ".json.gz"
    (target / stem).write_bytes(blob)
    print(f"West Gate starter: {(total + len(blob))/1048576:.1f} MiB from {len(buckets)} campus buckets")
    return stem
