import { selectAssessment } from "@/lib/assessment/selectors"
import type { AssessmentRecord } from "@/types/assessment"

export function AssessmentCapacityTable({ record }: { record: AssessmentRecord }) {
  const view = selectAssessment(record)
  const rows = [
    ["Nominal increment", view.nominal, "Authored nameplate/headroom input; not a screened operating commitment."],
    ["Requested workload", view.requested, record.requestedProfile.id],
    ["Modeled eligible increment", view.modeled, record.modeledEligible.status === "known" ? "Subject to the stated synthetic assumptions and conditions." : record.modeledEligible.reason],
    ["Proposed revised workload", view.revised, record.revisedProfile?.id ?? "No revised profile is proposed."],
    ["Minimum viable increment", view.minimumViable, "Specific to this workload; not inherited from another fixture."],
    ["Operator-accepted increment", view.operatorAccepted, record.operatorAccepted.status !== "known" ? record.operatorAccepted.reason : ""],
    ["Observed delivered increment", view.delivered, record.observedDelivered.status !== "known" ? record.observedDelivered.reason : ""],
  ]
  // Keep the same caption and header associations when narrow containers
  // switch to block layout. Explicit roles preserve table navigation in WebKit.
  return (
    <div className="@container min-w-0 rounded-xl border border-border">
      <table role="table" className="w-full border-collapse text-left text-sm [overflow-wrap:anywhere] @max-xl:block" data-testid="assessment-capacity-table">
        <caption className="px-5 py-4 text-left leading-6 text-muted-foreground @max-xl:block @max-xl:px-3">
          All quantities share the {record.basis.meterBoundary.toLowerCase()}, {view.reference} reference, and {view.interval} window. Values are additional load, not total facility capability.
        </caption>
        <thead role="rowgroup" className="bg-surface-2 text-foreground @max-xl:sr-only">
          <tr role="row">
            <th role="columnheader" scope="col" className="p-4 font-medium">Quantity</th>
            <th role="columnheader" scope="col" className="p-4 font-medium">Value</th>
            <th role="columnheader" scope="col" className="p-4 font-medium">Meaning</th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="@max-xl:block">
          {rows.map(([label, value, meaning]) => (
            <tr key={label} role="row" className="border-t border-border @max-xl:block @max-xl:px-3 @max-xl:py-4">
              <th role="rowheader" scope="row" className="font-medium text-foreground @max-xl:block @xl:p-4">{label}</th>
              <td role="cell" className="text-foreground tabular-nums @max-xl:block @max-xl:py-1 @max-xl:text-lg @max-xl:font-medium @xl:p-4 @xl:whitespace-nowrap">{value}</td>
              <td role="cell" className="leading-6 text-muted-foreground @max-xl:block @xl:max-w-sm @xl:p-4">{meaning}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
