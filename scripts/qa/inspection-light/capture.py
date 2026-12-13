"""Rebuild the native baker, then record its GPU commands separately for Xcode."""
import json
import os
from pathlib import Path
import subprocess
import sys

from guard import HERE, ROOT, RECIPE, digest, exclusive, require, verify_source
from derive import prepare, tools_hash


def main():
    source, output = [Path(p).resolve() for p in sys.argv[1:]]
    require(source.is_relative_to(ROOT/'build/qa') and output.is_relative_to(ROOT/'build/qa'),
            'Use private directories')
    output.mkdir()
    verify_source()
    report = json.loads((source/'derivative.json').read_bytes())
    require(report['derivation']['toolSha256'] == tools_hash() and
            report['derivation']['recipeSha256'] == digest(HERE/'recipe.json'), 'Bake recipe changed')
    prepare(output)
    for file in ('triangles.bin', 'probes.bin', 'lights.bin'):
        require(digest(output/file) == report['artifacts'][file] == digest(source/file), 'Input mismatch')
    with exclusive('metal-frame-capture'):
        env = dict(os.environ, MTL_CAPTURE_ENABLED='1', GN_CAPTURE_BAKE='1',
                   DEVELOPER_DIR='/Applications/Xcode.app/Contents/Developer')
        subprocess.run([output/'bake', str(RECIPE['samples'])], cwd=output, check=True, env=env, timeout=30)
    verify_source()
    require((output/'Inspection.gputrace').exists(), 'No GPU capture written')
    require(digest(output/'field.bin') == report['artifacts']['field.bin'] == digest(source/'field.bin'),
            'Captured field diverged from the uninstrumented bake')
    print('Capture matched the staged field', report['artifacts']['field.bin'])


if __name__ == '__main__':
    main()
