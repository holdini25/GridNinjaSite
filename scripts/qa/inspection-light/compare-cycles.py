"""Independent CPU Cycles validation of the three direct-light fields.
Render a white diffuse receiver in its original metre frame. The framebuffer
stores irradiance / pi. Emitters use one unit of radiance before UI gain.
No appearance/poster or physical-performance approval is inferred.
"""
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector
import numpy as np


sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from guard import HERE, ROOT, RECIPE, digest, require, verify_source
sys.path.insert(0, str(HERE.parent))
from cycles_lab_contract import glb_read, sha256

SIZE = 128
SAMPLES = 1024
LIMIT = .02
LIMIT_16 = .006


def material(name, value, emitter=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    node = nodes.new('ShaderNodeEmission' if emitter else 'ShaderNodeBsdfDiffuse')
    node.inputs['Color'].default_value = (value, value, value, 1.0)
    if not emitter:
        node.inputs['Roughness'].default_value = 0
    mat.node_tree.links.new(node.outputs[0], nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
    return mat


def object_from_triangles(name, triangles, materials):
    mesh = bpy.data.meshes.new(name)
    indices = np.arange(triangles.shape[0] * 3).reshape(-1, 3)
    mesh.from_pydata(triangles.reshape(-1, 3).tolist(), [], indices.tolist())
    mesh.update()
    for m in materials:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def setup_scene(triangles):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = 2
    scene.cycles.device = 'CPU'
    scene.cycles.samples = SAMPLES
    scene.cycles.seed = 19
    scene.cycles.max_bounces = 1
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.sample_clamp_direct = 0
    scene.cycles.sample_clamp_indirect = 0
    scene.world = bpy.data.worlds.new('Black environment')
    scene.world.color = (0, 0, 0)
    scene.world.node_tree.nodes.clear()
    output = scene.world.node_tree.nodes.new('ShaderNodeOutputWorld')
    background = scene.world.node_tree.nodes.new('ShaderNodeBackground')
    background.inputs['Strength'].default_value = 0
    scene.world.node_tree.links.new(background.outputs[0], output.inputs['Surface'])
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = scene.render.resolution_y = SIZE
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filter_size = .5
    scene.render.use_persistent_data = True

    fixed = object_from_triangles('Stationary geometry', triangles,
                                   [material('Absorber', 0), material('Unit diffuse', 1)])
    # Select the six housing faces by metric extents, independently of the
    # per-vertex mask and original source indices.
    tol = .000001
    lower = np.array([.3175, 1.462, -.381])
    upper = np.array([.3525, 1.494, -.346])
    plug = np.all((np.abs(triangles - lower) < tol) | (np.abs(triangles - upper) < tol), axis=(1,2))
    require(plug.sum() == 12, 'Expected exactly twelve original plug triangles')
    for index in np.flatnonzero(plug):
        fixed.data.polygons[int(index)].material_index = 1
    camera = bpy.data.cameras.new('Receiver camera')
    camera.type = 'ORTHO'
    camera.clip_start = .00001
    scene.camera = bpy.data.objects.new(camera.name, camera)
    scene.collection.objects.link(scene.camera)
    return scene


def frame(scene, face):
    normal = face[0,0,1,:3]
    dx = face[0,-1,0,:3] - face[0,0,0,:3]
    dy = face[-1,0,0,:3] - face[0,0,0,:3]
    width, height = np.linalg.norm(dx), np.linalg.norm(dy)
    require(np.dot(np.cross(dx,dy),normal) > 0, 'Inverted receiver frame')
    basis = Matrix((dx / width, dy / height, normal)).transposed()
    camera = scene.camera
    camera.rotation_euler = basis.to_euler()
    camera.location = Vector((face[0,0,0,:3] + face[-1,-1,0,:3]) * .5 + normal * .002)
    camera.data.ortho_scale = max(width, height)
    scene.render.pixel_aspect_x = width / min(width, height)
    scene.render.pixel_aspect_y = height / min(width, height)


def candidate(source, report):
    manifest = json.loads((source/'release/manifest.json').read_bytes())
    rack, = [entry for entry in manifest['files'] if entry['file'] == 'rack.glb']
    payload = (source/'release/rack.glb').read_bytes()
    require(sha256(payload) == rack['sha256'], 'Rack checksum mismatch')
    doc, binary = glb_read(payload)
    receiver, = [mesh for mesh in doc['meshes'] if mesh['name'] == RECIPE['receiver']]
    p, = receiver['primitives']

    def read(index, dtype, columns):
        record = doc['accessors'][index]
        view = doc['bufferViews'][record['bufferView']]
        offset = view.get('byteOffset', 0)
        data = binary[offset:offset+view['byteLength']]
        require('byteStride' not in view and not record.get('byteOffset'), 'Unexpected candidate layout')
        return np.frombuffer(data, dtype=dtype).reshape(record['count'],columns)

    pos = read(p['attributes']['POSITION'], '<f4', 3)
    normal = read(p['attributes']['NORMAL'], '<f4', 3)
    field = read(p['attributes']['_GN_INSPECT'], 'u1', 4)
    indices = read(p['indices'], '<u2', 1).reshape(-1,3)
    require(sha256(field.tobytes()) == report['field']['fieldSha256'], 'Packed field checksum mismatch')
    scale = report['field']['normalization'] / RECIPE['radiance']
    data = field[:,:3].astype(np.float64) * scale / 255
    return pos, normal, field[:,3], indices, data


def raster(geometry, face):
    # Rasterize the candidate's actual indexed triangles and UNORM8 field,
    # independently of the baker's subdivision and interpolation routines.
    pos, normals, members, indices, data = geometry
    visible = (members == 255) & np.all(normals == face[0,0,1,:3], axis=1)
    tris = indices[np.all(visible[indices], axis=1)]
    origin = face[0,0,0,:3]
    axes = np.stack([face[0,-1,0,:3]-origin, face[-1,0,0,:3]-origin])
    xy = ((pos - origin) @ axes.T / (axes**2).sum(axis=1)) * SIZE
    image = np.full((SIZE,SIZE,3), np.nan)
    for tri in tris:
        a, b, c = xy[tri]
        x0, y0 = np.floor(xy[tri].min(axis=0)).astype(int).clip(0, SIZE)
        x1, y1 = np.ceil(xy[tri].max(axis=0)).astype(int).clip(0, SIZE)
        y, x = np.mgrid[y0:y1,x0:x1]
        matrix = np.stack([b-a,c-a])
        require(np.linalg.det(matrix) > 0, 'Inverted or degenerate triangle')
        st = (np.stack([x,y], axis=-1) + .5 - a) @ np.linalg.inv(matrix)
        uvw = np.concatenate([1-st.sum(axis=-1, keepdims=True), st], axis=-1)
        inside = np.min(uvw, axis=-1) >= -1e-6
        image[y[inside],x[inside]] = uvw[inside] @ data[tri]
    require(np.isfinite(image).all(), 'Missing receiver coverage')
    return image


def contact_mask(triangles, face):
    # Both original copper plates are opaque and black in the reference rig.
    # Composite their projected area too. Preserve the raw face error separately.
    mask = np.zeros((SIZE,SIZE), dtype=bool)
    if np.all(face[0,0,1,:3] == [0,0,1]):
        start, end = face[0,0,0,:3], face[-1,-1,0,:3]
        xy = start[:2] + np.outer((np.arange(SIZE)+.5)/SIZE, (end-start)[:2])
        x, y = np.meshgrid(xy[:,0], xy[:,1])
        for left in (.3245,.3365):
            low, high = np.array([left,1.471,-.3455]), np.array([left+.009,1.485,-.3455])
            require(np.all((abs(triangles-low)<1e-6) | (abs(triangles-high)<1e-6), axis=(1,2)).sum() == 2,
                    'Contact occluder moved')
            mask |= (x>=low[0]) & (x<=high[0]) & (y>=low[1]) & (y<=high[1])
    return mask


def rmse(difference, size):
    block = SIZE // size
    coarse = difference.reshape(size,block,size,block).mean(axis=(1,3))
    return float(np.mean(coarse**2)**.5)


def render(scene, path):
    require('FINISHED' in bpy.ops.render.render(), 'Cycles failed')
    bpy.data.images['Render Result'].save_render(str(path), scene=scene)
    image = bpy.data.images.load(str(path), check_existing=False)
    try:
        pixels = np.empty(SIZE*SIZE*4, dtype=np.float32)
        image.pixels.foreach_get(pixels)
        require(np.isfinite(pixels).all(), 'Invalid EXR samples')
        return math.pi * pixels.reshape(SIZE, SIZE, 4)[:,:,0]
    finally:
        bpy.data.images.remove(image)


def main():
    source, target = [Path(p).resolve() for p in sys.argv[sys.argv.index('--')+1:]]
    require(source.is_relative_to(ROOT/'build/qa') and target.is_relative_to(ROOT/'build/qa') and
            not target.exists(), 'Use private input and fresh private output')
    target.mkdir()
    report = json.loads((source/'derivative.json').read_bytes())
    verify_source()
    require(report['derivation']['recipeSha256'] == digest(HERE/'recipe.json'), 'Different emitter recipe')
    for name, sha in report['artifacts'].items():
        require(digest(source/name) == sha, 'Corrupt bake input')
    require(digest(source/'release/manifest.json') == report['manifestSha256'], 'Unexpected candidate manifest')
    triangles = np.fromfile(source/'triangles.bin', dtype='<f4').reshape(-1,3,3)
    probes = np.fromfile(source/'probes.bin', dtype='<f4').reshape(-1,2,4)[:6*289].reshape(6,17,17,2,4)
    geometry = candidate(source, report)
    faces = [(face, raster(geometry,face), contact_mask(triangles,face)) for face in probes]
    scene = setup_scene(triangles)
    emitter = material('Unit rectangular area emitter', 1, True)
    records = []
    for channel, lamp in enumerate(RECIPE['lights']):
        c, u, v = np.array(lamp)
        corners = np.array([c+u*s+v*t for s,t in [(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)]])
        light = object_from_triangles('Emitter', corners[[[0,1,2],[2,3,0]]], [emitter])
        light.visible_camera = False
        for i, (face, image, mask) in enumerate(faces):
            if np.min(face[0,0,1,:3]) < 0:
                require(np.max(image) == 0, 'Unexpected irradiation of an unlit face')
                continue
            frame(scene, face)
            path = target / f'face-{i}-source-{channel}.exr'
            reference = render(scene, path)
            raw = reference - image[:,:,channel]
            difference = reference - np.where(mask, 0, image[:,:,channel])
            records.append(dict(file=path.name, sha256=digest(path), meanIrradiance=float(reference.mean()),
                                rawSurfaceRMSE=rmse(raw,SIZE), visibleRMSE=rmse(difference,SIZE),
                                rms16=rmse(difference,16), rms8=rmse(difference,8),
                                p95=float(np.percentile(abs(difference),95)), maxError=float(abs(difference).max())))
        bpy.data.objects.remove(light, do_unlink=True)
    verify_source()
    passed = len(records) == 9 and all(0 < r['meanIrradiance'] and r['visibleRMSE'] <= LIMIT and
                                       r['rms16'] <= LIMIT_16 for r in records)
    result = dict(blender=bpy.app.version_string, device=scene.cycles.device, resolution=SIZE, samples=SAMPLES,
                  limit=LIMIT, limit16=LIMIT_16, passed=passed, blockedProbes=report['blockedProbes'],
                  scriptSha256=digest(Path(__file__)), source=report['manifestSha256'], records=records)
    (target/'comparison.json').write_text(json.dumps(result, indent=2, allow_nan=False)+'\n')
    print('GN_CYCLES_REFERENCE', json.dumps(records))
    require(passed, 'Receiver comparison failed')


if __name__ == '__main__':
    main()
