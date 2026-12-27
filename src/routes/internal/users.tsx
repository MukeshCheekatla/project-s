import { Link, createFileRoute } from "@tanstack/react-router"

import { listUsersFn } from "@/features/internal-ops/server"

export const Route = createFileRoute("/internal/users")({
  loader: async () => listUsersFn({ data: {} }),
  component: UsersPage,
})

function UsersPage() {
  const users = Route.useLoaderData()

  return (
    <div className="flex flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Users</h1>
      <p className="text-muted-foreground">
        Internal ops surface. Lists all users across all companies.
      </p>
      <div className="flex flex-col gap-2">
        {(users ?? []).map((u) => (
          <div key={u.id} className="border rounded p-3">
            <p className="font-medium">{u.name}</p>
            <p className="text-xs text-muted-foreground">{u.email}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
