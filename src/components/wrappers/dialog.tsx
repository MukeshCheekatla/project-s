"use client"

import type { ReactNode } from "react"

import {
  Dialog as UiDialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog"
import { cn } from "@/components/ui/utils"

export type DialogProps = {
  trigger?: ReactNode
  title: string
  description?: string
  children?: ReactNode
  footer?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  contentClassName?: string
}

/** UI SDK dialog behind the project wrapper (AGENTS.md: @ui-sdk only in wrappers). */
export function Dialog({
  trigger,
  title,
  description,
  children,
  footer,
  open,
  onOpenChange,
  contentClassName,
}: DialogProps) {
  return (
    <UiDialog
      open={open}
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
    >
      {trigger ? (
        <DialogTrigger className="inline-flex h-9 cursor-pointer items-center justify-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition-colors hover:bg-foreground/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50">
          {trigger}
        </DialogTrigger>
      ) : null}
      <DialogBackdrop className="fixed inset-0 bg-black/50 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogContent
        className={cn(
          "fixed top-1/2 left-1/2 z-50 max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-background p-6 text-foreground shadow-lg transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0",
          contentClassName,
        )}
      >
        <div className="flex flex-col gap-1.5">
          <DialogTitle className="text-lg font-semibold tracking-tight">
            {title}
          </DialogTitle>
          {description ? (
            <DialogDescription className="text-sm text-muted-foreground">
              {description}
            </DialogDescription>
          ) : null}
        </div>
        {children ? <div className="py-4">{children}</div> : null}
        {footer ? (
          <div className="flex flex-wrap justify-end gap-2">{footer}</div>
        ) : null}
      </DialogContent>
    </UiDialog>
  )
}

export type DialogCloseButtonProps = {
  children: ReactNode
  value?: string
  className?: string
  confirmDescription?: string
}

export function DialogCloseButton({
  children,
  value,
  className,
  confirmDescription,
}: DialogCloseButtonProps) {
  return (
    <DialogClose
      value={value}
      data-agent-confirm={confirmDescription}
      className={cn(
        "inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
    >
      {children}
    </DialogClose>
  )
}
