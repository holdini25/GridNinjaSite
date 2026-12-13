import Link from "next/link"
import { FacilityHeroVideo } from "@/components/marketing/facility-hero-video"
import { FacilityHeroAnnotations } from "@/components/marketing/facility-hero-annotations"
import { cinematicHome } from "@/content/copy/cinematic-home"
import { HomeRequest, HomeSampleLink, InspectFacilityLink } from "./home-selection"
import { HomeDecision } from "./home-decision"
import { assessmentScopeHref } from "@/lib/marketing-journeys"
import type { CinematicRelease } from "@/types/cinematic"
import type { FacilityVisualRelease } from "@/types/facility"

type Props = { release: CinematicRelease | null; fallback: FacilityVisualRelease | null; cinematicUnavailable?: boolean }

/** Marketing media and selector-backed meaning stay separate from the Three viewer. */
export function FacilityHero({ release, fallback, cinematicUnavailable = false }: Props) {
  const poster = fallback ? <picture className="cinematic-poster">
    <source media="(max-width: 639px)" srcSet={fallback.posters.mobile.url} />
    <img {...{ elementtiming: "cinematic-poster" }} src={fallback.posters.desktop.url} width="1360" height="800" fetchPriority="high" loading="eager" decoding="async" alt="Synthetic facility showing server racks, cooling, electrical distribution and reserve storage." />
  </picture> : null
  return <section className="gn-home-hero" aria-labelledby="home-heading">
    <div className="gn-home-hero-grid">
      <div className="gn-home-intro">
        <p className="gn-home-eyebrow">{cinematicHome.eyebrow}</p>
        <h1 id="home-heading">{cinematicHome.headline} <HomeRequest /></h1>
        <p className="gn-home-lead">{cinematicHome.body}</p>
        <div className="gn-home-actions">
          <Link href={assessmentScopeHref("home-hero")} prefetch={false} className="gn-home-button" data-analytics-event="assessment_cta_selected" data-analytics-source="home-hero">Scope an assessment <span aria-hidden="true">↗</span></Link>
          <HomeSampleLink className="gn-home-secondary-button" />
        </div>
        <p className="gn-home-trust">{cinematicHome.trust}</p>
      </div>
      <HomeDecision />
      <div className="gn-home-facility">
        <figure className="gn-home-facility-figure">
          {cinematicUnavailable && <p className="gn-home-media-notice" role="status">Animation unavailable. {fallback ? "A static facility illustration is shown." : "The sample decision remains available."}</p>}
          {release ? <FacilityHeroVideo release={release}><FacilityHeroAnnotations release={release.release} /></FacilityHeroVideo> : <div className="cinematic-stage">{poster ?? <div className="gn-home-media-unavailable">The illustrative facility is unavailable. The sample decision remains available.</div>}</div>}
          <figcaption className="gn-home-figure-caption">
            <span>Illustrative facility · Synthetic</span>
            <InspectFacilityLink />
          </figcaption>
        </figure>
      </div>
    </div>
  </section>
}
