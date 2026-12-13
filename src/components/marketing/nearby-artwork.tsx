"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"

/** Native lazy images can start more than a screen before the buyer section.
 * Keep its 8:5 image space, caption and links available from the server. */
export function NearbyArtwork({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const [nearby, setNearby] = useState(false)

  useEffect(() => {
    const element = frame.current
    if (!element) return
    if (typeof IntersectionObserver === "undefined") {
      const request = requestAnimationFrame(() => setNearby(true))
      return () => cancelAnimationFrame(request)
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      setNearby(true)
    }, { rootMargin: "480px 0px" })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return <div ref={frame} style={{ aspectRatio: "8 / 5" }}>
    {nearby ? children : <noscript>{children}</noscript>}
  </div>
}
