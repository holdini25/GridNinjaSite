"""Serialize the Cycles lab matrix with native macOS load/thermal sampling.
Use the 640 × 480 bench for comparisons only, never as a release render.
"""
import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from guard import HERE, ROOT, RECIPE, digest, exclusive, require as check, verify_source

BLENDER = '/Applications/Blender.app/Contents/MacOS/Blender'
MODES = ('metal_AUTO', 'metal_ON', 'metal_OFF', 'hybrid_AUTO', 'cpu_OFF')
DIMENSIONS = (640, 480)
LIMITS = {'linearRMSE': 1/1024, 'maxAbsDifference': .01}


def run(directory, policy):
    verify_source()
    device, rt = policy.split('_')
    command = [
        BLENDER, '-b', '--factory-startup', '--debug-cycles', '--python-exit-code', '2',
        '--python', str(HERE.parent/'premium-cycles-lab.py'), '--',
        '--source', str(ROOT/'src/content/facility-releases'/RECIPE['parentRelease']),
        '--manifest-hash', RECIPE['parentManifestSha256'],
        '--subject', 'rack-specimen', '--pose', 'closed', '--preset', 'benchmark',
        '--width', str(DIMENSIONS[0]), '--height', str(DIMENSIONS[1]), '--modes', 'final',
        '--device', device, '--metalrt', rt, '--threads', '4', '--seed', '19',
        '--warmup', '--repetitions', '3', '--output', str(directory/policy),
    ]
    with (directory/f'{policy}.log').open('xb') as log, (directory/f'{policy}.jsonl').open('xb') as telem:
        env = dict(os.environ, CYCLES_METAL_DISABLE_BINARY_ARCHIVES='1',
                   DEVELOPER_DIR='/Applications/Xcode.app/Contents/Developer')
        process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT, cwd=ROOT, env=env)
        observer = None
        try:
            observer = subprocess.Popen([directory/'Profile', str(process.pid)], stdout=telem)
            check(process.wait(timeout=600) == 0, f'Cycles failed at {policy}')
            check(observer.wait(timeout=5) == 0, f'Telemetry failed at {policy}')
        finally:
            for child in (process, observer):
                if child and child.poll() is None:
                    child.kill()
                    child.wait()
    verify_source()
    print('Measured', policy, flush=True)


def telemetry(path):
    series = [json.loads(line) for line in path.read_text().splitlines()]
    check(len(series) > 0, 'No machine telemetry')
    return dict(samples=len(series), maxThermalState=max(r['thermalState'] for r in series),
                maxMemoryPressure=max(r['memoryPressureLevel'] for r in series),
                maxAcceleratorBytes=max(r['acceleratorBytes'] for r in series),
                maxGPUPercent=max(r['gpuUtilizationPercent'] for r in series),
                medianGPUPercent=statistics.median(r['gpuUtilizationPercent'] for r in series))


def trace_devices(log, device, rt):
    # Blender 5.2.2 logs the actual path tracer and hardware intersections
    # separately for each device, including both devices of a hybrid job.
    sections = log.split('Path tracing on: ')[1:]
    check(len(sections) == 4, 'Missing per-render path tracer reports')
    expected = {}
    if device != 'cpu':
        expected['METAL'] = rt != 'OFF'
    if device != 'metal':
        expected['CPU'] = False
    for section in sections:
        body = section.split('Render Scheduler Summary')[0]
        rows = re.findall(r'Apple M5 Pro[^\n]*\[(CPU|METAL)[^\n]*\]\s*\|\s*Hardware Ray-Tracing: (On|Off)', body)
        observed = {name: flag == 'On' for name, flag in rows}
        check(len(rows) == len(expected) and observed == expected, f'Unexpected path tracer: {rows}')
    return expected


def pixels(path, item):
    import bpy
    import numpy as np
    check(digest(path) == item['sha256'], 'Altered reference EXR')
    image = bpy.data.images.load(str(path), check_existing=False)
    try:
        check(tuple(image.size) == DIMENSIONS, 'Unexpected reference size')
        raw = np.empty(image.size[0] * image.size[1] * 4, dtype=np.float32)
        image.pixels.foreach_get(raw)
        check(np.isfinite(raw).all(), 'Non-finite render')
        return raw.reshape((-1,4))[:,:3].copy()
    finally:
        bpy.data.images.remove(image)


