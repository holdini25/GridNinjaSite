import type { CapacityDecision } from "@/lib/assessment/capacity-decision"
import "./capacity-scale.css"

/** The adjacent readout always supplies equivalent text. All markers use
 * absolute kW positions, including the service floor, on the same axis. */
export function CapacityScale({ gauge }: Pick<CapacityDecision, "gauge">) {
  if (!gauge) return null
  const { request, eligible, minimum, maximum } = gauge
  const percent = (value: number) => `${value / maximum * 100}%`
  const low = Math.min(request, eligible)
  return <div className="gn-scale" aria-hidden="true" data-testid="capacity-scale">
    <div className="gn-scale-track">
      <span style={{ width: percent(low) }} />
      <span className={request > eligible ? "gn-scale-gap" : "gn-scale-room"} style={{ width: percent(Math.abs(request - eligible)) }} />
    </div>
    {request < maximum && <i className="gn-scale-request" style={{ left: percent(request) }} />}
    {minimum !== null && <i className="gn-scale-minimum" style={{ left: percent(minimum) }} />}
    <div className="gn-scale-axis">{Array.from({ length: 8 }, (_, tick) => <span key={tick}>{tick === 7 ? "7 MW" : tick}</span>)}</div>
  </div>
}
