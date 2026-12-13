/** Conceptual drawings pair an illustrative diagram with a readable HTML key. */
export function BridgeStudy() {
  return <figure className="gn-topic-plate">
    <div className="flex flex-wrap justify-between gap-2 px-5 pt-5 font-mono text-xs text-muted-foreground uppercase">
      <span>Grid supply</span><span>On-site option</span>
    </div>
    <svg viewBox="0 0 500 275" className="block w-full" fill="none" strokeWidth="1.8" stroke="currentColor" aria-hidden="true">
      <g stroke="#8f9da9">
        <path d="M74 4 48 96m26-92 26 92M38 29h72L74 4 38 29Zm-9 28h90L81 29H67L29 57Zm21 36 38-36H60l38 36ZM38 29v10m72-10v10M29 57v11m90-11v11" />
        <path d="M22 96h104M119 68h31v72h62m22 0h16v40M140 180h220M180 180v30m140-30v30" />
        <circle cx="212" cy="140" r="3" /><circle cx="234" cy="140" r="3" />
        <path d="M215 140h16" />
      </g>
      <g stroke="var(--gn-orange)">
        <path d="M350 90V30h119v60ZM360 40h45v40h-45zm57 0h41v40h-41zm0 8h41m-41 8h41m-41 8h41m-41 8h41M349 96h121M369 30V16h22v14" />
        <circle cx="383" cy="60" r="13" /><path d="M374 60q4-11 9 0t9 0" />
        <path d="M350 96v44h-48m-30 0h-22" strokeDasharray="5 4" />
        <circle cx="299" cy="140" r="3" /><circle cx="275" cy="140" r="3" />
        <path d="m277 138 20-15" />
      </g>
      <g stroke="#cdd3d8">
        <path d="M146 210h68v48h-68zm0 16h68m-68 16h68M155 218h25m-25 16h25m-25 16h25m16-32h9m-9 16h9m-9 16h9" />
        <circle cx="320" cy="234" r="25" /><circle cx="320" cy="234" r="5" />
        <path d="M320 229q-18-16 0-20m5 25q16-18 20 0m-25 5q18 16 0 20m-5-25q-16 18-20 0" />
      </g>
    </svg>
    <div className="flex justify-evenly px-8 pb-5 font-mono text-xs text-muted-foreground uppercase"><span>IT load</span><span>Cooling</span></div>
    <figcaption className="border-t border-divider p-5 text-sm leading-6 text-muted-foreground">Conceptual site boundary. The open switch marks a possible supply path. Availability, transition limits and reserves need separate review.</figcaption>
  </figure>
}

export function PlatformStudy() {
  return <figure className="gn-topic-plate p-6 sm:p-8">
    <figcaption className="gn-eyebrow">Intended decision loop</figcaption>
    <ol className="gn-platform-steps">
      {[
        ["Observe", "Permitted site inputs"],
        ["Model", "Workload and operating limits"],
        ["Decide", "Request and alternatives"],
        ["Assure", "Constraint and evidence checks"],
        ["Prove", "Replay and reviewer sign-off"],
      ].map(([label, detail]) => <li key={label}><strong>{label}</strong><span>{detail}</span></li>)}
    </ol>
    <p className="border-t border-dashed border-primary pt-4 text-sm leading-6 text-muted-foreground"><strong className="text-foreground">Site authority</strong> stays with the operator. The assessment ends with a decision brief.</p>
  </figure>
}
