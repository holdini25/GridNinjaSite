"""Shared checks for the private Cycles and Metal experiments."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import time
import uuid


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RECIPE_BYTES = (HERE / 'recipe.json').read_bytes()
RECIPE = json.loads(RECIPE_BYTES)
SOURCE = ROOT / 'src/content/facility-releases' / RECIPE['parentRelease']


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_source():
    require((HERE / 'recipe.json').read_bytes() == RECIPE_BYTES, 'Recipe changed')
    payload = (SOURCE / 'manifest.json').read_bytes()
    require(hashlib.sha256(payload).hexdigest() == RECIPE['parentManifestSha256'], 'Source manifest hash mismatch')
    manifest = json.loads(payload)
    require(manifest['release'] == RECIPE['parentRelease'], 'Wrong source release')
    for entry in manifest['files']:
        path = SOURCE / entry['file']
        require(path.stat().st_size == entry['bytes'] and digest(path) == entry['sha256'], f'Corrupt asset {path}')
    s = manifest['source']
    for name, sha in {**s['masters'], **s['modules'], 'facility-master.blend': s['masterSha256']}.items():
        require(digest(ROOT / 'assets-source/facility' / name) == sha, f'Authoring input changed: {name}')


@contextmanager
def lease(path, task):
    """Share the existing compute and cinematic locks. Never take over a stale lease."""
    path.parent.mkdir(parents=True, exist_ok=True)
    record = json.dumps(dict(owner='inspection-light', task=task, pid=os.getpid(),
                             token=str(uuid.uuid4()), startedUnix=time.time())) + '\n'
    with path.open('x') as f:
        f.write(record)
        f.flush()
        try:
            yield
        finally:
            require(os.path.samestat(os.fstat(f.fileno()), path.stat()) and path.read_text() == record,
                    'Compute lease changed. Inspect ownership before retrying.')
            path.unlink()


@contextmanager
def exclusive(task):
    with lease(ROOT / 'build/qa/compute.lock', task), lease(ROOT / 'build/cinematic/render.lock', task):
        yield
