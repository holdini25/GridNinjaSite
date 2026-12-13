/** Bind an inspection derivative to its immutable parent, native bake, and
 * actual browser capture. The ordinary Blender freeze has separate evidence. */
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { assertOfflineReceipt, captureCases } from "../qa/offline-facility-capture.mjs"
import { hash, validateFacilityDirectory } from "./validate-release.mjs"

const authoring = "scripts/qa/inspection-light"
const digest = async path => hash(await readFile(path))
function evidence(path) {
  const name = relative(resolve("build/qa"), resolve(path))
  assert(name && !isAbsolute(name) && !name.startsWith(".."), "Inspection evidence must be under build/qa")
  return resolve(path)
}

export async function verifyInspectionBake(manifest, registry, reportPath) {
  const recipeBytes = await readFile(join(authoring, "recipe.json"))
  const recipe = JSON.parse(recipeBytes)
  const tools = {}
  for (const file of ["Bake.swift", "Inspection.metal", "derive.py"]) tools[file] = await digest(join(authoring, file))
  const { parentRelease, parentManifestSha256 } = recipe
  const derivation = {
    kind: "gltf-surface-derivative.v1", parentRelease, parentManifestSha256,
    recipeSha256: hash(recipeBytes), toolSha256: hash(Buffer.from(JSON.stringify(tools))),
  }
  assert.deepEqual(manifest.source.derivation, derivation, "Inspection source changed after baking")
  assert.equal(manifest.release, recipe.release)
  assert(registry.some(entry => entry.release === parentRelease && entry.status === "available" && entry.manifestSha256 === parentManifestSha256), "Unavailable or changed parent release")
  const { manifest: expected } = await validateFacilityDirectory(join("src/content/facility-releases", parentRelease), parentRelease, { manifestDigest: parentManifestSha256 })
  const directory = dirname(evidence(reportPath))
  const report = JSON.parse(await readFile(reportPath))
  assert.deepEqual(report.derivation, derivation)
  if (report.traceOrigin) {
    // A packaging-only revision may reuse the trace if all shader inputs,
    // dispatch settings, output field and rack bytes still match exactly.
    const origin = await readFile(evidence(report.traceOrigin.source))
    assert.equal(hash(origin), report.traceOrigin.digest)
    const original = JSON.parse(origin)
    assert.equal(original.derivation.recipeSha256, derivation.recipeSha256)
    for (const name of ["Bake.swift", "Inspection.metal"]) assert.equal(report.traceOrigin.sourceTools[name], tools[name])
    const keys = Object.keys(report.traceOrigin.sourceTools).sort()
    assert.equal(hash(Buffer.from(JSON.stringify(report.traceOrigin.sourceTools, keys))), original.derivation.toolSha256)
    for (const property of ["artifacts", "native", "field", "blockedProbes", "ormSha256"]) assert.deepEqual(original[property], report[property])
    assert.equal(await digest(join(dirname(report.traceOrigin.source), "release/rack.glb")), await digest(join(directory, "release/rack.glb")))
  }
  assert.equal(report.blockedProbes, 3, "Missing closed housing leak tests")
  assert.deepEqual(report.native, JSON.parse(await readFile(join(directory, "metal.json"))))
  assert(report.native.supportsRaytracing && report.native.samples === recipe.samples, "Native ray-tracing bake required")
  for (const file of ["field.bin", "triangles.bin", "lights.bin", "probes.bin"]) assert.equal(await digest(join(directory, file)), report.artifacts[file])
  const { manifest: baked } = await validateFacilityDirectory(join(directory, "release"), manifest.release, { manifestDigest: report.manifestSha256 })
  expected.release = recipe.release
  expected.source.derivation = derivation
  Object.assign(expected.specimens.rack.profile.surfaces, {
    pipeline: "pbr-semantic-inspection-v1",
    inspectionLight: { version: 1, attribute: "_GN_INSPECT", normalization: report.field.normalization, gain: recipe.gain, maxDirectionalMix: .18 },
  })
  expected.files = expected.files.map(file => file.file.endsWith(".glb") ? baked.files.find(item => item.file === file.file) : file)
  assert.deepEqual(baked, expected, "Bake must preserve parent cameras, scene configuration and initial posters")
  expected.files = expected.files.map(file => file.file.endsWith(".webp") ? manifest.files.find(item => item.file === file.file) : file)
  assert.deepEqual(manifest, expected, "Only posters may change after the native bake")
  return report.manifestSha256
}

