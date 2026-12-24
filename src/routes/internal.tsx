import { Outlet, createFileRoute, redirect } from "@tanstack/react-router"
import { getSession } from "@/lib/auth.functions"

export const Route = createFileRoute("/internal")({
  beforeLoad: async () => {
    const session = await getSession().catch(() => null)
    if (!session?.user?.email) {
      throw redirect({ to: "/employer/login" })
    }
    return {}
  },
  component: InternalLayout,
})

import { Link } from "@tanstack/react-router"

function InternalLayout() {
  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <nav className="border-b">
        <div className="flex items-center gap-4 px-6 py-3">
          <span className="font-semibold">Operator Console</span>
          <Link to="/internal" className="text-sm hover:underline">Home</Link>
          <Link to="/internal/companies" className="text-sm hover:underline">Companies</Link>
          <Link to="/internal/users" className="text-sm hover:underline">Users</Link>
          <Link to="/internal/suspend" className="text-sm hover:underline">Suspend</Link>
          <Link to="/internal/content" className="text-sm hover:underline">Content</Link>
          <Link to="/internal/reports" className="text-sm hover:underline">Reports</Link>
          <Link to="/internal/audit" className="text-sm hover:underline">Audit</Link>
          <Link to="/internal/support" className="text-sm hover:underline">Support</Link>
          <Link to="/internal/data" className="text-sm hover:underline">Data</Link>
        </div>
      </nav>
      <main className="flex-1 p-6">
        <Outlet />
      </main>
    </div>
  )
}
