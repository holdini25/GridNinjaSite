/** Subset of the unobstructed emitters in cinematic-v2's camera.activity.
 * The two periods drift past one another. Within each period the bursts
 * never overlap, so at most two additional lamps can light at once. */
const studioLamps = [
  { id: "GN_LED_01", x: 469.846, y: 514.227, period: 7.6, delay: .22 },
  { id: "GN_LED_14", x: 726.064, y: 537.604, period: 7.6, delay: 2.12 },
  { id: "GN_LED_08", x: 640.658, y: 631.914, period: 7.6, delay: 3.71 },
  { id: "GN_LED_17", x: 811.47, y: 627.078, period: 7.6, delay: 6.08 },
  { id: "GN_LED_05", x: 555.252, y: 542.44, period: 10.7, delay: 1.46 },
  { id: "GN_LED_45", x: 1056.002, y: 550.046, period: 10.7, delay: 3.28 },
  { id: "GN_LED_00", x: 469.846, y: 575.489, period: 10.7, delay: 5.21 },
  { id: "GN_LED_12", x: 726.064, y: 660.126, period: 10.7, delay: 7.36 },
  { id: "GN_LED_18", x: 811.47, y: 565.817, period: 10.7, delay: 9.14 },
] as const

export function StudioRackActivity({ mobile }: { mobile: boolean }) {
  const light = mobile ? "gn-rack-light-mobile" : "gn-rack-light-desktop"
  return <g className="gn-home-activity gn-studio-activity" fill={`url(#${light})`}>
    <defs>
      <radialGradient id={light}>
        <stop stopColor="#fff5cf" />
        <stop offset=".28" stopColor="#ffd185" />
        <stop offset=".43" stopColor="#ff982f" stopOpacity=".64" />
        <stop offset="1" stopColor="#ff7d22" stopOpacity="0" />
      </radialGradient>
    </defs>
    {studioLamps.map(({ id, x, y, period, delay }) => <circle key={id} data-light={id} cx={x} cy={y} r="10"
      style={{ animationDuration: `${period}s`, animationDelay: `${delay}s` }} />)}
  </g>
}

/** Visible activity emitters projected from the unchanged cinematic-v1 masters.
 * Fixed-status lamps and LEDs occluded by reserve equipment are excluded.
 * Projection/occlusion evidence: build/qa/cinematic/light-refinement/.
 * The mobile camera preserves x and adds 100 in its 1600 × 1200 view box. */
const lamps = [
  { id: "GN_LED_00", x: 480.308, y: 551.473 },
  { id: "GN_LED_02", x: 480.308, y: 435.952 },
  { id: "GN_LED_04", x: 556.583, y: 583.715 },
  { id: "GN_LED_06", x: 556.583, y: 468.195 },
  { id: "GN_LED_08", x: 632.857, y: 615.957 },
  { id: "GN_LED_10", x: 632.857, y: 500.437 },
  { id: "GN_LED_12", x: 709.132, y: 648.200 },
  { id: "GN_LED_14", x: 709.132, y: 532.679 },
  { id: "GN_LED_16", x: 785.407, y: 680.442 },
  { id: "GN_LED_18", x: 785.407, y: 564.922 },
  { id: "GN_LED_45", x: 1031.490, y: 554.436 },
  { id: "GN_LED_46", x: 1031.490, y: 496.675 },
] as const

export function FacilityHeroActivity({ mobile = false }: { mobile?: boolean }) {
  return <g className="gn-home-activity" transform={mobile ? "translate(0 100)" : undefined}>
      {lamps.map((lamp, index) => {
        // Five/ten-second cycles divide the movie loop, with staggered phases.
        const duration = index % 3 === 0 ? 10 : 5
        return <g key={lamp.id} data-light={lamp.id} className="gn-home-activity-lamp"
          transform={`translate(${lamp.x} ${lamp.y})`}
          style={{ animationDuration: `${duration}s`, animationDelay: `-${((index * .61803398875) % 1 * duration).toFixed(3)}s` }}>
          <circle className="gn-home-activity-halo" r="7" />
          <circle className="gn-home-activity-edge" r="4" />
          <circle className="gn-home-activity-core" r="2.5" />
        </g>
      })}
  </g>
}
