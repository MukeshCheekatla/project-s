import * as React from "react"

import { Input as UiInput } from "@ui-sdk/react/input"

import { cn } from "@/components/ui/utils"

/** Shared text-control styling for wrapped ui-sdk inputs (Input, PasswordInput). */
export const inputClassName = cn(
  "h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:bg-background",
  "focus-visible:border-foreground/50",
  "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
)

/** UI SDK input behind the project wrapper (AGENTS.md: @ui-sdk only in wrappers). */
function Input({
  className,
  type,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "defaultValue"> & {
  value?: string
  defaultValue?: string
}) {
  return (
    <UiInput
      type={type}
      data-slot="input"
      className={cn(inputClassName, className)}
      {...props}
    />
  )
}

export { Input }
