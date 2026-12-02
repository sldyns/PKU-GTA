"""Extract the original outfit and locomotion without re-encoding geometry or images."""
import copy
import hashlib
import json
from pathlib import Path
import struct
import sys

src = Path(sys.argv[1]).read_bytes()
actors = {'88b282a080bc1d35d17f9b428afdd14404abda84e0f651424db4fa7e1dbb6ce5':'visitor',
         '8f4a07abd526c5bbd06ecedeea939ef493d513deeb49861d26b59a6ab5ae4e36':'student'}
actor = actors[hashlib.sha256(src).hexdigest()]
length, = struct.unpack_from('<I', src, 12)
doc = json.loads(src[20:20 + length])
binary = src[28 + length:]
out = copy.deepcopy(doc)
for key in ['meshes','materials','textures','images','bufferViews','accessors']:
    out[key] = []
cache = {}
payload = bytearray()
def take(key, idx):
    token = (key, idx)
    if token in cache:
        return cache[token]
    item = copy.deepcopy(doc[key][idx])
    result = cache[token] = len(out[key])
    out[key].append(item)
    if key == 'bufferViews':
        p = item.get('byteOffset', 0)
        item['byteOffset'] = len(payload)
        payload.extend(binary[p:p + item['byteLength']])
        payload.extend(bytes(-len(payload) % 4))
    elif key in ['images','accessors']:
        item['bufferView'] = take('bufferViews',item['bufferView'])
    elif key == 'textures':
        tex = item['extensions']['EXT_texture_webp']
        tex['source'] = take('images',tex['source'])
    elif key == 'materials':
        for group in [item, item.get('pbrMetallicRoughness',{})]:
            for name, value in group.items():
                if name.endswith('Texture'):
                    value['index'] = take('textures',value['index'])
    elif key == 'meshes':
        item.pop('weights',None)
        item.pop('extras',None)
        for p in item['primitives']:
            p.pop('targets',None)
            p['indices'] = take('accessors',p['indices'])
            p['attributes'] = {k:take('accessors',v) for k,v in p['attributes'].items()}
            p['material'] = take('materials',p['material'])
    return result
outfit = {'Body', 'Hair', 'Skin_tee', 'Top_tee', 'Trousers', 'Shoes'} if actor == 'student' else {'Body', 'Hair', 'Skin_original', 'Outfit_original'}
for node in out['nodes']:
    if 'mesh' in node:
        if node['name'] in outfit:
            node['mesh'] = take('meshes',node['mesh'])
        else:
            for k in ['mesh','skin','weights']:
                node.pop(k,None)
for s in out['skins']:
    s['inverseBindMatrices'] = take('accessors',s['inverseBindMatrices'])
out['animations'] = [a for a in out['animations'] if a['name'] in ['Idle','Walk']]
for clip in out['animations']:
    for s in clip['samplers']:
        for k in ['input','output']:
            s[k] = take('accessors',s[k])
if actor == 'student':
    top = next(m for m in out['materials'] if m['name'] == 'Top_tee')
    top['pbrMetallicRoughness']['baseColorFactor'] = [.29, .035, .052, 1]
    trousers = next(m for m in out['materials'] if m['name'] == 'Trousers')
    trousers['pbrMetallicRoughness']['baseColorFactor'] = [.045, .068, .105, 1]
out['buffers'] = [{'byteLength':len(payload)}]
raw = json.dumps(out, separators=(',',':')).encode()
raw += b' ' * (-len(raw) % 4)
target = Path(__file__).resolve().parents[1] / f'art/actors/{actor}.glb'
target.write_bytes(struct.pack('<4sIIII',b'glTF',2,len(raw)+len(payload)+28,len(raw),0x4e4f534a)+raw+struct.pack('<II',len(payload),0x004e4942)+payload)
