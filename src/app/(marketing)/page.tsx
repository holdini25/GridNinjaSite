import type { Metadata } from "next"
import Link from "next/link"
import { AssessmentOfferSummary } from "@/components/marketing/assessment-offer-summary"
import { deliveryResponsibilityCopy, getApprovedDeliveryProfile } from "@/content/delivery-profile"
import { BriefVersion, BriefThumbnail, HomeSampleLink, HomeSelection } from "@/components/marketing/home-selection"
import { AssessmentMechanismIcon } from "@/components/marketing/assessment-mechanism-icon"
import { FacilityHero } from "@/components/marketing/facility-hero"
import { CivicComposition } from "@/components/marketing/civic-composition"
import { AuthorityComposition } from "@/components/marketing/authority-composition"
import { EditorialThumbnail } from "@/components/marketing/editorial-thumbnail"
import { NearbyArtwork } from "@/components/marketing/nearby-artwork"
import { ResearchNotes } from "@/components/research/research-notes"
import { SeoPageJsonLd } from "@/components/seo/json-ld"
import { assessmentFixtures } from "@/content/assessments/fixtures"
import { cinematicHome } from "@/content/copy/cinematic-home"
import { selectCapacityDecision } from "@/lib/assessment/capacity-decision"
import { getCinematicRelease } from "@/lib/cinematic/releases"
import { selectedCinematicReleaseId } from "@/lib/cinematic/selection.mjs"
import { getFacilityRelease } from "@/lib/facility/releases"
import { getEditorialRelease } from "@/lib/editorial/releases"
import { getCivicRelease } from "@/lib/civic/releases"
import { assessmentScopeHref } from "@/lib/marketing-journeys"
import { createPageMetadata } from "@/lib/seo"
import { getSeoRoute } from "@/seo/route-manifest"
import "@/components/marketing/cinematic-home.css"

export async function generateMetadata(): Promise<Metadata> { return createPageMetadata({ path: "/" }) }

