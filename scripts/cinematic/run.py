"""One bounded private Blender process. Preserve attempts and own only its child."""
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import signal
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]
PARENTS = {
    'facility-v12': '95e5b6394da9183cdc57d00992407ffec4fd6d55d1674ffd9bb8d13b6955658f',
    'cinematic-v1': 'b19c53acb14dd4a0318696a18de6b706b97061f1887fcbbf4edca23190dd3a3c',
}


def digest(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f'Expected regular file: {path}')
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_inputs():
    """The two immutable parent manifests independently pin the shared master."""
    master = digest(ROOT / 'assets-source/facility/facility-master.blend')
    for release, expected in PARENTS.items():
        path = ROOT / 'src/content' / (release.split('-')[0] + '-releases') / release
        manifest = path / 'manifest.json'
        if digest(manifest) != expected:
            raise ValueError(f'Unexpected manifest for {release}')
        source = json.loads(manifest.read_bytes())
        if source['release'] != release or source['source']['masterSha256'] != master:
            raise ValueError(f'Unexpected authoring master for {release}')
        for entry in source['files']:
            asset = path / entry['file']
            if asset.stat().st_size != entry['bytes'] or digest(asset) != entry['sha256']:
                raise ValueError(f'Immutable input changed: {asset}')
    return {'masterSha256': master, 'parentManifestSha256': PARENTS}


@contextmanager
def lease(path, task):
    path.parent.mkdir(parents=True, exist_ok=True)
    record = json.dumps(dict(owner='cinematic', task=task, token=str(uuid.uuid4()),
                             pid=os.getpid(), startedUnix=time.time()))
    with path.open('x') as handle:
        handle.write(record)
        handle.flush()
        try:
            yield
        finally:
            if not os.path.samestat(os.fstat(handle.fileno()), path.stat()) or path.read_text() != record:
                raise ValueError('Lease ownership changed. Inspect the compute owner before retrying.')
            path.unlink()


def interrupted(signum, _frame):
    raise InterruptedError(f'Received signal {signum}')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output', required=True, type=Path)
    p.add_argument('--name', required=True)
    p.add_argument('--timeout', type=int, default=1800)
    p.add_argument('--script', choices=['render.py', 'diagnostics.py'], default='render.py')
    p.add_argument('--blender', default='/Applications/Blender.app/Contents/MacOS/Blender')
    p.add_argument('arguments', nargs=argparse.REMAINDER)
    a = p.parse_args()
    base = a.output.resolve()
    if not base.is_relative_to(ROOT / 'build/cinematic') or not a.name.replace('-', '').isalnum():
        raise ValueError('Private output and simple attempt name required')
    if a.timeout < 1:
        raise ValueError('A positive timeout is required')
    base.mkdir(parents=True, exist_ok=True)
    report_path = base / (a.name + '-process.json')
    log = base / (a.name + '.log')
    if report_path.exists() or log.exists():
        raise ValueError('Use a fresh attempt name')
    arguments = a.arguments[1:] if a.arguments[:1] == ['--'] else a.arguments
    command = [a.blender, '--background', '--factory-startup', '--python-exit-code', '2',
               '--python', str(ROOT / 'scripts/cinematic' / a.script), '--', '--output', str(base), *arguments]
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    with lease(ROOT / 'build/qa/compute.lock', a.name), lease(ROOT / 'build/cinematic/render.lock', a.name):
        report = {'command': command, 'timeoutSeconds': a.timeout, 'startedUnix': time.time(),
                  'status': 'verifying', 'log': str(log), 'globalPreferencesChanged': False,
                  'supervisorSha256': digest(Path(__file__))}
        with report_path.open('x') as handle:
            handle.write(json.dumps(report, indent=2) + '\n')
        child = None
        try:
            report['inputs'] = verify_inputs()
            report['status'] = 'running'
            report_path.write_text(json.dumps(report, indent=2) + '\n')
            with log.open('xb') as handle:
                child = subprocess.Popen(command, stdout=handle, stderr=subprocess.STDOUT, start_new_session=True, cwd=ROOT)
                try:
                    report['exitCode'] = child.wait(timeout=a.timeout)
                    report['status'] = 'complete' if child.returncode == 0 else 'failed'
                except subprocess.TimeoutExpired:
                    report['status'] = 'timeout'
            if report['status'] == 'complete' and report['inputs'] != verify_inputs():
                raise ValueError('Authoring inputs changed during rendering')
        except BaseException as error:
            report['status'] = 'interrupted' if isinstance(error, InterruptedError) else 'failed'
            report['error'] = str(error)
            raise
        finally:
            if child and child.poll() is None:
                os.killpg(child.pid, signal.SIGTERM)
                try:
                    child.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(child.pid, signal.SIGKILL)
                    child.wait()
            report['finishedUnix'] = time.time()
            report['elapsedSeconds'] = report['finishedUnix'] - report['startedUnix']
            report_path.write_text(json.dumps(report, indent=2) + '\n')
    if report['status'] != 'complete':
        raise SystemExit(1)
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
