import * as React from "react"

import { Label as UiLabel } from "@ui-sdk/react/label"

import { cn } from "@/components/ui/utils"

/** UI SDK label behind the project wrapper (AGENTS.md: @ui-sdk only in wrappers). */
function Label({ className, ...props }: React.ComponentProps<typeof UiLabel>) {
  return (
    <UiLabel
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className,
      )}
      {...props}
    />
  )
}

export { Label }
