import { EditorialThumbnail } from "@/components/marketing/editorial-thumbnail"
import { getEditorialRelease } from "@/lib/editorial/releases"
import type { PublicTopic } from "@/lib/public-topic"

/** Reuse the registered, subject-specific stills without loading the inspector. */
export async function FacilityEntry({ topic }: { topic: Extract<PublicTopic, "ai-cloud" | "colocation"> }) {
  const release = await getEditorialRelease()
  const href = `/demo?scenario=b&version=1.0.0&perspective=business&focus=workloads&topic=${topic}#decision-brief`
  return <div className="gn-topic-plate">
    <EditorialThumbnail slot={topic} release={release} />
    <div className="px-4 pt-5 pb-2 sm:px-6">
      <p className="gn-eyebrow">Synthetic example · Fixture B</p>
      <h2 className="mt-2 text-xl font-medium text-balance">{topic === "ai-cloud"
        ? "Would the workload still finish on time at 5.8 MW?"
        : "Would the tenant accept 5.8 MW for the requested hour?"}</h2>
      <a className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm text-primary underline underline-offset-4" href={href}>Inspect the example <span aria-hidden="true">→</span></a>
    </div>
  </div>
}
