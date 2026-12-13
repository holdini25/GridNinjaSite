"use client"

import { useRef } from "react"
import { CapacityScale } from "@/components/assessment/capacity-scale"
import type { AssessmentScenario } from "@/types/assessment"
import { useHomeSelection } from "./home-selection"

const cases = {
  b: { label: "Service minimum", values: ["Unspecified", "6.5 MW"], ids: ["b", "c"] },
  a: { label: "Cooling records", values: ["Available", "Missing"], ids: ["a", "d"] },
} as const

function ExampleControls() {
  const { current, examples, select } = useHomeSelection()
  const group = current.scenario === "a" || current.scenario === "d" ? "a" : "b"
  const previous = useRef<Record<"a" | "b", AssessmentScenario>>({ a: "a", b: "b" })
  const options = cases[group]
  return <>
    <div className="gn-case-controls">
      <label>Request
        <select value={group} onChange={event => {
          previous.current[group] = current.scenario
          select(previous.current[event.target.value === "a" ? "a" : "b"])
        }}>
          {(["b", "a"] as const).map(id => <option key={id} value={id}>{examples[id].requestMW} MW</option>)}
        </select>
      </label>
      <fieldset>
        <legend className="sr-only">{options.label}</legend>
        <span aria-hidden="true">{options.label}</span>
        <div className="gn-case-choice">{options.ids.map((id, index) =>
          <label key={id}>
            <input type="radio" name="assumption" value={id} checked={id === current.scenario} onChange={() => select(id)} />
            <span>{options.values[index]}</span>
          </label>)}
        </div>
      </fieldset>
    </div>
    <noscript><nav aria-label="Read another synthetic example">
      {Object.values(examples).map(item => <a className="gn-home-text-link" key={item.id} href={item.sample}>Example {item.scenario.toUpperCase()} · {item.screeningOutcome}</a>)}
    </nav></noscript>
  </>
}

export function HomeDecision() {
  const { current: item, notice } = useHomeSelection()
  const result = {
    a: "The request fits the model. Service and operating reviews remain open.",
    b: "Would a smaller workload still meet the service requirement?",
    c: `The modeled limit falls ${item.shortfall} short of the ${item.minimumViable} minimum.`,
    d: "The cooling records are missing. The model cannot establish a limit.",
  }[item.scenario]

  return <section className="gn-decision-band" id="decision-brief" aria-labelledby="worked-heading">
    <div className="gn-home-container">
      <div className="gn-case-bar">
        <h2 id="worked-heading">Synthetic example <span>· {item.durationHours} hour</span></h2>
        <ExampleControls />
      </div>
      <article className="gn-home-decision" data-scenario={item.scenario} aria-label={`Synthetic capacity decision, fixture ${item.scenario.toUpperCase()}`}>
        <div className="gn-case-reading">
          <dl>
            <div><dt>Requested</dt><dd>{item.requested}</dd></div>
            <div><dt>Modeled eligible</dt><dd>{item.modeled}</dd></div>
            <div><dt>{item.deltaLabel}</dt><dd>{item.delta}</dd></div>
          </dl>
          <div className="gn-case-answer">
            <p>Model screen · <strong>{item.screeningOutcome}</strong></p>
            <h3>{result}</h3>
          </div>
        </div>
        <CapacityScale gauge={item.gauge} />
        <div className="gn-case-basis">
          <a href={item.links.brief} aria-label={`Read ${item.id} version ${item.version}`}>{item.id} · v{item.version} ↗</a>
          <p>Additional to the {item.reference} reference. {item.interval}.</p>
        </div>
        <p className="gn-case-limit">Economics unestimated. Accepted and delivered capacity: not applicable. No site action is authorized.</p>
      </article>
      <details className="gn-case-review">
        <summary>Review the evidence <span aria-hidden="true">+</span></summary>
        <div>
          <section><h3>{item.title}</h3><p>{item.conclusion}</p><p>{item.reason}</p></section>
          <section><h3>Decision still to make</h3><p>{item.question}</p>
            <div className="gn-case-links">
              <a href={item.links.brief}>Read this decision brief ↗</a>
              <a href={item.links.pdf}>Download PDF ↓</a>
              <a href={item.sample}>Explore the four scenarios →</a>
            </div>
          </section>
        </div>
      </details>
      <p className={notice ? "gn-case-error" : "sr-only"} role="status" aria-atomic="true">
        {notice || `${item.id}. ${item.requested} requested. Modeled eligible ${item.modeled}. ${item.deltaLabel} ${item.delta}. ${item.screeningOutcome}. ${result}`}
      </p>
    </div>
  </section>
}
