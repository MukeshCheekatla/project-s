import * as React from "react"

import { cn } from "@/components/ui/utils"

/**
 * Minimal `asChild` slot: renders the single child, merging the slot's props
 * onto it. Replaces the Radix Slot so the UI layer carries no Radix dependency.
 */
function Slot({
  children,
  className,
  style,
  ...props
}: React.HTMLAttributes<HTMLElement>) {
  if (!React.isValidElement(children)) return null

  const child = children as React.ReactElement<React.HTMLAttributes<HTMLElement>>
  const childProps = child.props

  const merged: React.HTMLAttributes<HTMLElement> = {
    ...props,
    ...childProps,
    className: cn(className, childProps.className),
    style: { ...style, ...childProps.style },
  }

  for (const key of Object.keys(props)) {
    const slotHandler = props[key as keyof typeof props]
    const childHandler = childProps[key as keyof typeof childProps]
    if (
      key.startsWith("on") &&
      typeof slotHandler === "function" &&
      typeof childHandler === "function"
    ) {
      merged[key as keyof React.HTMLAttributes<HTMLElement>] = ((
        ...args: unknown[]
      ) => {
        ;(slotHandler as (...a: unknown[]) => void)(...args)
        ;(childHandler as (...a: unknown[]) => void)(...args)
      }) as never
    }
  }

  return React.cloneElement(child, merged)
}

export { Slot }
