import * as React from "react"

import { Textarea as UiTextarea } from "@ui-sdk/react/textarea"

import { cn } from "@/components/ui/utils"

/** UI SDK textarea behind the project wrapper (AGENTS.md: @ui-sdk only in wrappers). */
function Textarea({
  className,
  ...props
}: Omit<React.ComponentProps<"textarea">, "value" | "defaultValue" | "onSubmit"> & {
  value?: string
  defaultValue?: string
}) {
  return (
    <UiTextarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-foreground/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:aria-invalid:ring-destructive/40",
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
