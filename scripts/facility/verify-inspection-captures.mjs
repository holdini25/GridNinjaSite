/** Compare pose-matched native captures against the unmodified parent. */
import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import sharp from "sharp"
import { Matrix4, Vector3 } from "three"
import { inspectionBounds } from "../../src/lib/facility/inspection-field.mjs"
import { assertOfflineReceipt, captureCases, runOfflineCapture } from "../qa/offline-facility-capture.mjs"
import { hash, manifestSchema } from "./validate-release.mjs"
import { acquireComputeLock } from "./compute-lock.mjs"
import { readFacilityRegistry } from "./build-selection.mjs"

export function projectedPlug(camera, width, height) {
  const matrix = new Matrix4().fromArray(camera.projectionMatrix).multiply(new Matrix4().fromArray(camera.matrixWorld).invert())
  const pixels = []
  for (const [x] of inspectionBounds) for (const [, y] of inspectionBounds) for (const [, , z] of inspectionBounds) {
    const point = new Vector3(x, y, z).applyMatrix4(matrix)
    pixels.push([(1 + point.x) * width / 2, (1 - point.y) * height / 2])
  }
  const range = axis => {
    const values = pixels.map(point => point[axis])
    return [Math.floor(Math.min(...values)), Math.ceil(Math.max(...values))]
  }
  return [...range(0), ...range(1)]
}

async function load(directory) {
  const report = JSON.parse(await readFile(join(directory, "report.json")))
  assert(report.scope === "contact" && report.result === "pass" && report.sourceUnchanged && report.cleanup.browserClosed && report.cleanup.serverClosed)
  assert.deepEqual(report.errors, [])
  const bytes = await readFile(report.manifestPath)
  assert.equal(hash(bytes), report.manifestSha256, "Use captures from the indicated unchanged manifest")
  const manifest = manifestSchema.parse(JSON.parse(bytes))
  async function frame(profile, item) {
    const frames = report.captures.filter(frame => frame.profile === profile && frame.case === item.id)
    assert.equal(frames.length, 1)
    const [capture] = frames
    assertOfflineReceipt(capture, profile, item, manifest)
    assert.equal(capture.filename, `${profile}-${item.id}.png`)
    const png = await readFile(join(directory, capture.filename))
    assert.equal(hash(png), capture.sha256)
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const { camera, resources, drawingBuffer, graphics, mechanism, inspectionLight, color, sampling } = capture.receipt.frame
    assert.deepEqual([info.width, info.height, info.channels], [...drawingBuffer, 4])
    return { camera, resources, data, graphics, mechanism, inspectionLight, color, sampling, width: info.width, height: info.height }
  }
  return { report, manifest, frame }
}

async function compare(before, after) {
  const parent = await load(before), candidate = await load(after)
  const source = candidate.manifest.source.derivation
  assert.equal(source.parentManifestSha256, parent.report.manifestSha256)
  assert.equal(source.parentRelease, parent.manifest.release)
  assert.equal(candidate.manifest.specimens.rack.profile.surfaces.pipeline, "pbr-semantic-inspection-v1")
  assert.equal(candidate.report.bundleHash, parent.report.bundleHash)
  assert.equal(candidate.report.browser, parent.report.browser)
  const comparisons = []
  for (const profile of ["desktop-poster", "mobile-native"]) for (const item of captureCases("contact", profile, candidate.manifest)) {
    const a = await parent.frame(profile, item), b = await candidate.frame(profile, item)
    assert.deepEqual(a.camera, b.camera)
    assert.deepEqual(a.graphics, b.graphics)
    assert.deepEqual(a.sampling, b.sampling)
    assert.deepEqual(a.color, b.color)
    assert.deepEqual(a.mechanism, b.mechanism)
    assert.equal(a.inspectionLight, undefined)
    if (item.view.specimen === "rack") {
      const light = candidate.manifest.specimens.rack.profile.surfaces.inspectionLight
      const amount = Number(item.id === "rack-service-connection")
      assert.deepEqual(b.inspectionLight, { amount, weights: [0, Math.fround(amount * light.normalization * light.gain), 0] })
    } else assert.equal(b.inspectionLight, undefined)
    for (const resource of ["drawCalls", "materials", "textures", "geometries"]) assert.equal(b.resources[resource], a.resources[resource], resource)
    const [x0, x1, y0, y1] = projectedPlug(b.camera, b.width, b.height)
    let changed = 0, maximum = 0, sum = 0
    for (let i = 0; i < b.data.length; i += 4) {
      const delta = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]))
      if (!delta) continue
      const x = (i / 4) % b.width, y = Math.floor((i / 4) / b.width)
      assert(x >= x0 && x < x1 && y >= y0 && y < y1, `${profile}/${item.id}: changed pixel outside fixed plug at ${x},${y}`)
      changed++; sum += delta; maximum = Math.max(maximum, delta)
    }
    // The existing atlas also owns stationary contact occlusion in cutaway.
    if (item.id === "rack-service-connection") assert(changed > 0, "Missing visible inspection contribution")
    else if (item.id !== "rack-service-cutaway") assert.equal(changed, 0, `${profile}/${item.id}: unexpected lighting change`)
    comparisons.push({ profile, pose: item.id, changed, maximum, mean: changed ? sum / changed : 0, inspectionLight: b.inspectionLight, resources: b.resources })
  }
  return { parent: parent.report.manifestSha256, candidate: candidate.report.manifestSha256, renderer: candidate.report.captures[0].receipt.frame.graphics.renderer, comparisons }
}

async function capture(manifestPath, manifestHash, output) {
  const bytes = await readFile(manifestPath)
  assert.equal(hash(bytes), manifestHash)
  const { source: { derivation } } = manifestSchema.parse(JSON.parse(bytes))
  const { parentRelease, parentManifestSha256 } = derivation
  const registry = await readFacilityRegistry()
  assert(registry.some(entry => entry.release === parentRelease && entry.status === "available" && entry.manifestSha256 === parentManifestSha256))
  const parent = { manifestPath: join("src/content/facility-releases", parentRelease, "manifest.json"), manifestHash: parentManifestSha256 }
  const candidate = { manifestPath, manifestHash }, profiles = ["desktop-poster", "mobile-native"]
  const unlock = await acquireComputeLock("inspection-light", { task: "browser-capture" })
  let release
  try {
    release = await acquireComputeLock("inspection-light", { task: "browser-capture", path: "build/cinematic/render.lock" })
    for (const [input, scope, folder] of [[candidate, "release", "release"], [candidate, "contact", "contact"], [parent, "contact", "baseline"]]) {
      const report = await runOfflineCapture({ ...input, scope, profiles, output: join(output, folder) })
      assert.equal(report.result, "pass", `${folder}: ${report.failure ?? "incomplete capture"}`)
    }
  } finally {
    try { await release?.() } finally { await unlock() }
  }
  const comparison = await compare(join(output, "baseline"), join(output, "contact"))
  await writeFile(join(output, "comparison.json"), JSON.stringify(comparison, null, 2) + "\n", { flag: "wx" })
  console.log(`Verified ${comparison.comparisons.length} paired poses and retained native captures at ${output}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "--capture") {
    assert.equal(process.argv.length, 6, "Usage: verify-inspection-captures.mjs --capture <manifest.json> <sha256> <fresh-qa-directory>")
    await capture(...process.argv.slice(3))
  } else {
    assert.equal(process.argv.length, 4, "Usage: verify-inspection-captures.mjs <parent-directory> <candidate-directory>")
    console.log(JSON.stringify(await compare(process.argv[2], process.argv[3]), null, 2))
  }
}
