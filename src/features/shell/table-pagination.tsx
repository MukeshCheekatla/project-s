import {
  Pagination,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationList,
  PaginationNext,
  PaginationPrevious,
} from "@/components/wrappers/pagination"
import { SelectField } from "@/components/wrappers/select"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/wrappers/tooltip"

/**
 * Shared table footer built on the UI SDK Pagination: rows-per-page select,
 * showing-range text, numbered page links with ellipsis collapsing, and
 * Previous/Next steps with tooltips. Navigation stays with the page
 * (TanStack table state on Candidates, router search elsewhere).
 */
export function TablePagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
}) {
  const showingFrom = total === 0 ? 0 : (page - 1) * pageSize + 1
  const showingTo = Math.min(page * pageSize, total)
  return (
    <div className="flex flex-wrap items-center gap-4 sm:gap-6">
      <div className="flex items-center gap-2">
        <p className="text-sm font-medium">Rows per page</p>
        <SelectField
          label="Rows per page"
          labelClassName="sr-only"
          className="w-20"
          value={String(pageSize)}
          options={[10, 20, 50, 100].map((n) => ({ value: String(n), label: String(n) }))}
          onValueChange={(v) => {
            if (v) onPageSizeChange(Number(v))
          }}
        />
      </div>
      <p className="text-sm text-muted-foreground tabular-nums">
        Showing {showingFrom}–{showingTo} of {total}
      </p>
      <Pagination
        aria-label="Pagination"
        total={total}
        pageSize={pageSize}
        page={page}
        onPageChange={(next) => onPageChange(next)}
      >
        <PaginationList>
          {({ items }) => (
            <>
              <PaginationItem>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <PaginationPrevious data-variant="ghost" />
                  </TooltipTrigger>
                  <TooltipContent>Previous page</TooltipContent>
                </Tooltip>
              </PaginationItem>
              {items.map((item) => (
                <PaginationItem key={item}>
                  {typeof item === "number" ? (
                    <PaginationLink data-variant="ghost" page={item} />
                  ) : (
                    <PaginationEllipsis />
                  )}
                </PaginationItem>
              ))}
              <PaginationItem>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <PaginationNext data-variant="ghost" />
                  </TooltipTrigger>
                  <TooltipContent>Next page</TooltipContent>
                </Tooltip>
              </PaginationItem>
            </>
          )}
        </PaginationList>
      </Pagination>
    </div>
  )
}
