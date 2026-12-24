import { createFileRoute, useNavigate } from "@tanstack/react-router"
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type PaginationState,
} from "@tanstack/react-table"

import { Badge } from "@/components/ui/badge"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Button } from "@/components/wrappers/button"
import { SelectField } from "@/components/wrappers/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { listActivityKinds, listActivityPage } from "@/features/activity/functions"
import { PageShell, PageSurface, TablePagination } from "@/features/shell"

type ActivitySearch = {
  kind: string
  page: number
  pageSize: number
}

function validateSearch(search: Record<string, unknown>): ActivitySearch {
  const kind = typeof search.kind === "string" ? search.kind.trim().slice(0, 120) : ""
  const rawPage = typeof search.page === "number" ? search.page : Number(search.page)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1
  const rawPageSize = typeof search.pageSize === "number" ? search.pageSize : Number(search.pageSize)
  const pageSize =
    rawPageSize === 10 || rawPageSize === 20 || rawPageSize === 50 || rawPageSize === 100 ? rawPageSize : 20
  return { kind: kind || "all", page, pageSize }
}

export const Route = createFileRoute("/_app/activity")({
  validateSearch,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [page, kinds] = await Promise.all([
      listActivityPage({ data: deps }),
      listActivityKinds({ data: {} }).catch((): string[] => []),
    ])
    return { ...page, kinds }
  },
  component: ActivityPage,
})

const dateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
})

function ActivityPage() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate()

  const pagination: PaginationState = {
    pageIndex: search.page - 1,
    pageSize: search.pageSize,
  }

  function handlePaginationChange(
    updater: PaginationState | ((old: PaginationState) => PaginationState),
  ) {
    const next = typeof updater === "function" ? updater(pagination) : updater
    void navigate({ to: "/activity", search: { ...search, page: next.pageIndex + 1, pageSize: next.pageSize } })
  }

  const columns: Array<ColumnDef<(typeof data.items)[number]>> = [
    {
      accessorKey: "summary",
      header: "Activity",
      cell: ({ row }) => (
        <>
          <span className="block">{row.original.summary}</span>
          <span className="block text-xs text-muted-foreground">
            {row.original.actorName || "System"}
            {row.original.metadata?.tool ? " · " + String(row.original.metadata.tool) : ""}
          </span>
        </>
      ),
    },
    {
      accessorKey: "kind",
      header: "Kind",
      cell: ({ row }) => <Badge variant="outline">{row.original.kind}</Badge>,
    },
    {
      accessorKey: "createdAt",
      header: "When",
      cell: ({ row }) => dateTime.format(new Date(row.original.createdAt)),
    },
  ]

  const table = useReactTable({
    data: data.items,
    columns,
    state: { pagination },
    onPaginationChange: handlePaginationChange,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    pageCount: data.pageCount,
  })

  const kindOptions = [
    { value: "all", label: "All activity" },
    ...data.kinds.map((kind) => ({ value: kind, label: kind })),
    // Deep-linked kind with no rows yet: keep it selectable so the filter shows it.
    ...(search.kind !== "all" && !data.kinds.includes(search.kind)
      ? [{ value: search.kind, label: search.kind }]
      : []),
  ]

  return (
    <PageShell
      title="Activity"
      description="Every recorded event for this team, newest first. Append-only."
    >
      <PageSurface label="Team activity">
        <div className="border-b px-4 py-3">
          <SelectField
            label="Kind"
            labelClassName="sr-only"
            name="activity-kind"
            className="w-full sm:w-64"
            value={search.kind}
            options={kindOptions}
            onValueChange={(value) =>
              void navigate({
                to: "/activity",
                search: { ...search, kind: value ?? "all", page: 1 },
              })
            }
          />
        </div>
        {data.total === 0 && search.kind !== "all" ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No activity of this kind yet</EmptyTitle>
              <EmptyDescription>Clear the filter to see all activity.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  void navigate({ to: "/activity", search: { ...search, kind: "all", page: 1 } })
                }
              >
                Clear filter
              </Button>
            </EmptyContent>
          </Empty>
        ) : data.total === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No activity yet</EmptyTitle>
              <EmptyDescription>
                Submissions, interviews, imports and MCP calls are recorded here as they happen.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <div className="flex flex-col gap-3 p-4 sm:hidden">
              {data.items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 font-medium">{item.summary}</span>
                    <Badge variant="outline">{item.kind}</Badge>
                  </div>
                  <span className="text-sm text-muted-foreground">
                    {item.actorName || "System"}
                    {item.metadata?.tool ? " · " + String(item.metadata.tool) : ""}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {dateTime.format(new Date(item.createdAt))}
                  </span>
                </div>
              ))}
            </div>
            <div className="hidden sm:block">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  {table.getHeaderGroups().map((headerGroup) => (
                    <TableRow key={headerGroup.id}>
                      {headerGroup.headers.map((header) => (
                        <TableHead key={header.id}>
                          {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                        </TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id}>
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            </div>
            <div className="border-t px-4 py-3">
              <TablePagination
                page={search.page}
                total={data.total}
                pageSize={search.pageSize}
                onPageChange={(nextPage) => void navigate({ to: "/activity", search: { ...search, page: nextPage } })}
                onPageSizeChange={(pageSize) => void navigate({ to: "/activity", search: { ...search, pageSize, page: 1 } })}
              />
            </div>
          </>
        )}
      </PageSurface>
    </PageShell>
  )
}