export default async function HomePage() {
  const [release, editorial, civic] = await Promise.all([getCinematicRelease(), getEditorialRelease(), getCivicRelease("civic-v2")])
  const fallback = release ? null : await getFacilityRelease()
  const examples = {
    a: selectCapacityDecision(assessmentFixtures.a), b: selectCapacityDecision(assessmentFixtures.b),
    c: selectCapacityDecision(assessmentFixtures.c), d: selectCapacityDecision(assessmentFixtures.d),
  }
  const seoRoute = getSeoRoute("/")
  const deliveryProfile = getApprovedDeliveryProfile("home")
  return <>
    <SeoPageJsonLd path="/" includeSiteIdentity />
    <HomeSelection examples={examples}>
    <div className="gn-home" data-seo-related-source="/" data-seo-related-paths={JSON.stringify(seoRoute.relatedPaths)} data-seo-route-tier={seoRoute.tier}>
      <FacilityHero release={release} fallback={fallback} cinematicUnavailable={Boolean(selectedCinematicReleaseId()) && !release} />

      <section id="assessment-process" className="gn-home-section gn-home-scope" aria-labelledby="scope-heading">
        <div className="gn-home-container gn-home-scope-grid"><div><p className="gn-home-eyebrow">A bounded, paid assessment</p><h2 id="scope-heading">One decision brief.<br />A shared basis for review.</h2><Link href="/assessment#deliverables" prefetch={false} className="gn-home-button" data-seo-related-target="/assessment">Review the deliverables <span aria-hidden="true">→</span></Link></div><AssessmentOfferSummary variant="compact" headingId="scope-heading" /></div>
      </section>

      <section id="solutions" className="gn-home-section gn-home-fit" aria-labelledby="fit-heading">
        <div className="gn-home-container">
          <div className="gn-home-section-heading"><div><p className="gn-home-eyebrow">Start with your decision</p><h2 id="fit-heading">What are you ready to commit?</h2></div><p>One clear question. The right evidence. An accountable decision owner.</p></div>
          <div className="gn-home-buyer-grid">{cinematicHome.buyers.map(buyer => <article className="gn-home-buyer" key={buyer.href}>
            <EditorialThumbnail slot={buyer.topic} release={editorial} frame={NearbyArtwork} />
            <div className="gn-home-buyer-copy"><p className="gn-home-card-label">{buyer.audience}</p><h3>{buyer.title}</h3><p>{buyer.body}</p><Link href={buyer.href} prefetch={false} className="gn-home-text-link">Explore the decision <span aria-hidden="true">→</span></Link></div>
          </article>)}</div>
          <p className="gn-home-fit-note">Considering cooling investment or <Link href="/solutions/bridge-power" prefetch={false}>bridge power and on-site generation</Link>? Feasibility and economics require a separate assessment scope.</p>
        </div>
      </section>

      <section id="evidence" className="gn-home-section gn-home-evidence" aria-labelledby="evidence-heading">
        <div className="gn-home-container">
          <div className="gn-home-section-heading"><div><p className="gn-home-eyebrow">Inspect the basis</p><h2 id="evidence-heading">Engineering you can inspect.</h2><p>Start with the sample output. Review the method and the platform direction.</p></div><Link href="/evidence" prefetch={false} className="gn-home-text-link">Explore public evidence <span aria-hidden="true">→</span></Link></div>
          <div className="gn-home-evidence-grid">{cinematicHome.evidence.map(card => {
            return <article key={card.href} className="gn-home-evidence-card">
              {card.image === "brief" ? <BriefThumbnail /> : card.image === "proof" ? <AuthorityComposition thumbnail /> : <EditorialThumbnail slot="platform" release={editorial} />}
              <div className="gn-home-evidence-copy"><p className="gn-home-card-label">{card.status}{card.image === "brief" && <BriefVersion />}</p><h3>{card.title}</h3><p>{card.body}</p>{card.image === "brief" ? <HomeSampleLink className="gn-home-text-link" /> : <Link href={card.href} prefetch={false} className="gn-home-text-link" data-seo-related-target={card.href === "/platform" || card.href === "/proof" ? card.href : undefined}>{card.link} <span aria-hidden="true">→</span></Link>}</div>
            </article>
          })}</div>
          <div className="gn-home-development"><p>GridNinja is developing an <strong>AI Data Center Virtual Capacity Control Plane</strong> and a <strong>runtime-assured virtual capacity engine</strong> for inside-the-fence orchestration. Proof before autonomy.</p><div><p>{deliveryResponsibilityCopy(deliveryProfile)}</p><Link href="/about" prefetch={false} className="gn-home-text-link">About the work <span aria-hidden="true">→</span></Link></div></div>
        </div>
      </section>

      <section className="gn-home-section gn-home-mechanism" aria-labelledby="mechanism-heading">
        <div className="gn-home-container">
          <p className="gn-home-eyebrow">The assessment mechanism</p>
          <h2 id="mechanism-heading">From physical constraints to inspectable decisions.</h2>
          <ol className="gn-home-mechanism-grid">{cinematicHome.mechanism.map((step, index) => <li key={step.title}>
            <div className="gn-home-mechanism-icon"><AssessmentMechanismIcon step={index} /></div>
            <div><h3><span>0{index + 1}</span>{step.title}</h3><p>{step.body}</p></div>
          </li>)}</ol>
        </div>
      </section>

      <CivicComposition release={civic} />

      <div className="gn-home-section gn-home-research"><div className="gn-home-container"><ResearchNotes /></div></div>

      <section className="gn-home-invitation" aria-labelledby="invitation-heading"><div className="gn-home-container"><div><p className="gn-home-eyebrow">Your next capacity decision</p><h2 id="invitation-heading">Start with your operating constraints.</h2><p>A scoping conversation establishes fit. Paid work starts only after agreement.</p></div><Link href={assessmentScopeHref("home-final")} prefetch={false} className="gn-home-button" data-analytics-event="assessment_cta_selected" data-analytics-source="home-final">Scope an assessment <span aria-hidden="true">↗</span></Link></div></section>
    </div>
    </HomeSelection>
  </>
}
