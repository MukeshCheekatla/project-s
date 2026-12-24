"use client"

import type { ReactNode } from "react"

import {
  AlertDialog as UiAlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog"
import { cn } from "@/components/ui/utils"

import { Button } from "@/components/wrappers/button"

export type ConfirmAlertDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children?: ReactNode
  cancelLabel?: string
  confirmLabel: string
  confirmVariant?: "default" | "destructive"
  onConfirm: () => void
}

/** UI SDK alert dialog behind the project wrapper: focus starts on Cancel, Escape cancels. */
export function ConfirmAlertDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  cancelLabel = "Cancel",
  confirmLabel,
  confirmVariant = "default",
  onConfirm,
}: ConfirmAlertDialogProps) {
  return (
    <UiAlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogBackdrop className="fixed inset-0 bg-black/50 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <AlertDialogContent
        className={cn(
          "fixed top-1/2 left-1/2 z-50 max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border bg-background p-6 text-foreground shadow-lg transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0",
        )}
      >
        <div className="flex flex-col gap-1.5">
          <AlertDialogTitle className="text-lg font-semibold tracking-tight">
            {title}
          </AlertDialogTitle>
          {description ? (
            <AlertDialogDescription className="text-sm text-muted-foreground">
              {description}
            </AlertDialogDescription>
          ) : null}
        </div>
        {children ? <div className="py-4">{children}</div> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <AlertDialogClose render={<Button variant="ghost" type="button" />}>
            {cancelLabel}
          </AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            action={onConfirm}
            render={<Button variant={confirmVariant} type="button" />}
          >
            {confirmLabel}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </UiAlertDialog>
  )
}
