"use client"

import Link from "next/link"
import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { DEFAULT_ASSESSMENT_SCENARIO } from "@/content/assessments/constants"
import type { CapacityDecision } from "@/lib/assessment/capacity-decision"
import type { AssessmentScenario } from "@/types/assessment"

type Examples = Record<AssessmentScenario, CapacityDecision>
type Choices = { a: "a" | "d"; b: "b" | "c" }
type Selection = { current: CapacityDecision; examples: Examples; choices: Choices; select: (id: AssessmentScenario) => void; notice: string }

// A history entry owns both request conditions. Validate the inactive pair
// separately so an old or malformed entry cannot switch the requested MW.
function selectionFor(scenario: AssessmentScenario, saved?: Partial<Choices>) {
  const choices: Choices = scenario === "a" || scenario === "d"
    ? { a: scenario, b: saved?.b === "c" ? "c" : "b" }
    : { a: saved?.a === "d" ? "d" : "a", b: scenario }
  return { scenario, choices }
}

const initialSelection = selectionFor(DEFAULT_ASSESSMENT_SCENARIO)

const HomeContext = createContext<Selection | null>(null)

export function useHomeSelection() {
  const value = useContext(HomeContext)
  if (!value) throw new Error("Missing home assessment selection")
  return value
}

export function HomeSelection({ examples, children }: { examples: Examples; children: ReactNode }) {
  const [{ scenario, choices }, setSelection] = useState(initialSelection)
  const [notice, setNotice] = useState("")
  const sample = examples[scenario].sample
  useEffect(() => {
    function restore() {
      const entry = window.history.state
      const id = entry?.gridNinjaExample
      setSelection(typeof id === "string" && Object.hasOwn(examples, id)
        ? selectionFor(id as AssessmentScenario, entry.gridNinjaChoices)
        : initialSelection)
      setNotice("")
    }
    restore()
    window.addEventListener("popstate", restore)
    return () => window.removeEventListener("popstate", restore)
  }, [examples])

  useEffect(() => {
    if (scenario === DEFAULT_ASSESSMENT_SCENARIO) return
    const links = Array.from(document.querySelectorAll<HTMLAnchorElement>("a[data-sample-brief]"), link => {
      const original = link.getAttribute("href")
      link.setAttribute("href", sample)
      return { link, original }
    })
    return () => {
      for (const { link, original } of links) {
        if (original === null) link.removeAttribute("href")
        else link.setAttribute("href", original)
      }
    }
  }, [sample, scenario])

  function select(id: AssessmentScenario) {
    if (scenario === id) return
    const next = selectionFor(id, choices)
    try {
      window.history.pushState({ gridNinjaExample: id, gridNinjaChoices: next.choices }, "")
    } catch {
      setNotice("The example could not be changed. Try the sample decision brief.")
      return
    }
    setNotice("")
    setSelection(next)
  }
  return <HomeContext.Provider value={{ current: examples[scenario], examples, choices, select, notice }}>{children}</HomeContext.Provider>
}

export function HomeRequest() {
  const { current } = useHomeSelection()
  return <span>{current.requestMW} MW?</span>
}

export function HomeSampleLink({ className }: { className: string }) {
  const { current } = useHomeSelection()
  return <Link prefetch={false} href={current.sample} className={className}>See a sample decision brief <span aria-hidden="true">→</span></Link>
}

export function InspectFacilityLink() {
  const { current } = useHomeSelection()
  return <Link href={`${current.links.demo}&activate=1#facility-construction`} prefetch={false} className="gn-home-figure-inspect" aria-label="Inspect the illustrative facility">Inspect facility <span aria-hidden="true">↗</span></Link>
}

export function BriefVersion() {
  const { current } = useHomeSelection()
  return <> · v{current.version}</>
}

export function BriefThumbnail() {
  const { current } = useHomeSelection()
  return <div className="gn-home-brief-thumbnail" data-artwork-slot="brief">
    <div className="gn-home-paper">
      <div><span>GRIDNINJA</span><span>DECISION BRIEF</span></div>
      <p>{current.id} · v{current.version}</p>
      <strong>{current.title}</strong><span className="gn-home-paper-rule" />
      <small>Synthetic example · No operational authority</small>
    </div>
  </div>
}
