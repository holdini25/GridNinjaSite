import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import { join, relative, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { execFileSync } from "node:child_process"
import sharp from "sharp"
import { readApprovedManifest, readFacilityRegistry, validateSelectedFacility } from "./build-selection.mjs"
import { validateInspectionField } from "../../src/lib/facility/inspection-field.mjs"

import { overviewFiles as expectedFiles, expectedReleaseFiles, manifestSchema, registrySchema, releasePattern } from "../../src/lib/facility/manifest-schema.mjs"
export { expectedFiles, expectedReleaseFiles, manifestSchema, registrySchema, releasePattern }
export const hash = bytes => createHash("sha256").update(bytes).digest("hex")

/** A saved specimen master can otherwise retain an older packed image with the
 * same name. V5 derivatives share one baked atlas set, including exact bytes. */
function embeddedSurfaces(document, binary) {
  let orm
  const roles = new Map()
  for (const material of document.materials) {
    for (const [role, reference] of [["normal", material.normalTexture], ["orm", material.pbrMetallicRoughness?.metallicRoughnessTexture], ["color", material.pbrMetallicRoughness?.baseColorTexture]]) {
      if (!reference) continue
      const image = document.images[document.textures[reference.index].source]
      const view = document.bufferViews[image.bufferView]
      const start = view.byteOffset ?? 0
      const bytes = binary.subarray(start, start + view.byteLength)
      if (role === "orm") orm = bytes
      const digest = hash(bytes)
      if (roles.has(role)) assert.equal(roles.get(role), digest, `Multiple ${role} atlases in one asset`)
      roles.set(role, digest)
    }
  }
  assert.deepEqual([...roles.keys()].sort(), ["color", "normal", "orm"], "V5 must contain its complete shared atlas set")
  return { hashes: Object.fromEntries(roles), orm }
}

// The rack alone owns the contact tile. Duplicating it onto unrelated models
// changed their most distant mip levels even with no direct UV overlap.
async function inspectionParent(manifest) {
  const { parentRelease, parentManifestSha256 } = manifest.source.derivation
  const entry = (await readFacilityRegistry()).find(item => item.release === parentRelease)
  assert.equal(entry?.manifestSha256, parentManifestSha256, "Unapproved inspection parent")
  const { manifest: parent } = await readApprovedManifest(entry)
  for (const name of ["facility.glb", "cooling.glb"]) {
    assert.deepEqual(manifest.files.find(file => file.file === name), parent.files.find(file => file.file === name), `${name} must match the original model and atlas exactly`)
  }
  const bytes = await readFile(join("src/content/facility-releases", parentRelease, "rack.glb"))
  assert.equal(hash(bytes), parent.files.find(file => file.file === "rack.glb").sha256)
  const length = bytes.readUInt32LE(12)
  return embeddedSurfaces(JSON.parse(bytes.subarray(20, 20 + length).toString()), bytes.subarray(28 + length))
}

async function verifyContactTile(parent, rack) {
  assert.equal(parent.hashes.orm, "7ad5bf03d3542d0668d7f960b30f64858704482c8b0034cefedda2a0caed7904")
  assert.deepEqual(rack.hashes, { ...parent.hashes, orm: "e8121ad8ada19571dce65e75a5940a07862be38cc222d10e798a4d737bdeb602" }, "Unapproved inspection atlas")
  const [original, contact] = await Promise.all([parent.orm, rack.orm].map(async bytes => {
    const { info, data } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height, info.channels], [512, 512, 4])
    return data
  }))
  const rubber = original.readUIntBE((48 * 512 + 464) * 4 + 1, 3)
  for (let y = 0; y < 32; y++) for (let x = 480; x < 512; x++) {
    const pixel = (y * 512 + x) * 4
    assert.equal(original.readUInt32BE(pixel), 0xffffffff, "Reserved tile already in use")
    assert.equal(contact.readUIntBE(pixel + 1, 3), rubber, "Rubber roughness, metallic or alpha changed")
    // Restore the reserved pixels in the decoded comparison buffer only.
    contact.writeUInt32BE(0xffffffff, pixel)
  }
  assert(original.equals(contact), "Contact bake modified texels outside the reserved 32×32 tile")
}

