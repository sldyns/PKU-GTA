"""Extract a small playable West Gate scene from the checked campus snapshot."""
from array import array
from collections import OrderedDict
from pathlib import Path
import gzip
import hashlib
import json
import struct
import subprocess
import sys

# Reuse the authored west gate and bridge at full detail. Begin streaming the
# rest of the campus well before the outer edge of this area.
WEST_XZ = (-459.5, -145.65)
WEST_RADIUS = 175
WEST_PREFETCH = 64


def encode(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode()


def _unshuffle(raw, width):
    if not width:
        return raw
    ordered = bytearray(len(raw))
    offset = 0
    for i in range(width):
        length = (len(raw) + width - i - 1) // width
        ordered[i::width] = raw[offset:offset + length]
        offset += length
    return ordered


class Chunks:
    def __init__(self, source, descriptors):
        self.source = source
        self.descriptors = descriptors
        self.cache = OrderedDict()
        self._pack_index = None
        self._chunk_buckets = None
        self._part_bytes = {}

    def _load_pack_index(self):
        if self._pack_index is not None:
            return
        self._pack_index = {}
        self._chunk_buckets = {}
        assets_dir = self.source.parents[1] if len(self.source.parents) >= 2 else self.source
        for candidate in sorted(assets_dir.glob("data-*.js")):
            head = candidate.read_text(encoding="utf-8", errors="ignore")
            if 'YY.SCENE_PACKAGE46' not in head:
                continue
            pos = head.find('"transport":')
            if pos < 0:
                continue
            tr, _ = json.JSONDecoder().raw_decode(head, pos + len('"transport":'))
            for part in tr.get("parts", []):
                off = 0
                for e in part.get("entries", []):
                    self._pack_index[e["index"]] = (part["file"], off, e["bytes"], e.get("codec", "legacy"), e.get("sha256"))
                    off += e["bytes"]
            break
        manifest_path = self.source / "manifest.json"
        if manifest_path.is_file():
            m = json.loads(manifest_path.read_bytes())
            for b in m.get("buckets", []):
                ci = b["data"]["chunk"]
                self._chunk_buckets.setdefault(ci, []).append(b)

    def _decode_from_pack(self, index, c):
        self._load_pack_index()
        entry = self._pack_index.get(index)
        if not entry:
            raise FileNotFoundError(f"Chunk not found on disk or in startup packs: {c['file']}")
        part_file, off, size, codec, entry_sha = entry
        if part_file not in self._part_bytes:
            if len(self._part_bytes) >= 2:
                self._part_bytes.clear()
            self._part_bytes[part_file] = (self.source / part_file).read_bytes()
        packed = self._part_bytes[part_file][off:off + size]
        if codec in ("gzip-meshopt-q3", "gzip-inst-v3"):
            if entry_sha and hashlib.sha256(packed).hexdigest() != entry_sha:
                raise ValueError(f"Starter v3 chunk hash mismatch: {c['file']}")
            local_decoder = Path(__file__).resolve().with_name("decode-v3-chunk.cjs")
            decoder = local_decoder if local_decoder.is_file() else Path(__file__).resolve().parents[1].with_name("pku") / "scripts/decode-v3-chunk.cjs"
            res = subprocess.run(["node", str(decoder), codec], input=packed, stdout=subprocess.PIPE, check=True)
            return bytearray(res.stdout), (codec == "gzip-meshopt-q3")
        inflated = gzip.decompress(packed)
        if codec == "legacy":
            return _unshuffle(inflated, c["shuffle"]), False
        delta_spec = {"gzip-u32x8-zigzag-v1": (4, 8), "gzip-u32-zigzag-v1": (4, 1), "gzip-u16-zigzag-v1": (2, 1)}
        if codec in delta_spec:
            unit, lanes = delta_spec[codec]
            unshuffled = _unshuffle(inflated, unit * lanes)
            fmt = "<H" if unit == 2 else "<I"
            arr = array("H" if unit == 2 else "I")
            arr.frombytes(unshuffled)
            if sys.byteorder != "little":
                arr.byteswap()
            mask = 0xFFFF if unit == 2 else 0xFFFFFFFF
            prev = [0] * lanes
            for i in range(len(arr)):
                z = arr[i]
                lane = i % lanes
                v = (prev[lane] + ((z >> 1) ^ -(z & 1))) & mask
                arr[i] = v
                prev[lane] = v
            if sys.byteorder != "little":
                arr.byteswap()
            return bytearray(arr.tobytes()), False
        if codec == "gzip-instance-columns-v1":
            unshuffled = _unshuffle(inflated, 4)
            words = array("I")
            words.frombytes(unshuffled)
            if sys.byteorder != "little":
                words.byteswap()
            for b in self._chunk_buckets.get(index, ()):
                rows = b["count"]
                if rows <= 1:
                    continue
                for r, width in ((b["data"], 28), (b["spatial"], 5)):
                    start = r["offset"] // 4
                    length = r["length"]
                    src = words[start:start + length]
                    for col in range(width):
                        col_base = col * rows
                        for j in range(rows):
                            words[start + j * width + col] = src[col_base + j]
            if sys.byteorder != "little":
                words.byteswap()
            return bytearray(words.tobytes()), False
        if codec == "gzip-meshopt-attributes-v1":
            alt = c["alternative"]
            decoder_js = (self.source / "meshopt_decoder.js").resolve().as_uri()
            js = (
                f"import {{MeshoptDecoder}} from {json.dumps(decoder_js)};"
                f"await MeshoptDecoder.ready;"
                f"const enc=new Uint8Array(Buffer.concat(await Array.fromAsync(process.stdin)));"
                f"const out=new Uint8Array({c['rawBytes']});"
                f"MeshoptDecoder.decodeVertexBuffer(out,{alt['count']},{alt['stride']},enc);"
                f"process.stdout.write(Buffer.from(out));"
            )
            res = subprocess.run(["node", "--input-type=module", "-e", js], input=inflated, stdout=subprocess.PIPE, check=True)
            return bytearray(res.stdout), False
        raise ValueError(f"Unsupported startup pack codec: {codec}")

    def read(self, ref, unit):
        index = ref["chunk"]
        if index not in self.cache:
            c = self.descriptors[index]
            path = self.source / c["file"]
            if not path.is_file():
                alt = Path(__file__).resolve().parents[1].with_name("pku") / "app/assets/runtime-v46/scene" / c["file"]
                if alt.is_file():
                    path = alt
            skip_raw_sha = False
            if path.is_file():
                raw = _unshuffle(gzip.decompress(path.read_bytes()), c["shuffle"])
            else:
                raw, skip_raw_sha = self._decode_from_pack(index, c)
            if len(raw) != c["rawBytes"] or (not skip_raw_sha and hashlib.sha256(raw).hexdigest() != c["sha256"]):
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
        blob = gzip.compress(data, compresslevel=9, mtime=0)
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


def delta_stream(raw, width):
    # Match the campus worker's signed differences of *integer words*. Positions,
    # normals, UVs and indices round-trip bit for bit, including float sign bits.
    unit = 2 if width == 2 else 4
    if len(raw) % width:
        return None
    lanes = width // unit
    words = array("H" if unit == 2 else "I")
    words.frombytes(raw)
    if sys.byteorder != "little":
        words.byteswap()
    mask = (1 << (8 * unit)) - 1
    sign = 1 << (8 * unit - 1)
    for lane in range(lanes):
        previous = 0
        for i in range(lane, len(words), lanes):
            current = words[i]
            delta = (current - previous) & mask
            words[i] = ((delta << 1) ^ -(delta >= sign)) & mask
            previous = current
    if sys.byteorder != "little":
        words.byteswap()
    data = words.tobytes()
    return gzip.compress(b"".join(data[i::width] for i in range(width)), compresslevel=9, mtime=0)


def west_transport(target, packet):
    # The two campus workers request the largest instance page first, then
    # alternate instance and mesh pages. Use their native sequential transport
    # to avoid a separate HTTP round trip for every entry on GitHub Pages.
    chunks = packet["chunks"]
    instances = {b["data"]["chunk"] for b in packet["buckets"]}
    rows = sorted(instances, key=lambda i: (-chunks[i]["rawBytes"], i))
    geometry = [i for i in range(len(chunks)) if i not in instances]
    order = []
    for i in range(max(len(rows), len(geometry))):
        if i < len(rows):
            order.append(rows[i])
        if i < len(geometry):
            order.append(geometry[i])

    source = Chunks(target, chunks)
    codecs = {32: "gzip-u32x8-zigzag-v1", 4: "gzip-u32-zigzag-v1", 2: "gzip-u16-zigzag-v1"}
    parts, entries, data = [], [], bytearray()

    def flush():
        if not entries:
            return
        sha = hashlib.sha256(data).hexdigest()
        name = "startup-" + sha[:24] + ".bin"
        (target / name).write_bytes(data)
        parts.append({"file": name, "sha256": sha, "bytes": len(data), "entries": list(entries)})
        entries.clear()
        data.clear()

    for index in order:
        c = chunks[index]
        blob = (target / c["file"]).read_bytes()
        codec = "legacy"
        if c["kind"] == "mesh" and c["shuffle"] in codecs:
            raw = source.read({"chunk": index, "offset": 0, "length": c["rawBytes"]}, 1)
            candidate = delta_stream(raw, c["shuffle"])
            if candidate is not None and len(candidate) <= len(blob) * .95:
                blob, codec = candidate, codecs[c["shuffle"]]
        if len(data) + len(blob) > 16 * 1024 * 1024:
            flush()
        data.extend(blob)
        entries.append({"index": index, "bytes": len(blob), "codec": codec})
    flush()
    return {"version": 1, "sourceHash": packet["sourceHash"], "parts": parts}


def build_west(source: Path, target: Path, lod_source=None, chunk_source=None, keep_chunks=True):
    m = json.loads((source / "manifest.json").read_bytes())
    source_meshes = m["meshes"]
    packed = Packed(target)
    chunks = Chunks(chunk_source or source, m["chunks"])
    selected = []
    for order, b in sorted(enumerate(m["buckets"]), key=lambda item: item[1]["spatial"]["chunk"]):
        spatial = chunks.read(b["spatial"], 4)
        # The full campus can take longer to stream than a ride to Weiming Lake.
        # Share each native tree mesh across all its instance rows from the first
        # frame, so moving past the local building radius never exposes a bare grove.
        rows = (range(b["count"]) if b.get("qualityRole") == "tree"
                else near_indices(spatial, WEST_XZ, WEST_RADIUS))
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
    packet["transport"] = west_transport(target, packet)
    if not keep_chunks:
        for c in packed.chunks:
            (target / c["file"]).unlink(missing_ok=True)
    blob = gzip.compress(encode(packet), compresslevel=6, mtime=0)
    stem = "game-west-" + hashlib.sha256(blob).hexdigest()[:16] + ".json.gz"
    (target / stem).write_bytes(blob)
    wire = sum(part["bytes"] for part in packet["transport"]["parts"])
    print(f"West Gate starter: {(wire + len(blob))/1048576:.1f} MiB from {len(buckets)} campus buckets")
    return stem
