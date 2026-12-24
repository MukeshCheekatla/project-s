import { Outlet, createFileRoute } from "@tanstack/react-router"

/**
 * Talent area of the one Employer workspace: consultants and hotlists.
 * A pathless group, so the URLs stay /candidates and /my-candidates.
 */
export const Route = createFileRoute("/_app/_bench")({
  component: BenchLayout,
})

function BenchLayout() {
  return <Outlet />
}
