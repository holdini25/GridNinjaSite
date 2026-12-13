"""Measure the production hero frame on each M5 Pro Cycles policy.

Run after production and browser work release the compute slot. The saved
camera scene and its original frame-zero receipt are immutable inputs.
"""
import json
import os
from pathlib import Path
import re
import resource
import statistics
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]
LAB = ROOT / 'scripts/qa/inspection-light'
sys.dont_write_bytecode = True
sys.path[:0] = [str(Path(__file__).parent), str(LAB), str(ROOT / 'assets-source/facility')]
from run import digest, lease, verify_inputs
from benchmark import BLENDER, LIMITS, MODES, telemetry, trace_devices


def check(value, message):
    if not value:
        raise ValueError(message)


def identity(base):
    check(base.resolve().is_relative_to(ROOT / 'build/cinematic'), 'Expected private production master')
    inputs = verify_inputs()
    settings = ROOT / 'assets-source/facility/cinematic/settings-v2.json'
    source = json.loads((base / 'production-both-report.json').read_bytes())
    check(source['status'] == 'complete' and source['source']['settingsSha256'] == digest(settings)
          and source['source']['masterSha256'] == inputs['masterSha256']
          and source['source']['rendererSha256'] == digest(ROOT / 'scripts/cinematic/render.py'),
          'A complete matching studio production is required')
    receipt = next(row for row in source['frames'] if row['composition'] == 'desktop' and row['frame'] == 0)
    exr = next(f for f in receipt['files'] if f['file'] == '0000.exr')
    check(digest(base / 'production/desktop/0000.exr') == exr['sha256'], 'Frame zero has changed')
    archive = json.loads((base / 'diagnostics/passes01/desktop/report.json').read_bytes())
    check(archive['status'] == 'complete' and archive['sourceBlendUnmodified']
          and digest(base / 'desktop-cinematic-master.blend') == archive['sourceBlendSha256'],
          'The diagnostic archive does not match this master')
    return dict(inputs=inputs, frameSha256=exr['sha256'], frameIdentity=receipt['identity'],
                sceneSha256=archive['sourceBlendSha256'],
                settingsSha256=digest(settings), runnerSha256=digest(Path(__file__)))


def measure(directory, name):
    import bpy
    import numpy as np
    from compute import configure
    base = directory.parent
    source = identity(base)
    check(source == json.loads((directory / 'inputs.json').read_text()), 'Changed production identity')
    bpy.ops.wm.open_mainfile(filepath=str(base / 'desktop-cinematic-master.blend'))
    scene = bpy.context.scene
    device, rt = name.split('_')
    config = configure(device, metalrt=rt, threads=4)
    expected = {'metal': {'METAL'}, 'hybrid': {'METAL', 'CPU'}, 'cpu': {'CPU'}}[device]
    check(config['blender'] == '5.2.2 LTS' and config['metalRT'] == rt and config['metalBinaryArchivesDisabled']
          and config['cyclesDevice'] == ('CPU' if device == 'cpu' else 'GPU')
          and {d['type'] for d in config['enabledDevices']} == expected
          and all('M5 Pro' in d['name'] for d in config['enabledDevices']), 'Unexpected Cycles devices')
    scene.frame_set(0)
    scene.cycles.denoising_use_gpu = device != 'cpu'
    check(scene.cycles.samples == 96 and scene.cycles.seed == 192809 and not scene.cycles.use_animated_seed
          and scene.cycles.use_adaptive_sampling and abs(scene.cycles.adaptive_threshold - .005) < 1e-7
          and scene.render.use_persistent_data and scene.render.use_motion_blur
          and scene.render.motion_blur_shutter == .5 and scene.cycles.use_denoising
          and scene.cycles.denoiser == 'OPENIMAGEDENOISE'
          and (scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage) == (1600, 1000, 100),
          'Expected the desktop animation settings')

    def pixels(path):
        image = bpy.data.images.load(str(path), check_existing=False)
        try:
            check(tuple(image.size) == (1600, 1000), 'Unexpected EXR dimensions')
            data = np.empty(1600 * 1000 * 4, dtype=np.float32)
            image.pixels.foreach_get(data)
            check(np.isfinite(data).all(), 'Nonfinite render')
            return data.reshape((-1, 4))[:, :3].copy()
        finally:
            bpy.data.images.remove(image)

    reference = pixels(base / 'production/desktop/0000.exr')
    result = dict(policy=name, configuration=config, frame=0, dimensions=[1600, 1000],
                  samples=scene.cycles.samples, seed=scene.cycles.seed, source=source, renders=[])
    report = directory / f'{name}.json'
    for index in range(4):
        before = time.perf_counter()
        bpy.ops.render.render()
        elapsed = time.perf_counter() - before
        scene.render.image_settings.file_format = 'OPEN_EXR'
        scene.render.image_settings.color_depth = '16'
        scene.render.image_settings.color_mode = 'RGB'
        scene.render.image_settings.exr_codec = 'ZIP'
        path = directory / f'{name}-{index}.exr'
        bpy.data.images['Render Result'].save_render(str(path), scene=scene)
        delta = abs(reference - pixels(path))
        row = dict(kind='warmup' if not index else 'measured', renderSeconds=elapsed,
                   linearRMSE=float(np.mean(delta**2)**.5), maxAbsDifference=float(delta.max()),
                   p95AbsDifference=float(np.percentile(delta, 95)),
                   peakRSSBytes=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
                   file=path.name, sha256=digest(path))
        result['renders'].append(row)
        report.write_text(json.dumps(result, indent=2, allow_nan=False) + '\n')
    check(source == identity(base), 'Inputs changed during measurement')


