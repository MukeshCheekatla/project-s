import type { FormEvent, ReactNode } from "react"
import { X } from "lucide-react"

import { Button } from "@/components/wrappers/button"
import { Input } from "@/components/wrappers/input"
import { Label } from "@/components/wrappers/label"

/**
 * Listing toolbar shared by every table page: keyword field, page filter
 * controls, Search submit, and an optional Reset. Filter selects themselves
 * stay with each page (different fields per feature).
 */
export function FilterBar({
  onSubmit,
  children,
}: {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  children: ReactNode
}) {
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-2 border-b p-4">
      <div className="contents">{children}</div>
      <Button type="submit">Search</Button>
    </form>
  )
}

export function FilterKeyword({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
}) {
  return (
    <div className="flex min-w-52 flex-1 flex-col">
      <Label htmlFor={id} className="sr-only">{label}</Label>
      <Input id={id} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    </div>
  )
}

export function FilterResetButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" onClick={onClick}>
      Reset
      <X data-icon="inline-end" />
    </Button>
  )
}
