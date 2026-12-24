"use client"

import * as React from "react"

import {
  Field as UiField,
  FieldDescription as UiFieldDescription,
  FieldError as UiFieldError,
  FieldGroup as UiFieldGroup,
  FieldLabel as UiFieldLabel,
  FieldLegend as UiFieldLegend,
  FieldSet as UiFieldSet,
} from "@ui-sdk/react/field"

import { cn } from "@/components/ui/utils"

/** UI SDK field parts behind the project wrapper (AGENTS.md: @ui-sdk only in wrappers). */
export function Field({ className, ...props }: React.ComponentProps<typeof UiField>) {
  return <UiField data-slot="field" className={cn("flex flex-col gap-1.5", className)} {...props} />
}

export function FieldLabel({ className, ...props }: React.ComponentProps<typeof UiFieldLabel>) {
  return (
    <UiFieldLabel
      data-slot="field-label"
      className={cn(
        "flex w-fit items-center gap-2 text-sm leading-snug font-medium select-none data-disabled:opacity-50 data-invalid:text-destructive",
        className,
      )}
      {...props}
    />
  )
}

export function FieldDescription({
  className,
  ...props
}: React.ComponentProps<typeof UiFieldDescription>) {
  return (
    <UiFieldDescription
      data-slot="field-description"
      className={cn("text-sm text-muted-foreground data-disabled:opacity-50", className)}
      {...props}
    />
  )
}

export function FieldError({ className, ...props }: React.ComponentProps<typeof UiFieldError>) {
  return (
    <UiFieldError
      data-slot="field-error"
      className={cn("text-sm font-medium text-destructive", className)}
      {...props}
    />
  )
}

export function FieldGroup({ className, ...props }: React.ComponentProps<typeof UiFieldGroup>) {
  return (
    <UiFieldGroup
      data-slot="field-group"
      className={cn("flex flex-col gap-4", className)}
      {...props}
    />
  )
}

export function FieldSet({ className, ...props }: React.ComponentProps<typeof UiFieldSet>) {
  return (
    <UiFieldSet
      data-slot="field-set"
      className={cn("flex flex-col gap-4", className)}
      {...props}
    />
  )
}

export function FieldLegend({ className, ...props }: React.ComponentProps<typeof UiFieldLegend>) {
  return (
    <UiFieldLegend
      data-slot="field-legend"
      className={cn("text-base font-semibold", className)}
      {...props}
    />
  )
}
