import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/internal/")({
  component: InternalIndex,
})

function InternalIndex() {
  return (
    <div className="flex flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Operator Console</h1>
      <p className="text-muted-foreground">
        Internal ops surface. Add your company emails to PLATFORM_ADMIN_EMAILS
        environment variable to access this surface.
      </p>
      <p>Use nav links on the left to view pages.</p>
    </div>
  )
}
