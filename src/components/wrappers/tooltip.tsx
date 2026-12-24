"use client"

import * as React from "react"

import {
  Tooltip as UiTooltip,
  TooltipArrow,
  TooltipContent as UiTooltipContent,
  TooltipTrigger as UiTooltipTrigger,
} from "@ui-sdk/react/tooltip"

import { cn } from "@/components/ui/utils"

/**
 * UI SDK tooltips are self-managed, so the provider is kept only for API
 * compatibility with the previous shadcn surface.
 */
function TooltipProvider({
  children,
}: {
  delayDuration?: number
  children?: React.ReactNode
}) {
  return <>{children}</>
}

function Tooltip(props: React.ComponentProps<typeof UiTooltip>) {
  return <UiTooltip data-slot="tooltip" {...props} />
}

function TooltipTrigger({
  asChild = false,
  children,
  ...props
}: React.ComponentProps<typeof UiTooltipTrigger> & { asChild?: boolean }) {
  if (asChild && React.isValidElement(children)) {
    return (
      <UiTooltipTrigger
        {...props}
        render={children as React.ReactElement}
      />
    )
  }
  return (
    <UiTooltipTrigger {...props}>{children}</UiTooltipTrigger>
  )
}

function TooltipContent({
  className,
  sideOffset = 0,
  children,
  ...props
}: React.ComponentProps<typeof UiTooltipContent>) {
  return (
    <UiTooltipContent
      data-slot="tooltip-content"
      sideOffset={sideOffset}
      className={cn(
        "z-50 w-fit origin-(--transform-origin) rounded-md bg-foreground px-3 py-1.5 text-xs text-balance text-background transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0",
        className,
      )}
      {...props}
    >
      {children as React.ReactNode}
      <TooltipArrow className="fill-foreground" />
    </UiTooltipContent>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
