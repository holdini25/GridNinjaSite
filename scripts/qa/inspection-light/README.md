# Rack inspection lighting

This private lab derives a rack from the registered facility-v12 GLBs. It writes
only to a fresh directory under `build/qa`. The public viewer uses ordinary
Three.js vertex attributes. It never loads the lab, Apple frameworks, additional
lighting textures, native programs or diagnostic images.

## Repeat on the authoring Mac

Run from the repository root with the original authoring inputs available.
The measured environment used an Apple M5 Pro, Xcode 27.2, Swift 6.4.2, the
Metal compiler 32023.922, Blender 5.2.2 LTS, Python 3.15.2 and Pillow 13.0.0.
Blender provides its own NumPy. No preferences or global Xcode selection change.

```sh
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
export PATH="$PWD/build/tools/node-v22.23.2-darwin-arm64/bin:$PATH"
lab=scripts/qa/inspection-light
blender=/Applications/Blender.app/Contents/MacOS/Blender
qa=build/qa/inspection-$(date +%Y%m%d-%H%M%S)

python3 -B "$lab/test_inspection.py"
python3 -B -m unittest discover -s scripts/qa -p test_cycles_lab_contract.py
python3 -B "$lab/derive.py" "$qa/native"
python3 -B "$lab/capture.py" "$qa/native" "$qa/capture"
python3 -B "$lab/benchmark.py" "$qa/profile"
"$blender" --background --factory-startup --python-exit-code 2 \
  --python "$lab/compare-cycles.py" -- "$qa/native" "$qa/cycles"
node --input-type=module -e '
  import { validateFacilityDirectory } from "./scripts/facility/validate-release.mjs"
  await validateFacilityDirectory(process.argv[1], "facility-v13")
' "$qa/native/release"
```

The GPU jobs acquire both existing compute leases. If a lease is held, wait
for its owner. Keep each failed or partial run and choose a fresh output path.
Avoid concurrent CPU workloads during the benchmark. The reference job uses
two CPU threads and reports numerical agreement, with no timing claim.

The private original release includes the parent posters. Preserve it intact
for the freeze checks. Make a separate copy under the normal facility staging
directory for browser captures and poster adoption. Use the staging and
rollback procedure in the facility release notes.

## What the tools verify

- `guard.py` checks every source file against the pinned manifest, including
  the three Blender masters and the generator modules, before and after each
  experiment. The derivative binds the SHA-256 hashes of its recipe and its
  Swift, Metal and Python generation sources.
- `Bake.swift` builds one primitive acceleration structure for 6,620 triangles.
  The rack frame, fixed servers and power equipment can occlude the inspection
  light. The door, side panel and moving tray are excluded. The viewer permits
  the light only in the settled service close-up with the panel removed.
- `Inspection.metal` integrates three finite rectangles over 1,024 deterministic
  Hammersley samples each. Distances are metres. Each sample includes emitter
  area, both cosine factors, inverse-square falloff and a finite visibility
  segment. Three probes inside the closed housing must return exactly zero
  direct irradiance. A second cosine-weighted test measures local visibility
  within 5 mm. The warmup and three measured traces must return identical bytes.
- `derive.py` samples a 17 × 17 grid on each plug face. Front samples cluster
  at the two 9 × 14 mm copper contacts. The coarsest subdivision with normalized
  interpolation RMS error at most 0.01 wins. The first 612 positions stay in
  place. Only the stationary rubber housing on `GN_RACK_POWER_Dark` receives
  light. Each `_GN_INSPECT` value is an unsigned normalized byte vector with
  three independent linear irradiances and binary membership. Multiply RGB by
  the manifest normalization to recover the values for radiance 15. The viewer
  gain of 3.25 is an art-direction setting.
- Contact visibility goes into the red channel of the existing ORM atlas.
  Triangle UV bounds must prove a free 32 × 32 region on the rack. Four
  pixels of edge padding surround 24 × 24 new samples. Roughness, metallic and
  alpha come from the original rubber swatch. The overview and cooling GLBs
  stay byte-identical to v12. Each model still has three textures and uses
  3,145,724 decoded bytes including mipmaps.
- `capture.py` rebuilds the inputs and records a private Xcode GPU capture of
  the acceleration-structure build and kernel dispatches. It checks exact
  agreement with the uninstrumented field. Open `Inspection.gputrace` in
  Xcode to inspect the two labeled command buffers and residency.
- `compare-cycles.py` uses independently selected white diffuse faces in a
  black environment and one unit-radiance emitter at a time. It multiplies
  linear EXR radiance by π and compares that against a software rasterization
  of the **actual** quantized GLB triangles, before gain. The nine 128 × 128
  views use 1,024 samples per pixel. The comparison retains the raw error
  beneath the two opaque contacts and also reports the composited visible
  error. The latter must stay at or below 0.02 RMS at full resolution and
  0.006 RMS after box filtering to 16 × 16. These tests measure direct diffuse
  irradiance. The final browser material and posters need their own checks.

## Cycles execution policy

The existing private Cycles lab renders the closed rack at 640 × 480, seed 19,
256 fixed samples, no denoising and a four-thread CPU limit. Each mode gets a
separate first render and three timed renders. First renders include pipeline
setup and any compilation still needed by local caches. Timing excludes file
encoding. The experiment disables Metal binary archives for its subprocesses
following a Blender crash in an earlier overlapping exploratory run.

