import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { FacilityHeroAnnotations } from "@/components/marketing/facility-hero-annotations"

function annotations(release: string) {
  const root = document.createElement("div")
  root.innerHTML = renderToStaticMarkup(<FacilityHeroAnnotations release={release} />)
  return root
}

describe("cinematic camera projections", () => {
  it("uses the studio equipment and rack anchors with the exact phone offset", () => {
    const root = annotations("cinematic-v2")
    const scenes = root.querySelectorAll("svg")
    expect(scenes).toHaveLength(2)
    expect(scenes[0].getAttribute("viewBox")).toBe("0 0 1600 1000")
    expect(scenes[1].getAttribute("viewBox")).toBe("0 0 1600 1200")
    expect(scenes[1].firstElementChild?.getAttribute("transform")).toBe("translate(0 100)")
    for (const scene of scenes) {
      expect(scene.getAttribute("aria-hidden")).toBe("true")
      expect([...scene.querySelectorAll("text")].map(node => node.textContent)).toEqual(["Power", "Cooling", "Workloads"])
      expect([...scene.querySelectorAll(".gn-home-annotation-lines circle")].map(node => [node.getAttribute("cx"), node.getAttribute("cy")])).toEqual([
        ["347.787", "301.41"], ["1170.341", "225.392"], ["871.019", "551.911"],
      ])
      const lights = scene.querySelector(".gn-studio-activity")!
      expect(lights.parentElement).toBe(scene.firstElementChild)
      expect(lights.getAttribute("fill")).toBe(`url(#${scene.querySelector("radialGradient")!.id})`)
      const points = [...lights.querySelectorAll("circle")]
      expect(points.map(node => [node.dataset.light, Number(node.getAttribute("cx")), Number(node.getAttribute("cy"))])).toEqual([
        ["GN_LED_01", 469.846, 514.227], ["GN_LED_14", 726.064, 537.604],
        ["GN_LED_08", 640.658, 631.914], ["GN_LED_17", 811.47, 627.078],
        ["GN_LED_05", 555.252, 542.44], ["GN_LED_45", 1056.002, 550.046],
        ["GN_LED_00", 469.846, 575.489], ["GN_LED_12", 726.064, 660.126],
        ["GN_LED_18", 811.47, 565.817],
      ])
    }
    expect(new Set([...root.querySelectorAll("radialGradient")].map(node => node.id)).size).toBe(2)
  })

  it("staggered studio bursts reserve a quiet interval even across each period boundary", () => {
    const lights = annotations("cinematic-v2").querySelector(".gn-studio-activity")!
    const periods = new Map<number, number[]>()
    for (const point of lights.querySelectorAll("circle")) {
      const period = parseFloat(point.style.animationDuration)
      const delay = parseFloat(point.style.animationDelay)
      expect(delay).toBeGreaterThan(0)
      expect(delay).toBeLessThan(period)
      periods.set(period, [...periods.get(period) ?? [], delay])
    }
    expect(periods.size).toBe(2)
    for (const [period, delays] of periods) {
      const starts = delays.sort((a, b) => a - b)
      starts.push(starts[0] + period)
      // Even the longest double pulse is fully dark after 14% of its period.
      for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeGreaterThan(.14 * period)
    }
  })

  it("preserves original camera lamps on rollback and omits all overlays for unknown releases", () => {
    const root = annotations("cinematic-v1")
    expect(root.querySelectorAll("[data-light]")).toHaveLength(24)
    expect(root.querySelector(".gn-home-annotation-lines circle")?.getAttribute("cx")).toBe("384.563")
    expect(annotations("cinematic-v99").childElementCount).toBe(0)
  })
})
