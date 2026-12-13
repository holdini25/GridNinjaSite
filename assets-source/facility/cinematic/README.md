# Cinematic facility source

This is a separate synthetic marketing-animation derivative of the editable
facility master. It does not replace browser GLBs or their browser-derived
fallback posters. Source masters and registered releases remain immutable.

`settings-v2.json` pins the master digest and declares the studio lighting,
material values, camera, real render/delivery dimensions, frame rate,
loop duration, periodic fan turns and rendering defaults. `scripts/cinematic/render.py`
loads the original master read-only, enables the authored individual meshes,
replaces cinematic materials, adds manufactured louvers and splice details,
builds actual LED geometry at the existing anchors and rigs all four real fan
rotors. Changes are confined to a separately saved cinematic scene. Original
equipment identities and topology remain attached to the objects. The original
`settings.json` and the registered cinematic-v1 bytes remain available for rollback.

All production outputs and exact source/hash evidence remain beneath
`build/cinematic/`. `scripts/cinematic/run.py` owns one bounded Blender child,
retains failure logs, verifies the immutable cinematic-v1 and facility-v12
manifests, their media and shared master, and acquires the shared compute and
cinematic render locks. CPU fallback
must be explicit. No global Blender settings are saved.

Example, using an available Python interpreter and a fresh attempt name:

```sh
base=build/cinematic/cinematic-v2
settings=assets-source/facility/cinematic/settings-v2.json
mkdir -p "$base/provenance"
cp scripts/cinematic/render.py "$base/provenance/"
python3 scripts/cinematic/run.py --output "$base" --name proof01 --timeout 1800 -- --settings "$settings" --mode proof
python3 scripts/cinematic/run.py --output "$base" --name production01 --timeout 4400 -- --settings "$settings" --mode production --end 301
python3 scripts/cinematic/encode.py --output "$base" --settings "$settings" --ffmpeg /absolute/path/to/ffmpeg --encode-profile single-b
```

The encoder requires Pillow and a caller-provided FFmpeg with libx264 and zscale.
It verifies every EXR/PNG receipt before encoding. It creates one opaque SDR
MP4 per composition, matching WebP posters, coordinated supporting crops and
the separate `cinematic.v1` manifest. Video duration includes exactly one loop
without a duplicated endpoint. It contains no audio, text, metrics or controls.

Source-space light response and materials differ deliberately from the browser
renderer. The cinematic movie and its own poster must match visually within
measured codec error; Cycles and Three.js have separate rendering pipelines.
Native playback and decoded frame comparisons must verify the delivered color,
motion and loop boundary.

See the [studio production guide](../../../scripts/cinematic/README.md) for
the reference frames, encoder comparisons, actual loop traces and EXR passes.
The render source preserves the failed art experiments separately. Technical
integrity does not imply independent human craft acceptance, physical-phone
qualification or public-release approval.
