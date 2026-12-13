import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { FacilityHeroAnnotations } from "@/components/marketing/facility-hero-annotations"

function annotations(release: string) {
  const root = document.createElement("div")
  root.innerHTML = renderToStaticMarkup(<FacilityHeroAnnotations release={release} />)
  return root
}

describe("cinematic camera projections", () => {
  it("uses the studio equipment anchors with the exact phone offset and the video's own lamps", () => {
    const root = annotations("cinematic-v2")
    const scenes = root.querySelectorAll("svg")
    expect(scenes).toHaveLength(2)
    expect(scenes[0].getAttribute("viewBox")).toBe("0 0 1600 1000")
    expect(scenes[1].getAttribute("viewBox")).toBe("0 0 1600 1200")
    expect(scenes[1].firstElementChild?.getAttribute("transform")).toBe("translate(0 100)")
    for (const scene of scenes) {
      expect(scene.getAttribute("aria-hidden")).toBe("true")
      expect([...scene.querySelectorAll("text")].map(node => node.textContent)).toEqual(["Power", "Cooling", "Workloads"])
      expect([...scene.querySelectorAll("circle")].map(node => [node.getAttribute("cx"), node.getAttribute("cy")])).toEqual([
        ["347.787", "301.41"], ["1170.341", "225.392"], ["871.019", "551.911"],
      ])
      expect(scene.querySelector(".gn-home-activity")).toBeNull()
    }
  })

  it("preserves original camera lamps on rollback and omits all overlays for unknown releases", () => {
    const root = annotations("cinematic-v1")
    expect(root.querySelectorAll("[data-light]")).toHaveLength(24)
    expect(root.querySelector(".gn-home-annotation-lines circle")?.getAttribute("cx")).toBe("384.563")
    expect(annotations("cinematic-v99").childElementCount).toBe(0)
  })
})
