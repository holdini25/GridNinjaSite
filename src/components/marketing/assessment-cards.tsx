export function AssessmentCards({ items, variant = "cards" }: { items: readonly { title: string; body: string }[]; variant?: "cards" | "rows" | "numbered" }) {
  if (variant === "numbered") return <ol className="divide-y divide-divider border-y border-divider">
    {items.map((item, index) => <li key={item.title} className="grid grid-cols-[2.25rem_1fr] gap-3 py-6 sm:gap-5">
      <span aria-hidden="true" className="font-mono text-sm leading-7 text-primary">{String(index + 1).padStart(2, "0")}</span>
      <div><h3 className="text-xl font-medium">{item.title}</h3><p className="mt-2 max-w-prose leading-7 text-muted-foreground">{item.body}</p></div>
    </li>)}
  </ol>
  if (variant === "rows") return <div className="divide-y divide-divider border-y border-divider">{items.map(item => <article key={item.title} className="grid min-w-0 gap-3 py-6 [overflow-wrap:anywhere] md:grid-cols-[minmax(0,.7fr)_minmax(0,1.3fr)] md:gap-10"><h3 className="text-xl font-medium">{item.title}</h3><p className="max-w-prose text-base leading-7 text-muted-foreground">{item.body}</p></article>)}</div>
  return <div className="grid gap-4 md:grid-cols-2">{items.map(item => <article key={item.title} className="min-w-0 rounded-xl border border-border/80 bg-surface p-6 [overflow-wrap:anywhere] sm:p-7"><h3 className="text-xl font-medium">{item.title}</h3><p className="mt-3 max-w-prose text-base leading-7 text-muted-foreground">{item.body}</p></article>)}</div>
}
