"use client"

import Link from "next/link"
import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { DEFAULT_ASSESSMENT_SCENARIO } from "@/content/assessments/constants"
import type { CapacityDecision } from "@/lib/assessment/capacity-decision"
import type { AssessmentScenario } from "@/types/assessment"

type Examples = Record<AssessmentScenario, CapacityDecision>
type Selection = { current: CapacityDecision; examples: Examples; select: (id: AssessmentScenario) => void; notice: string }

const HomeContext = createContext<Selection | null>(null)

export function useHomeSelection() {
  const value = useContext(HomeContext)
  if (!value) throw new Error("Missing home assessment selection")
  return value
}

export function HomeSelection({ examples, children }: { examples: Examples; children: ReactNode }) {
  const [scenario, setScenario] = useState<AssessmentScenario>(DEFAULT_ASSESSMENT_SCENARIO)
  const [notice, setNotice] = useState("")
  useEffect(() => {
    function restore() {
      const id = window.history.state?.gridNinjaExample
      setScenario(typeof id === "string" && Object.hasOwn(examples, id) ? id as AssessmentScenario : DEFAULT_ASSESSMENT_SCENARIO)
      setNotice("")
    }
    restore()
    window.addEventListener("popstate", restore)
    return () => window.removeEventListener("popstate", restore)
  }, [examples])

  function select(id: AssessmentScenario) {
    if (scenario === id) return
    try {
      // Keep the marketing URL canonical and preserve browser back/forward.
      window.history.pushState({ gridNinjaExample: id }, "", window.location.href)
    } catch {
      setNotice("The example could not be changed. Try the sample decision brief.")
      return
    }
    setNotice("")
    setScenario(id)
  }
  return <HomeContext.Provider value={{ current: examples[scenario], examples, select, notice }}>{children}</HomeContext.Provider>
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
