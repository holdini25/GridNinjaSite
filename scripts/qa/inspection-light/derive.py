"""Build a private rack inspection-light derivative on an Apple ray-tracing GPU.
Never edits registered assets or the Blender source. All coordinates are glTF metres.
"""
from collections import defaultdict
from io import BytesIO
import json
import math
import os
from pathlib import Path
import struct
import subprocess
import sys
import time

from PIL import Image
from guard import HERE, ROOT, RECIPE, SOURCE, exclusive, require, verify_source

sys.path.insert(0, str(HERE.parent))
from cycles_lab_contract import canonical, glb_write, load_release, sha256

MEMBERS = range(216, 240)  # six flat faces on the parked service plug, not the cable
GRID = 16
SIDE = GRID + 1
TILE = 24                 # central 24² of a reserved 32² ORM tile
SENTINELS = 3
SOURCE_FILES = ('Bake.swift', 'Inspection.metal', 'derive.py')


def tools_hash():
    return sha256(canonical({name: sha256((HERE / name).read_bytes()) for name in SOURCE_FILES}))


def glb(name):
    _, doc, binary, _ = load_release(SOURCE, RECIPE['parentManifestSha256'], name)
    return doc, [binary[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in doc['bufferViews']]


def read(doc, chunks, i):
    a = doc['accessors'][i]
    view = doc['bufferViews'][a['bufferView']]
    fmt = '<' + {'SCALAR': '', 'VEC3': '3', 'VEC2': '2'}[a['type']] + {5126: 'f', 5123: 'H', 5125: 'I', 5121: 'B'}[a['componentType']]
    require(view.get('byteStride', struct.calcsize(fmt)) == struct.calcsize(fmt) and
            not a.get('byteOffset') and not a.get('normalized'), 'Unexpected packed attribute')
    values = list(struct.iter_unpack(fmt, chunks[a['bufferView']]))
    require(len(values) == a['count'], 'Incorrect GLB attribute count')
    return values


def pack_glb(doc, chunks):
    result = bytearray()
    for v, data in zip(doc['bufferViews'], chunks, strict=True):
        result.extend(b'\0' * (-len(result) % 4))
        v.update(byteOffset=len(result), byteLength=len(data))
        result.extend(data)
    return glb_write(doc, bytes(result))


def primitive(doc):
    mesh, = [m for m in doc['meshes'] if m['name'] == RECIPE['receiver']]
    p, = mesh['primitives']
    return p


def triangles(doc, chunks, p):
    indices = [i for i, in read(doc, chunks, p['indices'])]
    return [indices[i:i+3] for i in range(0, len(indices), 3)]


def geometry(doc, chunks):
    # Trace only permanent occluders. In particular no door, cutaway panel,
    # service tray, procedural LED, animation or selection proxy enters the bake.
    data = bytearray()
    for n in doc['nodes']:
        if n.get('extras', {}).get('gnId') not in {'GN_RACK_FRAME', 'GN_RACK_POWER', 'GN_RACK_SERVERS'}:
            continue
        for i in n['children']:
            item = doc['nodes'][i]
            if 'mesh' not in item:
                continue
            for ancestor in (n, item):
                require(not any(k in ancestor for k in ('translation', 'rotation', 'scale', 'matrix')), 'Expected identity transform')
            for p in doc['meshes'][item['mesh']]['primitives']:
                position = read(doc, chunks, p['attributes']['POSITION'])
                for tri in triangles(doc, chunks, p):
                    for vertex in tri:
                        data.extend(struct.pack('<3f', *position[vertex]))
    return bytes(data)


def faces(doc, chunks):
    p = primitive(doc)
    normal = read(doc, chunks, p['attributes']['NORMAL'])
    position = read(doc, chunks, p['attributes']['POSITION'])
    groups = defaultdict(list)
    for i in MEMBERS:
        groups[normal[i]].append(i)
    require(len(groups) == 6 and len(position) == 612, 'Expected isolated plug housing')
    for n, group in groups.items():
        require(len(group) == 4 and sum(abs(c) for c in n) == 1, 'Unexpected receiver normal')
        axis = next(i for i, c in enumerate(n) if c)
        u, v = (axis + 1) % 3, (axis + 2) % 3
        if n[axis] < 0:
            u, v = v, u
        corners = sorted(group, key=lambda j: (position[j][v], position[j][u]))
        start, end = position[corners[0]], position[corners[3]]
        yield n, corners, start, end, u, v


def point(face, x, y):
    _, _, start, end, u, v = face
    p = list(start)
    p[u] += (end[u] - start[u]) * x
    p[v] += (end[v] - start[v]) * y
    return p


def coordinates(face):
    # Put the existing sample budget at the two 9 x 14 mm contact rims.
    # The same coordinates drive both the GPU probes and the final triangles.
    normal, _, start, end, u, v = face
    if normal != (0, 0, 1):
        return [[i / GRID for i in range(SIDE)]] * 2
    axes = []
    for axis, knots in zip((u, v), RECIPE['frontKnotsMm'], strict=True):
        require(len(knots) == SIDE and knots[0] == 0 and all(a < b for a, b in zip(knots, knots[1:])) and
                abs((end[axis] - start[axis])*1000 - knots[-1]) < .001, 'Invalid receiver coordinates')
        axes.append([k / knots[-1] for k in knots])
    return axes


def probes(doc, chunks):
    for face in faces(doc, chunks):
        xs, ys = coordinates(face)
        for y in ys:
            for x in xs:
                yield point(face, x, y), face[0]
    front, = [f for f in faces(doc, chunks) if f[0] == (0, 0, 1)]
    for y in range(TILE):
        for x in range(TILE):
            yield point(front, (x + .5) / TILE, (y + .5) / TILE), front[0]
    # One positive-axis probe per lit face, inside the closed housing. All
    # lamps lie outside. These detect backface culling or a broken BLAS.
    for n in ((1, 0, 0), (0, 1, 0), (0, 0, 1)):
        yield (.335, 1.478, -.3635), n


def prepare(folder):
    doc, chunks = glb('rack.glb')
    (folder / 'triangles.bin').write_bytes(geometry(doc, chunks))
    (folder / 'probes.bin').write_bytes(b''.join(struct.pack('<4f4f', *p, 0, *n, 0) for p, n in probes(doc, chunks)))
    (folder / 'lights.bin').write_bytes(b''.join(struct.pack('<4f', *v, 0) for light in RECIPE['lights'] for v in light))
    env = dict(os.environ, DEVELOPER_DIR='/Applications/Xcode.app/Contents/Developer')
    for args in [
        ['metal', '-c', HERE / 'Inspection.metal', '-o', 'Inspection.air'],
        ['metallib', 'Inspection.air', '-o', 'Inspection.metallib'],
        ['swiftc', '-O', HERE / 'Bake.swift', '-o', 'bake'],
    ]:
        subprocess.run(['xcrun', *args], env=env, cwd=folder, check=True, timeout=120)


def error(values, step, axes):
    # Sample both barycentric triangles of each patch at dense reference points.
    xs, ys = axes
    total = 0
    for y in range(SIDE):
        for x in range(SIDE):
            x0, y0 = min(x // step * step, GRID - step), min(y // step * step, GRID - step)
            s = (xs[x] - xs[x0]) / (xs[x0 + step] - xs[x0])
            t = (ys[y] - ys[y0]) / (ys[y0 + step] - ys[y0])
            a = y0 * SIDE + x0
            b, c, d = a + step, a + step * SIDE, a + step * (SIDE + 1)
            weights = [(a, 1-s-t), (b, s), (c, t)] if s+t <= 1 else [(d, s+t-1), (c, 1-s), (b, 1-t)]
            for channel in range(3):
                interp = sum(values[i][channel] * w for i, w in weights)
                total += (values[y * SIDE + x][channel] - interp)**2
    return math.sqrt(total / (SIDE * SIDE * 3))


def refine(doc, chunks, field):
    p = primitive(doc)
    attrs = p['attributes']
    original = triangles(doc, chunks, p)
    keep = [tri for tri in original if not any(i in MEMBERS for i in tri)]
    require(len(keep) + 12 == len(original) and all(
        not any(i in MEMBERS for i in tri) or all(i in MEMBERS for i in tri) for tri in original
    ), 'Receiver shares geometry with other surfaces')
    pos, normals, uvs, ids = [read(doc, chunks, attrs[k]) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0', '_GN_EQUIPMENT_ID')]
    irradiance = [(0, 0, 0, 0)] * len(pos)
    peak = max(max(row[:3]) for row in field[:6*SIDE*SIDE])
    require(0 < peak <= math.pi, 'Unphysical irradiance')
    stats = []
    for face_number, face in enumerate(faces(doc, chunks)):
        n, (a, b, c, d), *_ = face
        require(all(uvs[i] == (464/512, 48/512) and ids[i] == (5,) for i in (a,b,c,d)),
                'Unexpected receiver material or owner')
        values = [[v/peak for v in row[:3]] for row in field[face_number*SIDE*SIDE:(face_number+1)*SIDE*SIDE]]
        # Refine only faces whose unmodified triangle interpolation fails.
        axes = coordinates(face)
        xs, ys = axes
        step = next(s for s in (16, 8, 4, 2, 1) if error(values, s, axes) <= .01)
        stats.append(dict(normal=n, divisions=GRID//step, initialRMSE=error(values, GRID, axes),
                          finalRMSE=error(values, step, axes)))
        vertices = {(0, 0): a, (GRID, 0): b, (0, GRID): c, (GRID, GRID): d}
        for y in range(0, SIDE, step):
            for x in range(0, SIDE, step):
                if (x, y) not in vertices:
                    vertices[x, y] = len(pos)
                    pos.append(point(face, xs[x], ys[y]))
                    normals.append(n)
                    ids.append(ids[a])
                    uvs.append(uvs[a])
                    irradiance.append(None)
                index = vertices[x, y]
                if n == (0, 0, 1):
                    uvs[index] = ((484 + TILE*xs[x])/512, (4 + TILE*ys[y])/512)
                irradiance[index] = tuple(round(v*255) for v in values[y*SIDE+x]) + (255,)
                if x and y:
                    i, j, k = vertices[x-step, y-step], vertices[x, y-step], vertices[x-step, y]
                    keep.extend([[i, j, k], [k, j, index]])
    for accessor, items, fmt in [(attrs['POSITION'], pos, '<3f'), (attrs['NORMAL'], normals, '<3f'),
                                 (attrs['TEXCOORD_0'], uvs, '<2f'), (attrs['_GN_EQUIPMENT_ID'], ids, '<f'),
                                 (p['indices'], [(i,) for tri in keep for i in tri], '<H')]:
        record = doc['accessors'][accessor]
        record['count'] = len(items)
        chunks[record['bufferView']] = b''.join(struct.pack(fmt, *item) for item in items)
    packed = b''.join(bytes(row) for row in irradiance)
    attrs['_GN_INSPECT'] = len(doc['accessors'])
    doc['accessors'].append(dict(bufferView=len(chunks), componentType=5121, type='VEC4', count=len(pos), normalized=True))
    doc['bufferViews'].append(dict(buffer=0, target=34962))
    chunks.append(packed)
    return dict(normalization=peak * RECIPE['radiance'], faces=stats, vertices=len(pos), fieldSha256=sha256(packed),
                newTriangles=len(keep)-len(original), packedBytes=len(packed))


def contact_tile(doc, chunks, tile):
    # Prove exclusive ownership against *triangle* UV extents, including the
    # four-pixel gutter, before assigning these UVs on the rack.
    for mesh in doc['meshes']:
        for p in mesh['primitives']:
            if 'TEXCOORD_0' not in p['attributes']:
                continue
            uv = read(doc, chunks, p['attributes']['TEXCOORD_0'])
            for tri in triangles(doc, chunks, p):
                require(max(uv[i][0] for i in tri) < 480/512 or min(uv[i][1] for i in tri) > 32/512,
                        'Shared atlas region has an existing owner')
    image, = [i for i in doc['images'] if i['name'] == 'surface-orm']
    index = image['bufferView']
    atlas = Image.open(BytesIO(chunks[index]))
    require(atlas.mode == 'RGBA' and atlas.size == (512, 512), 'Unexpected ORM format')
    _, roughness, metal, alpha = atlas.getpixel((464, 48))
    for y in range(32):
        for x in range(32):
            i = max(0, min(TILE-1, y-4)) * TILE + max(0, min(TILE-1, x-4))
            ao = round(255 * tile[i][3])
            atlas.putpixel((480+x, y), (ao, roughness, metal, alpha))
    result = BytesIO()
    atlas.save(result, format='PNG', compress_level=9)
    chunks[index] = result.getvalue()
    return sha256(chunks[index])


def validate_field(field):
    require(len(field) == 6 * SIDE * SIDE + TILE * TILE + SENTINELS, 'Native field length mismatch')
    require(all(all(math.isfinite(v) and 0 <= v <= math.pi for v in row) and row[3] <= 1 for row in field),
            'Invalid visibility')
    require(all(row[:3] == (0, 0, 0) for row in field[-SENTINELS:]), 'Light leak through closed housing')
    for i in range(6):
        samples = field[i*SIDE*SIDE:(i+1)*SIDE*SIDE]
        require(all(max(row[channel] for row in samples) > 0 for channel in range(3)) if i in (0, 3, 5)
                else all(row[:3] == (0, 0, 0) for row in samples), 'Invalid receiver orientation or irradiation')
    tile = field[6*SIDE*SIDE:-SENTINELS]
    require(min(q[3] for q in tile) < .25 and max(q[3] for q in tile) > .95, 'No visible contact')
    return tile


def stage(folder, compile_seconds, trace_origin=None):
    field = list(struct.iter_unpack('<4f', (folder / 'field.bin').read_bytes()))
    tile = validate_field(field)
    manifest = json.loads((SOURCE / 'manifest.json').read_bytes())
    manifest['release'] = RECIPE['release']
    manifest['source']['derivation'] = dict(kind='gltf-surface-derivative.v1',
        parentRelease=RECIPE['parentRelease'], parentManifestSha256=RECIPE['parentManifestSha256'],
        recipeSha256=sha256((HERE / 'recipe.json').read_bytes()), toolSha256=tools_hash())
    candidate = folder / 'release'
    candidate.mkdir()
    for file in manifest['files']:
        name = file['file']
        src = (SOURCE / name).read_bytes()
        require(sha256(src) == file['sha256'], 'Corrupt source asset')
        data = src
        # Even a free tile changes coarse mip averages. Keep both the overview
        # and cooler byte-identical, including their parent ORM images.
        if name == 'rack.glb':
            doc, chunks = glb(name)
            orm_hash = contact_tile(doc, chunks, tile)
            stats = refine(doc, chunks, field)
            target = manifest['specimens']['rack']['profile']['surfaces']
            target.update(pipeline='pbr-semantic-inspection-v1', inspectionLight={
                'version': 1, 'attribute': '_GN_INSPECT', 'normalization': stats['normalization'],
                'gain': RECIPE['gain'], 'maxDirectionalMix': .18})
            data = pack_glb(doc, chunks)
        file.update(bytes=len(data), sha256=sha256(data))
        (candidate / name).write_bytes(data)
    payload = (json.dumps(manifest, indent=2, ensure_ascii=False) + '\n').encode()
    (candidate / 'manifest.json').write_bytes(payload)
    report = dict(derivation=manifest['source']['derivation'], field=stats, blockedProbes=SENTINELS,
                  preparationAndCompileSeconds=compile_seconds,
                  manifestSha256=sha256(payload), ormSha256=orm_hash,
                  native=json.loads((folder / 'metal.json').read_bytes()),
                  artifacts={p.name: sha256(p.read_bytes()) for p in folder.glob('*.bin')})
    if trace_origin is not None:
        report['traceOrigin'] = trace_origin
    (folder / 'derivative.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))


def main():
    folder = Path(sys.argv[1]).resolve()
    require(folder.is_relative_to(ROOT / 'build/qa') and not folder.exists(), 'Fresh private QA directory required')
    folder.mkdir(parents=True)
    verify_source()
    before = tools_hash()
    start = time.perf_counter()
    prepare(folder)
    elapsed = time.perf_counter() - start
    with exclusive('metal-ray-tracing'):
        env = dict(os.environ, GN_CAPTURE_BAKE='0', DEVELOPER_DIR='/Applications/Xcode.app/Contents/Developer')
        subprocess.run([folder / 'bake', str(RECIPE['samples'])], cwd=folder, env=env, check=True, timeout=60)
    verify_source()
    require(before == tools_hash(), 'Authoring sources changed during bake')
    stage(folder, elapsed)


if __name__ == '__main__':
    main()
