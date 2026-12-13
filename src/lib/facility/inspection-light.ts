import { Mesh, MeshStandardMaterial, Uint8BufferAttribute, type Object3D } from "three"
import type { InspectionLight } from "@/types/facility"

/** Resolve the one affected material after GLTFLoader has created the scene.
 * Other batches using this material must explicitly contribute zero. */
export function bindInspectionLight(scene: Object3D, profile: InspectionLight) {
  let receiver: MeshStandardMaterial | undefined
  scene.traverse(object => {
    if (!(object instanceof Mesh)) return
    const attribute = object.geometry.getAttribute("_gn_inspect")
    if (!attribute) return
    if (receiver || !(object.material instanceof MeshStandardMaterial) || !attribute.normalized ||
        attribute.itemSize !== 4 || !(attribute.array instanceof Uint8Array) ||
        attribute.count !== object.geometry.getAttribute("position").count) throw new Error("inspection_binding")
    receiver = object.material
  })
  if (!receiver) throw new Error("inspection_binding")
  scene.traverse(object => {
    if (!(object instanceof Mesh) || object.material !== receiver || object.geometry.hasAttribute("_gn_inspect")) return
    const size = object.geometry.getAttribute("position").count * 4
    object.geometry.setAttribute("_gn_inspect", new Uint8BufferAttribute(size, 4, true))
  })
  return Object.assign(createInspectionLight(profile), { receiver })
}

/** A cue is active only in the committed close-up. The preview/focus target
 * biases the sampled direction, never the underlying equipment activity. */
export function createInspectionLight(profile: InspectionLight) {
  const weights = new Float32Array(3)
  const scale = profile.normalization * profile.gain
  let amount = 0, direction = 0
  function clear() {
    amount = direction = 0
    weights.fill(0)
  }
  return {
    weights, clear,
    get amount() { return amount },
    snapshot() { return { amount, weights: [...weights] } },
    sample(settled: boolean, partId: string | undefined, blend: number) {
      if (!settled) { clear(); return false }
      const target = partId === "GN_RACK_POWER" ? 1 : partId === "GN_RACK_FRAME" ? -1 : 0
      amount += (1 - amount) * blend
      direction += (target - direction) * blend
      if (1 - amount < .002) amount = 1
      if (Math.abs(target - direction) < .002) direction = target
      const tilt = profile.maxDirectionalMix * direction
      const intensity = amount * scale
      weights[0] = Math.max(0, -tilt) * intensity
      weights[1] = (1 - Math.abs(tilt)) * intensity
      weights[2] = Math.max(0, tilt) * intensity
      return amount !== 1 || direction !== target
    },
  }
}
