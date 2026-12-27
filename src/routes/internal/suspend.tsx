import { Link, createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/internal/suspend")({
  beforeLoad: async () => {
    const { ensureOperator } = await import("@/features/owner-console/server")
    await ensureOperator()
  },
  component: SuspendPage,
})

function SuspendPage() {
  return (
    <div className="flex flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Account Suspension</h1>
      <p className="text-muted-foreground">
        Internal ops surface. Suspend or restore company accounts.
      </p>
      <p>Suspend pending companies, restore verified companies.</p>
    </div>
  )
}
