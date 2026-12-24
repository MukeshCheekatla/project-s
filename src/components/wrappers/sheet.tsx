"use client"

import * as React from "react"
import { XIcon } from "lucide-react"

import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer"

import { cn } from "@/components/ui/utils"

type SheetSide = "top" | "right" | "bottom" | "left"

/** UI SDK drawer behind the project wrapper (AGENTS.md: @ui-sdk only in wrappers). */
function Sheet({
  side = "right",
  ...props
}: React.ComponentProps<typeof Drawer> & { side?: SheetSide }) {
  return <Drawer data-slot="sheet" side={side} {...props} />
}

function SheetTrigger(props: React.ComponentProps<typeof DrawerTrigger>) {
  return <DrawerTrigger data-slot="sheet-trigger" {...props} />
}

function SheetClose(props: React.ComponentProps<typeof DrawerClose>) {
  return <DrawerClose data-slot="sheet-close" {...props} />
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DrawerContent> & {
  side?: SheetSide
  showCloseButton?: boolean
}) {
  return (
    <>
      <DrawerBackdrop className="fixed inset-0 z-50 bg-black/50" />
      <DrawerContent
        data-slot="sheet-content"
        className={cn(
          "z-50 flex flex-col gap-4 bg-background shadow-lg outline-none",
          side === "right" && "h-full w-3/4 border-l sm:max-w-sm",
          side === "left" && "h-full w-3/4 border-r sm:max-w-sm",
          side === "top" && "h-auto w-full border-b",
          side === "bottom" && "h-auto w-full border-t",
          className,
        )}
        {...props}
      >
        {children as React.ReactNode}
        {showCloseButton ? (
          <DrawerClose
            aria-label="Close"
            className="absolute top-4 right-4 cursor-pointer rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none"
          >
            <XIcon className="size-4" />
            <span className="sr-only">Close</span>
          </DrawerClose>
        ) : null}
      </DrawerContent>
    </>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-1.5 p-4", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof DrawerTitle>) {
  return (
    <DrawerTitle
      data-slot="sheet-title"
      className={cn("font-semibold text-foreground", className)}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerDescription>) {
  return (
    <DrawerDescription
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
