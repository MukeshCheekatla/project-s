import { Link, createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/internal/content")({
  beforeLoad: async () => {
    const { ensureOperator } = await import("@/features/owner-console/server")
    await ensureOperator()
  },
  component: ContentPage,
})

function ContentPage() {
  return (
    <div className="flex flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Content Moderation</h1>
      <p className="text-muted-foreground">
        Internal ops surface. Hide or restore public jobs and consultants.
      </p>
      <p>Hide public jobs, hide public consultants, restore hidden content.</p>
    </div>
  )
}
