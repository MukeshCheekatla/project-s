"use client"

import {
  Combobox as UiCombobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxLabel,
  ComboboxList,
} from "@ui-sdk/react/combobox"
import type { ListData } from "@ui-sdk/react/select"

import { cn } from "@/components/ui/utils"

export type ComboboxOption = {
  value: string
  label: string
  disabled?: boolean
}

export type ComboboxFieldProps = {
  label: string
  value: string | null
  onValueChange: (value: string | null) => void
  options: ComboboxOption[]
  placeholder?: string
  name?: string
  disabled?: boolean
  className?: string
  labelClassName?: string
}

/** UI SDK combobox behind the project wrapper: type to filter, pick a real option. */
export function ComboboxField({
  label, value, onValueChange, options, placeholder, name, disabled, className, labelClassName,
}: ComboboxFieldProps) {
  return (
    <div className={cn("flex flex-col", className)}>
      <UiCombobox
        items={options as ListData<string>}
        value={value}
        onValueChange={(next) => onValueChange(typeof next === "string" ? next : null)}
        name={name}
        disabled={disabled}
      >
        <ComboboxLabel className={cn("block text-sm font-medium", labelClassName)}>{label}</ComboboxLabel>
        <div className="relative">
          <ComboboxInput
            placeholder={placeholder}
            className="flex h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-foreground/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-background"
          />
        </div>
        <ComboboxContent className="z-50 max-h-[var(--available-height)] w-[var(--anchor-width)] origin-[var(--transform-origin)] overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0">
          <ComboboxList>
            {options.map((option) => (
              <ComboboxItem
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                className="flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground"
              >
                {option.label}
                <ComboboxItemIndicator className="ms-auto flex size-4 items-center justify-center">{"✓"}</ComboboxItemIndicator>
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </UiCombobox>
    </div>
  )
}
