import * as React from "react"

interface AppHeaderProps {
  title: string
  /** Optional one-line context (e.g. client name). Avoid explanatory prose. */
  description?: string | null
  /** Primary page action(s), right-aligned. */
  actions?: React.ReactNode
}

export function AppHeader({ title, description, actions }: AppHeaderProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b px-6">
      <div className="flex min-w-0 flex-col justify-center">
        <h1 className="truncate text-sm font-semibold leading-tight">{title}</h1>
        {description && (
          <p className="truncate text-xs text-muted-foreground">{description}</p>
        )}
      </div>

      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}
