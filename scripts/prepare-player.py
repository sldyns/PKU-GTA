"""Build the playable rig, wardrobe, face atlas and locomotion from a pinned actor."""
import copy
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
from student_kit import add_daypack

src = Path(sys.argv[1]).read_bytes()
actors = {'8f4a07abd526c5bbd06ecedeea939ef493d513deeb49861d26b59a6ab5ae4e36':'classmate',
          '88b282a080bc1d35d17f9b428afdd14404abda84e0f651424db4fa7e1dbb6ce5':'visitor',
         '7246b4e2c7d1579fce6b53f223d133109a98c0243fda619a983f069460ecfe53':'student'}
actor = actors[hashlib.sha256(src).hexdigest()]
if sys.argv[2:] == ['--athlete'] and actor == 'student':
    actor = 'athlete'
length, = struct.unpack_from('<I', src, 12)
doc = json.loads(src[20:20 + length])
binary = src[28 + length:]
out = copy.deepcopy(doc)
for key in ['meshes','materials','textures','images','bufferViews','accessors']:
    out[key] = []
cache = {}
payload = bytearray()
def fit_player_face():
    """Fit the cheeks, chin and nose in bind space and bake a relaxed expression."""
    head = next(n for n in doc['nodes'] if n['name'] == 'Body')
    mesh = doc['meshes'][head['mesh']]
    src = mesh['primitives'][0]
    base = out['accessors'][cache['accessors',src['attributes']['POSITION']]]
    offset = out['bufferViews'][base['bufferView']]['byteOffset'] + base.get('byteOffset',0)
    names = mesh['extras']['targetNames']
    expression = {'mouthSmileLeft':.54, 'mouthSmileRight':.48,
                  'cheekSquintLeft':.12, 'cheekSquintRight':.12,
                  'eyeBlinkLeft':.12, 'eyeBlinkRight':.12}
    deltas = []
    for name,weight in expression.items():
        accessor = doc['accessors'][src['targets'][names.index(name)]['POSITION']]
        view = doc['bufferViews'][accessor['bufferView']]
        deltas.append((view.get('byteOffset',0)+accessor.get('byteOffset',0),weight))
    low,high = [math.inf]*3,[-math.inf]*3
    for i in range(base['count']):
        x,y,z = struct.unpack_from('<3f',payload,offset+i*12)
        jaw = math.exp(-((y-1.600)/.026)**2)*min(1,max(0,(z+.01)/.07))
        chin = math.exp(-((y-1.580)/.020)**2-(x/.039)**2)
        bridge = math.exp(-((y-1.659)/.023)**2-(x/.012)**2)*min(1,max(0,(z-.09)/.025))
        point = [x*(1+.065*jaw), y-.0017*chin, z+.0037*chin+.003*bridge]
        for start,weight in deltas:
            delta = struct.unpack_from('<3f',binary,start+i*12)
            for k in range(3):
                point[k] += weight*delta[k]
        struct.pack_into('<3f',payload,offset+i*12,*point)
        for k in range(3):
            low[k],high[k] = min(low[k],point[k]),max(high[k],point[k])
    base.update(min=low,max=high)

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
    elif key == 'images' and actor == 'student' and item['name'] == 'm008_head_color':
        face = (Path(__file__).resolve().parents[1] / 'art/actors/source/peng-face.webp').read_bytes()
        item['bufferView'] = len(out['bufferViews'])
        out['bufferViews'].append(dict(buffer=0, byteOffset=len(payload), byteLength=len(face)))
        payload.extend(face)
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
outfit = {'Body', 'Hair', 'Skin_shirt', 'Top_shirt', 'Trousers', 'Shoes'} if actor == 'student' else {'Body', 'Hair', 'Skin_original', 'Outfit_original'}
if actor in {'athlete','classmate'}:
    outfit = {'Body', 'Hair', 'Top_tee', 'Skin_tee', 'Trousers', 'Shoes'}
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
    fit_player_face()
    add_daypack(out, payload)
    palette = {'Top_shirt':[.64,.66,.54,1], 'Trousers':[.047,.069,.082,1]}
    for material in out['materials']:
        if material['name'] in palette:
            material['pbrMetallicRoughness']['baseColorFactor'] = palette[material['name']]
out['buffers'] = [{'byteLength':len(payload)}]
raw = json.dumps(out, separators=(',',':')).encode()
raw += b' ' * (-len(raw) % 4)
target = Path(__file__).resolve().parents[1] / f'art/actors/{actor}.glb'
target.write_bytes(struct.pack('<4sIIII',b'glTF',2,len(raw)+len(payload)+28,len(raw),0x4e4f534a)+raw+struct.pack('<II',len(payload),0x004e4942)+payload)