/** Shared by staging, freezing and registered-release validation. */
export async function validateFacilityDirectory(directory, release, { manifestDigest, reportPath } = {}) {
  assert.match(release, releasePattern, "Invalid facility release ID")
  const manifestBytes = await readFile(join(directory, "manifest.json"))
  if (manifestDigest) assert.equal(hash(manifestBytes), manifestDigest, "Unapproved manifest bytes")
  const manifest = manifestSchema.parse(JSON.parse(manifestBytes))
  assert.equal(manifest.release, release, "Manifest release identity mismatch")
  const parent = manifest.specimens?.rack?.profile.surfaces?.inspectionLight ? await inspectionParent(manifest) : null
  let surfaceHashes = parent?.hashes
  assert.deepEqual((await readdir(directory)).sort(), [...expectedReleaseFiles(manifest), "manifest.json"].sort(), "Release must contain only complete allowlisted artifacts")
  for (const file of manifest.files) {
    const bytes = await readFile(join(directory, file.file))
    assert.equal(bytes.length, file.bytes, `${file.file} length mismatch`)
    assert.equal(hash(bytes), file.sha256, `${file.file} digest mismatch`)
    if (file.file.endsWith(".webp")) {
      const metadata = await sharp(bytes).metadata()
      assert.equal(metadata.format, "webp", "Posters must be actual WebP files")
      assert.deepEqual([metadata.width, metadata.height], file.file === "poster-mobile.webp" ? [680, manifest.profile.inspection ? 510 : 400] : [1360, 800], "Poster camera aspect/dimensions mismatch")
    } else {
      const jsonLength = bytes.readUInt32LE(12)
      const document = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString())
      const binary = bytes.subarray(28 + jsonLength)
      const specimen = file.file === "facility.glb" ? undefined : file.file.slice(0, -4)
      const profile = specimen ? manifest.specimens?.[specimen]?.profile : manifest.profile
      validateInspectionField(document, binary, profile?.surfaces, specimen)
      if (file.file === "facility.glb" && manifest.equipmentIndex) {
        const root = document.nodes.find(node => node.extras?.gnId === "GN_EXPORT")
        const topology = typeof root?.extras?.gnTopology === "string" ? JSON.parse(root.extras.gnTopology) : root?.extras?.gnTopology
        assert(topology?.equipment, "Public equipment index requires authored topology")
        assert.deepEqual(manifest.equipmentIndex.equipment, topology.equipment.map(({ id, label, system, role, bounds }) => ({ id, label, system, role, bounds })), "Public equipment index differs from authored topology")
      }
      execFileSync(process.execPath, ["assets-source/facility/validate.mjs", join(directory, file.file), file.file === "facility.glb" ? (reportPath ?? resolve("build/facility", release, "validation.json")) : resolve("build/facility", release, file.file.replace(".glb", "-validation.json"))], { stdio: "pipe" })
      if (manifest.profile.surfaces) {
        const surfaces = embeddedSurfaces(document, binary)
        if (parent && specimen === "rack") await verifyContactTile(parent, surfaces)
        else if (surfaceHashes) assert.deepEqual(surfaces.hashes, surfaceHashes, `${file.file} contains stale or divergent surface atlases`)
        else surfaceHashes = surfaces.hashes
      }
    }
  }
  return { manifest, manifestBytes }
}

async function main() {
  const args = process.argv.slice(2)
  assert(args.every(arg => arg === "--build") && args.length <= 1, "Usage: validate-release.mjs [--build]")
  const root = process.cwd()
  const registry = await readFacilityRegistry(root)
  await validateSelectedFacility({ root, registry })
  const approved = new Set(["src/content/facility-releases/registry.json"])
  for (const entry of registry.filter(entry => entry.status === "available")) {
    const base = `src/content/facility-releases/${entry.release}`
    const { manifest } = await validateFacilityDirectory(join(root, base), entry.release, { manifestDigest: entry.manifestSha256 })
    for (const file of ["manifest.json", ...expectedReleaseFiles(manifest)]) approved.add(`${base}/${file}`)
  }
  if (args.includes("--build")) {
    const walk = async dir => (await Promise.all((await readdir(dir, { withFileTypes: true })).map(item => item.isDirectory() ? walk(join(dir, item.name)) : [join(dir, item.name)]))).flat()
    const publicFiles = await walk(join(root, "public"))
    assert(!publicFiles.some(file => /\/facility\//.test(file)), "Facility release gating must not be bypassed through public/")
    const traces = (await walk(join(root, ".next/server"))).filter(file => file.endsWith(".nft.json"))
    let foundRoute = false
    for (const trace of traces) {
      const files = JSON.parse(await readFile(trace, "utf8")).files.map(file => relative(root, resolve(trace, "..", file)))
      for (const file of files) {
        assert(!file.startsWith("assets-source/") && !file.startsWith("build/facility/"), `Private asset traced: ${file}`)
        if (file.startsWith("src/content/facility-releases/")) assert(approved.has(file), `Unregistered visual traced: ${file}`)
      }
      if (trace.includes("/assets/facility/")) {
        foundRoute = true
        for (const file of approved) if (!file.endsWith("registry.json")) assert(files.includes(file), `Visual deployment missing ${file}`)
      }
    }
    assert(foundRoute, "Facility asset handler trace missing")
  }
  console.log(`Facility release validation passed (${registry.filter(entry => entry.status === "available").length} available releases).`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main()
