/* eslint-disable @next/next/no-img-element -- Registry-pinned responsive WebP assets have intrinsic dimensions and no image runtime. */
import { Fragment, type ComponentType, type ReactNode } from "react"
import { homepageArtwork } from "@/content/editorial-artwork"
import type { EditorialRelease } from "@/types/editorial"

type Slot = "ai-cloud" | "colocation" | "platform"

type Props = {
  slot: Slot
  release: EditorialRelease | null
  frame?: ComponentType<{ children: ReactNode }>
}

export function EditorialThumbnail({ slot, release, frame: Frame = Fragment }: Props) {
  const assignment = homepageArtwork[slot]
  const image = release?.images[assignment.subject]
  return <figure className="gn-editorial-thumbnail" data-artwork-slot={slot} data-artwork-subject={assignment.subject}>
    {image ? <Frame><img src={image.src} srcSet={image.srcSet} sizes={slot === "platform" ? "(min-width: 1120px) 400px, (min-width: 820px) 40vw, (min-width: 640px) 720px, calc(100vw - 40px)" : "(min-width: 820px) 50vw, (min-width: 640px) 720px, calc(100vw - 40px)"} width={image.width} height={image.height} alt="" loading="lazy" decoding="async" /></Frame> : <div className="gn-editorial-unavailable">Illustration unavailable</div>}
    <figcaption>{assignment.caption}</figcaption>
  </figure>
}