def summarize(directory):
    import numpy as np
    verify_source()
    report = {'measurements': {}, 'resolution': DIMENSIONS, 'status': 'incomplete', 'limits': LIMITS,
              'scene': 'rack-specimen / closed / final', 'samples': 256, 'seed': 19,
              'interpretation': 'System counters span the process lifetime, including warmup. '
                                'MetalRT presets are Blender settings. These timings do not prove a GPU work split.'}
    identity = None
    for mode in ('cpu_OFF', *MODES[:-1]):
        path = directory/mode/'report.json'
        result = json.loads(path.read_bytes())
        cfg = result['configuration']
        device, rt = mode.split('_')
        log = (directory/f'{mode}.log').read_text(errors='replace')
        if device != 'cpu':
            check(not re.search(r'(?:fall(?:ing)?\s*back to (?:the )?cpu|cpu fallback)', log, re.I),
                  'Cycles reported CPU fallback: ' + mode)
        expected = {'metal': {'METAL'}, 'cpu': {'CPU'}, 'hybrid': {'CPU','METAL'}}[device]
        check(result['status'] == 'pass' and result['sourceUnchanged'] and
              result['manifestSha256'] == RECIPE['parentManifestSha256'] and
              cfg['blender'] == '5.2.2 LTS' and cfg['cpuThreadLimit'] == 4 and
              cfg['metalRT'] == rt and cfg['requested'] == device and cfg['metalBinaryArchivesDisabled'] and
              cfg['cyclesDevice'] == ('CPU' if device == 'cpu' else 'GPU') and
              {d['type'] for d in cfg['enabledDevices']} == expected and
              all('M5 Pro' in d['name'] for d in cfg['enabledDevices']), 'Configuration mismatch: ' + mode)
        source = [result[key] for key in ('source', 'camera', 'lighting', 'sampling', 'sourceHashes')]
        if identity is None:
            identity = source
        check(source == identity and result['sampling']['samples'] == 256 and result['sampling']['seed'] == 19 and
              not result['sampling']['adaptive'], 'Unmatched scene or sampling')
        warmup, *rows = result['renders']
        check(warmup['kind'] == 'warmup' and [r['repetition'] for r in rows] == [0,1,2] and
              all(r['kind'] == 'measured' for r in rows), 'Incomplete warmup or repetitions')
        frames = []
        for r in rows:
            exr, = [item for item in r['files'] if item['file'].endswith('.exr')]
            frames.append(pixels(path.parent/exr['file'], exr))
        if mode == 'cpu_OFF':
            reference = frames
        times = [r['renderSeconds'] for r in rows]
        delta = abs(np.stack(reference) - np.stack(frames))
        row = report['measurements'][mode] = dict(
            reportSha256=digest(path), initialSeconds=warmup['renderSeconds'], measuredSeconds=times,
            medianSeconds=statistics.median(times), processPeakRSS=max(r['peakRSSBytes'] for r in result['renders']),
            linearRMSE=float(np.mean(delta**2)**.5), maxAbsDifference=float(delta.max()),
            system=telemetry(directory/f'{mode}.jsonl'), hardwareRayTracing=trace_devices(log,device,rt),
            logSha256=digest(directory/f'{mode}.log'), telemetrySha256=digest(directory/f'{mode}.jsonl'))
        if device != 'cpu':
            check(row['system']['maxGPUPercent'] > 0, 'GPU activity not recorded: ' + mode)
        row['equivalent'] = all(row[k] <= v for k, v in LIMITS.items())
    eligible = [k for k, v in report['measurements'].items() if v['equivalent']]
    fastest = min(eligible, key=lambda k: report['measurements'][k]['medianSeconds'])
    report.update(status='pass', manifestSha256=RECIPE['parentManifestSha256'], fastestEquivalent=fastest)
    with (directory/'summary.json').open('x') as f:
        json.dump(report, f, allow_nan=False, indent=2)
    print(json.dumps(report))


def main():
    inside = '--' in sys.argv
    directory = Path(sys.argv[sys.argv.index('--') + 1 if inside else 1]).resolve()
    check(directory.is_relative_to(ROOT/'build/qa'), 'Use a private build/qa folder')
    if inside:
        summarize(directory)
        return
    directory.mkdir(parents=True)
    env = dict(os.environ, DEVELOPER_DIR='/Applications/Xcode.app/Contents/Developer')
    subprocess.run(['xcrun','swiftc',HERE/'Profile.swift','-o',directory/'Profile'], env=env, check=True, timeout=60)
    with exclusive('cycles-benchmark'):
        for policy in MODES:
            run(directory, policy)
    subprocess.run([BLENDER, '-b', '--factory-startup', '--python-exit-code', '2',
                    '--python', __file__, '--', directory], check=True, timeout=90)


if __name__ == '__main__':
    main()
