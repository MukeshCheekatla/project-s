import { Link, createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/internal/audit")({
  beforeLoad: async () => {
    const { ensureOperator } = await import("@/features/owner-console/server")
    await ensureOperator()
  },
  component: AuditPage,
})

function AuditPage() {
  return (
    <div className="flex flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Audit Log</h1>
      <p className="text-muted-foreground">
        Internal ops surface. View all operator actions.
      </p>
      <p>All approved/suspended/restore actions logged with timestamps.</p>
    </div>
  )
}