def trace_hero_devices(text, device, rt):
    """Cycles prints a separate OIDN device between tracing and scheduling."""
    sections = text.split('Path tracing on: ')[1:]
    check(len(sections) == 4, 'Missing per-render hero device reports')
    tracing = []
    denoiser = 'CPU' if device == 'cpu' else 'METAL'
    for section in sections:
        tracer, separator, oidn = section.partition('Denoising on: ')
        check(separator, 'Expected an OIDN device report')
        rows = re.findall(r'Apple M5 Pro[^\n]*\[(CPU|METAL)', oidn.split('Render Scheduler Summary')[0])
        check(rows == [denoiser], f'Unexpected OIDN devices: {rows}')
        tracing.append('Path tracing on: ' + tracer)
    return trace_devices('\n'.join(tracing), device, rt), denoiser


def launch(directory, policy, env):
    command = [BLENDER, '-b', '--factory-startup', '--debug-cycles', '--python-exit-code', '2',
               '--python', str(Path(__file__).resolve()), '--', str(directory), policy]
    log = directory / f'{policy}.log'
    samples = directory / f'{policy}.jsonl'
    with log.open('xb') as stream, samples.open('xb') as counters:
        process = subprocess.Popen(command, stdout=stream, stderr=subprocess.STDOUT, cwd=ROOT, env=env)
        observer = None
        try:
            observer = subprocess.Popen([directory / 'Profile', str(process.pid)], stdout=counters)
            check(process.wait(timeout=900) == 0, f'Blender failed at {policy}')
            check(observer.wait(timeout=5) == 0, f'Telemetry failed at {policy}')
        finally:
            for child in (process, observer):
                if child and child.poll() is None:
                    child.kill()
                    child.wait()
    text = log.read_text(errors='replace')
    device, rt = policy.split('_')
    check(device == 'cpu' or not re.search(r'(?:fall(?:ing)?\s*back to (?:the )?cpu|cpu fallback)', text, re.I),
          'Cycles reported CPU fallback')
    rows = json.loads((directory / f'{policy}.json').read_bytes())['renders']
    check([row['kind'] for row in rows] == ['warmup', 'measured', 'measured', 'measured'], 'Missing repetitions')
    readings = telemetry(samples)
    check(device == 'cpu' or readings['maxGPUPercent'] > 0, 'GPU activity not recorded')
    tracing, denoiser = trace_hero_devices(text, device, rt)
    times = [row['renderSeconds'] for row in rows[1:]]
    return dict(initialSeconds=rows[0]['renderSeconds'], measuredSeconds=times,
                medianSeconds=statistics.median(times), system=readings,
                hardwareRayTracing=tracing, denoisingDevice=denoiser,
                equivalent=all(row[key] <= limit for key, limit in LIMITS.items() for row in rows[1:]),
                logSha256=digest(log), telemetrySha256=digest(samples), reportSha256=digest(directory / f'{policy}.json'))


def main():
    if '--' in sys.argv:
        path, mode = sys.argv[sys.argv.index('--') + 1:]
        check(mode in MODES, 'Unexpected execution policy')
        measure(Path(path), mode)
        return
    directory = Path(sys.argv[1]).resolve()
    check(directory.parent.is_relative_to(ROOT / 'build/cinematic'), 'Use a new folder in the private production directory')
    directory.mkdir()
    config = dict(os.environ, DEVELOPER_DIR='/Applications/Xcode.app/Contents/Developer',
                  CYCLES_METAL_DISABLE_BINARY_ARCHIVES='1')
    report = dict(productionPolicy='metal_AUTO', reference='desktop production frame 0, scene-linear EXR',
                  limits=LIMITS, measurements={}, status='incomplete',
                  timing='Render includes Cycles synchronization, sampling, OIDN and compositing. Excludes file writes. '
                         'First render is separate. Telemetry covers process lifetime and is system-wide.')
    with lease(ROOT / 'build/qa/compute.lock', 'hero-benchmark'), lease(ROOT / 'build/cinematic/render.lock', 'hero-benchmark'):
        (directory / 'inputs.json').write_text(json.dumps(identity(directory.parent), indent=2))
        subprocess.run(['xcrun', 'swiftc', LAB / 'Profile.swift', '-o', directory / 'Profile'], env=config, check=True, timeout=60)
        for policy in MODES:
            report['measurements'][policy] = launch(directory, policy, config)
            (directory / 'summary.json').write_text(json.dumps(report, indent=2))
            print(policy, report['measurements'][policy], flush=True)
    eligible = [name for name, row in report['measurements'].items() if row['equivalent']]
    report.update(status='complete', fastestEquivalent=min(eligible, key=lambda name: report['measurements'][name]['medianSeconds'], default=None))
    (directory / 'summary.json').write_text(json.dumps(report, indent=2) + '\n')


if __name__ == '__main__':
    main()
