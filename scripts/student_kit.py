"""Small canvas daypack fitted in the male player's bind pose. Coordinates are metres."""
import math
import struct


def add_daypack(doc, payload):
    fabric = [(.035, .058, .074), (.077, .117, .122), (.018, .028, .038),
              (.48, .20, .083), (.63, .59, .46)]
    parts = [[] for _ in fabric]
    faces = [[] for _ in fabric]

    def shell(material, rings):
        vertices = parts[material]
        first = len(vertices)
        width = len(rings[0])
        for row in rings:
            vertices.extend((x*1.12,y+.075,z+.030) for x,y,z in row)
        for j in range(len(rings) - 1):
            for k in range(width):
                a = first + j * width + k
                b = first + j * width + (k + 1) % width
                faces[material].extend([(a, b, a + width), (b, b + width, a + width)])

    def pouch(material, x, z, profile):
        def curve(a):
            return math.copysign(abs(a)**.69, a)
        rings = []
        for y, rx, rz in profile:
            rings.append([(x + rx * curve(math.cos(k*math.tau/36)), y,
                           z - rz * curve(math.sin(k*math.tau/36))) for k in range(36)])
        shell(material, rings)

    def band(material, path, width, depth):
        rings = []
        for i, (x,y,z) in enumerate(path):
            before, after = path[max(0,i-1)], path[min(len(path)-1,i+1)]
            dy, dz = after[1]-before[1], after[2]-before[2]
            size = math.hypot(dy,dz) or 1
            rings.append([(x+width*math.cos(a*math.tau/10),
                           y-depth*dz/size*math.sin(a*math.tau/10),
                           z+depth*dy/size*math.sin(a*math.tau/10)) for a in range(10)])
        # Cross-section order for this moving frame is opposite to pouch rings.
        shell(material, [list(reversed(row)) for row in rings])

    pouch(0, 0, -.173, [(1.035,.001,.001),(1.04,.081,.034),(1.059,.122,.058),
          (1.09,.135,.074),(1.19,.142,.086),(1.28,.131,.077),
          (1.34,.111,.058),(1.363,.085,.045),(1.374,.042,.028),(1.377,.001,.001)])
    pouch(1, 0, -.238, [(1.069,.001,.001),(1.077,.081,.016),
          (1.095,.113,.028),(1.153,.118,.032),(1.183,.109,.027),
          (1.194,.091,.022),(1.202,.001,.001)])
    # Raised binding around the main opening and a pair of zip pulls.
    track=[(-.129,1.115,-.219),(-.136,1.20,-.219),(-.127,1.275,-.217),
           (-.107,1.325,-.213),(-.076,1.349,-.208),(-.035,1.361,-.205),
           (0.,1.364,-.204),(.035,1.361,-.205),(.076,1.349,-.208),
           (.107,1.325,-.213),(.127,1.275,-.217),(.136,1.20,-.219),(.129,1.115,-.219)]
    band(2,track,.003,.003)
    for x,y,z in track[3:5]:
        band(3,[(x,y,z),(x-.003,y-.011,z-.004),(x-.007,y-.025,z-.007)],.0026,.002)
    for side in [-1,1]:
        path=[(side*x,y,z) for x,y,z in [(.099,1.09,-.16),(.135,1.125,-.088),
              (.138,1.156,-.010),(.128,1.196,.064),(.112,1.244,.097),
              (.105,1.325,.101),(.106,1.388,.074),(.113,1.437,.010),
              (.117,1.459,-.033),(.114,1.445,-.080),(.107,1.407,-.127),
              (.084,1.358,-.179)]]
        band(2,path,.018,.0055)
        band(1,path[4:11],.0195,.0065)
    band(2,[(-.044,1.362,-.169),(-.041,1.385,-.154),(-.029,1.398,-.149),
            (0,1.403,-.148),(.029,1.398,-.149),(.041,1.385,-.154),
            (.044,1.362,-.169)],.006,.005)
    # Contrasting bar tack, pocket zip, leather pull and woven tab.
    band(2,[(-.095,1.177,-.261),(-.059,1.181,-.266),(0,1.183,-.269),
            (.059,1.181,-.266),(.099,1.176,-.261)],.003,.0028)
    band(3,[(.077,1.181,-.269),(.078,1.171,-.274),(.082,1.154,-.275)],.0038,.0025)
    pouch(4,-.065,-.2635,[(1.12,.0002,.0002),(1.122,.013,.0018),
                          (1.132,.013,.0018),(1.134,.0002,.0002)])

    def accessor(values, fmt, dim, component, bounds=False):
        offset = len(payload)
        flat = [v for row in values for v in row]
        payload.extend(struct.pack('<'+str(len(flat))+fmt,*flat))
        view = len(doc['bufferViews'])
        doc['bufferViews'].append(dict(buffer=0,byteOffset=offset,byteLength=len(payload)-offset))
        payload.extend(bytes(-len(payload)%4))
        record = dict(bufferView=view,componentType=component,count=len(values),
                      type={1:'SCALAR',3:'VEC3',4:'VEC4'}[dim])
        if bounds:
            record.update(min=list(map(min,zip(*values))),max=list(map(max,zip(*values))))
        doc['accessors'].append(record)
        return len(doc['accessors'])-1

    joint = next(i for i,n in enumerate(doc['skins'][0]['joints'])
                 if doc['nodes'][n]['name']=='mixamorig:Spine2')
    primitives = []
    for i, (positions, triangles) in enumerate(zip(parts, faces)):
        norms = [[0.,0.,0.] for _ in positions]
        for a,b,c in triangles:
            u = [x-y for x,y in zip(positions[b],positions[a])]
            v = [x-y for x,y in zip(positions[c],positions[a])]
            normal = [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]
            for idx in (a,b,c):
                for k in range(3):
                    norms[idx][k] += normal[k]
        normals = [[x/(math.hypot(*n) or 1.) for x in n] for n in norms]
        material = len(doc['materials'])
        doc['materials'].append(dict(name='CampusPack'+str(i),doubleSided=True,pbrMetallicRoughness={
            'baseColorFactor':[*fabric[i],1],'metallicFactor':0,'roughnessFactor':.86}))
        n = len(positions)
        primitives.append(dict(attributes={
            'POSITION':accessor(positions,'f',3,5126,True),'NORMAL':accessor(normals,'f',3,5126),
            'JOINTS_0':accessor([(joint,0,0,0)]*n,'B',4,5121),
            'WEIGHTS_0':accessor([(1,0,0,0)]*n,'f',4,5126)},
            indices=accessor([(idx,) for tri in triangles for idx in tri],'H',1,5123),material=material))
    body = next(i for i,n in enumerate(doc['nodes']) if n['name']=='Body')
    siblings = next((n['children'] for n in doc['nodes'] if body in n.get('children',[])),None)
    if siblings is None:
        siblings = next(s['nodes'] for s in doc['scenes'] if body in s['nodes'])
    siblings.append(len(doc['nodes']))
    doc['nodes'].append(dict(name='Canvas_daypack',mesh=len(doc['meshes']),skin=0))
    doc['meshes'].append(dict(name='Canvas_daypack',primitives=primitives))
