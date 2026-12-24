"use client"

import {
  Select as UiSelect,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  type ListData,
} from "@ui-sdk/react/select"

import { cn } from "@/components/ui/utils"

export type SelectOption = {
  value: string
  label: string
  disabled?: boolean
}

export type SelectFieldProps = {
  label: string
  value: string | null
  onValueChange: (value: string | null) => void
  options: SelectOption[]
  placeholder?: string
  name?: string
  disabled?: boolean
  className?: string
  labelClassName?: string
}

/** UI SDK select behind the project wrapper. Controlled: null = no selection. */
export function SelectField({
  label, value, onValueChange, options, placeholder, name, disabled, className, labelClassName,
}: SelectFieldProps) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <UiSelect
        items={options as ListData<string>}
        value={value}
        onValueChange={(next) => onValueChange(typeof next === "string" ? next : null)}
        placeholder={placeholder}
        name={name}
        disabled={disabled}
      >
        <SelectLabel className={cn("block text-sm font-medium", labelClassName)}>{label}</SelectLabel>
        <SelectTrigger className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 overflow-hidden rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-open:border-ring data-placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50">
          <SelectValue className="min-w-0 flex-1 truncate text-left" />
          <svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" className="size-4 shrink-0 opacity-60">
            <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </SelectTrigger>
        <SelectContent className="z-50 max-h-[var(--available-height)] w-[var(--anchor-width)] origin-[var(--transform-origin)] overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0">
          {options.map((option) => (
            <SelectItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
              className="flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground"
            >
              {option.label}
              <SelectItemIndicator className="ms-auto flex size-4 items-center justify-center">{"✓"}</SelectItemIndicator>
            </SelectItem>
          ))}
        </SelectContent>
      </UiSelect>
    </div>
  )
}
