import { Link, createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/internal/data")({
  beforeLoad: async () => {
    const { ensureOperator } = await import("@/features/owner-console/server")
    await ensureOperator()
  },
  component: DataPage,
})

function DataPage() {
  return (
    <div className="flex flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Sensitive Data Access Controls</h1>
      <p className="text-muted-foreground">
        Internal ops surface. Control access to sensitive consultant data.
      </p>
      <p>View data access logs, manage export permissions, revoke tokens.</p>
    </div>
  )
}