export async function verifyInspectionReference(referencePath, source) {
  const reference = JSON.parse(await readFile(evidence(referencePath)))
  assert.equal(reference.source, source, "Cycles used a different bake")
  assert.equal(reference.scriptSha256, await digest(join(authoring, "compare-cycles.py")))
  assert.equal(reference.passed, true)
  assert.equal(reference.blockedProbes, 3)
  assert.equal(reference.device, "CPU")
  assert.equal(reference.resolution, 128)
  assert.equal(reference.samples, 1024)
  assert.equal(reference.limit, .02)
  assert.equal(reference.limit16, .006)
  assert.equal(reference.records.length, 9)
  for (const face of [0, 3, 5]) for (const channel of [0, 1, 2]) {
    const file = `face-${face}-source-${channel}.exr`
    const record = reference.records.find(record => record.file === file)
    assert(record && Number.isFinite(record.meanIrradiance) && record.meanIrradiance > 0, `Missing reference irradiance in ${file}`)
    assert.equal(await digest(join(dirname(referencePath), file)), record.sha256)
    for (const [error, limit] of [[record.visibleRMSE, reference.limit], [record.rms16, reference.limit16]]) {
      assert(Number.isFinite(error) && error >= 0 && error <= limit, `Cycles disagreement in ${file}`)
    }
  }
}

export async function verifyInspectionFreeze(candidate, manifest, manifestBytes, registry, reportPath, referencePath) {
  const previous = await verifyInspectionBake(manifest, registry, reportPath)
  await verifyInspectionReference(referencePath, previous)
  const adoption = JSON.parse(await readFile(join(candidate, "poster-adoption.json")))
  assert.equal(adoption.release, manifest.release)
  assert.equal(adoption.manifestSha256, hash(manifestBytes), "Staged bytes changed after poster adoption")
  assert.equal(adoption.previousManifestSha256, previous)
  assert.deepEqual(adoption.source, manifest.source.derivation)
  const report = await readFile(evidence(adoption.captureReport))
  assert.equal(adoption.captureReportSha256, hash(report))
  const capture = JSON.parse(report)
  assert(capture.result === "pass" && capture.scope === "release" && capture.sourceUnchanged && capture.cleanup.browserClosed && capture.cleanup.serverClosed)
  assert.deepEqual(capture.errors, [])
  assert.equal(capture.manifestSha256, previous)
  assert.equal(capture.release, manifest.release)
  assert.equal(capture.manifestPath, join(candidate, "release/manifest.json"))
  for (const [path, sha] of Object.entries(capture.inputs)) {
    // Adoption replaces the manifest and preserves the exact pre-adoption bytes.
    const input = path === capture.manifestPath ? join(candidate, "pre-posters-" + previous.slice(0, 12), "manifest.json") : path
    assert.equal(await digest(input), sha, `Capture input changed: ${input}`)
  }
  for (const profile of ["desktop-poster", "mobile-native"]) for (const item of captureCases("release", profile, manifest)) {
    const matches = capture.captures.filter(frame => frame.profile === profile && frame.case === item.id)
    assert.equal(matches.length, 1)
    const frame = matches[0]
    assertOfflineReceipt(frame, profile, item, manifest)
    assert.equal(frame.filename, `${profile}-${item.id}.png`)
    assert.equal(await digest(join(dirname(adoption.captureReport), frame.filename)), frame.sha256)
  }
  for (const file of manifest.files.filter(entry => entry.file.endsWith(".webp"))) {
    const poster = capture.posters[file.file === "poster-mobile.webp" ? "poster-mobile-native.webp" : file.file]
    const source = file.file === "poster-mobile.webp" ? "mobile-native-neutral" : "desktop-poster-" + (file.file === "poster-desktop.webp" ? "neutral" : file.file.slice(0, -5))
    assert.equal(poster.sourceCapture, source + ".png")
    assert.equal(poster.sourceSha256, capture.captures.find(frame => frame.filename === poster.sourceCapture).sha256)
    assert.equal(poster.sha256, file.sha256, "Staged poster differs from its browser capture")
  }
}
