"use client"

import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  toast,
  type ToastRegionProps,
} from "@ui-sdk/react/toast"

import { cn } from "@/components/ui/utils"

/**
 * UI SDK toast region behind the project wrapper (AGENTS.md: @ui-sdk only in
 * wrappers). Re-exported `toast` is the only way routes should raise a toast.
 */
function Toaster({ className, ...props }: ToastRegionProps) {
  return (
    <ToastRegion
      side="bottom"
      align="end"
      className={cn(
        "fixed inset-x-0 bottom-0 z-50 mx-auto flex w-[356px] max-w-[calc(100vw-2rem)] flex-col gap-2 outline-none",
        className,
      )}
      {...props}
    >
      {() => (
        <Toast
          className={cn(
            "flex items-start gap-3 rounded-lg border bg-popover p-4 text-popover-foreground shadow-lg",
            "data-starting-style:opacity-0 data-ending-style:opacity-0 transition-opacity duration-200",
            "data-[type=error]:border-destructive/40 data-[type=success]:border-emerald-500/40",
          )}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <ToastTitle className="text-sm font-medium" />
            <ToastDescription className="text-sm text-muted-foreground" />
          </div>
          <ToastAction className="cursor-pointer text-sm font-medium underline-offset-4 hover:underline" />
          <ToastClose
            aria-label="Dismiss"
            className="cursor-pointer rounded-xs text-muted-foreground opacity-70 transition-opacity hover:opacity-100"
          >
            ×
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  )
}

export { Toaster, toast }
