import { Link, createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/internal/reports")({
  beforeLoad: async () => {
    const { ensureOperator } = await import("@/features/owner-console/server")
    await ensureOperator()
  },
  component: ReportsPage,
})

function ReportsPage() {
  return (
    <div className="flex flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Report Queue</h1>
      <p className="text-muted-foreground">
        Internal ops surface. Review and resolve reports on public content.
      </p>
      <p>Open reports, investigate, take action, dismiss.</p>
    </div>
  )
}
