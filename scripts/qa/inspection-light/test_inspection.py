"""GPU-free contracts for the v12 to v13 derivative."""
from io import BytesIO
import math
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image, ImageChops

import derive as bake
import guard
from benchmark import trace_devices


def field_fixture():
    light = (.1, .2, .4, 1.)
    dark = (0., 0., 0., 1.)
    field = [row for row in [light, dark, dark, light, dark, light] for _ in range(bake.SIDE**2)]
    field.extend((0., 0., 0., i / (bake.TILE**2-1)) for i in range(bake.TILE**2))
    return field + [dark] * bake.SENTINELS


class InspectionTests(unittest.TestCase):
    def setUp(self):
        self.doc, self.chunks = bake.glb('rack.glb')

    def test_release_and_master_identity(self):
        guard.verify_source()
        with patch.object(guard, 'digest', return_value='0' * 64):
            with self.assertRaisesRegex(ValueError, 'Corrupt asset'):
                guard.verify_source()

    def test_never_replace_an_existing_compute_lock(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'busy'
            with guard.lease(path, 'first'):
                saved = path.read_bytes()
                with self.assertRaises(FileExistsError), guard.lease(path, 'second'):
                    self.fail('Conflicting work entered the lease')
                self.assertEqual(path.read_bytes(), saved)
            self.assertFalse(path.exists())

    def test_benchmark_rejects_silent_fallback(self):
        gpu = 'Apple M5 Pro (GPU - 20 cores) [METAL_Apple M5 Pro]\n | Hardware Ray-Tracing: On\n'
        cpu = 'Apple M5 Pro (CPU) (3 threads) [CPU]\n | Hardware Ray-Tracing: Off\n'
        log = ('Path tracing on: ' + gpu + ' | ' + cpu + ' | Render Scheduler Summary\n') * 4
        self.assertEqual(trace_devices(log, 'hybrid', 'AUTO'), {'METAL': True, 'CPU': False})
        with self.assertRaisesRegex(ValueError, 'Unexpected path tracer'):
            trace_devices(log.replace(gpu, '', 1), 'hybrid', 'AUTO')
        with self.assertRaisesRegex(ValueError, 'Unexpected path tracer'):
            trace_devices(log.replace(cpu, ''), 'metal', 'OFF')

    def test_static_ray_scene_excludes_mechanisms_and_cutaway(self):
        before = bake.geometry(self.doc, self.chunks)
        self.assertEqual(len(before), 6620 * 36)
        for node in self.doc['nodes']:
            if node.get('extras', {}).get('gnId') in {'GN_RACK_TRAY','GN_RACK_DOOR','GN_RACK_PANEL'}:
                node['children'] = []
        self.assertEqual(bake.geometry(self.doc, self.chunks), before)
        parent, = [n for n in self.doc['nodes'] if n.get('extras',{}).get('gnId') == 'GN_RACK_POWER']
        parent['translation'] = [.1, 0, 0]
        with self.assertRaisesRegex(ValueError, 'identity transform'):
            bake.geometry(self.doc, self.chunks)

    def test_adaptive_knots_reproduce_linear_fields(self):
        front = next(bake.faces(self.doc, self.chunks))
        xs, ys = bake.coordinates(front)
        values = [(x,y,.1*x+.9*y) for y in ys for x in xs]
        self.assertLess(bake.error(values, bake.GRID, (xs,ys)), 1e-12)
        with patch.dict(bake.RECIPE, frontKnotsMm=[[0]*17,[0]*17]):
            with self.assertRaisesRegex(ValueError, 'coordinates'):
                bake.coordinates(front)

    def test_no_refinement_for_flat_illumination_and_only_plug_has_membership(self):
        p = bake.primitive(self.doc)
        stats = bake.refine(self.doc, self.chunks, field_fixture())
        self.assertEqual((stats['vertices'], stats['newTriangles']), (612, 0))
        accessor = self.doc['accessors'][p['attributes']['_GN_INSPECT']]
        self.assertEqual((accessor['type'], accessor['componentType'], accessor['normalized']), ('VEC4',5121,True))
        field = list(struct.iter_unpack('<4B', self.chunks[accessor['bufferView']]))
        self.assertEqual(len(field), 612)
        self.assertEqual({i for i, row in enumerate(field) if row[3]}, set(bake.MEMBERS))
        self.assertTrue(all(row == (0,0,0,0) for i,row in enumerate(field) if i not in bake.MEMBERS))
        self.assertEqual(field[216], (64,128,255,255))

    def test_only_discontinuous_face_refined(self):
        p = bake.primitive(self.doc)
        field = field_fixture()
        field[8*bake.SIDE+8] = (0.,0.,0.,1.)
        stats = bake.refine(self.doc, self.chunks, field)
        divisions = [face['divisions'] for face in stats['faces']]
        self.assertGreater(divisions[0], 1)
        self.assertEqual(divisions[1:], [1]*5)
        self.assertEqual(stats['packedBytes'], 4 * stats['vertices'])
        normals = bake.read(self.doc,self.chunks,p['attributes']['NORMAL'])
        self.assertTrue(all(n == (0,0,1) for n in normals[612:]))

    def test_reject_nonfinite_backface_and_leak(self):
        valid = field_fixture()
        self.assertEqual(len(bake.validate_field(valid)), bake.TILE**2)
        for i, value, message in [(0, math.nan, 'visibility'), (0, -1, 'visibility'),
                                  (bake.SIDE**2, .1, 'orientation'), (-1, .1, 'leak')]:
            field = valid[:]
            field[i] = (value, *field[i][1:])
            with self.assertRaisesRegex(ValueError, message):
                bake.validate_field(field)

    def test_orm_tile_ownership_and_gutter(self):
        tile = bake.validate_field(field_fixture())
        image, = [i for i in self.doc['images'] if i['name'] == 'surface-orm']
        index = image['bufferView']
        before = Image.open(BytesIO(self.chunks[index]))
        bake.contact_tile(self.doc, self.chunks, tile)
        after = Image.open(BytesIO(self.chunks[index]))
        self.assertEqual(ImageChops.difference(before, after).getbbox(alpha_only=False), (480,0,512,32))
        self.assertEqual(after.getpixel((480,0)), after.getpixel((484,4)))
        self.assertEqual(after.getpixel((511,31)), after.getpixel((507,27)))
        self.assertEqual(after.getpixel((484,4)), (0,194,0,255))
        p = bake.primitive(self.doc)
        uv = self.doc['accessors'][p['attributes']['TEXCOORD_0']]
        self.chunks[uv['bufferView']] = struct.pack('<2f',.98,.02) * uv['count']
        with self.assertRaisesRegex(ValueError, 'existing owner'):
            bake.contact_tile(self.doc, self.chunks, tile)


if __name__ == '__main__':
    unittest.main()