The summary checks the requested and enabled devices, actual path-tracer logs
for every frame, hardware intersections, scene, sampling, hashes and all three
measured EXRs against the CPU reference. It selects the lowest
median time among modes with linear RGB RMS difference at most 1/1024 and
maximum absolute difference at most 0.01. This policy applies to the closed
rack only. The native baker requires a device with ray-tracing support and
exits on any allocation, kernel or command-buffer error.

`Profile.swift` records system-wide accelerator utilization and memory in use,
memory pressure and thermal state every 250 ms over each Blender process.
These counters include warmup and other system activity. They cannot assign a
specific CPU/GPU work split to a mixed-device render. The results also retain
per-process peak RSS and every wall time.

## M5 Pro measurements, 12 December 2026

The native batch `build/qa/m5-v13-native2` reported Metal 4, hardware ray
tracing, a 32-lane execution width, 18 active CPU cores and 48 GiB of unified
memory. Preparation and compilation took 1.890 s. The acceleration structure
occupied 621,056 bytes and took 2.341 ms to build. The device reported
8,519,680 allocated bytes during baking. These are private authoring costs.

The 2,313 probes took 17.856 ms on first dispatch. Three repeats took 8.278,
8.330 and 8.288 ms. All returned identical fields, including three completely
dark enclosed probes. The separately instrumented replay in
`build/qa/m5-v13-capture1/Inspection.gputrace` reproduced the field exactly.

The front and right faces needed 16 × 16 and 2 × 2 subdivisions respectively.
The remaining four faces stayed at one quad each. This adds 516 triangles in
the rack specimen and 3,608 bytes for the field across 902 vertices in the
existing batch. The pre-poster manifest digest is
`e160d109d49ed3265e8e68a63c08dff6d934357a7ba422873e5efe1ef8a00811`.
The quantized field digest is
`f7a7e66b78dc6a6cea55e59737ad56259a5d8bb31b645dbd7e3529b3ba255735`.

### Independent field accuracy

The final CPU reference in `build/qa/m5-v13-cycles4/comparison.json` passed
all nine comparisons and the freeze validator's EXR and source digest checks.
Each cell below shows visible RMS at 128 × 128 followed by RMS at 16 × 16.

| Receiver face | Left | Center | Right |
|---|---|---|---|
| Front | 0.012296 / 0.004334 | 0.010836 / 0.004908 | 0.004811 / 0.002603 |
| Right | 0.003087 / 0.001633 | 0.005818 / 0.002360 | 0.006309 / 0.002697 |
| Top | 0.001550 / 0.001195 | 0.001717 / 0.001280 | 0.001446 / 0.001171 |

The largest single pixel error was 0.167920 on the front face. Without
compositing the two contacting plates, the worst raw surface RMS reached
0.027133. The other three faces were dark. The nine GPU-free inspection
contracts and seven existing Cycles lab tests passed.

### Closed rack benchmark

The private folder `build/qa/m5-v13-profile1` retains all 20 renders,
per-process diagnostic logs, telemetry, device reports and the summary.
Times below are seconds. The first column of timings includes the cost of any
compilation still needed at process startup. No machine caches were cleared.

| Cycles mode | First | Three timed repeats | Median | Linear RMS | Max difference | Equivalent |
|---|---:|---|---:|---:|---:|---|
| Metal AUTO | 0.863 | 0.620, 0.604, 0.596 | 0.604 | 0.000472 | 0.101371 | No |
| Metal ON | 0.940 | 0.639, 0.638, 0.602 | 0.638 | 0.000472 | 0.101371 | No |
| Metal OFF | 103.900 | 0.354, 0.339, 0.348 | 0.348 | 0.000061 | 0.004482 | Yes |
| Mixed AUTO | 1.258 | 0.718, 0.575, 0.575 | 0.575 | 0.000471 | 0.101371 | No |
| CPU OFF | 5.120 | 5.111, 5.151, 5.160 | 5.151 | 0 | 0 | Reference |

The reported path tracer used hardware ray tracing on the M5 Pro GPU in AUTO,
ON and mixed AUTO. The mixed configuration also listed three CPU threads.
All GPU runs reached 99% system GPU utilization. The highest memory pressure
level was 1 and the highest thermal state was 0. Peak Blender RSS was
758,579,200 bytes. The measured choice for repeated closed-rack renders is
**Metal OFF**. For a one-off render starting cold, the CPU reference completed
sooner. The other three modes exceeded the maximum local pixel difference.
The homepage cinematic uses its own production scene and policy.

### Retained trials

- `build/qa/m5-v13-baseline1` recorded an exploratory 125.637 s first Metal
  OFF render without telemetry. `m5-v13-baseline2` overlapped a lighting
  study and Blender terminated during AUTO. Neither contributes to the table.
- `m5-v13-cycles1` included unintended environment light. With an explicitly
  black world, `m5-v13-cycles2` exposed 0.025614 visible RMS on the original
  uniform front grid. The adaptive spacing kept the front vertex count and
  concentrated samples at the contact edges.
- `m5-v13-native2` and `m5-v13-cycles3` passed direct irradiance checks.
  Using its ORM tile in all models caused a one to two level change in some
  background pixels through coarse mipmaps. `m5-v13-native3` repackaged the
  exact trace with the original v12 overview and cooler bytes. The Swift and
  Metal sources, triangle inputs, probes, emitters, field, GPU capture replay
  and final rack GLB matched by digest. The original trace is recorded in
  `derivative.json` under `traceOrigin`. A fresh run of `derive.py` generates
  this isolated layout directly.
