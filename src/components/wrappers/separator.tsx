import * as React from "react"

import { Separator as UiSeparator } from "@ui-sdk/react/separator"

import { cn } from "@/components/ui/utils"

/** UI SDK separator behind the project wrapper (AGENTS.md: @ui-sdk only in wrappers). */
function Separator({
  className,
  orientation = "horizontal",
  decorative = true,
  ...props
}: React.ComponentProps<typeof UiSeparator>) {
  return (
    <UiSeparator
      data-slot="separator"
      orientation={orientation}
      decorative={decorative}
      className={cn(
        "shrink-0 bg-border data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px",
        className,
      )}
      {...props}
    />
  )
}

export { Separator }
