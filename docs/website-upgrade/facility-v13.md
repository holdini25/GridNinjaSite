# Facility v13 inspection lighting

The guided rack shows the service connection after the door has opened, the tray has travelled 180 mm and the close-up has settled. The plug remains fixed on the rear rail. Light falls on its rubber housing, with contact occlusion underneath the copper contacts. The disconnected tray inlet, adjacent cable and moving panels receive no inspection light. This is a synthetic illustration. It conveys no live power, cooling or capacity measurement.

## Rendering contract

The rack opts into `pbr-semantic-inspection-v1`. Its `_GN_INSPECT` accessor contains four normalized bytes per vertex in the dark power batch. RGB are linear irradiance samples from three area emitters. Alpha identifies fixed receiver triangles. Every nonmember is zero, including other meshes sharing this material. The loader checks the parent hierarchy, part identity, packed representation, external dimensions and face ownership before allocating Three.js resources.

The existing surface shader mixes the three values and applies the diffuse BRDF before tone mapping. A frame or power-part preview shifts up to 18% of the center contribution left or right. Keyboard focus, pointer preview and committed selection retain their existing priority. Changing the view clears the contribution immediately. Reduced motion and pause apply the settled light without a fade. A lost context cancels the scheduler and clears the cue. Retry starts a fresh session.

The three original texture dimensions and formats retain a combined 3,145,724-byte allocation including mipmaps. A reserved cell of the existing occlusion, roughness and metalness atlas holds the stationary contact shadows. The viewer uses its existing renderer, scheduler, lighting pass and model request. No native ray-tracing API is required on the visitor's device.

## Evidence

The first candidate copied the rack atlas to every model. Two [rejected comparison runs](facility-v13/rejected-atlas.json) found 71 changed pixels in the desktop air path, 71 in the mobile overview and 241 in the mobile air path. Coarse mip levels mixed the new tile into unrelated samples. The maximum channel difference was two levels out of 255. We kept the zero-difference requirement, restored both the overview and cooling GLBs byte for byte from v12, and verified every changed rack texel was inside the reserved 32 × 32 cell.

The native trace used three 1,024-sample emitters and three blocked probes. The packed field spans 902 vertices and 3,608 bytes. Refinement added 516 triangles solely on the fixed housing. All nine independent CPU Cycles comparisons passed. The largest visible root mean square error was 0.012296 at 128 px and 0.004908 at 16 px, below limits of 0.02 and 0.006 respectively.

The corrected build passed all 14 [paired native Chrome captures](facility-v13/comparison.json) on Apple M5 Pro with ANGLE Metal. Overview, air path, closed assemblies and the extended rack with its side panel in place were pixel-identical to v12. Cutaway contact shadows and close-up lighting stayed within the projected plug bounds. The inspection view changed 1,308 desktop pixels and 346 mobile-source pixels. Overview remained at 39 draws. The connection view used 22. Peak estimated allocation across the captured views was 12,130,841 bytes.

The comparison identifies the baked input before poster adoption. The registry binds the same model bytes with browser-captured posters to manifest SHA-256 `a3822f37871e3657c11c364a9b4c6010dd4d0400ac2688cf4307b643b5b4adb2`. View the [desktop close-up](facility-v13/desktop-poster-rack-service-connection.png) and [mobile source close-up](facility-v13/mobile-native-rack-service-connection.png).

For the native bake, source hashes, Cycles comparison and machine measurements, see the [inspection light laboratory](../../scripts/qa/inspection-light/README.md). A browser capture checks rendering on the recorded device. It cannot establish physical-phone quality, sustained frame timing, accessibility or production-page performance.

## Verify from a clean checkout

Use Node 22.23.2 and npm 10.9.8. The browser comparison requires installed Chrome on an Apple M5 Metal device. Run that step with exclusive access to the GPU and no other browser measurement or Blender job.

```sh
npm ci
npm run facility:validate
npm exec -- vitest run tests/unit/facility --coverage.enabled=false
node scripts/facility/test-packaging.mjs
```

The following comparison checks the registered file digests, native camera and model receipts, drawing resources, and the location of every changed pixel against the projected fixed plug.

```sh
set -e
output="build/qa/inspection-$(date +%Y%m%d-%H%M%S)"
digest=$(node -p "require('./src/content/facility-releases/registry.json').find(entry => entry.release === 'facility-v13' && entry.status === 'available').manifestSha256")
node scripts/facility/verify-inspection-captures.mjs --capture \
  src/content/facility-releases/facility-v13/manifest.json "$digest" "$output"
```

## Staging an unpublished derivative

The following steps document the original registration before publication. The writer rejects an existing release ID. For a future derivative, use fresh identifiers and a new output directory. Keep the native output untouched and copy its release into the private staging location. With `qa` set by the laboratory procedure above, the original commands were

```sh
set -e
release=facility-v13
stage="build/facility/$release"
mkdir -p "$stage"
test ! -e "$stage/release"
cp -R "$qa/native/release" "$stage/release"
digest=$(node -p "require('./$qa/native/derivative.json').manifestSha256")
node scripts/facility/verify-inspection-captures.mjs --capture \
  "$stage/release/manifest.json" "$digest" "$qa/browser"
node scripts/facility/adopt-surface-posters.mjs --capture "$qa/browser/release"
```

Review the rendered posters and service views before freezing. The freeze command verifies the native bake, parent hashes, CPU Cycles references, camera receipts, poster provenance and capture source files before the registry update.

```sh
npm run facility:freeze -- --release "$release" \
  --inspection-report "$qa/native/derivative.json" \
  --inspection-reference "$qa/cycles/comparison.json"
```

## Rollback

`FACILITY_ASSET_RELEASE=facility-v12 npm run build` selects the prior interactive model and matching posters. Use the same variable when starting the built server. Remove the override and rebuild to restore the default. The cinematic media selector is independent. Neither command deploys the site.
