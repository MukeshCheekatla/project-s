import { Link, createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/internal/support")({
  beforeLoad: async () => {
    const { ensureOperator } = await import("@/features/owner-console/server")
    await ensureOperator()
  },
  component: SupportPage,
})

function SupportPage() {
  return (
    <div className="flex flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Basic Support Investigation</h1>
      <p className="text-muted-foreground">
        Internal ops surface. Investigate user issues and company disputes.
      </p>
      <p>Look up companies and users, view audit history, restore suspended accounts.</p>
    </div>
  )
}
