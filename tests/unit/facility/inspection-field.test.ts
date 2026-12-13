// @vitest-environment node
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { manifestSchema } from "@/lib/facility/manifest-schema.mjs"
import { preflightSurfaceContract } from "@/lib/facility/surface-contract"
import type { FacilitySurfaceProfile } from "@/types/facility"

// Exercise the real fixed plug and adjacent cable on the immutable parent rack.
// Synthetic irradiance isolates the contract from any particular bake.
const root = "src/content/facility-releases/facility-v12/"
const bytes = readFileSync(root + "rack.glb"), parent = readFileSync(root + "manifest.json", "utf8")
const header = bytes.readUInt32LE(12), start = 28 + header, offset = bytes.length - start
const profile: FacilitySurfaceProfile = {
  version: 1, pipeline: "pbr-semantic-inspection-v1", uvSet: 0, maxTextureBytes: 3145728,
  inspectionLight: { version: 1, attribute: "_GN_INSPECT", normalization: 2, gain: .5, maxDirectionalMix: .18 },
}

function fixture() {
  const document = JSON.parse(bytes.subarray(20, 20 + header).toString())
  const meshIndex = document.meshes.findIndex((mesh: { name: string }) => mesh.name === "GN_RACK_POWER_Dark")
  const primitive = document.meshes[meshIndex].primitives[0]
  const count = document.accessors[primitive.attributes.POSITION].count
  const field = Buffer.alloc(count * 4).fill(255, 216 * 4, 240 * 4)
  const binary = Buffer.concat([bytes.subarray(start), field])
  const bufferView = document.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: field.length }) - 1
  const accessor = { bufferView, componentType: 5121, count, type: "VEC4", normalized: true }
  primitive.attributes._GN_INSPECT = document.accessors.push(accessor) - 1
  document.buffers[0].byteLength = binary.length
  const position = (index: number) => document.bufferViews[document.accessors[index].bufferView].byteOffset
  return {
    document, accessor, primitive, binary, meshIndex,
    indices: position(primitive.indices), positions: position(primitive.attributes.POSITION),
    verify: () => preflightSurfaceContract(document, binary, profile, "rack"),
  }
}

describe("fixed service connection field", () => {
  it("preserves the registered v12 overview and cooling bytes and limits the v13 bake to the rack", () => {
    const directory = "src/content/facility-releases/facility-v13/"
    const current = manifestSchema.parse(JSON.parse(readFileSync(directory + "manifest.json", "utf8")))
    expect(current.source.derivation?.parentRelease).toBe("facility-v12")
    for (const name of ["facility.glb", "cooling.glb"]) {
      expect(readFileSync(directory + name).equals(readFileSync(root + name))).toBe(true)
    }
    const surfaces = current.specimens!.rack!.profile.surfaces!
    expect(surfaces.pipeline).toBe("pbr-semantic-inspection-v1")
    const glb = readFileSync(directory + "rack.glb"), header = glb.readUInt32LE(12)
    const document = JSON.parse(glb.subarray(20, 20 + header).toString())
    expect(preflightSurfaceContract(document, glb.subarray(28 + header), surfaces, "rack").textureBytes).toBe(3145724)
  })


  it("requires the dedicated version and a bounded rack-only calibration", () => {
    const manifest = JSON.parse(parent)
    manifest.specimens.rack.profile.surfaces = structuredClone(profile)
    expect(manifestSchema.safeParse(manifest).success).toBe(true)
    const surface = manifest.specimens.rack.profile.surfaces
    for (const change of [{ version: 2 }, { gain: Infinity }, { gain: 0 }, { normalization: 0 }, { maxDirectionalMix: 0 }, { maxDirectionalMix: .19 }, { attribute: "_OTHER" }]) {
      surface.inspectionLight = { ...profile.inspectionLight, ...change }
      expect(manifestSchema.safeParse(manifest).success).toBe(false)
    }
    surface.inspectionLight = profile.inspectionLight
    surface.pipeline = "pbr-semantic-v2"
    expect(manifestSchema.safeParse(manifest).success).toBe(false)
    manifest.specimens.rack.profile.surfaces = profile
    manifest.specimens.cooling.profile.surfaces = profile
    expect(manifestSchema.safeParse(manifest).success).toBe(false)
  })

  it("keeps the original three textures and fails closed on an absent or unexpected field", () => {
    const { document, binary, verify, primitive } = fixture()
    expect(verify().textureBytes).toBe(3145724)
    expect(() => preflightSurfaceContract(document, binary, profile, "cooling")).toThrow("inspection_profile")
    const original = JSON.parse(parent).specimens.rack.profile.surfaces
    expect(() => preflightSurfaceContract(document, binary, original, "rack")).toThrow("inspection_receiver")
    delete primitive.attributes._GN_INSPECT
    expect(verify).toThrow("inspection_missing")
    expect(preflightSurfaceContract(document, binary, original, "rack").textureBytes).toBe(3145724)
  })

  it("rejects aliased, unnormalized, non-stationary or out-of-range data", () => {
    const { accessor, document, primitive, binary, meshIndex, positions, verify } = fixture()
    primitive.attributes._gn_inspect = primitive.attributes._GN_INSPECT
    expect(verify).toThrow("inspection_alias")
    delete primitive.attributes._gn_inspect
    accessor.normalized = false
    expect(verify).toThrow("inspection_accessor")
    accessor.normalized = true
    document.meshes[0].primitives[0].attributes._GN_INSPECT = primitive.attributes._GN_INSPECT
    expect(verify).toThrow("inspection_receiver")
    delete document.meshes[0].primitives[0].attributes._GN_INSPECT
    const owner = document.nodes.findIndex((node: { mesh: number }) => node.mesh === meshIndex)
    const door = document.nodes.find((node: { extras?: { gnId: string } }) => node.extras?.gnId === "GN_RACK_DOOR")
    door.children.push(owner)
    expect(verify).toThrow("inspection_ownership")
    door.children.pop()
    document.nodes[owner].translation = [0, 0, .18]
    expect(verify).toThrow("inspection_transform")
    delete document.nodes[owner].translation
    binary.writeFloatLE(NaN, positions + 216 * 12)
    expect(verify).toThrow("inspection_position")
  })

  it("requires all three emitters and keeps interpolation on a single plug face", () => {
    const { binary, positions, verify } = fixture()
    for (let i = 216; i < 240; i++) binary[offset + i * 4 + 2] = 0
    expect(verify).toThrow("inspection_empty")
    binary[offset + 216 * 4 + 2] = 255
    for (const [axis, value] of [.335, 1.478, -.3635].entries()) binary.writeFloatLE(value, positions + 216 * 12 + axis * 4)
    expect(verify).toThrow("inspection_nonplanar_triangle")
  })

  it("rejects mask leakage onto the cable, partial membership and mixed triangles", () => {
    const { binary, verify, indices } = fixture()
    binary[offset] = 1
    expect(verify).toThrow("inspection_nonreceiver")
    binary[offset] = 0
    binary[offset + 216 * 4 + 3] = 254
    expect(verify).toThrow("inspection_membership")
    binary[offset + 216 * 4 + 3] = 255
    binary.writeUInt16LE(216, indices)
    expect(verify).toThrow("inspection_mixed_triangle")
    binary.writeUInt16LE(612, indices)
    expect(verify).toThrow("inspection_index")
  })
})
