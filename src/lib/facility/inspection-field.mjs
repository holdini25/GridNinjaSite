// Shared by release validation and the browser before any GPU allocation.
// v1 binds exactly one field to the fixed plug in the v12 rack's Dark batch.
const receiver = "GN_RACK_POWER_Dark"
export const inspectionBounds = [[.3175, 1.462, -.381], [.3525, 1.494, -.346]]
const [minimum, maximum] = inspectionBounds

function packed(document, binary, index, type, component, stride, normalized = false) {
  const accessor = document.accessors?.[index], view = document.bufferViews?.[accessor?.bufferView]
  if (!Number.isInteger(index) || !accessor || !Number.isInteger(accessor.bufferView) || accessor.sparse || accessor.type !== type ||
      accessor.componentType !== component || (accessor.normalized ?? false) !== normalized ||
      !Number.isInteger(accessor.count) || accessor.count < 1 || accessor.count > 72000 ||
      !view || view.buffer !== 0 || (view.byteStride ?? stride) !== stride ||
      (accessor.byteOffset ?? 0) !== 0 || view.byteLength !== accessor.count * stride) {
    throw new Error("inspection_accessor")
  }
  const offset = view.byteOffset ?? 0
  if (!Number.isSafeInteger(offset) || offset < 0 || offset % Math.min(stride, 4) || offset + view.byteLength > binary.byteLength) throw new Error("inspection_bounds")
  return new DataView(binary.buffer, binary.byteOffset + offset, view.byteLength)
}

function verifyOwner(document, meshIndex) {
  const nodes = document.nodes
  const owners = nodes.filter(node => node.mesh === meshIndex)
  const parent = node => {
    const index = nodes.indexOf(node)
    const matches = nodes.filter(candidate => candidate.children?.includes(index))
    if (matches.length !== 1) throw new Error("inspection_ownership")
    return matches[0]
  }
  if (owners.length !== 1 || owners[0].name !== receiver) throw new Error("inspection_ownership")
  const power = parent(owners[0]), root = parent(power)
  if (power.extras?.gnId !== "GN_RACK_POWER" || root.extras?.gnId !== "GN_SPECIMEN_ROOT") throw new Error("inspection_ownership")
  for (const node of [owners[0], power, root]) {
    if (["translation", "rotation", "scale", "matrix", "skin"].some(key => node[key] !== undefined)) throw new Error("inspection_transform")
  }
  const metadata = root.extras.gnSpecimen
  const { rackMotion, parts } = typeof metadata === "string" ? JSON.parse(metadata) : metadata
  const id = power.extras.gnId
  if (!rackMotion?.serviceDetail?.partIds.includes(id) || parts[5]?.objectId !== id || parts[5].id !== id ||
      [rackMotion.door.objectId, rackMotion.tray.objectId, ...rackMotion.cutawayObjectIds].includes(id)) throw new Error("inspection_moving_receiver")
}

/** The enclosing model's exact digest covers field, geometry, mask and indices. */
export function validateInspectionField(document, binary, surfaces, specimen) {
  const useLight = surfaces?.pipeline === "pbr-semantic-inspection-v1"
  if (useLight !== Boolean(surfaces?.inspectionLight) || (useLight && specimen !== "rack")) throw new Error("inspection_profile")
  let found = false
  for (const [meshIndex, mesh] of (document.meshes ?? []).entries()) {
    for (const primitive of mesh.primitives) {
      const attributes = primitive.attributes
      if (Object.keys(attributes).some(name => name !== "_GN_INSPECT" && name.toUpperCase() === "_GN_INSPECT")) throw new Error("inspection_alias")
      if (attributes._GN_INSPECT === undefined) continue
      if (!useLight || found || mesh.name !== receiver || mesh.primitives.length !== 1 ||
          (primitive.mode ?? 4) !== 4 || primitive.targets || document.materials[primitive.material]?.extras?.gnSurfaceRole !== "rubber") throw new Error("inspection_receiver")
      verifyOwner(document, meshIndex)
      const field = packed(document, binary, attributes._GN_INSPECT, "VEC4", 5121, 4, true)
      const positions = packed(document, binary, attributes.POSITION, "VEC3", 5126, 12)
      const equipment = packed(document, binary, attributes._GN_EQUIPMENT_ID, "SCALAR", 5126, 4)
      const indices = packed(document, binary, primitive.indices, "SCALAR", 5123, 2)
      const count = field.byteLength / 4
      if (count < 612 || positions.byteLength !== count * 12 || equipment.byteLength !== count * 4 || indices.byteLength % 6) throw new Error("inspection_count")
      const faces = new Uint8Array(count)
      let channels = 0
      for (let vertex = 0; vertex < count; vertex++) {
        const offset = vertex * 4
        // Preserve the parent vertices, including the adjacent cable end
        // inside the plug bounds. Only plug faces may be subdivided.
        const member = (vertex >= 216 && vertex < 240) || vertex >= 612
        if (!member) {
          if (field.getUint32(offset) !== 0) throw new Error("inspection_nonreceiver")
          continue
        }
        if (field.getUint8(offset + 3) !== 255 || equipment.getFloat32(offset, true) !== 5) throw new Error("inspection_membership")
        for (let axis = 0; axis < 3; axis++) {
          const value = positions.getFloat32(vertex * 12 + axis * 4, true)
          if (!(value >= minimum[axis] - 1e-6 && value <= maximum[axis] + 1e-6)) throw new Error("inspection_position")
          if (Math.abs(value - minimum[axis]) <= 1e-6) faces[vertex] |= 1 << (axis * 2)
          if (Math.abs(value - maximum[axis]) <= 1e-6) faces[vertex] |= 2 << (axis * 2)
          if (field.getUint8(offset + axis)) channels |= 1 << axis
        }
      }
      let receiverTriangles = 0
      for (let offset = 0; offset < indices.byteLength; offset += 6) {
        let mask = 0, commonFace = 63
        for (let corner = 0; corner < 3; corner++) {
          const vertex = indices.getUint16(offset + corner * 2, true)
          if (vertex >= count) throw new Error("inspection_index")
          mask += field.getUint8(vertex * 4 + 3)
          commonFace &= faces[vertex]
        }
        if (mask === 3 * 255) {
          if (!commonFace) throw new Error("inspection_nonplanar_triangle")
          receiverTriangles++
        } else if (mask) throw new Error("inspection_mixed_triangle")
      }
      if (receiverTriangles < 12 || channels !== 7) throw new Error("inspection_empty")
      found = true
    }
  }
  if (useLight && !found) throw new Error("inspection_missing")
}
