import type { ReactNode } from "react"
import { cn } from "@/components/ui/utils"

/**
 * The one page frame. Title + description + actions only — breadcrumbs
 * belong to the shared application header, never to page content.
 */
export function PageShell({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <main
      className={cn(
        "mx-auto flex w-full max-w-7xl flex-col gap-4 p-4 pb-8 sm:p-6",
        className,
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">
            {title}
          </h1>
          {description ? (
            <p className="max-w-2xl text-sm text-pretty text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </header>
      {children}
    </main>
  )
}

/** The single bordered surface tables and lists sit in. */
export function PageSurface({
  children,
  label,
  className,
}: {
  children: ReactNode
  label?: string
  className?: string
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        "min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm",
        className,
      )}
    >
      {children}
    </section>
  )
}
