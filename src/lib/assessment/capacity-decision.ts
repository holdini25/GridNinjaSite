import type { AssessmentRecord } from "@/types/assessment"
import { formatKWAsMW } from "./format"
import { assessmentSelectionHref, selectAssessment, selectCapacityComparison } from "./selectors"

/** Project validated records on the server. Never send the parser or the full
 * engineering record to the landing page just to switch between examples. */
export function selectCapacityDecision(record: AssessmentRecord) {
  const view = selectAssessment(record)
  const comparison = selectCapacityComparison(record)
  const request = record.requestedProfile.incrementKW
  const eligible = record.modeledEligible.status === "known" ? record.modeledEligible.valueKW : null
  const minimum = record.minimumViableIncrementKW
  const delta = comparison.requestDifferenceKW
  const headroom = delta !== null && delta < 0
  const scenario = record.scenario
  return {
    scenario, id: record.publication.id.toUpperCase(), version: record.publication.version,
    ...view, requestMW: request / 1_000, question: record.commercial.question,
    reason: record.reasons.map(reason => reason.detail).join(" "),
    sample: assessmentSelectionHref({ status: "ready", scenario, version: record.publication.version, perspective: "business" }),
    delta: delta === null ? "Unknown" : formatKWAsMW(Math.abs(delta)),
    deltaLabel: headroom ? "Modeled headroom" : "Request gap",
    shortfall: minimum !== null && eligible !== null && minimum > eligible ? formatKWAsMW(minimum - eligible) : null,
    gauge: eligible === null ? null : { request, eligible, minimum, maximum: comparison.maximumKW },
  }
}

export type CapacityDecision = ReturnType<typeof selectCapacityDecision>
