"use client"

import * as React from "react"
import { ChevronLeft, ChevronRight, Ellipsis } from "lucide-react"

import {
  Pagination as UiPagination,
  PaginationEllipsis as UiPaginationEllipsis,
  PaginationItem as UiPaginationItem,
  PaginationLink as UiPaginationLink,
  PaginationList as UiPaginationList,
  PaginationNext as UiPaginationNext,
  PaginationPrevious as UiPaginationPrevious,
} from "@ui-sdk/react/pagination"

import { cn } from "@/components/ui/utils"

/** UI SDK pagination behind the project wrapper (AGENTS.md: @ui-sdk only in wrappers). */

const stepClassName =
  "inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-md px-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-disabled:opacity-50"

function Pagination(props: React.ComponentProps<typeof UiPagination>) {
  return <UiPagination data-slot="pagination" {...props} />
}

function PaginationList({
  className,
  ...props
}: React.ComponentProps<typeof UiPaginationList>) {
  return (
    <UiPaginationList
      data-slot="pagination-list"
      className={cn("flex flex-wrap items-center gap-1", className)}
      {...props}
    />
  )
}

function PaginationItem(props: React.ComponentProps<typeof UiPaginationItem>) {
  return <UiPaginationItem data-slot="pagination-item" {...props} />
}

function PaginationLink({
  className,
  children,
  "data-variant": variant,
  ...props
}: React.ComponentProps<typeof UiPaginationLink> & { "data-variant"?: "ghost" | "outline" }) {
  return (
    <UiPaginationLink
      data-slot="pagination-link"
      data-variant={variant}
      className={cn(
        stepClassName,
        variant === "ghost" ? "border border-transparent" : "border border-input bg-background",
        "data-current:bg-accent data-current:text-accent-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </UiPaginationLink>
  )
}

function PaginationPrevious({
  className,
  children,
  "data-variant": variant,
  ...props
}: React.ComponentProps<typeof UiPaginationPrevious> & { "data-variant"?: "ghost" | "outline" }) {
  return (
    <UiPaginationPrevious
      data-slot="pagination-previous"
      data-variant={variant}
      className={cn(
        stepClassName,
        variant === "ghost" ? "border border-transparent" : "border border-input bg-background",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <ChevronLeft />
          <span className="sr-only">Previous</span>
        </>
      )}
    </UiPaginationPrevious>
  )
}

function PaginationNext({
  className,
  children,
  "data-variant": variant,
  ...props
}: React.ComponentProps<typeof UiPaginationNext> & { "data-variant"?: "ghost" | "outline" }) {
  return (
    <UiPaginationNext
      data-slot="pagination-next"
      data-variant={variant}
      className={cn(
        stepClassName,
        variant === "ghost" ? "border border-transparent" : "border border-input bg-background",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <span className="sr-only">Next</span>
          <ChevronRight />
        </>
      )}
    </UiPaginationNext>
  )
}

function PaginationEllipsis({
  className,
  children,
  ...props
}: React.ComponentProps<typeof UiPaginationEllipsis>) {
  return (
    <UiPaginationEllipsis
      data-slot="pagination-ellipsis"
      className={cn(
        "inline-flex h-9 min-w-9 items-center justify-center text-muted-foreground",
        className,
      )}
      {...props}
    >
      {children ?? <Ellipsis />}
    </UiPaginationEllipsis>
  )
}

export {
  Pagination,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationList,
  PaginationNext,
  PaginationPrevious,
}
