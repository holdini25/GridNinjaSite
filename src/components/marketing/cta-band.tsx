import Link from "next/link"
import type { AnalyticsEventName } from "@/lib/analytics"
import type { LeadSource } from "@/lib/lead"

import { ArrowRightIcon } from "lucide-react"

import { Button } from "@/components/ui/button"

export function CtaBand({
  eyebrow = "Capacity assessment",
  headline,
  body,
  label,
  href,
  eventName = "cta-band",
  analyticsEvent,
  analyticsSource,
}: {
  eyebrow?: string
  headline: string
  body: string
  label: string
  href: string
  eventName?: string
  analyticsEvent?: AnalyticsEventName
  analyticsSource?: LeadSource
}) {
  return (
    <div className="gn-panel px-[min(5vw,1.5rem)] py-7 sm:px-8 sm:py-8 lg:flex lg:items-end lg:justify-between lg:gap-10">
      <div className="min-w-0 max-w-2xl [overflow-wrap:anywhere]">
        <p className="gn-eyebrow">{eyebrow}</p>
        <h2 className="mt-4 text-balance text-[min(2.05rem,calc(1.35rem+3.5vw))] leading-[1.1] font-medium text-foreground sm:text-[2.45rem] sm:leading-[1.06] lg:text-[2.65rem]">
          {headline}
        </h2>
        <p className="mt-4 max-w-xl text-[1.02rem] leading-8 text-muted-foreground sm:text-lg sm:leading-9">
          {body}
        </p>
      </div>
      <div className="mt-8 min-w-0 lg:mt-0">
        <Button asChild size="lg" className="group h-auto min-h-12 max-w-full whitespace-normal py-3 text-center">
          <Link prefetch={false} href={href} data-gn-event={eventName} data-analytics-event={analyticsEvent} data-analytics-source={analyticsSource}>
            {label}
            <ArrowRightIcon className="transition-transform group-hover:translate-x-0.5" />
          </Link>
        </Button>
      </div>
    </div>
  )
}
