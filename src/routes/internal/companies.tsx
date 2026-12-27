import { Link, createFileRoute } from "@tanstack/react-router"

import { Button } from "@/components/wrappers/button"
import { listCompaniesFn } from "@/features/internal-ops/server"

export const Route = createFileRoute("/internal/companies")({
  loader: async () => listCompaniesFn({ data: {} }),
  component: CompaniesPage,
})

function CompaniesPage() {
  const companies = Route.useLoaderData()

  return (
    <div className="flex flex-col gap-4 p-8">
      <h1 className="text-2xl font-semibold">Companies</h1>
      <p className="text-muted-foreground">
        Internal ops surface. Lists all companies with approve/suspend/restore actions.
      </p>
      <div className="flex flex-col gap-2">
        {(companies ?? []).map((c) => (
          <div key={c.id} className="border rounded p-4">
            <p className="font-medium">{c.name}</p>
            <p className="text-sm text-muted-foreground">
              Status: {c.status} | Members: {c.memberCount ?? 0}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}
