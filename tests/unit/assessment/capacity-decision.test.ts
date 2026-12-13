import { describe, expect, it } from "vitest"
import { assessmentFixtures } from "@/content/assessments/fixtures"
import { selectCapacityDecision } from "@/lib/assessment/capacity-decision"

describe("public capacity comparison", () => {
  it.each([
    ["a", 5, "5.8 MW", "ALLOW", "Modeled headroom", "0.8 MW", null],
    ["b", 7, "5.8 MW", "REPAIR", "Request gap", "1.2 MW", null],
    ["c", 7, "5.8 MW", "REJECT", "Request gap", "1.2 MW", "0.7 MW"],
    ["d", 5, "Unknown", "NO-PROOF", "Request gap", "Unknown", null],
  ] as const)("keeps fixture %s tied to its published record", (scenario, requestMW, modeled, screeningOutcome, deltaLabel, delta, shortfall) => {
    const view = selectCapacityDecision(assessmentFixtures[scenario])
    expect(view).toMatchObject({ requestMW, modeled, screeningOutcome, deltaLabel, delta, shortfall,
      reference: "20.0 MW", version: "1.0.0", operatorAccepted: "Not applicable", delivered: "Not applicable" })
    expect(view.gauge).toEqual(scenario === "d" ? null : { request: requestMW * 1000, eligible: 5800, maximum: 7000, minimum: scenario === "c" ? 6500 : null })
    expect(view.sample).toBe(`/demo?scenario=${scenario}&version=1.0.0&perspective=business#decision-brief`)
  })
})
